# Milestone 1 regression baseline

This baseline describes the checks performed before changes to live transcription.
It is not evidence that the full milestone or a real Chrome session passed.

## Display-free tests

On macOS, `cd probe && node --test *.test.mjs` passed: 269 tests, no failures.
These tests cover recognition lifecycle, transcript recovery, microphone behavior,
preferences, handoff and error handling using controlled substitutes. They do not
prove that a real meeting is captured or that audio reaches the speakers.

## Browser and audio checks not yet run

The repository's full regression runner requires a dedicated Linux Xvfb display,
isolated Chrome profiles, and Linux tools including `xdotool`. A headless Chrome
158 instance with a fresh temporary profile was also run on macOS, using a
temporary copy of the test harness. The shell checks passed on both the committed
baseline and the working tree (18/18 each). On the working tree, persistence and
real downloaded-file checks passed (14/14), as did injected transfer failures
(7/7), injected capture failures (6/6), and the microphone grant flow without a
microphone grant (10/10). These use fixtures or simulated audio
and do not demonstrate real tab capture or speech recognition.

The macOS runs did not inspect or write the system clipboard. Real clipboard,
audible passthrough, microphone permission and live recognition remain unverified
in a private display. Docker was available, but building the Linux environment
was interrupted after repeated network timeouts while downloading packages.

Before changing the live recognition path, run `probe/run_regressions.py` on a
properly provisioned private display. In particular, retain the real clipboard and
download assertions in `probe/focus_test.py`, the microphone permission and view
handoff checks, and the real speech/audio cases in `probe/e2e_full.py`. Report
fixture-based UI tests separately from real recognition results, and inspect the
runner's logs and exit codes. A passing Node suite is not a substitute for these
checks.
