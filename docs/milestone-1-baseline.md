# Milestone 1 regression baseline

This baseline describes the checks performed before changes to live transcription.
It is not evidence that the full milestone or a real Chrome session passed.

## Display-free tests

On macOS, `cd probe && node --test *.test.mjs` passed: 269 tests, no failures.
These tests cover recognition lifecycle, transcript recovery, microphone behavior,
preferences, handoff and error handling using controlled substitutes. They do not
prove that a real meeting is captured or that audio reaches the speakers.

## Browser and audio checks not yet run

The repository's regression runner requires a dedicated Linux Xvfb display,
isolated Chrome profiles, and Linux tools including `xdotool`. The current macOS
environment has no Xvfb or xdotool, and the Docker daemon was not running. The
existing Chrome on this machine was not used for testing.

Before changing the live recognition path, run `probe/run_regressions.py` on a
properly provisioned private display. In particular, retain the real clipboard and
download assertions in `probe/focus_test.py`, the microphone permission and view
handoff checks, and the real speech/audio cases in `probe/e2e_full.py`. Report
fixture-based UI tests separately from real recognition results, and inspect the
runner's logs and exit codes. A passing Node suite is not a substitute for these
checks.
