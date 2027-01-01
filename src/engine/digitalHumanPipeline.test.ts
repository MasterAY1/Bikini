import test from 'node:test';
import assert from 'node:assert/strict';
import { UNDERWEAR_OUTFITS, type StudioLookId } from '../data/catalog';
import {
  DIGITAL_HUMAN_MANIFEST,
  resolvePersonaGlbUrl,
} from '../data/digitalHumanManifest';
import { classifyDigitalHumanPart } from './digitalHumanMaterials';
import { buildOutfit3D, measureMinimumGarmentClearance } from './garmentMesh3D';
import {
  buildConformedBodySurfaceData,
  syncConformedSurfaceFromLiveGltf,
} from './gltfGarmentConformer';
import { generateStudioHdriFloatData } from './studioHdri';

/**
 * Generates an independent standing female torso + bust + glutes + hanging arms triangle mesh
 * (1.70m tall, grounded at y=0, +Z front) to validate the GLB garment conformer without relying
 * on anatomicalMesh.ts's internal topology.
 */
function buildSyntheticExternalHumanMesh(): { positions: Float32Array; indices: Uint32Array } {
  const rings = 48;
  const cols = 48;
  const stride = cols + 1;
  const verts: number[] = [];
  const tris: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const y = 0.62 + v * 0.92; // Covers thighs -> neck (0.62..1.54)
    // Natural hourglass female cross-section (wider hips ~0.85, slim waist ~1.04, full bust ~1.21)
    const hipCurve = Math.exp(-Math.pow((y - 0.85) / 0.12, 2));
    const waistDip = Math.exp(-Math.pow((y - 1.04) / 0.08, 2));
    const bustBand = Math.exp(-Math.pow((y - 1.21) / 0.06, 2));

    const rx = 0.145 + hipCurve * 0.045 - waistDip * 0.032;
    const rz = 0.105 + hipCurve * 0.035 - waistDip * 0.018;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const theta = (u - 0.5) * Math.PI * 2;
      let x = Math.sin(theta) * rx;
      let z = Math.cos(theta) * rz;

      // Sculpted anterior bust mounds (+Z) & posterior glutes (-Z)
      const bustL = Math.exp(-Math.pow((theta + 0.46) / 0.34, 2)) * bustBand;
      const bustR = Math.exp(-Math.pow((theta - 0.46) / 0.34, 2)) * bustBand;
      z += (bustL + bustR) * 0.052;

      const backDist = Math.abs(Math.abs(theta) - Math.PI);
      const glute = Math.exp(-Math.pow(backDist / 0.55, 2)) * hipCurve;
      z -= glute * 0.048;

      verts.push(x, y, z);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      tris.push(a, e, b, b, e, d);
    }
  }

  // Add two hanging arm cylinders outside |x| = 0.27 at y in [0.95..1.28] to test arm rejection!
  for (const side of [-1, 1] as const) {
    const baseVert = verts.length / 3;
    const armCols = 10;
    const armRings = 8;
    for (let r = 0; r <= armRings; r++) {
      const y = 0.95 + (r / armRings) * 0.32;
      for (let c = 0; c <= armCols; c++) {
        const ang = (c / armCols) * Math.PI * 2;
        verts.push(side * 0.285 + Math.cos(ang) * 0.036, y, Math.sin(ang) * 0.036);
      }
    }
    const aStride = armCols + 1;
    for (let r = 0; r < armRings; r++) {
      for (let c = 0; c < armCols; c++) {
        const a = baseVert + r * aStride + c;
        const b = baseVert + (r + 1) * aStride + c;
        const d = baseVert + (r + 1) * aStride + (c + 1);
        const e = baseVert + r * aStride + (c + 1);
        tris.push(a, e, b, b, e, d);
      }
    }
  }

  return {
    positions: new Float32Array(verts),
    indices: new Uint32Array(tris),
  };
}

test('Studio HDRI float generator produces true HDR softbox peaks across all 4 looks', () => {
  const looks: StudioLookId[] = ['noir', 'velvet', 'golden', 'runway'];
  const avgRedBlueRatio: Record<string, number> = {};

  for (const look of looks) {
    const buf = generateStudioHdriFloatData(look, 64, 32);
    assert.equal(buf.length, 64 * 32 * 4);

    let maxLum = 0;
    let sumR = 0;
    let sumB = 0;
    for (let i = 0; i < buf.length; i += 4) {
      const r = buf[i];
      const g = buf[i + 1];
      const b = buf[i + 2];
      const a = buf[i + 3];
      assert.ok(Number.isFinite(r) && r >= 0, `${look}: invalid red value`);
      assert.ok(Number.isFinite(g) && g >= 0, `${look}: invalid green value`);
      assert.ok(Number.isFinite(b) && b >= 0, `${look}: invalid blue value`);
      assert.equal(a, 1.0);
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      if (lum > maxLum) maxLum = lum;
      sumR += r;
      sumB += b;
    }

    assert.ok(
      maxLum > 2.5,
      `${look} HDRI must have genuine HDR softbox peaks (> 2.5), got ${maxLum.toFixed(2)}`,
    );
    avgRedBlueRatio[look] = sumR / Math.max(1e-6, sumB);
  }

  assert.ok(
    avgRedBlueRatio.golden > avgRedBlueRatio.runway * 1.35,
    'Golden Hour HDRI should be noticeably warmer than Runway Flash HDRI',
  );
});

test('Digital human sub-mesh material classifier identifies MPFB2, MakeHuman & studio parts', () => {
  assert.equal(classifyDigitalHumanPart('MPFB_Human_Body', 'Skin_Body_4K'), 'skin');
  assert.equal(classifyDigitalHumanPart('Eye_Cornea_L', 'Cornea_Wet'), 'cornea');
  assert.equal(classifyDigitalHumanPart('HighPoly_Eyes', 'Iris_Brown'), 'eye');
  assert.equal(classifyDigitalHumanPart('Eyelashes_Upper', 'Lash_Alpha', true), 'eyelash');
  assert.equal(classifyDigitalHumanPart('Hair_Cards_Long', 'Hair_Brunette', true), 'hair');
  assert.equal(classifyDigitalHumanPart('Teeth_Upper', 'Enamel_Mat'), 'teeth');
  assert.equal(classifyDigitalHumanPart('Fingernails', 'Nail_Natural'), 'nails');
  assert.equal(classifyDigitalHumanPart('Underwear_Signature_Bra', 'Lace_Noir'), 'nativeGarment');
  assert.equal(classifyDigitalHumanPart('Bikini_Bottom', 'Swim_Mat'), 'nativeGarment');
  assert.equal(classifyDigitalHumanPart('Studio_Prop_Chair', 'Wood_Oak'), 'other');
});

test('Per-persona LOD manifest defaults to disabled (zero 404s) and selects Desktop vs Mobile LODs', () => {
  for (const [styleId, entry] of Object.entries(DIGITAL_HUMAN_MANIFEST)) {
    assert.equal(entry.enabled, false, `${styleId} should default disabled to avoid 404s`);
    assert.equal(resolvePersonaGlbUrl(entry.styleId, false), null);
    assert.equal(resolvePersonaGlbUrl(entry.styleId, true), null);
  }

  const override = {
    sculpt: {
      ...DIGITAL_HUMAN_MANIFEST.sculpt,
      enabled: true,
    },
  };
  const desktop = resolvePersonaGlbUrl('sculpt', false, override);
  const mobile = resolvePersonaGlbUrl('sculpt', true, override);
  assert.ok(desktop && desktop.lodTier === 'desktop' && desktop.url.endsWith('-high.glb'));
  assert.ok(mobile && mobile.lodTier === 'mobile' && mobile.url.endsWith('-mobile.glb'));
});

test('GLB radial garment conformer rejects arms and fits all 9 BIKINI outfits with positive clearance', () => {
  const synth = buildSyntheticExternalHumanMesh();
  const conformed = buildConformedBodySurfaceData(synth.positions, synth.indices, 'mobile');

  assert.ok(
    conformed.rayHitCoverage > 0.95,
    `Expected > 95% torso ray coverage on external mesh, got ${(conformed.rayHitCoverage * 100).toFixed(1)}%`,
  );

  // Verify arm rejection: conformed vertices at waist/bust band (y in 0.96..1.26) must stay on torso (|x| < 0.22m), NOT jump onto arms at |x| = 0.285m
  let maxWaistBustAbsX = 0;
  for (let i = 0; i < conformed.positions.length; i += 3) {
    const y = conformed.positions[i + 1];
    if (y >= 0.98 && y <= 1.25) {
      maxWaistBustAbsX = Math.max(maxWaistBustAbsX, Math.abs(conformed.positions[i]));
    }
  }
  assert.ok(
    maxWaistBustAbsX < 0.22,
    `Arm rejection failed: torso conformer jumped to |x|=${maxWaistBustAbsX.toFixed(3)}m`,
  );

  // Fit ALL 9 BIKINI outfits onto the conformed external GLB body and verify strictly positive clearance (zero poke-through!)
  for (const outfitSpec of UNDERWEAR_OUTFITS) {
    const built = buildOutfit3D(conformed, outfitSpec.id, 'sculpt', outfitSpec.cutId, 'mobile');
    assert.ok(built.parts.length >= 2, `Outfit ${outfitSpec.id} should build 3D garment parts`);
    const minClear = measureMinimumGarmentClearance(built, conformed.positions, conformed.normals);
    assert.ok(
      minClear > 0.0014,
      `Outfit ${outfitSpec.id} interpenetrated conformed GLB body: minClearance=${minClear.toFixed(5)}m`,
    );
  }

  // Verify live XPBD deformation sync updates conformed grid when source GLB mesh moves
  const shifted = new Float32Array(synth.positions);
  for (let i = 0; i < shifted.length; i += 3) {
    shifted[i + 2] += 0.012; // Simulate +12mm forward bust recoil
  }
  const beforeZ = conformed.positions[Math.floor(conformed.positions.length / 6) * 3 + 2];
  syncConformedSurfaceFromLiveGltf(conformed, shifted);
  const afterZ = conformed.positions[Math.floor(conformed.positions.length / 6) * 3 + 2];
  assert.ok(
    Math.abs(afterZ - beforeZ - 0.012) < 1e-4,
    `Live XPBD sync should shift conformed surface by +12mm, got ${(afterZ - beforeZ).toFixed(5)}m`,
  );
});
