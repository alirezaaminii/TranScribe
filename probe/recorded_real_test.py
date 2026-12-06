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
                    files=[str(ROOT / 'testdata' / 'sample1.mp3')])
        chrome.evaluate(sid, "document.getElementById('startFile').click()")
        chrome.wait_for_js(sid, "document.getElementById('fileStatus').textContent.startsWith('Finished.') || document.getElementById('fileStatus').textContent.startsWith('Could not')", timeout=180)
        status = chrome.evaluate(sid, "document.getElementById('fileStatus').textContent")
        if not status.startswith('Finished.'):
            raise RuntimeError(status)
        transcript = chrome.evaluate(sid, "document.getElementById('fileTranscript').textContent")
        result = report(REFERENCES['sample1.wav'], transcript)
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
    finally:
        if chrome:
            chrome.kill()
        shutil.rmtree(directory, ignore_errors=True)


if __name__ == '__main__':
    main()
