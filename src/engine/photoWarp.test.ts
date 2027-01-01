import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BODY_SIZES,
  computeInteractiveModelFit,
  GARMENT_STYLES,
  getGarmentById,
} from '../data/catalog.ts';
import {
  applyImpulse,
  beginTouchInteraction,
  createInitialPhysicsState,
  releaseTouchInteraction,
  stepSupportPhysics,
  updateTouchInteraction,
} from './supportPhysics.ts';
import { evaluatePhotoVertexWarp } from './photoWarp.ts';

test('photo warp keeps model head/face completely locked and undistorted even at 2XL Plus + max bust', () => {
  const style = getGarmentById('sculpt');
  const fit2xl = computeInteractiveModelFit(style, 4, 1, 1);
  const physics = createInitialPhysicsState();
  applyImpulse(physics, 0.4, -0.5, 0.1);
  stepSupportPhysics(
    physics,
    {
      stiffness: style.stiffness,
      damping: style.damping,
      maxDisplacement: style.maxDisplacement,
      massScale: fit2xl.massScale,
    },
    'stride',
    0.016,
  );

  const faceWarp = evaluatePhotoVertexWarp(
    0.5,
    0.86,
    style.frontAnchors,
    fit2xl.morph,
    physics,
    1.5,
    'front',
  );

  assert.equal(faceWarp.dx, 0);
  assert.equal(faceWarp.dy, 0);
  assert.equal(faceWarp.leftWeight, 0);
  assert.equal(faceWarp.rightWeight, 0);
});

test('per-model calibrated 5 sizes visibly slim S inward and expand 2XL Plus outward on every model without folding', () => {
  assert.equal(BODY_SIZES.length, 5);
  const restPhysics = createInitialPhysicsState();

  for (const style of GARMENT_STYLES) {
    const slimFit = computeInteractiveModelFit(style, 0, 0, 0);
    const plusFit = computeInteractiveModelFit(style, 4, 0, 0);

    const waistU = style.frontAnchors.waistCenter[0] + 0.11;
    const waistV = style.frontAnchors.waistCenter[1];

    const slimWarp = evaluatePhotoVertexWarp(
      waistU,
      waistV,
      style.frontAnchors,
      slimFit.morph,
      restPhysics,
      1,
      'front',
    );
    const plusWarp = evaluatePhotoVertexWarp(
      waistU,
      waistV,
      style.frontAnchors,
      plusFit.morph,
      restPhysics,
      1,
      'front',
    );

    assert.ok(
      slimWarp.dx < -0.005,
      `${style.modelFirstName} S (Slim) should pull waistline inward, got ${slimWarp.dx}`,
    );
    assert.ok(
      plusWarp.dx > 0.008,
      `${style.modelFirstName} 2XL (Plus) should expand waistline outward, got ${plusWarp.dx}`,
    );

    // Verify strict Jacobian monotonicity across the grid (no UV folding at S or 2XL+max sliders)
    for (const testFit of [slimFit, computeInteractiveModelFit(style, 4, 1, 1)]) {
      for (let vy = 0.12; vy <= 0.72; vy += 0.1) {
        let prevX = -1;
        for (let ux = 0.05; ux <= 0.95; ux += 0.03) {
          const w = evaluatePhotoVertexWarp(
            ux,
            vy,
            style.frontAnchors,
            testFit.morph,
            restPhysics,
            1,
            'front',
          );
          const x = ux + w.dx;
          assert.ok(
            x > prevX,
            `UV fold detected on ${style.modelFirstName} at u=${ux.toFixed(2)}, v=${vy.toFixed(2)}`,
          );
          prevX = x;
        }
      }
    }
  }
});

test('direct touch interaction pulls, excites secondary ripple, and rebounds backside glute physics realistically', () => {
  const style = getGarmentById('satin');
  const physics = createInitialPhysicsState();
  const [lgU, lgV] = style.backAnchors.leftZone;

  beginTouchInteraction(physics, lgU, lgV);
  updateTouchInteraction(physics, -0.04, -0.03);
  for (let i = 0; i < 12; i++) {
    stepSupportPhysics(
      physics,
      {
        stiffness: style.stiffness,
        damping: style.damping,
        maxDisplacement: style.maxDisplacement,
        isBackView: true,
        massScale: 1.2,
      },
      'still',
      1 / 60,
    );
  }

  const heldWarp = evaluatePhotoVertexWarp(
    lgU,
    lgV,
    style.backAnchors,
    { bustBoost: 0, hipBoost: 0, torsoWidth: 0, waistShift: 0, thighBoost: 0 },
    physics,
    1.2,
    'back',
  );
  assert.ok(heldWarp.touchWeight > 0.9, 'touch point should carry peak local weight');
  const heldMag = Math.hypot(heldWarp.dx, heldWarp.dy);
  assert.ok(
    heldMag > 0.004 && heldMag < 0.028,
    `held touch should deform backside sensitively but subtly, got ${heldMag}`,
  );

  releaseTouchInteraction(physics, 0.18, -0.22, 'left');
  stepSupportPhysics(
    physics,
    {
      stiffness: style.stiffness,
      damping: style.damping,
      maxDisplacement: style.maxDisplacement,
      isBackView: true,
      massScale: 1.2,
    },
    'still',
    0.032,
  );
  assert.ok(Math.abs(physics.right.y) > 0.0002, 'left impulse should couple smoothly into right glute');
  assert.ok(
    Math.hypot(physics.leftRipple.x, physics.leftRipple.y) > 0.0001,
    'primary rebound should excite subtle secondary viscoelastic surface ripple',
  );
});
