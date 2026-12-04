# Recorded-audio feasibility: initial macOS checks

These observations are preliminary and do not establish recognition quality.

- An isolated Chrome 158 headless profile on macOS reported that the local
  English speech model was downloadable. Installation timed out after ten
  minutes, so no real speech-recognition result was obtained.
- The audio fixture loaded after activating its Chrome target. Capturing its
  media stream produced an audio track; a Web Audio analyser observed a nonzero
  signal while the media element was muted.
- The browser fixture test uses a simulated speech recognizer with a real MP3.
  It exercises a separate file window, retention of the simulated live-tab
  session, partial results, cancellation, and the actual downloaded text. It
  does not measure recognition accuracy or live-tab audio capture.

Before treating recorded-file transcription as complete, run the file flow
with an installed on-device speech model on representative, authorized audio.
Measure recognition errors and latency, including long files, pauses and
recognizer restarts. Confirm real meeting capture, clipboard and audible
passthrough independently in the required isolated environment.
