import assert from 'node:assert/strict';
import test from 'node:test';
import { UNDERWEAR_OUTFITS } from '../data/catalog';
import {
  REGION_CODE,
  applyBodyMorph3D,
  buildVolumetricFemaleBody,
  computeTorsoSignedVolume,
  recomputeMeshNormals,
} from './anatomicalMesh';
import {
  CoupledGarmentClothSolver,
  buildOutfit3D,
  measureMinimumGarmentClearance,
} from './garmentMesh3D';
import { computeAutoSoftBodyWeights, validateAnatomicalAssetMetadata } from './gltfModelLoader';
import { XpbdSoftBodySolver } from './xpbdSoftBody';

test('Volumetric 3D female torso is grounded at y=0, terminates cleanly at neck socket (~1.535m), and has positive volume', () => {
  const body = buildVolumetricFemaleBody('high');
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < body.positions.length; i += 3) {
    if (body.positions[i] < minY) minY = body.positions[i];
    if (body.positions[i] > maxY) maxY = body.positions[i];
  }

  assert.ok(Math.abs(minY) < 0.005, `Expected feet grounded near y=0, got ${minY}`);
  assert.ok(
    maxY > 1.46 && maxY < 1.54,
    `Expected torso-to-neck socket height ~1.488m (dedicated head mounts to ~1.65m), got ${maxY}`,
  );
  assert.ok(
    Math.abs(body.torsoYMax - maxY) < 0.01,
    `Expected body.torsoYMax (${body.torsoYMax}) to match torso top (${maxY})`,
  );

  const vol = computeTorsoSignedVolume(body.positions, body.indices, body.torsoVertexCount);
  assert.ok(vol > 0.03, `Expected realistic torso volume > 0.03 m^3, got ${vol}`);

  // All 5 soft-tissue regions must be populated
  const counts = new Map<number, number>();
  for (let i = 0; i < body.regionIds.length; i++) {
    counts.set(body.regionIds[i], (counts.get(body.regionIds[i]) ?? 0) + 1);
  }
  assert.ok((counts.get(REGION_CODE.leftBust) ?? 0) > 40, 'Left bust soft-tissue vertices present');
  assert.ok((counts.get(REGION_CODE.rightBust) ?? 0) > 40, 'Right bust soft-tissue vertices present');
  assert.ok((counts.get(REGION_CODE.leftGlute) ?? 0) > 40, 'Left glute soft-tissue vertices present');
  assert.ok((counts.get(REGION_CODE.rightGlute) ?? 0) > 40, 'Right glute soft-tissue vertices present');
});

test('3D Body morphs expand strictly monotonically S -> M -> L -> XL -> 2XL with zero neck/head distortion', () => {
  const body = buildVolumetricFemaleBody('mobile');
  const sizeDeltas = [-1.0, -0.5, 0.0, 0.5, 1.0];
  const volumes: number[] = [];
  const outPos = new Float32Array(body.restPositions.length);

  for (const s of sizeDeltas) {
    applyBodyMorph3D(
      body,
      { sizeDelta: s, bustDelta: s * 0.7, hipDelta: s * 0.72, waistDelta: s * 0.55, thighDelta: s * 0.65 },
      outPos,
    );
    volumes.push(computeTorsoSignedVolume(outPos, body.indices, body.torsoVertexCount));
  }

  for (let i = 1; i < volumes.length; i++) {
    assert.ok(
      volumes[i] > volumes[i - 1],
      `Expected monotonic torso volume across S..2XL: [${volumes.map((v) => v.toFixed(5)).join(', ')}]`,
    );
  }

  // Cervical neck & head mount (y >= 1.41) must remain strictly undistorted even at maximum 2XL morph
  let maxHeadDelta = 0;
  for (let i = 0; i < body.restPositions.length; i += 3) {
    if (body.restPositions[i + 1] >= 1.41) {
      const d = Math.hypot(
        outPos[i] - body.restPositions[i],
        outPos[i + 1] - body.restPositions[i + 1],
        outPos[i + 2] - body.restPositions[i + 2],
      );
      if (d > maxHeadDelta) maxHeadDelta = d;
    }
  }
  assert.equal(maxHeadDelta, 0, `Expected 0 neck/head distortion at 2XL, got ${maxHeadDelta}`);
});

test('GLB asset metadata validator & auto soft-body weight classifier work cleanly', () => {
  const report = validateAnatomicalAssetMetadata({
    sourceName: 'studio_maya_rigged.glb',
    meshCount: 2,
    triangleCount: 24500,
    hasSkeleton: true,
    animationClipNames: ['Idle_Breath', 'Runway_Walk'],
    morphTargetNames: ['Size_Slim', 'Size_Plus', 'Bust_Fullness', 'Hip_Fullness'],
    hasVertexColorWeights: true,
    rawHeight: 1.72,
  });

  assert.equal(report.matchedMorphTargets.length, 4);
  assert.equal(report.warnings.length, 0);

  const body = buildVolumetricFemaleBody('mobile');
  const auto = computeAutoSoftBodyWeights(body.positions, 1.71);
  let bustTagged = 0;
  let gluteTagged = 0;
  for (let i = 0; i < auto.regionIds.length; i++) {
    if (auto.regionIds[i] === REGION_CODE.leftBust || auto.regionIds[i] === REGION_CODE.rightBust) {
      bustTagged++;
    }
    if (auto.regionIds[i] === REGION_CODE.leftGlute || auto.regionIds[i] === REGION_CODE.rightGlute) {
      gluteTagged++;
    }
  }
  assert.ok(bustTagged > 20 && gluteTagged > 20, 'Auto soft-body classifier detects front bust & back glutes');
});

test('XPBD soft-body solver enforces realistic gravity, touch indentation, damping, and sleep', () => {
  const body = buildVolumetricFemaleBody('mobile');
  const solver = new XpbdSoftBodySolver({
    positions: body.positions,
    indices: body.indices,
    regionIds: body.regionIds,
    mobilityWeights: body.mobilityWeights,
    colliders: body.colliders,
  });

  // 1. Settle gently under gravity
  for (let f = 0; f < 45; f++) {
    solver.step({ dt: 1 / 60, substeps: 2 }, body.positions, body.normals);
  }
  const gravityDisp = solver.getPeakDisplacement();
  assert.ok(
    gravityDisp > 0.0002 && gravityDisp < 0.024,
    `Expected subtle anatomically plausible gravity settle, got ${gravityDisp}m`,
  );

  // 2. Apply physical 3D touch pressure directly on left bust
  solver.beginTouch3D([-0.088, 1.21, 0.17], [0, 0, 1], REGION_CODE.leftBust, 0.09);
  for (let f = 0; f < 18; f++) {
    solver.updateTouch3D([-0.088, 1.21, 0.17], [0, 0, 1], [0.0004, -0.0006, 0], 0.92);
    solver.step({ dt: 1 / 60, substeps: 2 }, body.positions, body.normals);
  }
  const touchDisp = solver.getPeakDisplacement();
  assert.ok(
    touchDisp > gravityDisp + 0.002 && touchDisp <= 0.032,
    `Expected controlled 3D touch indentation (${touchDisp}m > gravity ${gravityDisp}m)`,
  );

  // 3. Release touch and verify damped natural settling & automatic sleep
  solver.releaseTouch3D([0.05, -0.08, 0]);
  for (let f = 0; f < 220; f++) {
    solver.step({ dt: 1 / 60, substeps: 2 }, body.positions, body.normals);
  }
  assert.equal(solver.isSleeping(), true, 'Solver must settle cleanly to sleep without runaway ringing');
});

test('High-support Sport bra restricts soft-tissue motion more than light-support Bandeau', () => {
  const runImpulse = (stiffness: number, stiffnessMult: number, damping: number) => {
    const body = buildVolumetricFemaleBody('mobile');
    const solver = new XpbdSoftBodySolver({
      positions: body.positions,
      indices: body.indices,
      regionIds: body.regionIds,
      mobilityWeights: body.mobilityWeights,
      colliders: body.colliders,
    });
    solver.setSupportConfig({
      stiffness,
      stiffnessMult,
      damping,
      dampingMult: 1.0,
      maxDisplacement: 0.026,
      massScale: 1.05,
      motionScale: 1.05,
      baseSupportScore: 85,
    });
    solver.applyRegionImpulse('front', 0.04, -0.24, -0.1);
    let maxDisp = 0;
    for (let f = 0; f < 25; f++) {
      solver.step({ dt: 1 / 60, substeps: 2 }, body.positions, body.normals);
      if (solver.getPeakDisplacement() > maxDisp) maxDisp = solver.getPeakDisplacement();
    }
    return maxDisp;
  };

  const sportPeak = runImpulse(235, 1.24, 16.5);
  const bandeauPeak = runImpulse(136, 0.88, 10.4);
  assert.ok(
    sportPeak < bandeauPeak * 0.85,
    `Expected Sport (${sportPeak.toFixed(4)}m) to move noticeably less than Bandeau (${bandeauPeak.toFixed(4)}m)`,
  );
});

test('All 9 volumetric 3D outfits maintain strictly positive clearance (zero skin poke-through)', () => {
  const body = buildVolumetricFemaleBody('mobile');

  for (const outfitSpec of UNDERWEAR_OUTFITS) {
    const built = buildOutfit3D(body, outfitSpec.id, 'sculpt', outfitSpec.cutId, 'mobile');
    assert.ok(built.parts.length >= 2, `Outfit ${outfitSpec.id} has 3D shell + brand band parts`);

    const cloth = new CoupledGarmentClothSolver(built);
    cloth.snapToBody(body.positions, body.normals);

    const clearanceRest = measureMinimumGarmentClearance(built, body.positions, body.normals);
    assert.ok(
      clearanceRest > 0.001,
      `Outfit ${outfitSpec.id} must clear skin cleanly at rest (got ${clearanceRest}m)`,
    );

    // Morph body to 2XL + run cloth step -> verify still zero interpenetration!
    const pos2XL = new Float32Array(body.positions.length);
    const norm2XL = new Float32Array(body.normals.length);
    applyBodyMorph3D(
      body,
      { sizeDelta: 1, bustDelta: 0.9, hipDelta: 0.9, waistDelta: 0.6, thighDelta: 0.6 },
      pos2XL,
    );
    recomputeMeshNormals(pos2XL, body.indices, norm2XL);
    cloth.step(pos2XL, norm2XL, 1 / 60, outfitSpec.defaultFabric);

    const clearance2XL = measureMinimumGarmentClearance(built, pos2XL, norm2XL);
    assert.ok(
      clearance2XL > 0.001,
      `Outfit ${outfitSpec.id} must maintain zero poke-through at 2XL (got ${clearance2XL}m)`,
    );
  }
});

test('Rotational yaw acceleration produces bounded lateral 3D soft-tissue inertia', () => {
  const body = buildVolumetricFemaleBody('mobile');
  const solver = new XpbdSoftBodySolver({
    positions: body.positions,
    indices: body.indices,
    regionIds: body.regionIds,
    mobilityWeights: body.mobilityWeights,
    colliders: body.colliders,
  });

  for (let f = 0; f < 30; f++) {
    solver.step({ dt: 1 / 60, substeps: 2, gravityY: 0 }, body.positions, body.normals);
  }
  const restDisp = solver.getPeakDisplacement();

  for (let f = 0; f < 16; f++) {
    solver.step(
      { dt: 1 / 60, substeps: 2, gravityY: 0, yawAccel: 12.0 },
      body.positions,
      body.normals,
    );
  }
  const yawDisp = solver.getPeakDisplacement();
  assert.ok(
    yawDisp > restDisp + 0.0005 && yawDisp < 0.025,
    `Expected realistic bounded yaw inertia (${yawDisp.toFixed(5)}m > rest ${restDisp.toFixed(5)}m)`,
  );
});

test('Coupled cloth prevents skin poke-through even during deep physical 3D touch indentation', () => {
  const body = buildVolumetricFemaleBody('mobile');
  const solver = new XpbdSoftBodySolver({
    positions: body.positions,
    indices: body.indices,
    regionIds: body.regionIds,
    mobilityWeights: body.mobilityWeights,
    colliders: body.colliders,
  });
  const outfit = buildOutfit3D(body, 'plunge-lace', 'sculpt', 'cheeky', 'mobile');
  const cloth = new CoupledGarmentClothSolver(outfit);
  cloth.snapToBody(body.positions, body.normals);

  // Press firmly into left bust while stepping both soft-body XPBD and garment cloth solver
  solver.beginTouch3D([-0.088, 1.21, 0.172], [0, 0, 1], REGION_CODE.leftBust, 0.09);
  for (let f = 0; f < 20; f++) {
    solver.updateTouch3D([-0.088, 1.21, 0.172], [0, 0, 1], [0.0005, -0.0005, 0], 0.95);
    solver.step({ dt: 1 / 60, substeps: 2 }, body.positions, body.normals);
    cloth.step(body.positions, body.normals, 1 / 60, 'lace');
  }

  const minClearanceUnderTouch = measureMinimumGarmentClearance(
    outfit,
    body.positions,
    body.normals,
  );
  assert.ok(
    minClearanceUnderTouch > 0.001,
    `Expected strictly positive garment clearance under deep 3D touch (got ${minClearanceUnderTouch}m)`,
  );
});

test('Mobile detail tier cuts vertex count significantly and steps XPBD + cloth well under 10ms', () => {
  const high = buildVolumetricFemaleBody('high');
  const mobile = buildVolumetricFemaleBody('mobile');
  const highVerts = high.positions.length / 3;
  const mobileVerts = mobile.positions.length / 3;
  assert.ok(
    mobileVerts < highVerts * 0.62,
    `Expected mobile vertex count (${mobileVerts}) < 62% of desktop (${highVerts})`,
  );

  const solver = new XpbdSoftBodySolver({
    positions: mobile.positions,
    indices: mobile.indices,
    regionIds: mobile.regionIds,
    mobilityWeights: mobile.mobilityWeights,
    colliders: mobile.colliders,
  });
  const outfit = buildOutfit3D(mobile, 'plunge-lace', 'sculpt', 'cheeky', 'mobile');
  const cloth = new CoupledGarmentClothSolver(outfit);
  cloth.snapToBody(mobile.positions, mobile.normals);

  // Benchmark 30 active physics + cloth steps (1 substep mobile tier)
  solver.applyRegionImpulse('all', 0.12, -0.18, 0.08);
  const t0 = performance.now();
  for (let i = 0; i < 30; i++) {
    solver.step({ dt: 1 / 30, substeps: 1, bodyAccel: [0.5, -1.2, 0] }, mobile.positions, mobile.normals);
    cloth.step(mobile.positions, mobile.normals, 1 / 30, 'satin');
  }
  const avgMs = (performance.now() - t0) / 30;
  assert.ok(avgMs < 10.0, `Expected mobile XPBD+cloth step < 10ms/frame, measured ${avgMs.toFixed(2)}ms`);
});

