"""Isolated Chrome file flow with a simulated recognizer and a real audio file.

Run only in an isolated profile/private display. The recognition result is a
fixture; this test does not measure speech-recognition quality.
"""
import tempfile
import sys
import time
from pathlib import Path
from ux_test import UI, ROOT


def main():
    ui = UI()
    try:
        ui.chrome.send('Page.enable', session_id=ui.sid)
        ui.chrome.send('Page.addScriptToEvaluateOnNewDocument', session_id=ui.sid, source="""
          class FakeLiveRecognition {
            static async available() { return 'available'; }
            start() { queueMicrotask(() => this.onstart?.()); }
            stop() { this.onend?.(); }
            abort() {}
          }
          self.SpeechRecognition = FakeLiveRecognition;
        """)
        ui.arm_capture()
        ui.js("document.getElementById('recordBtn').click()")
        ui.chrome.wait_for_js(ui.sid, "document.getElementById('recordBtn').getAttribute('aria-pressed') === 'true' && document.getElementById('status').textContent.includes('Listening')")
        ui.js("document.getElementById('prefsBtn').click()")
        link = ui.js("document.getElementById('openFile')?.getBoundingClientRect().toJSON() || null")
        ui.check('file transcription is reachable from preferences', link is not None)
        if not link:
            return ui.finish('recorded-ui')
        for kind in ['mousePressed', 'mouseReleased']:
            ui.chrome.send('Input.dispatchMouseEvent', session_id=ui.sid, type=kind,
                           button='left', clickCount=1, x=link['x'] + link['width']/2, y=link['y'] + link['height']/2)
        opened = False
        for _ in range(40):
            opened = ui.js("(async()=> (await chrome.windows.getAll({populate:true})).some(w=>w.type==='popup' && w.tabs.some(t=>t.url?.includes('recorded.html'))))()")
            if opened:
                break
            time.sleep(.25)
        ui.check('file transcription opens in a separate window', opened)
        ui.check('opening the file window keeps the meeting session active',
                 ui.js("document.getElementById('recordBtn').getAttribute('aria-pressed') === 'true' && document.getElementById('status').textContent.includes('Listening')"))
        tid, sid = ui.chrome.new_tab(f'chrome-extension://{ui.ext_id}/recorded.html')
        ui.chrome.send('Target.activateTarget', targetId=tid)
        ui.chrome.send('Page.enable', session_id=sid)
        ui.chrome.send('Page.addScriptToEvaluateOnNewDocument', session_id=sid, source="""
          class FakeRecognition {
            static async available() { return 'available'; }
            start(track) {
              if (!track || track.kind !== 'audio') throw new Error('No audio track');
              queueMicrotask(() => {
                this.onstart?.();
                this.onresult?.({resultIndex: 0, results: [Object.assign([{transcript: 'Fixture speech'}], {isFinal: true})]});
              });
            }
            stop() { this.onend?.(); }
            abort() {}
          }
          self.SpeechRecognition = FakeRecognition;
        """)
        ui.chrome.send('Page.reload', session_id=sid)
        ui.chrome.wait_for_js(sid, "!!document.getElementById('audioFile')")
        ui.chrome.send('DOM.enable', session_id=sid)
        root = ui.chrome.send('DOM.getDocument', session_id=sid)['root']['nodeId']
        field = ui.chrome.send('DOM.querySelector', session_id=sid, nodeId=root, selector='#audioFile')['nodeId']
        ui.chrome.send('DOM.setFileInputFiles', session_id=sid, nodeId=field,
                       files=[str(ROOT / 'testdata' / 'sample1.mp3')])
        ui.chrome.evaluate(sid, "document.getElementById('startFile').click()")
        ui.chrome.wait_for_js(sid, "document.getElementById('fileTranscript').textContent.includes('Fixture speech')", timeout=30)
        result = ui.chrome.evaluate(sid, "({text:document.getElementById('fileTranscript').textContent,status:document.getElementById('fileStatus').textContent})")
        ui.check('file recognition displays fixture text', 'Fixture speech' in result['text'], result)
        with tempfile.TemporaryDirectory(prefix='tabscribe-file-download-') as directory:
            ui.chrome.send('Browser.setDownloadBehavior', behavior='allow', downloadPath=directory)
            ui.chrome.evaluate(sid, "document.getElementById('downloadFile').click()")
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline and not list(Path(directory).glob('*.txt')):
                time.sleep(.1)
            files = list(Path(directory).glob('*.txt'))
            text = files[0].read_text() if len(files) == 1 else ''
            ui.check('download contains the actual transcript', text == 'Fixture speech', text)
        ui.chrome.evaluate(sid, "URL.createObjectURL = () => { throw new Error('test download failure'); }; document.getElementById('downloadFile').click()")
        ui.check('download failure is visible and text remains',
                 ui.chrome.evaluate(sid, "document.getElementById('fileStatus').textContent.includes('test download failure') && document.getElementById('fileTranscript').textContent.includes('Fixture speech')"))
        ui.chrome.evaluate(sid, "document.getElementById('cancelFile').click()")
        ui.chrome.wait_for_js(sid, "document.getElementById('fileStatus').textContent.includes('Cancelled')")
        ui.check('cancel retains partial transcript', 'Fixture speech' in ui.chrome.evaluate(sid, "document.getElementById('fileTranscript').textContent"))
        return ui.finish('recorded-ui')
    finally:
        ui.cleanup()


if __name__ == '__main__':
    sys.exit(main())
