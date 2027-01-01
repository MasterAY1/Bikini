import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyImpulse,
  applyRealisticShake,
  beginTouchInteraction,
  computeLiveStabilityPercent,
  createInitialPhysicsState,
  releaseTouchInteraction,
  stepSupportPhysics,
  updateTouchInteraction,
} from './supportPhysics';
import {
  BODY_SIZES,
  computeInteractiveModelFit,
  FABRIC_COLORS,
  FABRIC_MATERIALS,
  formatDisplayPrice,
  GARMENT_STYLES,
  getBodySizeById,
  getGarmentById,
} from '../data/catalog';

test('spring physics settles cleanly back to rest with moderate damping and no excessive oscillation', () => {
  const state = createInitialPhysicsState();
  applyImpulse(state, 0.25, -0.3, 0.08);
  assert.equal(state.testCount, 1);

  let signFlips = 0;
  let prevY = 0;
  for (let i = 0; i < 240; i++) {
    stepSupportPhysics(state, { stiffness: 150, damping: 11.8, maxDisplacement: 0.028 }, 'still', 1 / 60);
    if (i > 2 && Math.abs(state.left.y) > 0.0012 && Math.sign(state.left.y) !== Math.sign(prevY) && prevY !== 0) {
      signFlips += 1;
    }
    if (Math.abs(state.left.y) > 0.0012) {
      prevY = state.left.y;
    }
  }

  assert.ok(signFlips <= 3, `moderate damping should prevent cartoon-like excessive oscillation, got ${signFlips} flips`);
  assert.ok(Math.abs(state.left.y) < 0.001, `expected left.y near 0, got ${state.left.y}`);
  assert.ok(Math.abs(state.right.y) < 0.001, `expected right.y near 0, got ${state.right.y}`);
  assert.ok(Math.abs(state.leftRipple.y) < 0.001, `expected leftRipple.y near 0, got ${state.leftRipple.y}`);
  assert.ok(Number.isFinite(state.left.x) && Number.isFinite(state.right.z));
});

test('high-impact sport bra reduces peak displacement and holds gravity tighter than light lounge bandeau', () => {
  const sport = getGarmentById('sport');
  const lounge = getGarmentById('seamless');

  const sportState = createInitialPhysicsState();
  const loungeState = createInitialPhysicsState();

  applyImpulse(sportState, 0.08, -0.35, 0.04);
  applyImpulse(loungeState, 0.08, -0.35, 0.04);

  let sportPeak = 0;
  let loungePeak = 0;

  for (let i = 0; i < 90; i++) {
    sportPeak = Math.max(
      sportPeak,
      stepSupportPhysics(
        sportState,
        { stiffness: sport.stiffness, damping: sport.damping, maxDisplacement: sport.maxDisplacement },
        'still',
        1 / 60,
      ),
    );
    loungePeak = Math.max(
      loungePeak,
      stepSupportPhysics(
        loungeState,
        { stiffness: lounge.stiffness, damping: lounge.damping, maxDisplacement: lounge.maxDisplacement },
        'still',
        1 / 60,
      ),
    );
  }

  assert.ok(
    sportPeak < loungePeak * 0.78,
    `expected sport peak (${sportPeak}) to be significantly lower than lounge peak (${loungePeak})`,
  );
  assert.ok(loungePeak <= 0.032, `expected subtle natural peak displacement (<= 0.032), got ${loungePeak}`);
  assert.ok(
    Math.abs(sportState.gravitySagY) < Math.abs(loungeState.gravitySagY),
    'higher support garment should hold natural gravitational weight tighter than light loungewear',
  );
});

test('realistic shake excites grounded body tremor + inertial tissue lag + fabric tension and settles cleanly', () => {
  const sculpt = getGarmentById('sculpt');
  const state = createInitialPhysicsState();

  applyRealisticShake(state, 0.9, -0.55, 0.95);
  let maxBodyShift = 0;
  let maxTissueDisp = 0;
  let maxFabricTension = 0;

  for (let i = 0; i < 180; i++) {
    const disp = stepSupportPhysics(
      state,
      { stiffness: sculpt.stiffness, damping: sculpt.damping, maxDisplacement: sculpt.maxDisplacement },
      'still',
      1 / 60,
    );
    maxBodyShift = Math.max(maxBodyShift, Math.hypot(state.bodyShake.x, state.bodyShake.y));
    maxTissueDisp = Math.max(maxTissueDisp, disp);
    maxFabricTension = Math.max(maxFabricTension, state.fabric.tensionL, state.fabric.tensionR);
  }

  assert.ok(maxBodyShift > 0.002 && maxBodyShift <= 0.024, `expected subtle grounded body tremor, got ${maxBodyShift}`);
  assert.ok(maxTissueDisp > 0.004 && maxTissueDisp <= 0.03, `expected subtle natural tissue jiggle, got ${maxTissueDisp}`);
  assert.ok(maxFabricTension > 0.15 && maxFabricTension <= 1.0, `expected clothing tension response, got ${maxFabricTension}`);
  assert.ok(Math.hypot(state.bodyShake.x, state.bodyShake.y) < 0.001, 'body shake should settle back to rest');
  assert.ok(Math.hypot(state.left.x, state.left.y) < 0.001, 'tissue jiggle should settle cleanly back to rest');
});

test('physical contact compresses tissue smoothly and returns gradually without bouncing after release', () => {
  const satin = getGarmentById('satin');
  const state = createInitialPhysicsState();

  beginTouchInteraction(state, 0.44, 0.30);
  updateTouchInteraction(state, -0.015, -0.012);
  for (let i = 0; i < 25; i++) {
    stepSupportPhysics(
      state,
      { stiffness: satin.stiffness, damping: satin.damping, maxDisplacement: satin.maxDisplacement, isBackView: true },
      'still',
      1 / 60,
    );
  }
  assert.ok(state.touch.compression > 0.55, `expected smooth contact compression under press, got ${state.touch.compression}`);

  releaseTouchInteraction(state, 0.05, -0.05, 'left');
  for (let i = 0; i < 90; i++) {
    stepSupportPhysics(
      state,
      { stiffness: satin.stiffness, damping: satin.damping, maxDisplacement: satin.maxDisplacement, isBackView: true },
      'still',
      1 / 60,
    );
  }
  assert.ok(state.touch.compression < 0.02, `expected gradual viscoelastic recovery to rest, got ${state.touch.compression}`);
});

test('active stride motion mode produces bounded continuous displacement', () => {
  const state = createInitialPhysicsState();
  const maxDisp = 0.03;
  let peak = 0;

  for (let i = 0; i < 120; i++) {
    peak = Math.max(
      peak,
      stepSupportPhysics(state, { stiffness: 145, damping: 11.2, maxDisplacement: maxDisp }, 'stride', 1 / 60),
    );
  }

  assert.ok(peak > 0.004, 'stride mode should produce subtle visible garment motion');
  assert.ok(peak <= maxDisp * 1.15, 'displacement should remain cleanly bounded');
});

test('catalog includes intimates, beachwear, fabric textures, color swatches, and 5 calibrated interactive sizes', () => {
  assert.equal(GARMENT_STYLES.length, 6);
  assert.equal(FABRIC_MATERIALS.length, 4);
  assert.ok(FABRIC_COLORS.length >= 8);
  assert.equal(BODY_SIZES.length, 5);
  assert.equal(getGarmentById('bikini_beach').category, 'beachwear');
  assert.equal(getGarmentById('onepiece_beach').category, 'beachwear');

  const sculpt = getGarmentById('sculpt');
  assert.equal(formatDisplayPrice(sculpt, ''), `$${sculpt.price}`);
  assert.equal(formatDisplayPrice(sculpt, '74'), '$74');
  assert.equal(formatDisplayPrice(sculpt, '$95'), '$95');
  assert.equal(getBodySizeById('S').subtitle, 'Slim');
  assert.equal(getBodySizeById('2XL').subtitle, 'Plus');
  const midFit = computeInteractiveModelFit(sculpt, 2, 0.5, -0.5);
  assert.equal(midFit.nearestSize.id, 'L');
  assert.ok(midFit.bustInches > 40);
  assert.ok(midFit.hipInches < 44);
  assert.equal(computeLiveStabilityPercent(95, 0), 95);
  assert.ok(computeLiveStabilityPercent(95, 0.02) < 95);
});
