"""Recognize and download an authorized synthetic fixture with a real local model.

Run with a private display and an isolated model cache, never a personal Chrome
profile. TABSCRIBE_MODEL_CACHE points to an agent-owned profile containing SODA.
The reference covers one clean synthetic recording, not live meetings.
"""
import os
from pathlib import Path
import shutil
import tempfile
import time

from e2e_full import REFERENCES, graft_model_registration, prepare_profile
from pipe_chrome import PipeChrome
from wer import report

ROOT = Path(__file__).resolve().parents[1]
CLIP = os.environ.get('TABSCRIBE_RECORDED_CLIP', 'sample1')
if CLIP not in ('sample1', 'sample2'):
    raise SystemExit('TABSCRIBE_RECORDED_CLIP must be sample1 or sample2.')


def main():
    cache = Path(os.environ.get('TABSCRIBE_MODEL_CACHE', '/tmp/tabscribe-profile')).resolve()
    temporary_root = Path(tempfile.gettempdir()).resolve()
    if not cache.is_relative_to(temporary_root) and not cache.is_relative_to(Path('/tmp').resolve()):
        raise SystemExit('Model cache must be an isolated test profile in a temporary directory.')
    if not (cache / 'SODA').is_dir() or not (cache / 'SODALanguagePacks').is_dir():
        raise SystemExit('No isolated on-device speech model cache; set TABSCRIBE_MODEL_CACHE.')

    directory = Path(tempfile.mkdtemp(prefix='tabscribe-recorded-real-'))
    profile, downloads = directory / 'profile', directory / 'downloads'
    downloads.mkdir()
    chrome = None
    try:
        prepare_profile(str(profile), str(cache))
        # Chrome creates its own Local State on first launch. Transfer only the
        # speech component registration, with paths rewritten to this profile.
        chrome = PipeChrome(str(profile), fresh=False)
        chrome.launch()
        chrome.kill()
        if not graft_model_registration(str(profile), str(cache)):
            raise RuntimeError('Model registration missing from the isolated cache.')

        chrome = PipeChrome(str(profile), fresh=False, extra_args=['--enable-unsafe-extension-debugging'])
        chrome.launch()
        ext_id = chrome.send('Extensions.loadUnpacked', path=str(ROOT / 'extension'))['id']
        # First-install microphone page can steal focus after extension loading.
        # Wait for the worker and panel before activating the audio page.
        _, panel_sid = chrome.new_tab(f'chrome-extension://{ext_id}/sidepanel.html')
        chrome.wait_for_js(panel_sid, "document.getElementById('status').textContent.length > 0")
        time.sleep(1)
        tid, sid = chrome.new_tab(f'chrome-extension://{ext_id}/recorded.html')
        chrome.send('Target.activateTarget', targetId=tid)
        chrome.wait_for_js(sid, "!!document.getElementById('audioFile')")
        chrome.send('DOM.enable', session_id=sid)
        root = chrome.send('DOM.getDocument', session_id=sid)['root']['nodeId']
        field = chrome.send('DOM.querySelector', session_id=sid, nodeId=root, selector='#audioFile')['nodeId']
        chrome.send('DOM.setFileInputFiles', session_id=sid, nodeId=field,
                    files=[str(ROOT / 'testdata' / f'{CLIP}.mp3')])
        chrome.evaluate(sid, "document.getElementById('startFile').click()")
        chrome.wait_for_js(sid, "document.getElementById('fileStatus').textContent.startsWith('Finished.') || document.getElementById('fileStatus').textContent.startsWith('Could not')", timeout=180)
        status = chrome.evaluate(sid, "document.getElementById('fileStatus').textContent")
        if not status.startswith('Finished.'):
            raise RuntimeError(status)
        transcript = chrome.evaluate(sid, "document.getElementById('fileTranscript').textContent")
        result = report(REFERENCES[f'{CLIP}.wav'], transcript)
        print(f"Real local recognition: WER={result['wer']:.3f}; words={result['reference_words']}")
        if result['wer'] > 0.15:
            raise RuntimeError('Recognition WER exceeded the fixture regression threshold.')
        chrome.send('Browser.setDownloadBehavior', behavior='allow', downloadPath=str(downloads))
        chrome.evaluate(sid, "document.getElementById('downloadFile').click()")
        deadline = time.monotonic() + 15
        while time.monotonic() < deadline and not list(downloads.glob('*.txt')):
            time.sleep(.1)
        files = list(downloads.glob('*.txt'))
        if len(files) != 1 or files[0].read_text() != transcript:
            raise RuntimeError('Downloaded file does not match the real recognition result.')
        print('Downloaded text matches the real recognition result.')

        # Build a video around the same authorized speech fixture inside the
        # isolated browser. This exercises the real video/audio demuxing path.
        chrome.evaluate(sid, """(async () => {
          window.confirm = () => true;
          const input=document.getElementById('audioFile'), original=input.files[0];
          const audio=new Audio(), url=URL.createObjectURL(original); audio.src=url;
          await new Promise((ok,bad)=>{audio.onloadedmetadata=ok;audio.onerror=bad;audio.load()});
          const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;
          const paint=canvas.getContext('2d');paint.fillRect(0,0,16,16);
          const stream=canvas.captureStream(10), ctx=new AudioContext(), dest=ctx.createMediaStreamDestination();
          ctx.createMediaElementSource(audio).connect(dest); stream.addTrack(dest.stream.getAudioTracks()[0]);
          await ctx.resume(); const chunks=[], recorder=new MediaRecorder(stream,{mimeType:'video/webm'});
          recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
          const stopped=new Promise(resolve=>{recorder.onstop=resolve});
          const ended=new Promise(resolve=>{audio.onended=resolve});
          const painter=setInterval(()=>paint.fillRect(0,0,16,16),100);
          recorder.start(); await audio.play(); await ended; recorder.stop(); await stopped;
          clearInterval(painter); stream.getTracks().forEach(t=>t.stop()); await ctx.close(); URL.revokeObjectURL(url);
          const files=new DataTransfer();files.items.add(new File(chunks,'fixture.webm',{type:'video/webm'}));
          input.files=files.files;input.dispatchEvent(new Event('change'));
          document.getElementById('startFile').click();
        })()""")
        chrome.wait_for_js(sid, "document.getElementById('fileStatus').textContent.startsWith('Finished.') || document.getElementById('fileStatus').textContent.startsWith('Could not')", timeout=180)
        status = chrome.evaluate(sid, "document.getElementById('fileStatus').textContent")
        if not status.startswith('Finished.'):
            raise RuntimeError(f'Video transcription failed: {status}')
        video_text = chrome.evaluate(sid, "document.getElementById('fileTranscript').textContent")
        video_result = report(REFERENCES[f'{CLIP}.wav'], video_text)
        print(f"Real video audio recognition: WER={video_result['wer']:.3f}; words={video_result['reference_words']}")
        if video_result['wer'] > 0.15:
            raise RuntimeError('Video recognition WER exceeded the fixture regression threshold.')
    finally:
        if chrome:
            chrome.kill()
        shutil.rmtree(directory, ignore_errors=True)


if __name__ == '__main__':
    main()
