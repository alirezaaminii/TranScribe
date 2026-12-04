import { RecordedSession } from './recorded-session.js';
import * as prefs from './prefs.js';

const file = document.getElementById('audioFile');
const lang = document.getElementById('fileLang');
const start = document.getElementById('startFile');
const cancel = document.getElementById('cancelFile');
const download = document.getElementById('downloadFile');
const status = document.getElementById('fileStatus');
const progress = document.getElementById('fileProgress');
const transcript = document.getElementById('fileTranscript');
let session = null;

function showState(state, detail = '') {
  const active = state === 'preparing' || state === 'running';
  file.disabled = lang.disabled = active;
  start.disabled = active || !file.files.length;
  cancel.disabled = !active;
  download.disabled = !session?.text;
  if (state === 'preparing') status.textContent = 'Preparing on-device speech recognition… A first-time model download may take several minutes.';
  if (state === 'running') status.textContent = 'Transcribing the audio file…';
  if (state === 'complete') status.textContent = 'Finished. Review and download the transcript.';
  if (state === 'cancelled') status.textContent = 'Cancelled. Any recognized text is kept below.';
  if (state === 'error') status.textContent = `Could not transcribe the audio: ${detail} Any recognized text is kept below.`;
}

file.addEventListener('change', () => { start.disabled = !file.files.length; });
start.addEventListener('click', async () => {
  if (!file.files.length) return;
  if (session?.text && !window.confirm('Start a new transcript? Download the current text first if you need it.')) return;
  transcript.textContent = '';
  progress.value = 0;
  progress.hidden = true;
  session = new RecordedSession({
    onUpdate: text => { transcript.textContent = text; download.disabled = !text; },
    onState: showState,
  });
  try {
    await session.start(file.files[0], { lang: lang.value });
    progress.hidden = false;
    session.audio.addEventListener('timeupdate', () => {
      if (Number.isFinite(session.audio.duration) && session.audio.duration > 0) {
        progress.value = Math.min(100, 100 * session.audio.currentTime / session.audio.duration);
      }
    });
  } catch (e) { /* session reports the error and retains partial text */ }
});
cancel.addEventListener('click', () => { if (session) void session.cancel(); });
download.addEventListener('click', () => {
  if (!session?.text) return;
  let url;
  try {
    url = URL.createObjectURL(new Blob([session.text], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'transcript.txt';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    status.textContent = `Could not download the transcript: ${error?.message || error}. The text remains below.`;
  }
});
window.addEventListener('pagehide', () => { if (session && ['preparing', 'running'].includes(session.state)) void session.cancel(); });
void prefs.load().then(p => { lang.value = p.lang; });
