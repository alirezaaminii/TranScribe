import test from 'node:test';
import assert from 'node:assert/strict';
import { RecordedSession } from '../extension/recorded-session.js';

function fixture() {
  const events = [];
  const track = { stop() { events.push('track-stopped'); } };
  const audio = new EventTarget();
  Object.assign(audio, {
    currentTime: 0, duration: 10, readyState: 1, pause() { events.push('paused'); },
    play() { events.push('played'); return Promise.resolve(); },
    captureStream() { return { getAudioTracks: () => [track], getTracks: () => [track] }; },
  });
  let callbacks;
  const recognizer = {
    store: { toText: () => 'recognized' },
    start(got, options) { events.push(['start', got, options]); callbacks.onStatus('listening'); },
    async stop() { events.push('stopped'); },
  };
  const session = new RecordedSession({
    audioFactory: () => audio,
    buildGraph: stream => {
      events.push('graph-created');
      return { track: stream.getAudioTracks()[0], ctx: { state: 'running', resume: async () => {} },
        cleanup: async () => { events.push('graph-cleaned'); } };
    },
    createUrl: () => 'blob:test', revokeUrl: () => events.push('revoked'),
    ensureModel: async () => ({ ok: true }),
    createTranscriber: handlers => { callbacks = handlers; return recognizer; },
  });
  return { audio, session, events, track, recognizer };
}

test('local file playback waits for recognition and cleans up at end', async () => {
  const { audio, session, events, track } = fixture();
  await session.start({ type: 'audio/mpeg' }, { lang: 'en-US' });
  assert.equal(events[0], 'graph-created');
  assert.deepEqual(events[1], ['start', track, { lang: 'en-US', processLocally: true }]);
  assert.equal(events[2], 'played');
  audio.dispatchEvent(new Event('ended'));
  await session.finished;
  assert.equal(session.text, 'recognized');
  assert.ok(events.includes('track-stopped'));
  assert.ok(events.includes('graph-cleaned'));
  assert.ok(events.includes('revoked'));
});

test('a video file with an audio track uses the same local-only pipeline', async () => {
  const { session, events } = fixture();
  await session.start({ type: 'video/webm' }, { lang: 'en-US' });
  assert.ok(events.some(e => Array.isArray(e) && e[2].processLocally === true));
  await session.cancel();
});

test('a video without an audio track reports an actionable error', async () => {
  const { audio, session } = fixture();
  audio.captureStream = () => ({ getAudioTracks: () => [], getTracks: () => [] });
  await assert.rejects(session.start({ type: 'video/webm' }), /no supported audio track/i);
  assert.equal(session.state, 'error');
});

test('cancellation stops capture and does not report completion', async () => {
  const { session, events } = fixture();
  await session.start({ type: 'audio/wav' });
  await session.cancel();
  assert.equal(session.state, 'cancelled');
  assert.ok(events.includes('paused'));
  assert.ok(events.includes('track-stopped'));
  assert.ok(events.includes('revoked'));
});

test('model unavailability does not start playback', async () => {
  const { session, events } = fixture();
  session.ensureModel = async () => ({ ok: false, availability: 'unavailable' });
  await assert.rejects(session.start({ type: 'audio/mpeg' }), /unavailable/i);
  assert.ok(!events.includes('played'));
  assert.equal(session.state, 'error');
});

test('unsupported or stalled media fails instead of waiting forever', async () => {
  const { audio, session } = fixture();
  audio.readyState = 0;
  audio.load = () => {};
  session.mediaTimeoutMs = 10;
  await assert.rejects(session.start({ type: 'audio/wav' }), /timed out/i);
  assert.equal(session.state, 'error');
});

test('cancelling while a model is pending cannot start playback later', async () => {
  const { session, events } = fixture();
  let release;
  session.ensureModel = () => new Promise(resolve => { release = resolve; });
  const pending = session.start({ type: 'audio/wav' });
  await session.cancel();
  release({ ok: true });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(session.state, 'cancelled');
  assert.ok(!events.includes('played'));
});

test('a late recognition failure stops playback and retains partial text', async () => {
  const f = fixture();
  let callbacks;
  f.session.createTranscriber = handlers => { callbacks = handlers; return f.recognizer; };
  // The fake emits onstart through its original closure, so replace it here.
  f.recognizer.start = () => callbacks.onStatus('listening');
  await f.session.start({ type: 'audio/wav' });
  callbacks.onStatus('stopped', { fatal: true, error: 'network' });
  await f.session.finished;
  assert.equal(f.session.state, 'error');
  assert.equal(f.session.text, 'recognized');
  assert.ok(f.events.includes('track-stopped'));
});

test('playback pauses while recognition restarts and resumes after it is ready', async () => {
  const f = fixture();
  let callbacks;
  f.session.createTranscriber = handlers => { callbacks = handlers; return f.recognizer; };
  f.recognizer.start = () => callbacks.onStatus('listening');
  await f.session.start({ type: 'audio/wav' });
  callbacks.onStatus('restarting');
  assert.ok(f.events.includes('paused'));
  callbacks.onStatus('listening');
  await Promise.resolve();
  assert.equal(f.events.filter(e => e === 'played').length, 2);
  await f.session.cancel();
});

test('a very short recording cannot return to running after it ends', async () => {
  const { audio, session } = fixture();
  audio.play = async () => { audio.dispatchEvent(new Event('ended')); };
  await session.start({ type: 'audio/wav' });
  await session.finished;
  assert.equal(session.state, 'complete');
});

test('finalized text is published when the recognizer stops', async () => {
  const { audio, session } = fixture();
  const seen = [];
  session.onUpdate = text => seen.push(text);
  await session.start({ type: 'audio/wav' });
  audio.dispatchEvent(new Event('ended'));
  await session.finished;
  assert.equal(seen.at(-1), 'recognized');
});

test('audio failure while recognition starts settles the pending start', async () => {
  const { audio, session, recognizer } = fixture();
  recognizer.start = () => {};
  const pending = session.start({ type: 'audio/wav' });
  await Promise.resolve();
  await Promise.resolve();
  audio.dispatchEvent(new Event('error'));
  await assert.rejects(pending);
  await session.finished;
  assert.equal(session.state, 'error');
});

test('cleanup continues if pausing the audio element fails', async () => {
  const { audio, session, events } = fixture();
  await session.start({ type: 'audio/wav' });
  audio.pause = () => { throw new Error('device lost'); };
  await session.cancel();
  assert.equal(session.state, 'cancelled');
  assert.ok(events.includes('track-stopped'));
  assert.ok(events.includes('revoked'));
});

test('a fatal recognition error during playback startup is not lost', async () => {
  const f = fixture();
  let callbacks, resumePlay;
  f.session.createTranscriber = handlers => { callbacks = handlers; return f.recognizer; };
  f.recognizer.start = () => callbacks.onStatus('listening');
  f.audio.play = () => new Promise(resolve => { resumePlay = resolve; });
  const pending = f.session.start({ type: 'audio/wav' });
  while (!resumePlay) await Promise.resolve();
  callbacks.onStatus('stopped', { fatal: true, error: 'network' });
  resumePlay();
  await assert.rejects(pending);
  await f.session.finished;
  assert.equal(f.session.state, 'error');
});
