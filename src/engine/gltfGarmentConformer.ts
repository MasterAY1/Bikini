/**
 * Universal 3D GLB Digital Human Garment Surface Conformer
 *
 * Projects a clean cylindrical torso/bust/hip surface grid onto ANY imported 3D human
 * character mesh (Blender MPFB2, MakeHuman, DAZ, scanned digital humans) using accelerated
 * horizontal-slice Möller–Trumbore ray-triangle intersection with arm-rejection filtering.
 *
 * Produces a `VolumetricBodyData`-compatible surface grid plus per-node source-vertex
 * bindings so all 9 BIKINI 3D underwear & beachwear outfits + `CoupledGarmentClothSolver`
 * conform seamlessly to any imported `.GLB` character and follow live XPBD soft-body motion
 * with strictly positive outward clearance (zero skin poke-through).
 *
 * Pure TypeScript (zero Three.js dependency) — directly unit-testable with node:test.
 */

import {
  REGION_CODE,
  recomputeMeshNormals,
  stitchTorsoSeamNormals,
  type VolumetricBodyData,
} from './anatomicalMesh';

export interface ConformedGltfBodySurface extends VolumetricBodyData {
  /** Nearest source GLB vertex index per conformed grid vertex for live XPBD deformation sync */
  sourceVertexIndices: Uint32Array;
  /** Per-grid-vertex bind-pose offset from its bound source GLB vertex (x, y, z) */
  bindOffsets: Float32Array;
  /** Fraction of surface rays that directly intersected the GLB torso mesh (0..1) */
  rayHitCoverage: number;
}

const TORSO_Y_MIN = 0.675;
const TORSO_Y_MAX = 1.488;
const SLICE_COUNT = 32;

/**
 * Exact Möller–Trumbore ray-triangle intersection returning positive ray distance t, or -1.
 */
function intersectRayTriangle(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): number {
  const e1x = bx - ax;
  const e1y = by - ay;
  const e1z = bz - az;
  const e2x = cx - ax;
  const e2y = cy - ay;
  const e2z = cz - az;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-8) return -1;

  const invDet = 1 / det;
  const tx = ox - ax;
  const ty = oy - ay;
  const tz = oz - az;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < -1e-4 || u > 1 + 1e-4) return -1;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dx * qx + dy * qy + dz * qz) * invDet;
  if (v < -1e-4 || u + v > 1 + 1e-4) return -1;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  return t > 0.008 ? t : -1;
}

/**
 * Projects a structured cylindrical surface grid onto any normalized standing human mesh
 * (y in [0..1.70], centered X/Z, +Z front) so BIKINI's 9 3D outfits & cloth solver wrap
 * tightly around the imported character's real bust, waist, hip, and glute contours.
 */
export function buildConformedBodySurfaceData(
  rootPositions: Float32Array,
  indices: Uint32Array,
  detail: 'high' | 'mobile' = 'high',
): ConformedGltfBodySurface {
  const rings = detail === 'high' ? 68 : 44;
  const cols = detail === 'high' ? 64 : 44;
  const stride = cols + 1;
  const vertCount = (rings + 1) * stride;

  // 1. Estimate torso spine centerline (spineX, spineZ) per Y slice while rejecting arms
  const sliceSumX = new Float64Array(SLICE_COUNT);
  const sliceSumZ = new Float64Array(SLICE_COUNT);
  const sliceCount = new Uint32Array(SLICE_COUNT);
  const ySpan = TORSO_Y_MAX - TORSO_Y_MIN;

  const vTotal = rootPositions.length / 3;
  for (let i = 0; i < vTotal; i++) {
    const x = rootPositions[i * 3];
    const y = rootPositions[i * 3 + 1];
    const z = rootPositions[i * 3 + 2];
    if (y < TORSO_Y_MIN - 0.03 || y > TORSO_Y_MAX + 0.03) continue;
    const armLimitX = y < 0.96 ? 0.27 : y > 1.32 ? 0.24 : 0.21;
    if (Math.abs(x) > armLimitX) continue;
    const sIdx = Math.max(
      0,
      Math.min(SLICE_COUNT - 1, Math.floor(((y - TORSO_Y_MIN) / ySpan) * SLICE_COUNT)),
    );
    sliceSumX[sIdx] += x;
    sliceSumZ[sIdx] += z;
    sliceCount[sIdx]++;
  }

  const spineX = new Float32Array(SLICE_COUNT);
  const spineZ = new Float32Array(SLICE_COUNT);
  for (let s = 0; s < SLICE_COUNT; s++) {
    if (sliceCount[s] > 4) {
      spineX[s] = sliceSumX[s] / sliceCount[s];
      spineZ[s] = sliceSumZ[s] / sliceCount[s];
    }
  }

  // 2. Bucket torso triangles into Y-slices for O(1) slice raycasting
  const sliceTris: number[][] = Array.from({ length: SLICE_COUNT }, () => []);
  const triCount = Math.floor(indices.length / 3);
  for (let t = 0; t < triCount; t++) {
    const ia = indices[t * 3] * 3;
    const ib = indices[t * 3 + 1] * 3;
    const ic = indices[t * 3 + 2] * 3;
    if (ia + 2 >= rootPositions.length || ib + 2 >= rootPositions.length || ic + 2 >= rootPositions.length) {
      continue;
    }

    const ay = rootPositions[ia + 1];
    const by = rootPositions[ib + 1];
    const cy = rootPositions[ic + 1];
    const minY = Math.min(ay, by, cy);
    const maxY = Math.max(ay, by, cy);
    if (maxY < TORSO_Y_MIN - 0.02 || minY > TORSO_Y_MAX + 0.02) continue;

    // Exclude pure arm triangles (all 3 vertices well outside lateral torso silhouette below shoulders)
    const midY = (ay + by + cy) / 3;
    const armLimit = midY < 0.96 ? 0.29 : midY > 1.32 ? 0.26 : 0.225;
    if (
      Math.abs(rootPositions[ia]) > armLimit &&
      Math.abs(rootPositions[ib]) > armLimit &&
      Math.abs(rootPositions[ic]) > armLimit
    ) {
      continue;
    }

    const s0 = Math.max(0, Math.min(SLICE_COUNT - 1, Math.floor(((minY - TORSO_Y_MIN) / ySpan) * SLICE_COUNT)));
    const s1 = Math.max(0, Math.min(SLICE_COUNT - 1, Math.floor(((maxY - TORSO_Y_MIN) / ySpan) * SLICE_COUNT)));
    for (let s = s0; s <= s1; s++) {
      sliceTris[s].push(t);
    }
  }

  // 3. Cast radial rays outward from spine centerline around every (ring, col)
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const hitMask = new Uint8Array(vertCount);
  const radii = new Float32Array(vertCount);
  const sourceVertexIndices = new Uint32Array(vertCount);
  const bindOffsets = new Float32Array(vertCount * 3);

  let hitCount = 0;

  for (let r = 0; r <= rings; r++) {
    const vNorm = r / rings;
    const y = TORSO_Y_MIN + vNorm * ySpan;
    const sIdx = Math.max(0, Math.min(SLICE_COUNT - 1, Math.floor(vNorm * SLICE_COUNT)));
    const ox = spineX[sIdx];
    const oz = spineZ[sIdx];
    const tris = sliceTris[sIdx];
    const maxTorsoRadius = y < 0.96 ? 0.285 : y > 1.33 ? 0.235 : 0.235;

    for (let c = 0; c <= cols; c++) {
      const uNorm = c / cols;
      const theta = (uNorm - 0.5) * Math.PI * 2; // 0 = +Z front, ±PI = -Z back
      const dx = Math.sin(theta);
      const dz = Math.cos(theta);

      let bestT = -1;
      let bestVert = 0;

      for (let ti = 0; ti < tris.length; ti++) {
        const tri = tris[ti];
        const vA = indices[tri * 3];
        const vB = indices[tri * 3 + 1];
        const vC = indices[tri * 3 + 2];
        const ia = vA * 3;
        const ib = vB * 3;
        const ic = vC * 3;

        const t = intersectRayTriangle(
          ox,
          y,
          oz,
          dx,
          0,
          dz,
          rootPositions[ia],
          rootPositions[ia + 1],
          rootPositions[ia + 2],
          rootPositions[ib],
          rootPositions[ib + 1],
          rootPositions[ib + 2],
          rootPositions[ic],
          rootPositions[ic + 1],
          rootPositions[ic + 2],
        );

        if (t > bestT && t <= maxTorsoRadius) {
          bestT = t;
          // Pick closest corner vertex on the hit triangle for live XPBD deformation binding
          const hx = ox + dx * t;
          const hz = oz + dz * t;
          const dA =
            (rootPositions[ia] - hx) ** 2 +
            (rootPositions[ia + 1] - y) ** 2 +
            (rootPositions[ia + 2] - hz) ** 2;
          const dB =
            (rootPositions[ib] - hx) ** 2 +
            (rootPositions[ib + 1] - y) ** 2 +
            (rootPositions[ib + 2] - hz) ** 2;
          const dC =
            (rootPositions[ic] - hx) ** 2 +
            (rootPositions[ic + 1] - y) ** 2 +
            (rootPositions[ic + 2] - hz) ** 2;
          bestVert = dA <= dB && dA <= dC ? vA : dB <= dC ? vB : vC;
        }
      }

      const idx = r * stride + c;
      uvs[idx * 2] = uNorm;
      uvs[idx * 2 + 1] = vNorm;

      if (bestT > 0) {
        hitMask[idx] = 1;
        radii[idx] = bestT;
        sourceVertexIndices[idx] = bestVert;
        const px = ox + dx * bestT;
        const pz = oz + dz * bestT;
        positions[idx * 3] = px;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = pz;
        bindOffsets[idx * 3] = px - rootPositions[bestVert * 3];
        bindOffsets[idx * 3 + 1] = y - rootPositions[bestVert * 3 + 1];
        bindOffsets[idx * 3 + 2] = pz - rootPositions[bestVert * 3 + 2];
        hitCount++;
      } else {
        // Fallback default anatomical radius; will be filled from valid neighbors in pass 4
        radii[idx] = 0.115;
        positions[idx * 3] = ox + dx * 0.115;
        positions[idx * 3 + 1] = y;
        positions[idx * 3 + 2] = oz + dz * 0.115;
      }
    }
  }

  // 4. Fill any missed rays (e.g. thigh gap or steep fold) from nearest valid ring/column hits
  for (let pass = 0; pass < 4; pass++) {
    for (let r = 0; r <= rings; r++) {
      const vNorm = r / rings;
      const y = TORSO_Y_MIN + vNorm * ySpan;
      const sIdx = Math.max(0, Math.min(SLICE_COUNT - 1, Math.floor(vNorm * SLICE_COUNT)));
      const ox = spineX[sIdx];
      const oz = spineZ[sIdx];

      for (let c = 0; c <= cols; c++) {
        const idx = r * stride + c;
        if (hitMask[idx]) continue;

        let sumR = 0;
        let count = 0;
        let refVert = 0;
        const neighbors = [
          r * stride + ((c - 1 + cols) % cols),
          r * stride + ((c + 1) % cols),
          r > 0 ? (r - 1) * stride + c : -1,
          r < rings ? (r + 1) * stride + c : -1,
        ];
        for (const nIdx of neighbors) {
          if (nIdx >= 0 && hitMask[nIdx]) {
            sumR += radii[nIdx];
            count++;
            refVert = sourceVertexIndices[nIdx];
          }
        }
        if (count > 0) {
          const avgR = sumR / count;
          const theta = (c / cols - 0.5) * Math.PI * 2;
          const px = ox + Math.sin(theta) * avgR;
          const pz = oz + Math.cos(theta) * avgR;
          radii[idx] = avgR;
          hitMask[idx] = 1;
          sourceVertexIndices[idx] = refVert;
          positions[idx * 3] = px;
          positions[idx * 3 + 1] = y;
          positions[idx * 3 + 2] = pz;
          bindOffsets[idx * 3] = px - rootPositions[refVert * 3];
          bindOffsets[idx * 3 + 1] = y - rootPositions[refVert * 3 + 1];
          bindOffsets[idx * 3 + 2] = pz - rootPositions[refVert * 3 + 2];
        }
      }
    }
  }

  // Enforce exact cyclic seam match at col=0 and col=cols (theta = -PI and +PI)
  for (let r = 0; r <= rings; r++) {
    const i0 = r * stride;
    const iLast = r * stride + cols;
    positions[iLast * 3] = positions[i0 * 3];
    positions[iLast * 3 + 1] = positions[i0 * 3 + 1];
    positions[iLast * 3 + 2] = positions[i0 * 3 + 2];
    sourceVertexIndices[iLast] = sourceVertexIndices[i0];
    bindOffsets[iLast * 3] = bindOffsets[i0 * 3];
    bindOffsets[iLast * 3 + 1] = bindOffsets[i0 * 3 + 1];
    bindOffsets[iLast * 3 + 2] = bindOffsets[i0 * 3 + 2];
  }

  // 5. Build standard quad-strip triangle indices matching anatomicalMesh.ts winding
  const triIndices: number[] = [];
  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      triIndices.push(a, e, b);
      triIndices.push(b, e, d);
    }
  }
  const gridIndices = new Uint32Array(triIndices);

  recomputeMeshNormals(positions, gridIndices, normals);
  stitchTorsoSeamNormals(normals, rings, cols);

  // Guarantee every surface normal points radially outward from spine axis (prevents inverted clearance)
  for (let r = 0; r <= rings; r++) {
    const sIdx = Math.max(0, Math.min(SLICE_COUNT - 1, Math.floor((r / rings) * SLICE_COUNT)));
    const ox = spineX[sIdx];
    const oz = spineZ[sIdx];
    for (let c = 0; c <= cols; c++) {
      const idx = r * stride + c;
      const k = idx * 3;
      const rx = positions[k] - ox;
      const rz = positions[k + 2] - oz;
      if (normals[k] * rx + normals[k + 2] * rz < 0) {
        normals[k] = -normals[k];
        normals[k + 1] = -normals[k + 1];
        normals[k + 2] = -normals[k + 2];
      }
    }
  }

  const emptyMorph = new Float32Array(0);
  return {
    positions,
    restPositions: new Float32Array(positions),
    normals,
    uvs,
    indices: gridIndices,
    regionIds: new Uint8Array(vertCount).fill(REGION_CODE.rigid),
    mobilityWeights: new Float32Array(vertCount),
    torsoVertexCount: vertCount,
    torsoRings: rings,
    torsoCols: cols,
    torsoYMin: TORSO_Y_MIN,
    torsoYMax: TORSO_Y_MAX,
    morphSize: emptyMorph,
    morphBust: emptyMorph,
    morphHip: emptyMorph,
    morphWaist: emptyMorph,
    morphThigh: emptyMorph,
    colliders: [],
    landmarks: {
      leftBust: [-0.09, 1.21, 0.165],
      rightBust: [0.09, 1.21, 0.165],
      waistHip: [0, 0.9, 0.115],
      leftGlute: [-0.085, 0.84, -0.185],
      rightGlute: [0.085, 0.84, -0.185],
      backBand: [0, 1.16, -0.115],
      shoulderY: 1.355,
      bustY: 1.21,
      underbustY: 1.15,
      waistY: 1.03,
      hipY: 0.84,
      crotchY: 0.725,
      thighTopY: 0.77,
    },
    sourceVertexIndices,
    bindOffsets,
    rayHitCoverage: vertCount > 0 ? hitCount / vertCount : 0,
  };
}

/**
 * Updates the conformed GLB body surface grid in lockstep with live XPBD-deformed
 * primary body vertex positions so conformed BIKINI 3D outfits move seamlessly with
 * the imported GLB's soft-body tissue deformation.
 */
export function syncConformedSurfaceFromLiveGltf(
  conformed: ConformedGltfBodySurface,
  liveRootPositions: Float32Array,
): void {
  const count = conformed.sourceVertexIndices.length;
  const pos = conformed.positions;
  const offsets = conformed.bindOffsets;
  const srcIdx = conformed.sourceVertexIndices;

  for (let i = 0; i < count; i++) {
    const sk = srcIdx[i] * 3;
    const dk = i * 3;
    if (sk + 2 < liveRootPositions.length) {
      pos[dk] = liveRootPositions[sk] + offsets[dk];
      pos[dk + 1] = liveRootPositions[sk + 1] + offsets[dk + 1];
      pos[dk + 2] = liveRootPositions[sk + 2] + offsets[dk + 2];
    }
  }

  recomputeMeshNormals(pos, conformed.indices, conformed.normals);
  stitchTorsoSeamNormals(conformed.normals, conformed.torsoRings, conformed.torsoCols);
}
