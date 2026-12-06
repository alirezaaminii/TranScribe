import test from 'node:test';
import assert from 'node:assert/strict';
import { TranscriptStore } from '../extension/transcriber.js';

test('segments preserve raw text, source and honest timing through recovery', () => {
  const store = new TranscriptStore({ source: 'tab' });
  store.newEpoch();
  store.update(0, 'Meeting words', true, 1200);
  const [segment] = store.serialize().segments;
  assert.equal(segment.rawText, 'Meeting words');
  assert.equal(segment.source, 'tab');
  assert.equal(segment.timingPrecision, 'approximate');
  assert.equal(segment.endMs, null);
  assert.equal(segment.confidence, null);
  const restored = new TranscriptStore();
  restored.restore(store.serialize());
  assert.deepEqual(restored.serialize().segments[0], segment);
  assert.equal(restored.toText(), 'Meeting words');
});

test('legacy snapshots restore without inventing timing or confidence', () => {
  const store = new TranscriptStore();
  store.restore({ epoch: 0, segments: [{ key: '0:0', text: 'Old text', isFinal: true, startedAt: 100 }] });
  const [segment] = store.serialize().segments;
  assert.equal(segment.rawText, 'Old text');
  assert.equal(segment.source, null);
  assert.equal(segment.timingPrecision, 'approximate');
  assert.equal(segment.endMs, null);
  assert.equal(segment.confidence, null);
});

test('recorded-file source survives snapshot recovery', () => {
  const store = new TranscriptStore({ source: 'file' });
  store.newEpoch();
  store.update(0, 'File speech', true, 250);
  const restored = new TranscriptStore();
  restored.restore(store.serialize());
  assert.equal(restored.serialize().segments[0].source, 'file');
});
