import { Transcriber, buildAudioGraph } from './transcriber.js';

/** Local, single-file recognition session. The source file is never modified. */
export class RecordedSession {
  constructor({ audioFactory = file => file.type.startsWith('video/') ? document.createElement('video') : new Audio(),
    createUrl = file => URL.createObjectURL(file),
    revokeUrl = url => URL.revokeObjectURL(url), ensureModel = Transcriber.ensureModel,
    createTranscriber = handlers => new Transcriber({ ...handlers, source: 'file' }),
    buildGraph = stream => buildAudioGraph(stream, { monitor: false }), onUpdate = () => {},
    onState = () => {} } = {}) {
    Object.assign(this, { audioFactory, createUrl, revokeUrl, ensureModel, createTranscriber, buildGraph, onUpdate, onState });
    this.state = 'idle';
    this.mediaTimeoutMs = 15000;
    this.text = '';
    this.abort = new AbortController();
    this.finished = new Promise(resolve => { this.resolveFinished = resolve; });
  }

  setState(state, detail = '') {
    this.state = state;
    this.onState(state, detail);
  }

  async start(file, { lang = 'en-US' } = {}) {
    if (this.state !== 'idle') throw new Error('This session has already started.');
    this.setState('preparing');
    try {
      if (!file || (file.type && !/^(audio|video)\//.test(file.type))) throw new Error('Choose a supported audio or video file.');
      const model = await this.ensureModel(lang, { allowCloudFallback: false, signal: this.abort.signal });
      this.abort.signal.throwIfAborted();
      if (!model.ok) throw new Error(`On-device speech model is ${model.availability || 'unavailable'}.`);
      this.url = this.createUrl(file);
      this.audio = this.audioFactory(file);
      this.audio.src = this.url;
      this.audio.muted = true;
      if (this.audio.readyState < 1) {
        await new Promise((resolve, reject) => {
          const signal = this.abort.signal;
          const cleanup = () => { clearTimeout(timer); this.audio.removeEventListener('loadedmetadata', ready); this.audio.removeEventListener('error', failed); signal.removeEventListener('abort', aborted); };
          const ready = () => { cleanup(); resolve(); };
          const failed = () => { cleanup(); reject(new Error(`Could not read this media file${this.audio.error?.message ? `: ${this.audio.error.message}` : '.'}`)); };
          const aborted = () => { cleanup(); reject(signal.reason); };
          const timer = setTimeout(() => { cleanup(); reject(new Error('Audio loading timed out.')); }, this.mediaTimeoutMs);
          this.audio.addEventListener('loadedmetadata', ready, { once: true });
          this.audio.addEventListener('error', failed, { once: true });
          signal.addEventListener('abort', aborted, { once: true });
          this.audio.load();
        });
      }
      this.abort.signal.throwIfAborted();
      if (typeof this.audio.captureStream !== 'function') throw new Error('This browser cannot capture audio from a file.');
      this.stream = this.audio.captureStream();
      if (!this.stream.getAudioTracks()[0]) throw new Error('This file has no supported audio track.');
      this.graph = this.buildGraph(this.stream);
      if (this.graph.ctx.state === 'suspended') await this.graph.ctx.resume();
      this.abort.signal.throwIfAborted();
      if (this.graph.ctx.state !== 'running') throw new Error('The audio processing context could not start.');
      const track = this.graph.track;
      const started = new Promise((resolve, reject) => {
        const signal = this.abort.signal;
        const aborted = () => reject(signal.reason);
        signal.addEventListener('abort', aborted, { once: true });
        this.transcriber = this.createTranscriber({
          onUpdate: store => { this.text = store.toText(); this.onUpdate(this.text); },
          onStatus: (status, detail = {}) => {
            if (status === 'restarting' && this.state === 'running') {
              this.audio.pause();
              this.waitingForRestart = true;
            }
            if (status === 'listening') {
              signal.removeEventListener('abort', aborted);
              resolve();
              if (this.waitingForRestart && this.state === 'running') {
                this.waitingForRestart = false;
                Promise.resolve(this.audio.play()).catch(error => { void this.finish('error', String(error?.message || error)); });
              }
            }
            else if (status === 'stopped' && detail.fatal) {
              const error = new Error(detail.message || detail.error || 'Speech recognition stopped.');
              signal.removeEventListener('abort', aborted);
              reject(error);
              void this.finish('error', error.message);
            }
          },
        });
      });
      this.audio.addEventListener('ended', () => { void this.finish('complete'); }, { once: true });
      this.audio.addEventListener('error', () => { void this.finish('error', 'Audio playback failed.'); }, { once: true });
      this.transcriber.start(track, { lang, processLocally: true });
      await started;
      this.abort.signal.throwIfAborted();
      await this.audio.play();
      this.abort.signal.throwIfAborted();
      if (!this.finishing) this.setState('running');
    } catch (error) {
      if (this.state !== 'cancelled') await this.finish('error', String(error?.message || error));
      throw error;
    }
  }

  async cancel() {
    this.abort.abort(new DOMException('Cancelled.', 'AbortError'));
    await this.finish('cancelled');
  }

  async finish(state, detail = '') {
    if (this.finishing) return this.finishing;
    if (state === 'error' && !this.abort.signal.aborted) {
      this.abort.abort(new Error(detail || 'Audio processing failed.'));
    }
    this.finishing = (async () => {
      try { this.audio?.pause(); } catch (e) { /* continue releasing resources */ }
      try { await this.transcriber?.stop({ flushMs: state === 'complete' ? 1500 : 0 }); } catch (e) { /* release resources regardless */ }
      if (this.transcriber) {
        this.text = this.transcriber.store.toText();
        this.onUpdate(this.text);
      }
      try { await this.graph?.cleanup(); } catch (e) { /* continue releasing resources */ }
      for (const track of this.stream?.getTracks() || []) {
        try { track.stop(); } catch (e) { /* continue releasing other tracks */ }
      }
      if (this.url) { try { this.revokeUrl(this.url); } catch (e) { /* already revoked */ } }
      this.setState(state, detail);
      this.resolveFinished(state);
    })();
    return this.finishing;
  }
}
