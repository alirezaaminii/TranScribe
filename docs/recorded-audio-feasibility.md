# Recorded-audio feasibility: initial macOS checks

These observations are preliminary and do not establish recognition quality.

- An isolated Chrome 158 headless profile on macOS downloaded the local English
  speech model on retry. The first download had timed out after ten minutes.
- The audio fixture loaded after activating its Chrome target. Capturing its
  media stream produced an audio track; a Web Audio analyser observed a nonzero
  signal while the media element was muted.
- The browser fixture test uses a simulated speech recognizer with a real MP3.
  It exercises a separate file window, retention of the simulated live-tab
  session, partial results, cancellation, and the actual downloaded text. It
  does not measure recognition accuracy or live-tab audio capture.
- The real local engine transcribed `testdata/sample1.mp3` (a 21-second clean,
  synthetic single-speaker clip). Against the existing 54-word reference, WER
  was 3.7% (one substitution and one insertion under the existing normalizer).
  `probe/recorded_real_test.py` also verified that the actual downloaded file
  exactly matched the recognized text, using a fresh profile populated only
  from an isolated model cache.
- The real-engine regression also wrapped that same audio in a locally generated
  WebM video and obtained 3.7% WER against the same reference. This establishes
  one audio/video path; it does not certify every container or codec.
- The second clean synthetic fixture produced 0% WER for both the original MP3
  and a locally generated WebM. Its downloaded MP3 transcript also matched the
  recognition result exactly. The reference contains 75 words.

These two fixtures cannot establish meeting quality. Evaluate representative,
authorized audio, including long files, overlapping speakers, pauses and
recognizer restarts. Confirm real meeting capture, clipboard and audible
passthrough independently in the required isolated environment.

For a real-engine regression on Linux, first provision an isolated model cache as
described in `probe/README.md`, then run with a private Xvfb display:

```
TABSCRIBE_MODEL_CACHE=/tmp/tabscribe-profile python3 probe/recorded_real_test.py
```
