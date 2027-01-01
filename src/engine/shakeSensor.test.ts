import test from 'node:test';
import assert from 'node:assert/strict';
import { createShakeDetectorState, processAccelSample } from './shakeSensor';

test('shake detector ignores static gravity baseline', () => {
  const state = createShakeDetectorState();
  const s1 = processAccelSample(state, { x: 0, y: 9.81, z: 0, timestamp: 100 });
  const s2 = processAccelSample(state, { x: 0.05, y: 9.82, z: -0.02, timestamp: 200 });
  assert.equal(s1.triggered, false);
  assert.equal(s2.triggered, false);
});

test('shake detector triggers on sudden phone shake and respects cooldown', () => {
  const state = createShakeDetectorState();
  processAccelSample(state, { x: 0, y: 9.81, z: 0, timestamp: 100 });

  const spike = processAccelSample(state, { x: 14.5, y: 16.2, z: 3.1, timestamp: 250 });
  assert.equal(spike.triggered, true);
  assert.ok(spike.magnitude > 5);

  // Immediately following sample inside cooldown window should not double-fire
  const insideCooldown = processAccelSample(state, { x: -12, y: 4, z: 2, timestamp: 290 });
  assert.equal(insideCooldown.triggered, false);

  // After cooldown passes, another shake fires cleanly
  const nextShake = processAccelSample(state, { x: -14, y: 2, z: 1.5, timestamp: 420 });
  assert.equal(nextShake.triggered, true);
});
