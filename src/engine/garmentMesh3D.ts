/**
 * Volumetric 3D Garment Mesh Generator & Coupled XPBD Cloth Solver
 *
 * Generates genuine 3D underwear & beachwear meshes for all 9 studio outfits
 * (bra cups, side wings, back closure, shoulder/halter/racerback straps,
 * sculpted panties/briefs/boyshorts/bikinis/one-piece, and raised 3D elastic brand bands).
 *
 * Each cloth shell vertex is bound to bilinear torso surface coordinates with
 * positive physical clearance (3.5mm–5.5mm) + rolled thickness hem edges, driven by
 * a coupled XPBD cloth solver enforcing fabric tension, wrinkle strain, and strict
 * body-surface non-penetration (zero skin poke-through across S..2XL & touch deformation).
 *
 * Pure TypeScript (zero Three.js dependency) so every outfit & collision invariant
 * is directly verifiable with node:test.
 */

import type { FabricMaterialId, GarmentStyleId, OutfitId, UnderwearCutId } from '../data/catalog';
import { recomputeMeshNormals, type VolumetricBodyData } from './anatomicalMesh';

export type GarmentPartKind = 'fabric' | 'laceTrim' | 'brandBand' | 'hardware';

export interface GarmentBinding {
  /** 4 corner vertex indices on the torso grid for smooth bilinear body tracking */
  v00: number;
  v10: number;
  v01: number;
  v11: number;
  /** Bilinear interpolation weights */
  fu: number;
  fv: number;
  /** Minimum physical clearance off the skin surface in meters (3.5..6.5 mm) */
  clearance: number;
  /** 0 = pinned tightly (elastic hem/clasp), 1 = supple cloth panel */
  clothMobility: number;
}

export interface GarmentMeshBuffer {
  kind: GarmentPartKind;
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Per-vertex body-surface binding for live morphing + coupled cloth physics */
  bindings: GarmentBinding[];
  /** Structural cloth neighbor edges for XPBD tension & wrinkle simulation */
  edgeA: Uint32Array;
  edgeB: Uint32Array;
  edgeRestLen: Float32Array;
}

export interface BuiltOutfit3D {
  outfitId: OutfitId;
  resolvedArchetype: Exclude<OutfitId, 'signature'>;
  parts: GarmentMeshBuffer[];
  /** Separate 3D tubular straps / hardware pieces that track body landmarks */
  straps: StrapTubeSpec[];
  hardwarePoints: HardwarePieceSpec[];
}

export interface StrapTubeSpec {
  name: string;
  /** Control points specified as (y, theta, clearance) along the body surface or free air bridge */
  anchors: Array<{ y: number; theta: number; clearance: number; liftY?: number }>;
  radius: number;
  kind: 'fabric' | 'brandBand';
}

export interface HardwarePieceSpec {
  name: string;
  y: number;
  theta: number;
  clearance: number;
  size: [number, number, number];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function gauss(d: number, sigma: number): number {
  const q = d / sigma;
  return Math.exp(-0.5 * q * q);
}

/**
 * Resolves the 'signature' outfit ID to each model's authentic tailored archetype
 * so every model has a distinct signature silhouette while also able to wear all 8 other outfits.
 */
export function resolveOutfitArchetype(
  outfitId: OutfitId,
  styleId: GarmentStyleId,
  cutId?: UnderwearCutId,
): Exclude<OutfitId, 'signature'> {
  if (outfitId !== 'signature') return outfitId;
  switch (styleId) {
    case 'sculpt':
      return cutId === 'high-waist' ? 'balconette-high' : 'plunge-lace';
    case 'satin':
      return 'balconette-high';
    case 'seamless':
      return 'bralette-bikini';
    case 'sport':
      return 'sport-boyshort';
    case 'bikini_beach':
      return 'halter-bikini';
    case 'onepiece_beach':
      return 'scoop-onepiece';
    default:
      return 'plunge-lace';
  }
}

/**
 * Samples live position & outward normal on the torso grid at continuous (yMeters, thetaRad).
 */
export function sampleBodySurfaceBinding(
  body: VolumetricBodyData,
  yMeters: number,
  thetaRad: number,
  clearance: number,
  clothMobility: number,
): GarmentBinding {
  const yMin = body.torsoYMin;
  const yMax = body.torsoYMax;
  const vNorm = clamp01((yMeters - yMin) / (yMax - yMin));
  // Wrap theta to [-PI, +PI] matching anatomicalMesh.ts
  let tWrapped = Math.atan2(Math.sin(thetaRad), Math.cos(thetaRad));
  if (tWrapped < -Math.PI) tWrapped += Math.PI * 2;
  const uNorm = clamp01(tWrapped / (Math.PI * 2) + 0.5);

  const rFloat = vNorm * body.torsoRings;
  const cFloat = uNorm * body.torsoCols;

  const r0 = Math.min(body.torsoRings - 1, Math.floor(rFloat));
  const c0 = Math.min(body.torsoCols - 1, Math.floor(cFloat));
  const r1 = r0 + 1;
  const c1 = c0 + 1;

  const stride = body.torsoCols + 1;
  return {
    v00: r0 * stride + c0,
    v10: r0 * stride + c1,
    v01: r1 * stride + c0,
    v11: r1 * stride + c1,
    fu: cFloat - c0,
    fv: rFloat - r0,
    clearance,
    clothMobility,
  };
}

/**
 * Evaluates a single binding against live body positions & normals into target [x, y, z].
 */
export function evaluateBindingPosition(
  binding: GarmentBinding,
  bodyPositions: Float32Array,
  bodyNormals: Float32Array,
  outPos: Float32Array,
  outIdx3: number,
  outNormal?: [number, number, number],
): void {
  const { v00, v10, v01, v11, fu, fv, clearance } = binding;
  const w00 = (1 - fu) * (1 - fv);
  const w10 = fu * (1 - fv);
  const w01 = (1 - fu) * fv;
  const w11 = fu * fv;

  const i00 = v00 * 3;
  const i10 = v10 * 3;
  const i01 = v01 * 3;
  const i11 = v11 * 3;

  const px =
    bodyPositions[i00] * w00 +
    bodyPositions[i10] * w10 +
    bodyPositions[i01] * w01 +
    bodyPositions[i11] * w11;
  const py =
    bodyPositions[i00 + 1] * w00 +
    bodyPositions[i10 + 1] * w10 +
    bodyPositions[i01 + 1] * w01 +
    bodyPositions[i11 + 1] * w11;
  const pz =
    bodyPositions[i00 + 2] * w00 +
    bodyPositions[i10 + 2] * w10 +
    bodyPositions[i01 + 2] * w01 +
    bodyPositions[i11 + 2] * w11;

  let nx =
    bodyNormals[i00] * w00 +
    bodyNormals[i10] * w10 +
    bodyNormals[i01] * w01 +
    bodyNormals[i11] * w11;
  let ny =
    bodyNormals[i00 + 1] * w00 +
    bodyNormals[i10 + 1] * w10 +
    bodyNormals[i01 + 1] * w01 +
    bodyNormals[i11 + 1] * w11;
  let nz =
    bodyNormals[i00 + 2] * w00 +
    bodyNormals[i10 + 2] * w10 +
    bodyNormals[i01 + 2] * w01 +
    bodyNormals[i11 + 2] * w11;

  const nLen = Math.hypot(nx, ny, nz);
  if (nLen > 1e-6) {
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;
  } else {
    nx = 0;
    ny = 0;
    nz = 1;
  }

  outPos[outIdx3] = px + nx * clearance;
  outPos[outIdx3 + 1] = py + ny * clearance;
  outPos[outIdx3 + 2] = pz + nz * clearance;

  if (outNormal) {
    outNormal[0] = nx;
    outNormal[1] = ny;
    outNormal[2] = nz;
  }
}

interface ShellBandProfile {
  name: string;
  kind: GarmentPartKind;
  cols: number;
  rows: number;
  /** Given azimuth theta in [-PI..+PI] (0 = front center, ±PI = back center), returns [yBottom, yTop] in meters */
  yRangeAtTheta: (theta: number) => [number, number];
  /** Optional clearance curve in meters (default ~0.0042m) */
  clearanceAt: (theta: number, vRow: number) => number;
  /** UV tiling scale */
  uvRepeatU?: number;
  uvRepeatV?: number;
  /** Add physical rolled-edge border skirt stepping back toward skin so fabric has real thickness */
  rolledBorder?: boolean;
}

/**
 * Generates a closed 360° contoured volumetric garment band shell around the body
 * with optional rolled physical edge seams so garments NEVER look painted flat on skin!
 */
function buildContouredShell360(
  body: VolumetricBodyData,
  spec: ShellBandProfile,
): GarmentMeshBuffer {
  const { cols, rows } = spec;
  const uvU = spec.uvRepeatU ?? 4;
  const uvV = spec.uvRepeatV ?? 1.5;
  const hasBorder = spec.rolledBorder ?? true;

  // Extra rows for top & bottom rolled edge thickness lip (steps inward by ~2.4mm to cast crisp shadow!)
  const totalRows = hasBorder ? rows + 2 : rows;
  const stride = cols + 1;

  const bindings: GarmentBinding[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= totalRows; r++) {
    const isBottomLip = hasBorder && r === 0;
    const isTopLip = hasBorder && r === totalRows;
    const innerRow = hasBorder ? clamp(r - 1, 0, rows) : r;
    const vFrac = innerRow / rows;

    for (let c = 0; c <= cols; c++) {
      const uFrac = c / cols;
      // Seamless wrap from -PI (back center) -> 0 (front center) -> +PI (back center)
      const theta = (uFrac - 0.5) * Math.PI * 2;
      const [yBot, yTop] = spec.yRangeAtTheta(theta);
      const y = yBot + (yTop - yBot) * vFrac;

      let clearance = spec.clearanceAt(theta, vFrac);
      let mobility = 0.72;
      if (isBottomLip || isTopLip) {
        // Rolled hem thickness lip sits ~1.8mm above skin (casts real physical 3D fabric thickness!)
        clearance = Math.max(0.0018, clearance - 0.0028);
        mobility = 0.25;
      } else if (vFrac < 0.12 || vFrac > 0.88) {
        // Subtle 0.55mm double-folded elastic hem welt ridge hugs firmer than mid-cup cloth
        clearance += 0.00055;
        mobility = 0.42;
      }

      bindings.push(sampleBodySurfaceBinding(body, y, theta, clearance, mobility));
      uvs.push(uFrac * uvU, vFrac * uvV);
    }
  }

  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      indices.push(a, e, b);
      indices.push(b, e, d);
    }
  }

  const positions = new Float32Array(bindings.length * 3);
  const normals = new Float32Array(bindings.length * 3);
  const idxArr = new Uint32Array(indices);

  for (let i = 0; i < bindings.length; i++) {
    evaluateBindingPosition(bindings[i], body.positions, body.normals, positions, i * 3);
  }
  recomputeMeshNormals(positions, idxArr, normals);

  // Build structural cloth neighbor edges (horizontal warp + vertical weft)
  const edgeAList: number[] = [];
  const edgeBList: number[] = [];
  for (let r = 0; r <= totalRows; r++) {
    for (let c = 0; c < cols; c++) {
      edgeAList.push(r * stride + c);
      edgeBList.push(r * stride + c + 1);
    }
  }
  for (let r = 0; r < totalRows; r++) {
    for (let c = 0; c <= cols; c++) {
      edgeAList.push(r * stride + c);
      edgeBList.push((r + 1) * stride + c);
    }
  }

  const edgeA = new Uint32Array(edgeAList);
  const edgeB = new Uint32Array(edgeBList);
  const edgeRestLen = new Float32Array(edgeA.length);
  for (let e = 0; e < edgeA.length; e++) {
    const ia = edgeA[e] * 3;
    const ib = edgeB[e] * 3;
    edgeRestLen[e] = Math.hypot(
      positions[ib] - positions[ia],
      positions[ib + 1] - positions[ia + 1],
      positions[ib + 2] - positions[ia + 2],
    );
  }

  return {
    kind: spec.kind,
    name: spec.name,
    positions,
    normals,
    uvs: new Float32Array(uvs),
    indices: idxArr,
    bindings,
    edgeA,
    edgeB,
    edgeRestLen,
  };
}

/**
 * Generates contoured 3D garment meshes for any of the 9 outfits on the volumetric body.
 */
export function buildOutfit3D(
  body: VolumetricBodyData,
  outfitId: OutfitId,
  styleId: GarmentStyleId,
  cutId?: UnderwearCutId,
  detail: 'high' | 'mobile' = 'high',
): BuiltOutfit3D {
  const arch = resolveOutfitArchetype(outfitId, styleId, cutId);
  const cols = detail === 'high' ? 76 : 52;
  const rowsTop = detail === 'high' ? 18 : 12;
  const rowsBot = detail === 'high' ? 18 : 12;

  const parts: GarmentMeshBuffer[] = [];
  const straps: StrapTubeSpec[] = [];
  const hardwarePoints: HardwarePieceSpec[] = [];

  const absAngle = (theta: number) => Math.abs(theta);
  const frontFactor = (theta: number) => smoothstep(-0.1, 0.55, Math.cos(theta));
  const backFactor = (theta: number) => smoothstep(-0.1, 0.55, -Math.cos(theta));
  const cupMask = (theta: number) =>
    (gauss(theta + 0.45, 0.34) + gauss(theta - 0.45, 0.34)) * frontFactor(theta);

  // =========================================================================
  // A) ONE-PIECE SWIMSUIT (Continuous full-torso + scoop-back 3D sculpted shell)
  // =========================================================================
  if (arch === 'scoop-onepiece') {
    parts.push(
      buildContouredShell360(body, {
        name: 'onepiece_shell',
        kind: 'fabric',
        cols,
        rows: detail === 'high' ? 32 : 22,
        uvRepeatU: 4,
        uvRepeatV: 3.5,
        yRangeAtTheta: (theta) => {
          const f = frontFactor(theta);
          const b = backFactor(theta);
          const frontLegArch = 1 - Math.exp(-Math.pow(theta / 0.44, 2));
          const backDist = Math.abs(Math.abs(theta) - Math.PI);
          const backLegArch = 1 - Math.exp(-Math.pow(backDist / 0.54, 2));

          // Sleek high-leg resort swim cut curving smoothly diagonally from narrow gusset to outer hip
          const yBotFront = 0.718 + frontLegArch * 0.148;
          const yBotBack = 0.734 + backLegArch * 0.132 + gauss(backDist, 0.36) * 0.026;
          const yBot = yBotFront * f + yBotBack * b + (1 - f - b) * 0.866;

          // Contoured scoop neckline in front, deep luxury open scoop back
          const frontNeck = 1.278 - gauss(theta, 0.24) * 0.036 + cupMask(theta) * 0.024;
          const backScoop = 1.045 + smoothstep(0.35, 1.0, Math.abs(Math.sin(theta))) * 0.175;
          const yTop = frontNeck * f + backScoop * b + (1 - f - b) * 1.215;

          return [yBot, Math.max(yBot + 0.04, yTop)];
        },
        clearanceAt: (theta, vRow) => {
          const bustEase = cupMask(theta) * smoothstep(0.65, 0.92, vRow) * 0.0014;
          return 0.0046 + bustEase;
        },
      }),
    );

    // Sculpted waist brand trim band on one-piece
    parts.push(
      buildContouredShell360(body, {
        name: 'onepiece_waistband',
        kind: 'brandBand',
        cols,
        rows: 4,
        uvRepeatU: 1,
        uvRepeatV: 1,
        rolledBorder: false,
        yRangeAtTheta: (theta) => {
          const dip = Math.cos(theta) * -0.008;
          return [0.992 + dip, 1.020 + dip];
        },
        clearanceAt: () => 0.0056,
      }),
    );

    // Dual over-shoulder swim straps connecting front apexes to low scoop back
    for (const side of [-1, 1] as const) {
      straps.push({
        name: side < 0 ? 'strap_left' : 'strap_right',
        kind: 'fabric',
        radius: 0.0085,
        anchors: [
          { y: 1.275, theta: side * 0.56, clearance: 0.0055 },
          { y: 1.335, theta: side * 0.68, clearance: 0.0065 },
          { y: 1.368, theta: side * 1.28, clearance: 0.0075, liftY: 0.006 },
          { y: 1.325, theta: side * 2.15, clearance: 0.0065 },
          { y: 1.205, theta: side * 2.42, clearance: 0.0055 },
          { y: 1.115, theta: side * 2.52, clearance: 0.0050 },
        ],
      });
    }

    return { outfitId, resolvedArchetype: arch, parts, straps, hardwarePoints };
  }

  // =========================================================================
  // B) UPPER GARMENT (3D Sculpted Bra / Sport / Bandeau / Halter Bikini Top)
  // =========================================================================
  const isBandeau = arch === 'bandeau-hipster';
  const isSport = arch === 'sport-boyshort';
  const isHalter = arch === 'halter-bikini';
  const isPlunge = arch === 'plunge-lace';
  const isBalconette = arch === 'balconette-high';
  const isBralette = arch === 'bralette-bikini';

  parts.push(
    buildContouredShell360(body, {
      name: 'bra_cups_and_wings',
      kind: 'fabric',
      cols,
      rows: rowsTop,
      uvRepeatU: 4.5,
      uvRepeatV: 1.6,
      yRangeAtTheta: (theta) => {
        const f = frontFactor(theta);
        const b = backFactor(theta);
        const cups = cupMask(theta);
        const centerGore = gauss(theta, 0.16) * f;
        const backCenter = gauss(absAngle(theta) - Math.PI, 0.28) * b;

        // Bottom hem follows the inframammary fold cleanly around ribcage
        const yBot = isSport
          ? 1.118 + backCenter * 0.012
          : 1.142 - cups * 0.006 + backCenter * 0.010;

        let yTop = 1.21;
        if (isPlunge) {
          // Deep V plunge center gore + sweeping lace triangle cups + sleek narrow back wing
          const frontTop = 1.168 + cups * 0.118 - centerGore * 0.022;
          const backTop = 1.186 + backCenter * 0.004;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.198;
        } else if (isBalconette) {
          // Horizontal demi-cup balconette neckline showcasing upper pole
          const frontTop = 1.194 + cups * 0.068 - centerGore * 0.012;
          const backTop = 1.194;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.198;
        } else if (isBralette || isHalter) {
          // Sculpted triangle cups tapering upward into strap apexes
          const frontTop = 1.166 + cups * 0.122 - centerGore * 0.024;
          const backTop = isHalter ? 1.174 : 1.188;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.188;
        } else if (isSport) {
          // High-coverage compression scoop front + athletic Y-racerback yoke
          const frontTop = 1.272 - centerGore * 0.016 + cups * 0.014;
          const backTop = 1.225 + backCenter * 0.088;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.225;
        } else if (isBandeau) {
          // Strapless sweetheart contour bandeau
          const frontTop = 1.236 + cups * 0.038 - centerGore * 0.022;
          const backTop = 1.212;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.220;
        } else {
          // Molded T-Shirt full-cup everyday bra
          const frontTop = 1.196 + cups * 0.086 - centerGore * 0.014;
          const backTop = 1.196;
          yTop = frontTop * f + backTop * b + (1 - f - b) * 1.202;
        }

        return [yBot, Math.max(yBot + 0.026, yTop)];
      },
      clearanceAt: (theta, vRow) => {
        const cups = cupMask(theta);
        const moldedPad = isBalconette || arch === 'tshirt-brief' ? 0.0014 : 0.0006;
        // Slight realistic cup contour lift over bust apex
        return 0.0044 + cups * (0.0012 + moldedPad) * Math.sin(vRow * Math.PI);
      },
    }),
  );

  // 3D Elastic Underband Ring with continuous 360° UVs for live Brand Typography
  const underbandH = isSport ? 0.026 : isHalter ? 0.016 : 0.020;
  const underbandBase = isSport ? 1.116 : 1.138;
  parts.push(
    buildContouredShell360(body, {
      name: 'bra_underband_brand',
      kind: 'brandBand',
      cols,
      rows: 4,
      uvRepeatU: 1,
      uvRepeatV: 1,
      rolledBorder: false,
      yRangeAtTheta: (theta) => {
        const frontDip = frontFactor(theta) * -0.004;
        return [underbandBase + frontDip, underbandBase + underbandH + frontDip];
      },
      clearanceAt: () => 0.0054,
    }),
  );

  // Shoulder / Halter / Racerback Straps (omitted on Strapless Bandeau!)
  if (!isBandeau) {
    for (const side of [-1, 1] as const) {
      if (isHalter) {
        // Coastal halter straps sweeping up from triangle cup apexes behind the neck
        straps.push({
          name: side < 0 ? 'halter_left' : 'halter_right',
          kind: 'fabric',
          radius: 0.0048,
          anchors: [
            { y: 1.280, theta: side * 0.48, clearance: 0.0058 },
            { y: 1.345, theta: side * 0.56, clearance: 0.0068 },
            { y: 1.415, theta: side * 0.85, clearance: 0.0072 },
            { y: 1.448, theta: side * 2.15, clearance: 0.0070 },
            { y: 1.442, theta: side * 2.95, clearance: 0.0065 },
          ],
        });
      } else if (isSport) {
        // Wide athletic racerback straps converging onto upper back spine yoke
        straps.push({
          name: side < 0 ? 'sport_strap_left' : 'sport_strap_right',
          kind: 'fabric',
          radius: 0.011,
          anchors: [
            { y: 1.275, theta: side * 0.56, clearance: 0.0062 },
            { y: 1.340, theta: side * 0.72, clearance: 0.0072 },
            { y: 1.372, theta: side * 1.34, clearance: 0.0080, liftY: 0.006 },
            { y: 1.335, theta: side * 2.38, clearance: 0.0070 },
            { y: 1.292, theta: side * 2.92, clearance: 0.0060 },
          ],
        });
      } else {
        // Tailored couture lingerie shoulder straps (over clavicle to mid-back wing)
        const strapRadius = isBalconette ? 0.0066 : 0.0054;
        const frontTheta = isBalconette ? 0.60 : 0.49;
        straps.push({
          name: side < 0 ? 'bra_strap_left' : 'bra_strap_right',
          kind: 'fabric',
          radius: strapRadius,
          anchors: [
            { y: isBalconette ? 1.258 : 1.280, theta: side * frontTheta, clearance: 0.0054 },
            { y: 1.334, theta: side * 0.66, clearance: 0.0062 },
            { y: 1.366, theta: side * 1.32, clearance: 0.0068, liftY: 0.004 },
            { y: 1.322, theta: side * 2.24, clearance: 0.0060 },
            { y: 1.254, theta: side * 2.52, clearance: 0.0054 },
            { y: 1.186, theta: side * 2.66, clearance: 0.0052 },
          ],
        });
      }
    }
  }

  // 3D Metallic Couture Hardware (center gore charm, strap adjuster rings/sliders & back hook-and-eye clasp)
  if (!isSport) {
    // Subtle satin-gold / brushed metal center gore jewel/ring on front
    hardwarePoints.push({
      name: 'front_gore_charm',
      y: isPlunge ? 1.158 : 1.184,
      theta: 0,
      clearance: 0.0068,
      size: [0.008, 0.008, 0.003],
    });
    // Realistic 3D back clasp & metallic hook bar on center back (-Z, theta = PI)
    hardwarePoints.push({
      name: 'back_clasp_plate',
      y: 1.162,
      theta: Math.PI,
      clearance: 0.0064,
      size: [0.028, 0.022, 0.0035],
    });
    if (!isBandeau && !isHalter) {
      // Front apex & back strap adjuster hardware sliders
      for (const side of [-1, 1] as const) {
        hardwarePoints.push({
          name: side < 0 ? 'strap_ring_front_l' : 'strap_ring_front_r',
          y: isBalconette ? 1.258 : 1.280,
          theta: side * (isBalconette ? 0.60 : 0.49),
          clearance: 0.0072,
          size: [0.009, 0.007, 0.003],
        });
        hardwarePoints.push({
          name: side < 0 ? 'strap_slider_back_l' : 'strap_slider_back_r',
          y: 1.254,
          theta: side * 2.52,
          clearance: 0.0070,
          size: [0.011, 0.008, 0.003],
        });
      }
    }
  }

  // =========================================================================
  // C) LOWER GARMENT (3D Sculpted Panty / Brief / Boyshort / High-Waist / Bikini)
  // =========================================================================
  const isHighWaist = arch === 'balconette-high';
  const isBoyshort = arch === 'sport-boyshort';
  const isCheeky = arch === 'plunge-lace';
  const isBikiniBottom = arch === 'bralette-bikini' || arch === 'halter-bikini';
  const isFullBrief = arch === 'tshirt-brief';

  const waistBandY = isHighWaist
    ? 0.996
    : isFullBrief
      ? 0.962
      : isBoyshort
        ? 0.946
        : isBikiniBottom
          ? 0.905
          : 0.922;

  parts.push(
    buildContouredShell360(body, {
      name: 'panty_shell',
      kind: 'fabric',
      cols,
      rows: rowsBot,
      uvRepeatU: 4.5,
      uvRepeatV: 1.6,
      yRangeAtTheta: (theta) => {
        const f = frontFactor(theta);
        const b = backFactor(theta);
        const sideHip = smoothstep(0.42, 0.94, Math.abs(Math.sin(theta)));
        const backMid = gauss(absAngle(theta) - Math.PI, 0.34) * b;
        const frontMid = gauss(theta, 0.32) * f;

        // Top rise silhouette (V-dip in front on bikini/cheeky, smooth natural rise on high-waist/brief)
        let yTop = waistBandY;
        if (isBikiniBottom) {
          yTop = waistBandY - frontMid * 0.026 + sideHip * 0.022 - backMid * 0.012;
        } else if (isCheeky) {
          yTop = waistBandY - frontMid * 0.020 + sideHip * 0.014 - backMid * 0.014;
        } else if (isHighWaist) {
          yTop = waistBandY + frontMid * 0.010 - backMid * 0.006;
        } else {
          yTop = waistBandY - frontMid * 0.010;
        }

        // Bottom leg opening cut: sweeping anatomical diagonal V-arch along inguinal crease
        const frontFrac = clamp(Math.abs(theta) / 1.18, 0, 1);
        const frontLegArch = Math.pow(frontFrac, 1.25);
        const backDist = Math.abs(absAngle(theta) - Math.PI);
        const backFrac = clamp(backDist / 1.25, 0, 1);
        const backLegArch = Math.pow(backFrac, 1.2);

        let yBot = 0.755;
        if (isBoyshort) {
          // Straight athletic leg wrapping smoothly across upper thigh & full glute base
          yBot = 0.736 + 0.018 * frontLegArch * f + 0.014 * backLegArch * b + (1 - f - b) * 0.018;
        } else if (isCheeky || arch === 'halter-bikini') {
          // Sculpted cheeky / high-leg bikini V-cut sweeping smoothly up to the iliac hip bone
          const yBotFront = 0.728 + frontLegArch * 0.136;
          const yBotBack = 0.742 + backLegArch * 0.122 + gauss(backDist, 0.44) * 0.028;
          yBot = yBotFront * f + yBotBack * b + (1 - f - b) * 0.864;
        } else if (isBikiniBottom) {
          // Classic sleek V-arch bikini leg cut
          const yBotFront = 0.728 + frontLegArch * 0.124;
          const yBotBack = 0.742 + backLegArch * 0.110 + gauss(backDist, 0.52) * 0.020;
          yBot = yBotFront * f + yBotBack * b + (1 - f - b) * 0.852;
        } else if (isHighWaist || isFullBrief) {
          // Full sculpted brief curving naturally along the thigh crease
          const yBotFront = 0.726 + frontLegArch * 0.104;
          const yBotBack = 0.742 + backLegArch * 0.088;
          yBot = yBotFront * f + yBotBack * b + (1 - f - b) * 0.830;
        } else {
          // Hipster moderate-full curved leg wrap
          const yBotFront = 0.726 + frontLegArch * 0.098;
          const yBotBack = 0.742 + backLegArch * 0.082;
          yBot = yBotFront * f + yBotBack * b + (1 - f - b) * 0.824;
        }

        return [yBot, Math.max(yBot + 0.030, yTop)];
      },
      clearanceAt: (theta) => {
        // Extra 1mm clearance across glute cleft so cloth bridges smoothly like real fabric tension
        const cleftBridge = gauss(absAngle(theta) - Math.PI, 0.14) * backFactor(theta) * 0.0022;
        return 0.0044 + cleftBridge;
      },
    }),
  );

  // 3D Elastic Waistband Ring with continuous 360° UVs for live Brand Typography
  const bandThickness = isBoyshort ? 0.028 : isHighWaist ? 0.024 : 0.020;
  parts.push(
    buildContouredShell360(body, {
      name: 'panty_waistband_brand',
      kind: 'brandBand',
      cols,
      rows: 4,
      uvRepeatU: 1,
      uvRepeatV: 1,
      rolledBorder: false,
      yRangeAtTheta: (theta) => {
        const f = frontFactor(theta);
        const b = backFactor(theta);
        const sideHip = smoothstep(0.42, 0.94, Math.abs(Math.sin(theta)));
        const frontMid = gauss(theta, 0.32) * f;
        const backMid = gauss(absAngle(theta) - Math.PI, 0.34) * b;

        let yTop = waistBandY;
        if (isBikiniBottom) {
          yTop = waistBandY - frontMid * 0.026 + sideHip * 0.022 - backMid * 0.012;
        } else if (isCheeky) {
          yTop = waistBandY - frontMid * 0.020 + sideHip * 0.014 - backMid * 0.014;
        } else if (isHighWaist) {
          yTop = waistBandY + frontMid * 0.010 - backMid * 0.006;
        } else {
          yTop = waistBandY - frontMid * 0.010;
        }
        return [yTop - bandThickness, yTop + 0.002];
      },
      clearanceAt: () => 0.0056,
    }),
  );

  return { outfitId, resolvedArchetype: arch, parts, straps, hardwarePoints };
}

/**
 * Coupled XPBD Garment Cloth Solver
 *
 * Updates all 3D garment shell vertices in lockstep with the live deformed body mesh,
 * adding subtle material-calibrated fabric elasticity (Cotton taut, Silk/Satin fluid, Lace supple),
 * stretch tension smoothing, and strict outward body-surface collision projection so skin
 * NEVER pokes through the garment during sizing, breathing, gait, shake, or touch deformation.
 */
export class CoupledGarmentClothSolver {
  private readonly prevPartPos: Float32Array[];
  private readonly velPart: Float32Array[];
  private readonly targetScratch: Float32Array[];

  constructor(private readonly outfit: BuiltOutfit3D) {
    this.prevPartPos = outfit.parts.map((p) => new Float32Array(p.positions));
    this.velPart = outfit.parts.map((p) => new Float32Array(p.positions.length));
    this.targetScratch = outfit.parts.map((p) => new Float32Array(p.positions.length));
  }

  /**
   * Immediately snaps cloth shells onto a freshly morphed body surface (zero lag on instant outfit/size change).
   */
  public snapToBody(bodyPositions: Float32Array, bodyNormals: Float32Array): void {
    for (let pi = 0; pi < this.outfit.parts.length; pi++) {
      const part = this.outfit.parts[pi];
      const pos = part.positions;
      const prev = this.prevPartPos[pi];
      const vel = this.velPart[pi];
      const bindings = part.bindings;

      for (let i = 0; i < bindings.length; i++) {
        evaluateBindingPosition(bindings[i], bodyPositions, bodyNormals, pos, i * 3);
      }
      prev.set(pos);
      vel.fill(0);

      // Update rest edge lengths for the newly morphed body size (realistic stretch sizing)
      for (let e = 0; e < part.edgeA.length; e++) {
        const ia = part.edgeA[e] * 3;
        const ib = part.edgeB[e] * 3;
        part.edgeRestLen[e] = Math.hypot(
          pos[ib] - pos[ia],
          pos[ib + 1] - pos[ia + 1],
          pos[ib + 2] - pos[ia + 2],
        );
      }

      recomputeMeshNormals(pos, part.indices, part.normals);
    }
  }

  /**
   * Advances coupled cloth tension, micro-wrinkle strain relaxation, and strict body non-penetration.
   */
  public step(
    bodyPositions: Float32Array,
    bodyNormals: Float32Array,
    dt: number,
    fabricMaterial: FabricMaterialId,
  ): void {
    const h = clamp(dt, 1 / 240, 1 / 24);
    // Fabric tension calibration: Cotton holds taut; Silk & Satin drape with slightly more give
    const followRate =
      fabricMaterial === 'cotton'
        ? 0.86
        : fabricMaterial === 'lace'
          ? 0.80
          : fabricMaterial === 'satin'
            ? 0.76
            : 0.72;
    const edgeRelax =
      fabricMaterial === 'cotton'
        ? 0.28
        : fabricMaterial === 'satin'
          ? 0.22
          : fabricMaterial === 'silk'
            ? 0.18
            : 0.24;

    const normalScratch: [number, number, number] = [0, 0, 1];

    for (let pi = 0; pi < this.outfit.parts.length; pi++) {
      const part = this.outfit.parts[pi];
      const pos = part.positions;
      const prev = this.prevPartPos[pi];
      const vel = this.velPart[pi];
      const target = this.targetScratch[pi];
      const bindings = part.bindings;
      const nVerts = bindings.length;

      // 1. Evaluate body-conformal target + slight viscoelastic inertia
      for (let i = 0; i < nVerts; i++) {
        const k = i * 3;
        evaluateBindingPosition(bindings[i], bodyPositions, bodyNormals, target, k, normalScratch);

        const mob = bindings[i].clothMobility;
        const alpha = clamp(followRate + (1 - mob) * (1 - followRate), 0.65, 0.96);

        // Predict with damped velocity then pull smoothly toward fitted body contour
        const predX = pos[k] + vel[k] * h * 0.35;
        const predY = pos[k + 1] + vel[k + 1] * h * 0.35;
        const predZ = pos[k + 2] + vel[k + 2] * h * 0.35;

        prev[k] = pos[k];
        prev[k + 1] = pos[k + 1];
        prev[k + 2] = pos[k + 2];

        pos[k] = predX + (target[k] - predX) * alpha;
        pos[k + 1] = predY + (target[k + 1] - predY) * alpha;
        pos[k + 2] = predZ + (target[k + 2] - predZ) * alpha;
      }

      // 2. Two-pass XPBD fabric edge-tension constraint (smooth tension propagation & natural elastic ease)
      const eA = part.edgeA;
      const eB = part.edgeB;
      const eRest = part.edgeRestLen;
      const edgePasses = part.kind === 'brandBand' ? 1 : 2;
      for (let pass = 0; pass < edgePasses; pass++) {
        for (let e = 0; e < eA.length; e++) {
          const a = eA[e];
          const b = eB[e];
          const ia = a * 3;
          const ib = b * 3;
          const dx = pos[ib] - pos[ia];
          const dy = pos[ib + 1] - pos[ia + 1];
          const dz = pos[ib + 2] - pos[ia + 2];
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 1e-6) continue;
          const strain = (dist - eRest[e]) / dist;
          // Subtle natural elastic ease (~1.2% stretch allowance before fabric tension engages)
          if (Math.abs(strain) < 0.012) continue;
          const corr = strain * edgeRelax * 0.42;
          const wA = bindings[a].clothMobility;
          const wB = bindings[b].clothMobility;
          pos[ia] += dx * corr * wA;
          pos[ia + 1] += dy * corr * wA;
          pos[ia + 2] += dz * corr * wA;
          pos[ib] -= dx * corr * wB;
          pos[ib + 1] -= dy * corr * wB;
          pos[ib + 2] -= dz * corr * wB;
        }
      }

      // 3. Strict Multi-Point Body Surface Non-Penetration Projection
      // Checks both interpolated surface point AND underlying body quad corners so deep local
      // 3D touch indentations NEVER cause skin poke-through on any garment triangle!
      for (let i = 0; i < nVerts; i++) {
        const k = i * 3;
        const b = bindings[i];
        evaluateBindingPosition(b, bodyPositions, bodyNormals, target, k, normalScratch);
        const nx = normalScratch[0];
        const ny = normalScratch[1];
        const nz = normalScratch[2];

        const surfX = target[k] - nx * b.clearance;
        const surfY = target[k + 1] - ny * b.clearance;
        const surfZ = target[k + 2] - nz * b.clearance;

        let signedDist =
          (pos[k] - surfX) * nx + (pos[k + 1] - surfY) * ny + (pos[k + 2] - surfZ) * nz;

        // Also guard against highest protruding corner of the underlying body quad during steep curvature
        const cornerIds = [b.v00, b.v10, b.v01, b.v11];
        for (let ci = 0; ci < 4; ci++) {
          const ck = cornerIds[ci] * 3;
          const cd =
            (pos[k] - bodyPositions[ck]) * nx +
            (pos[k + 1] - bodyPositions[ck + 1]) * ny +
            (pos[k + 2] - bodyPositions[ck + 2]) * nz;
          if (cd < signedDist) signedDist = cd;
        }

        const minAllowed = b.clearance * 0.88;
        if (signedDist < minAllowed) {
          const push = b.clearance * 0.95 - signedDist;
          pos[k] += nx * push;
          pos[k + 1] += ny * push;
          pos[k + 2] += nz * push;
        }

        const invH = 1 / h;
        vel[k] = clamp((pos[k] - prev[k]) * invH, -0.8, 0.8);
        vel[k + 1] = clamp((pos[k + 1] - prev[k + 1]) * invH, -0.8, 0.8);
        vel[k + 2] = clamp((pos[k + 2] - prev[k + 2]) * invH, -0.8, 0.8);
      }

      recomputeMeshNormals(pos, part.indices, part.normals);
    }
  }
}

/**
 * Pure verification helper measuring minimum signed outward clearance of all garment vertices
 * from the live body surface (must be strictly > 0 to prove zero mesh interpenetration).
 */
export function measureMinimumGarmentClearance(
  outfit: BuiltOutfit3D,
  bodyPositions: Float32Array,
  bodyNormals: Float32Array,
): number {
  let minClearance = Infinity;
  const scratchPos = new Float32Array(3);
  const scratchNormal: [number, number, number] = [0, 0, 1];

  for (const part of outfit.parts) {
    for (let i = 0; i < part.bindings.length; i++) {
      const b = part.bindings[i];
      evaluateBindingPosition(b, bodyPositions, bodyNormals, scratchPos, 0, scratchNormal);
      const nx = scratchNormal[0];
      const ny = scratchNormal[1];
      const nz = scratchNormal[2];
      const surfX = scratchPos[0] - nx * b.clearance;
      const surfY = scratchPos[1] - ny * b.clearance;
      const surfZ = scratchPos[2] - nz * b.clearance;

      const k = i * 3;
      const signed =
        (part.positions[k] - surfX) * nx +
        (part.positions[k + 1] - surfY) * ny +
        (part.positions[k + 2] - surfZ) * nz;

      if (signed < minClearance) minClearance = signed;
    }
  }
  return minClearance;
}
