// Gesture recognizer tests: mapping, temporal confirmation, neutral reset,
// hold-to-repeat suppression, priority (SLIDE > JUMP), noise robustness.

import test from 'node:test';
import assert from 'node:assert/strict';
import { GestureRecognizer, GESTURES } from '../js/gestures.js';

const H = (x, y) => ({ x, y });
const DT = 1000 / 30; // 30 fps feed

function makeRecognizer(over = {}) {
  return new GestureRecognizer({ confirmFrames: 3, neutralFrames: 2, cooldownMs: 0, ...over });
}

function feed(rec, hands, n, t0 = 0) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(rec.feed({ hands }, t0 + i * DT));
  return out;
}

test('no hands = neutral, never emits an event', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [], 10);
  assert.equal(rec.confirmed, GESTURES.NONE);
  assert.ok(res.every((r) => r.event === null));
});

test('single raised hand on left half -> exactly one LEFT event', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.25, 0.35)], 10);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['LEFT']);
});

test('single raised hand on right half -> exactly one RIGHT event', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.8, 0.3)], 10);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['RIGHT']);
});

test('holding the same pose does not repeat (no continuous commands)', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.25, 0.35)], 120); // 4 seconds of holding
  assert.equal(res.filter((r) => r.event).length, 1);
});

test('neutral reset required before the same gesture can fire again', () => {
  const rec = makeRecognizer();
  feed(rec, [H(0.25, 0.35)], 6);
  // raise again WITHOUT dropping hands -> no second event
  let res = feed(rec, [H(0.25, 0.35)], 6, 10 * DT);
  assert.ok(res.every((r) => r.event === null));
  // drop hands (neutral) ...
  feed(rec, [], 4, 20 * DT);
  // ... and now LEFT fires again
  res = feed(rec, [H(0.25, 0.35)], 6, 30 * DT);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['LEFT']);
});

test('a DIFFERENT gesture also requires a neutral reset between events', () => {
  const rec = makeRecognizer();
  feed(rec, [H(0.25, 0.35)], 6); // LEFT
  // switch directly to right hand without dropping -> must NOT fire RIGHT
  const res = feed(rec, [H(0.75, 0.35)], 12, 10 * DT);
  assert.ok(res.every((r) => r.event === null));
  feed(rec, [], 4, 30 * DT);
  const res2 = feed(rec, [H(0.75, 0.35)], 6, 40 * DT);
  assert.equal(res2.filter((r) => r.event).length, 1);
});

test('both hands raised apart -> JUMP, once', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.2, 0.3), H(0.8, 0.3)], 12);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['JUMP']);
});

test('both hands close together -> SLIDE (priority over JUMP)', () => {
  const rec = makeRecognizer();
  // hands together AND high: SLIDE must win
  const res = feed(rec, [H(0.42, 0.25), H(0.5, 0.3)], 12);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['SLIDE']);
});

test('one raised + one low hand -> side gesture of the raised hand', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.8, 0.3), H(0.3, 0.8)], 8);
  const events = res.filter((r) => r.event).map((r) => r.event);
  assert.deepEqual(events, ['RIGHT']);
});

test('two hands low and apart -> ambiguous, treated as NONE', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.2, 0.85), H(0.8, 0.85)], 12);
  assert.equal(rec.confirmed, GESTURES.NONE);
  assert.ok(res.every((r) => r.event === null));
});

test('single-frame detection spikes never trigger (temporal confirmation)', () => {
  const rec = makeRecognizer();
  let t = 0;
  for (let i = 0; i < 40; i++) {
    const hands = i % 2 === 0 ? [] : [H(0.25, 0.3)];
    const r = rec.feed({ hands }, (t += DT));
    assert.equal(r.event, null);
  }
  assert.equal(rec.confirmed, GESTURES.NONE);
});

test('cooldown debounce suppresses an immediate second event', () => {
  const rec = makeRecognizer({ cooldownMs: 1000, confirmFrames: 1, neutralFrames: 1 });
  feed(rec, [H(0.25, 0.3)], 1, 0);        // fires LEFT
  feed(rec, [], 2, DT);                    // instant neutral re-arm
  const res = feed(rec, [H(0.75, 0.3)], 3, 3 * DT); // within cooldown
  assert.ok(res.every((r) => r.event === null));
  const res2 = feed(rec, [H(0.75, 0.3)], 2, 2000);  // after cooldown + neutral
  assert.equal(res2.filter((r) => r.event).length, 1);
});

test('raised threshold: low hands are not raised', () => {
  const rec = makeRecognizer();
  const res = feed(rec, [H(0.25, 0.8)], 10);
  assert.equal(rec.confirmed, GESTURES.NONE);
  assert.ok(res.every((r) => r.event === null));
});
