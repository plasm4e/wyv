import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RhythmKeeper } from '../public/js/timing.js';

test('jittery delivery is played back with the original spacing', () => {
  const r = new RhythmKeeper({ cushion: 30 });
  const latency = [50, 75, 52, 68, 50];
  const played = latency.map((ms, i) => {
    const now = 10_000 + i * 200 + ms; // clocks differ by 10 s
    return now + r.delay(i * 200, now);
  });
  assert.deepEqual(played.map((p) => p - played[0]), [0, 200, 400, 600, 800]);
});

test('late messages play at once and never out of order', () => {
  const r = new RhythmKeeper({ cushion: 30 });
  r.delay(0, 50);
  assert.equal(r.delay(100, 900), 0);
  const on = 900 + r.delay(110, 900);
  const off = 901 + r.delay(111, 901);
  assert.ok(off >= on);
});

test('recovers when the connection becomes permanently slower', () => {
  const r = new RhythmKeeper({ cushion: 30, window: 4 });
  r.delay(0, 50);
  let wait;
  for (let i = 1; i <= 4; i++) wait = r.delay(i * 1000, i * 1000 + 300);
  assert.equal(wait, 30);
});
