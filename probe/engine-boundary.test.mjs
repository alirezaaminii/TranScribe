import test from 'node:test';
import assert from 'node:assert/strict';
import { Transcriber } from '../extension/transcriber.js';

test('a supplied recognition engine receives the track and local-only settings', async () => {
  const calls = [];
  class Recognition {
    start(track) { calls.push({ track, local: this.processLocally, lang: this.lang }); }
    stop() {}
    abort() {}
  }
  const engine = { create: () => new Recognition() };
  const transcriber = new Transcriber({ engine });
  const track = { readyState: 'live' };
  try {
    transcriber.start(track, { lang: 'en-US', processLocally: true });
    assert.deepEqual(calls, [{ track, local: true, lang: 'en-US' }]);
  } finally {
    await transcriber.stop({ flushMs: 0 });
  }
});

test('recognition capabilities do not imply precise timing or confidence', () => {
  const transcriber = new Transcriber();
  assert.equal(transcriber.capabilities.wordTimestamps, false);
  assert.equal(transcriber.capabilities.wordConfidence, false);
  assert.equal(transcriber.capabilities.languageDetection, false);
});

test('engine creation failure does not interrupt an active session', async () => {
  let fail = false;
  class Recognition {
    start() {}
    stop() {}
    abort() { this.aborted = true; }
  }
  const engine = { create: () => { if (fail) throw new Error('unavailable'); return new Recognition(); } };
  const transcriber = new Transcriber({ engine });
  try {
    transcriber.start({ readyState: 'live' });
    const active = transcriber.recognition;
    fail = true;
    assert.throws(() => transcriber.start({ readyState: 'live' }), /unavailable/);
    assert.equal(transcriber.recognition, active);
    assert.equal(active.aborted, undefined);
  } finally {
    await transcriber.stop({ flushMs: 0 });
  }
});
