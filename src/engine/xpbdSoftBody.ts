/**
 * Unified Volumetric 3D XPBD Soft-Body & Physical Touch Interaction Engine
 *
 * Operates directly on the 3D vertex buffers of any VolumetricBodyData or normalized
 * GLB character mesh. Implements:
 *   - Real world-space gravity (-9.81 m/s^2) with anatomically calibrated tissue compliance
 *   - Mass, inertia, and external acceleration (gait walk/stride, 360° yaw turn, phone shake)
 *   - Structural neighbor elasticity + elastic tether to live morphed rest pose
 *   - Per-lobe 3D volume preservation (inward compression produces subtle radial tissue bulge)
 *   - Internal skeletal capsule collision projection (prevents inward ribcage/pelvis collapse)
 *   - Direct 3D raycast physical touch indentation, tangential drag shear, and natural recovery
 *   - Moderate viscoelastic damping (ζ ≈ 0.55) with automatic sleep optimization
 *
 * Pure TypeScript (zero Three.js dependency) for fast deterministic node:test verification.
 */

import { REGION_CODE, type InternalCapsule } from './anatomicalMesh';

export interface SoftBodySupportConfig {
  /** Base garment stiffness (e.g. 136..235 from catalog) */
  stiffness: number;
  /** Base garment damping (e.g. 10.4..16.5 from catalog) */
  damping: number;
  /** Maximum natural displacement in meters (e.g. 0.017..0.028) */
  maxDisplacement: number;
  /** Combined outfit + fabric stiffness multiplier */
  stiffnessMult: number;
  /** Combined outfit + fabric damping multiplier */
  dampingMult: number;
  /** Body size mass multiplier (0.76 S -> 1.52 2XL) */
  massScale: number;
  /** Body size motion amplitude multiplier (0.82 S -> 1.32 2XL) */
  motionScale: number;
  /** Nominal catalog support score (0..100) for live readout */
  baseSupportScore: number;
}

export interface ActiveTouch3D {
  active: boolean;
  /** Current 3D contact point in character local space */
  point: [number, number, number];
  /** Outward surface normal at contact point */
  normal: [number, number, number];
  /** Accumulated tangential drag offset in meters */
  dragOffset: [number, number, number];
  /** Normalized touch contact pressure [0..1] */
  pressure: number;
  /** Influence radius in meters */
  radius: number;
  /** Target region code (0 = any active soft tissue near hit) */
  regionCode: number;
}

export interface SoftBodyStepInput {
  dt: number;
  /** World-space linear body acceleration [ax, ay, az] in m/s^2 (gait, shake, impulse) */
  bodyAccel?: [number, number, number];
  /** Angular yaw acceleration around Y axis in rad/s^2 (360° turntable inertia) */
  yawAccel?: number;
  /** Number of XPBD substeps (2 desktop, 1 mobile/software-GL) */
  substeps?: number;
  /** Optional gravity override (default -9.81 m/s^2) */
  gravityY?: number;
}

interface LobeGroup {
  regionCode: number;
  /** Indices into the compact active-vertex array (0..activeCount-1) */
  localIndices: Uint32Array;
  restRadius: number;
}

interface PartialNormalCache {
  /** Flat triangle indices [a, b, c, ...] for triangles touching at least one active vertex */
  triIndices: Uint32Array;
  /** Unique vertex indices touched by those triangles (so only they are cleared & normalized) */
  touchedVertices: Uint32Array;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Closest point on line segment AB to point P, returning squared distance and unit push-out vector.
 */
function projectOutsideCapsule(
  px: number,
  py: number,
  pz: number,
  cap: InternalCapsule,
  outPos: Float32Array,
  idx3: number,
): boolean {
  const ax = cap.a[0];
  const ay = cap.a[1];
  const az = cap.a[2];
  const abx = cap.b[0] - ax;
  const aby = cap.b[1] - ay;
  const abz = cap.b[2] - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;

  let t = 0;
  if (abLenSq > 1e-8) {
    t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq;
    t = clamp(t, 0, 1);
  }

  const cx = ax + abx * t;
  const cy = ay + aby * t;
  const cz = az + abz * t;

  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  const minR = cap.radius;

  if (distSq < minR * minR) {
    const dist = Math.sqrt(distSq);
    if (dist > 1e-6) {
      const scale = minR / dist;
      outPos[idx3] = cx + dx * scale;
      outPos[idx3 + 1] = cy + dy * scale;
      outPos[idx3 + 2] = cz + dz * scale;
    } else {
      outPos[idx3] = cx;
      outPos[idx3 + 1] = cy;
      outPos[idx3 + 2] = cz + minR;
    }
    return true;
  }
  return false;
}

export class XpbdSoftBodySolver {
  public readonly vertexCount: number;
  public readonly activeCount: number;

  /** Full mesh vertex indices of active soft-tissue vertices */
  private readonly activeGlobalIndices: Uint32Array;
  private readonly activeRegionCodes: Uint8Array;
  private readonly activeMobility: Float32Array;

  /** Compact per-active-vertex simulation buffers (length = activeCount * 3) */
  private readonly simPos: Float32Array;
  private readonly prevPos: Float32Array;
  private readonly vel: Float32Array;
  private readonly restPos: Float32Array;

  /** Structural neighbor edges between active vertices (indexed into compact active array) */
  private readonly edgeA: Uint32Array;
  private readonly edgeB: Uint32Array;
  private readonly edgeRestLen: Float32Array;

  /** Per-lobe volume preservation groups (leftBust, rightBust, leftGlute, rightGlute) */
  private readonly lobes: LobeGroup[];

  /** Internal skeletal collision capsules (thorax_core, pelvis_core) */
  private readonly colliders: InternalCapsule[];

  /** Fast partial normal cache for active soft-tissue triangles */
  private readonly normalCache: PartialNormalCache;

  private support: SoftBodySupportConfig = {
    stiffness: 155,
    damping: 12.0,
    maxDisplacement: 0.024,
    stiffnessMult: 1.0,
    dampingMult: 1.0,
    massScale: 1.05,
    motionScale: 1.04,
    baseSupportScore: 86,
  };

  private touch: ActiveTouch3D = {
    active: false,
    point: [0, 1.2, 0.16],
    normal: [0, 0, 1],
    dragOffset: [0, 0, 0],
    pressure: 0,
    radius: 0.09,
    regionCode: 0,
  };

  private sleeping = false;
  private sleepTimer = 0;
  private lastPeakDisplacement = 0;
  private lastMeanKineticEnergy = 0;

  constructor(params: {
    positions: Float32Array;
    indices: Uint32Array;
    regionIds: Uint8Array;
    mobilityWeights: Float32Array;
    colliders: InternalCapsule[];
  }) {
    const { positions, indices, regionIds, mobilityWeights, colliders } = params;
    this.vertexCount = positions.length / 3;
    this.colliders = colliders.map((c) => ({
      name: c.name,
      a: [c.a[0], c.a[1], c.a[2]],
      b: [c.b[0], c.b[1], c.b[2]],
      radius: c.radius,
    }));

    // 1. Collect active soft-tissue vertices & reverse lookup table
    const globalToLocal = new Int32Array(this.vertexCount).fill(-1);
    const activeList: number[] = [];
    for (let i = 0; i < this.vertexCount; i++) {
      if (regionIds[i] !== REGION_CODE.rigid && mobilityWeights[i] > 0.015) {
        globalToLocal[i] = activeList.length;
        activeList.push(i);
      }
    }

    this.activeCount = activeList.length;
    this.activeGlobalIndices = new Uint32Array(activeList);
    this.activeRegionCodes = new Uint8Array(this.activeCount);
    this.activeMobility = new Float32Array(this.activeCount);

    this.simPos = new Float32Array(this.activeCount * 3);
    this.prevPos = new Float32Array(this.activeCount * 3);
    this.vel = new Float32Array(this.activeCount * 3);
    this.restPos = new Float32Array(this.activeCount * 3);

    for (let li = 0; li < this.activeCount; li++) {
      const gi = activeList[li];
      this.activeRegionCodes[li] = regionIds[gi];
      this.activeMobility[li] = clamp(mobilityWeights[gi], 0, 1);

      const gk = gi * 3;
      const lk = li * 3;
      this.simPos[lk] = positions[gk];
      this.simPos[lk + 1] = positions[gk + 1];
      this.simPos[lk + 2] = positions[gk + 2];
      this.prevPos[lk] = positions[gk];
      this.prevPos[lk + 1] = positions[gk + 1];
      this.prevPos[lk + 2] = positions[gk + 2];
      this.restPos[lk] = positions[gk];
      this.restPos[lk + 1] = positions[gk + 1];
      this.restPos[lk + 2] = positions[gk + 2];
    }

    // 2. Build structural neighbor edges between active soft-tissue vertices & partial normal cache
    const edgeSet = new Set<number>();
    const edgeAList: number[] = [];
    const edgeBList: number[] = [];
    const activeTris: number[] = [];
    const touchedSet = new Set<number>();

    const tryAddEdge = (g1: number, g2: number) => {
      const l1 = globalToLocal[g1];
      const l2 = globalToLocal[g2];
      if (l1 < 0 || l2 < 0 || l1 === l2) return;
      const a = l1 < l2 ? l1 : l2;
      const b = l1 < l2 ? l2 : l1;
      const key = a * 65536 + b;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edgeAList.push(a);
        edgeBList.push(b);
      }
    };

    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t];
      const b = indices[t + 1];
      const c = indices[t + 2];
      if (globalToLocal[a] >= 0 || globalToLocal[b] >= 0 || globalToLocal[c] >= 0) {
        activeTris.push(a, b, c);
        touchedSet.add(a);
        touchedSet.add(b);
        touchedSet.add(c);
        tryAddEdge(a, b);
        tryAddEdge(b, c);
        tryAddEdge(c, a);
      }
    }

    this.edgeA = new Uint32Array(edgeAList);
    this.edgeB = new Uint32Array(edgeBList);
    this.edgeRestLen = new Float32Array(this.edgeA.length);
    this.recomputeRestEdges();

    this.normalCache = {
      triIndices: new Uint32Array(activeTris),
      touchedVertices: new Uint32Array(Array.from(touchedSet)),
    };

    // 3. Build per-lobe volume preservation groups for the 4 primary soft-tissue lobes
    const lobeCodes = [
      REGION_CODE.leftBust,
      REGION_CODE.rightBust,
      REGION_CODE.leftGlute,
      REGION_CODE.rightGlute,
    ];
    this.lobes = [];
    for (const code of lobeCodes) {
      const members: number[] = [];
      for (let li = 0; li < this.activeCount; li++) {
        if (this.activeRegionCodes[li] === code && this.activeMobility[li] > 0.14) {
          members.push(li);
        }
      }
      if (members.length >= 6) {
        const group: LobeGroup = {
          regionCode: code,
          localIndices: new Uint32Array(members),
          restRadius: 0.05,
        };
        group.restRadius = this.measureLobeMeanRadius(group.localIndices, this.restPos);
        this.lobes.push(group);
      }
    }
  }

  private recomputeRestEdges(): void {
    for (let e = 0; e < this.edgeA.length; e++) {
      const ia = this.edgeA[e] * 3;
      const ib = this.edgeB[e] * 3;
      const dx = this.restPos[ib] - this.restPos[ia];
      const dy = this.restPos[ib + 1] - this.restPos[ia + 1];
      const dz = this.restPos[ib + 2] - this.restPos[ia + 2];
      this.edgeRestLen[e] = Math.hypot(dx, dy, dz);
    }
  }

  private measureLobeMeanRadius(localIndices: Uint32Array, buffer: Float32Array): number {
    const n = localIndices.length;
    if (n === 0) return 0.05;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      const k = localIndices[i] * 3;
      cx += buffer[k];
      cy += buffer[k + 1];
      cz += buffer[k + 2];
    }
    cx /= n;
    cy /= n;
    cz /= n;

    let sumR = 0;
    for (let i = 0; i < n; i++) {
      const k = localIndices[i] * 3;
      sumR += Math.hypot(buffer[k] - cx, buffer[k + 1] - cy, buffer[k + 2] - cz);
    }
    return Math.max(0.015, sumR / n);
  }

  public setSupportConfig(config: Partial<SoftBodySupportConfig>): void {
    this.support = { ...this.support, ...config };
    this.wake();
  }

  public wake(): void {
    this.sleeping = false;
    this.sleepTimer = 0;
  }

  public isSleeping(): boolean {
    return this.sleeping;
  }

  public getPeakDisplacement(): number {
    return this.lastPeakDisplacement;
  }

  public getMeanKineticEnergy(): number {
    return this.lastMeanKineticEnergy;
  }

  public getDiagnostics(): {
    activeVertices: number;
    edgeCount: number;
    lobeCount: number;
    peakDisplacementMeters: number;
    meanKineticEnergy: number;
    sleeping: boolean;
    touchActive: boolean;
  } {
    return {
      activeVertices: this.activeCount,
      edgeCount: this.edgeA.length,
      lobeCount: this.lobes.length,
      peakDisplacementMeters: this.lastPeakDisplacement,
      meanKineticEnergy: this.lastMeanKineticEnergy,
      sleeping: this.sleeping,
      touchActive: this.touch.active,
    };
  }

  /**
   * Live support stability percentage [65..99] reflecting real 3D tissue excursion.
   */
  public getLiveStabilityScore(): number {
    const maxAllowed = Math.max(0.012, this.support.maxDisplacement * this.support.motionScale);
    const ratio = clamp(this.lastPeakDisplacement / maxAllowed, 0, 1.2);
    return Math.round(clamp(this.support.baseSupportScore - ratio * 12, 62, 99));
  }

  /**
   * Synchronizes the solver's rest targets when the user changes interactive body size
   * (S -> 2XL or Bust/Hip sliders). Preserves smooth elastic inertia across the morph!
   */
  public syncMorphedRestPositions(
    morphedFullPositions: Float32Array,
    snapImmediately = false,
  ): void {
    for (let li = 0; li < this.activeCount; li++) {
      const gk = this.activeGlobalIndices[li] * 3;
      const lk = li * 3;

      const nx = morphedFullPositions[gk];
      const ny = morphedFullPositions[gk + 1];
      const nz = morphedFullPositions[gk + 2];

      if (snapImmediately) {
        this.simPos[lk] = nx;
        this.simPos[lk + 1] = ny;
        this.simPos[lk + 2] = nz;
        this.prevPos[lk] = nx;
        this.prevPos[lk + 1] = ny;
        this.prevPos[lk + 2] = nz;
        this.vel[lk] = 0;
        this.vel[lk + 1] = 0;
        this.vel[lk + 2] = 0;
      } else {
        // Shift live position smoothly by a fraction of rest delta so sudden morphs feel soft & organic
        const dRestX = nx - this.restPos[lk];
        const dRestY = ny - this.restPos[lk + 1];
        const dRestZ = nz - this.restPos[lk + 2];
        this.simPos[lk] += dRestX * 0.72;
        this.simPos[lk + 1] += dRestY * 0.72;
        this.simPos[lk + 2] += dRestZ * 0.72;
        this.prevPos[lk] = this.simPos[lk];
        this.prevPos[lk + 1] = this.simPos[lk + 1];
        this.prevPos[lk + 2] = this.simPos[lk + 2];
      }

      this.restPos[lk] = nx;
      this.restPos[lk + 1] = ny;
      this.restPos[lk + 2] = nz;
    }

    this.recomputeRestEdges();
    for (const lobe of this.lobes) {
      lobe.restRadius = this.measureLobeMeanRadius(lobe.localIndices, this.restPos);
    }
    this.wake();
  }

  /**
   * Begins a physical 3D touch contact on the mesh surface.
   */
  public beginTouch3D(
    hitPoint: [number, number, number],
    hitNormal: [number, number, number],
    regionCode = 0,
    radius = 0.088,
  ): void {
    const nLen = Math.hypot(hitNormal[0], hitNormal[1], hitNormal[2]) || 1;
    this.touch.active = true;
    this.touch.point = [hitPoint[0], hitPoint[1], hitPoint[2]];
    this.touch.normal = [hitNormal[0] / nLen, hitNormal[1] / nLen, hitNormal[2] / nLen];
    this.touch.dragOffset = [0, 0, 0];
    this.touch.pressure = 0.82;
    this.touch.radius = clamp(radius, 0.045, 0.14);
    this.touch.regionCode = regionCode;
    this.wake();
  }

  /**
   * Updates ongoing 3D physical contact point, tangential drag shear, and contact pressure.
   */
  public updateTouch3D(
    hitPoint: [number, number, number],
    hitNormal: [number, number, number],
    dragDeltaWorld: [number, number, number],
    pressure = 0.88,
  ): void {
    if (!this.touch.active) return;
    const nLen = Math.hypot(hitNormal[0], hitNormal[1], hitNormal[2]) || 1;
    this.touch.point[0] = hitPoint[0];
    this.touch.point[1] = hitPoint[1];
    this.touch.point[2] = hitPoint[2];
    this.touch.normal[0] = hitNormal[0] / nLen;
    this.touch.normal[1] = hitNormal[1] / nLen;
    this.touch.normal[2] = hitNormal[2] / nLen;
    this.touch.pressure = clamp(pressure, 0.1, 1.0);

    // Clamp tangential drag shear to anatomically plausible tissue travel (~2.0 cm)
    const maxDrag = 0.020 * this.support.motionScale;
    this.touch.dragOffset[0] = clamp(this.touch.dragOffset[0] + dragDeltaWorld[0], -maxDrag, maxDrag);
    this.touch.dragOffset[1] = clamp(this.touch.dragOffset[1] + dragDeltaWorld[1], -maxDrag, maxDrag);
    this.touch.dragOffset[2] = clamp(this.touch.dragOffset[2] + dragDeltaWorld[2], -maxDrag, maxDrag);
    this.wake();
  }

  /**
   * Releases physical touch and transfers a subtle, natural follow-through velocity into the contacted lobe.
   */
  public releaseTouch3D(releaseVelWorld: [number, number, number] = [0, 0, 0]): void {
    if (!this.touch.active) return;
    const px = this.touch.point[0];
    const py = this.touch.point[1];
    const pz = this.touch.point[2];
    const r = Math.max(0.05, this.touch.radius * 1.15);
    const invTwoSigmaSq = 1 / (2 * r * r);

    // Subtle recoil impulse capped to realistic tissue velocity (no cartoon slingshot!)
    const vx = clamp(releaseVelWorld[0], -0.45, 0.45) * 0.42;
    const vy = clamp(releaseVelWorld[1], -0.45, 0.45) * 0.42;
    const vz = clamp(releaseVelWorld[2], -0.45, 0.45) * 0.42;

    for (let li = 0; li < this.activeCount; li++) {
      const k = li * 3;
      const dx = this.simPos[k] - px;
      const dy = this.simPos[k + 1] - py;
      const dz = this.simPos[k + 2] - pz;
      const w = Math.exp(-(dx * dx + dy * dy + dz * dz) * invTwoSigmaSq) * this.activeMobility[li];
      if (w > 0.02) {
        this.vel[k] += vx * w;
        this.vel[k + 1] += vy * w;
        this.vel[k + 2] += vz * w;
      }
    }

    this.touch.active = false;
    this.touch.pressure = 0;
    this.touch.dragOffset = [0, 0, 0];
    this.wake();
  }

  /**
   * Applies a localized 3D velocity impulse to selected soft-tissue regions
   * (used by hotspot taps, studio bounce test, and phone shake sensor).
   */
  public applyRegionImpulse(
    regions: number[] | 'all' | 'front' | 'back',
    vx: number,
    vy: number,
    vz: number,
  ): void {
    const allowed = new Set<number>();
    if (regions === 'all') {
      allowed.add(REGION_CODE.leftBust);
      allowed.add(REGION_CODE.rightBust);
      allowed.add(REGION_CODE.leftGlute);
      allowed.add(REGION_CODE.rightGlute);
      allowed.add(REGION_CODE.hip);
    } else if (regions === 'front') {
      allowed.add(REGION_CODE.leftBust);
      allowed.add(REGION_CODE.rightBust);
      allowed.add(REGION_CODE.hip);
    } else if (regions === 'back') {
      allowed.add(REGION_CODE.leftGlute);
      allowed.add(REGION_CODE.rightGlute);
      allowed.add(REGION_CODE.hip);
    } else {
      for (const r of regions) allowed.add(r);
    }

    // Scale impulse subtly by support stiffness so high-support sport bra moves noticeably less
    const stiffFactor = clamp(150 / Math.max(90, this.support.stiffness * this.support.stiffnessMult), 0.55, 1.25);
    const scale = stiffFactor * this.support.motionScale;

    for (let li = 0; li < this.activeCount; li++) {
      const code = this.activeRegionCodes[li];
      if (!allowed.has(code)) continue;
      const w = this.activeMobility[li] * scale;
      // Glutes carry slightly higher tissue firmness than breast tissue
      const regionMult =
        code === REGION_CODE.leftGlute || code === REGION_CODE.rightGlute
          ? 0.86
          : code === REGION_CODE.hip
            ? 0.65
            : 1.0;

      const k = li * 3;
      this.vel[k] += vx * w * regionMult;
      this.vel[k + 1] += vy * w * regionMult;
      this.vel[k + 2] += vz * w * regionMult;
    }
    this.wake();
  }

  /**
   * Advances the 3D XPBD soft-body simulation and writes live deformed 3D vertex positions
   * back into `outFullPositions` (and optionally updates normals on affected triangles).
   */
  public step(
    input: SoftBodyStepInput,
    outFullPositions: Float32Array,
    outFullNormals?: Float32Array,
  ): boolean {
    const dtClamped = clamp(input.dt, 1 / 240, 1 / 24);
    const axBody = input.bodyAccel?.[0] ?? 0;
    const ayBody = input.bodyAccel?.[1] ?? 0;
    const azBody = input.bodyAccel?.[2] ?? 0;
    const yawAccel = input.yawAccel ?? 0;
    const gravityY = input.gravityY ?? -9.81;

    const hasExternalMotion =
      this.touch.active ||
      Math.abs(axBody) > 0.02 ||
      Math.abs(ayBody) > 0.02 ||
      Math.abs(azBody) > 0.02 ||
      Math.abs(yawAccel) > 0.05;

    if (hasExternalMotion) {
      this.wake();
    }

    if (this.sleeping) {
      return false;
    }

    const substeps = Math.max(1, Math.min(3, input.substeps ?? 2));
    const h = dtClamped / substeps;
    const h2 = h * h;

    // Derive physically grounded XPBD compliance from catalog garment support & body mass
    // Higher stiffness => lower compliance => subtler, firmer support!
    const effStiffness = clamp(
      this.support.stiffness * this.support.stiffnessMult,
      95,
      360,
    );
    const effDamping = clamp(
      this.support.damping * this.support.dampingMult,
      8.5,
      26,
    );
    const massScale = clamp(this.support.massScale, 0.72, 1.6);
    const motionScale = clamp(this.support.motionScale, 0.8, 1.38);

    // Viscoelastic tether compliance (alpha_tether) & structural skin edge compliance (alpha_edge)
    // Calibrated to physiological soft-tissue resonance (~4-5 Hz) so gravity (-9.81 m/s^2) creates
    // a natural ~2.5-4.5 mm standing weight settle and impulses/touch show clearly visible,
    // moderately damped follow-through with zero rubbery ringing.
    const baseTetherStiffness = effStiffness * 7.2; // N/m equivalent per unit tissue mass
    const edgeStiffness = 440; // local dermis cohesion
    const maxDispGlobal = clamp(this.support.maxDisplacement * motionScale, 0.015, 0.032);

    // Moderate viscoelastic velocity damping (zeta ~ 0.50 - 0.60)
    const velDampFactor = Math.exp(-effDamping * 0.56 * h);

    // Gravity subtle anatomical compliance scale (rest mesh already encodes natural standing shape,
    // so dynamic gravity adds subtle weight load ~0.26g rather than double-sagging the sculpted mesh)
    const dynGravityY = gravityY * 0.26 * (0.85 + (massScale - 1.0) * 0.55);

    const nActive = this.activeCount;
    const nEdges = this.edgeA.length;

    for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
      // --- 1. Predict Positions (Symplectic Euler + Inertia + Gravity) ---
      for (let li = 0; li < nActive; li++) {
        const k = li * 3;
        const mob = this.activeMobility[li];
        const px = this.simPos[k];
        const py = this.simPos[k + 1];
        const pz = this.simPos[k + 2];

        this.prevPos[k] = px;
        this.prevPos[k + 1] = py;
        this.prevPos[k + 2] = pz;

        // Inertial force from body linear acceleration (-a_body) and yaw spin (-alpha x r)
        const inertX = (-axBody + yawAccel * pz) * mob * 0.85;
        const inertY = (-ayBody + dynGravityY) * mob;
        const inertZ = (-azBody - yawAccel * px) * mob * 0.85;

        this.vel[k] = (this.vel[k] + inertX * h) * velDampFactor;
        this.vel[k + 1] = (this.vel[k + 1] + inertY * h) * velDampFactor;
        this.vel[k + 2] = (this.vel[k + 2] + inertZ * h) * velDampFactor;

        this.simPos[k] = px + this.vel[k] * h;
        this.simPos[k + 1] = py + this.vel[k + 1] * h;
        this.simPos[k + 2] = pz + this.vel[k + 2] * h;
      }

      // --- 2. Direct Physical 3D Touch Indentation, Radial Volume Bulge & Tangential Shear ---
      if (this.touch.active && this.touch.pressure > 0.01) {
        const tx = this.touch.point[0];
        const ty = this.touch.point[1];
        const tz = this.touch.point[2];
        const nx = this.touch.normal[0];
        const ny = this.touch.normal[1];
        const nz = this.touch.normal[2];
        const dragX = this.touch.dragOffset[0];
        const dragY = this.touch.dragOffset[1];
        const dragZ = this.touch.dragOffset[2];
        const r = this.touch.radius;
        const rSq = r * r;
        const invTwoSigmaSq = 1 / (2 * rSq);
        const indentDepth = 0.021 * this.touch.pressure * motionScale;

        for (let li = 0; li < nActive; li++) {
          const k = li * 3;
          const rx = this.restPos[k];
          const ry = this.restPos[k + 1];
          const rz = this.restPos[k + 2];
          const dx = rx - tx;
          const dy = ry - ty;
          const dz = rz - tz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > rSq * 5.8) continue;

          const mob = this.activeMobility[li];
          const falloff = Math.exp(-d2 * invTwoSigmaSq);
          // Volume-conserving surrounding dimple ring: tissue directly under contact indents inward,
          // while adjacent tissue at ~1.05r..1.85r displaces subtly outward to preserve soft-tissue volume!
          const normR = Math.sqrt(d2) / r;
          const ringBulge =
            normR > 0.62 && normR < 2.2
              ? Math.exp(-Math.pow((normR - 1.24) / 0.44, 2)) * 0.24 * mob
              : 0;

          const wIndent = falloff * (0.28 + mob * 0.72);
          if (wIndent < 0.01 && ringBulge < 0.005) continue;

          const netNormalDisp = (-indentDepth * wIndent) + (indentDepth * ringBulge);
          const targetX = rx + nx * netNormalDisp + dragX * wIndent;
          const targetY = ry + ny * netNormalDisp + dragY * wIndent;
          const targetZ = rz + nz * netNormalDisp + dragZ * wIndent;

          const blend = clamp(0.60 * Math.max(wIndent, ringBulge * 1.4), 0, 0.78);
          this.simPos[k] += (targetX - this.simPos[k]) * blend;
          this.simPos[k + 1] += (targetY - this.simPos[k + 1]) * blend;
          this.simPos[k + 2] += (targetZ - this.simPos[k + 2]) * blend;
        }
      }

      // --- 3. XPBD Elastic Tether Constraints (Anchored to Live Morphed Rest Shape) ---
      for (let li = 0; li < nActive; li++) {
        const k = li * 3;
        const mob = this.activeMobility[li];
        const code = this.activeRegionCodes[li];

        // Glutes have denser muscle backing than adipose breast tissue; hips are more taut
        const regionStiffMult =
          code === REGION_CODE.leftGlute || code === REGION_CODE.rightGlute
            ? 1.24
            : code === REGION_CODE.hip
              ? 1.65
              : 1.0;

        // Effective mass scales with mobility and body size
        const m = massScale * (0.35 + mob * 0.85);
        const invM = 1 / m;
        // Less mobile perimeter vertices are stiffer -> seamless blend into rigid anatomy
        const localK = baseTetherStiffness * regionStiffMult * (2.6 - mob * 1.65);
        const alpha = 1 / Math.max(1e-3, localK * h2);
        const corrFactor = invM / (invM + alpha);

        this.simPos[k] += (this.restPos[k] - this.simPos[k]) * corrFactor;
        this.simPos[k + 1] += (this.restPos[k + 1] - this.simPos[k + 1]) * corrFactor;
        this.simPos[k + 2] += (this.restPos[k + 2] - this.simPos[k + 2]) * corrFactor;
      }

      // --- 4. XPBD Structural Neighbor Distance Constraints (Distributes Pressure Across Mesh) ---
      const alphaEdge = 1 / (edgeStiffness * h2);
      for (let e = 0; e < nEdges; e++) {
        const a = this.edgeA[e];
        const b = this.edgeB[e];
        const ia = a * 3;
        const ib = b * 3;

        const dx = this.simPos[ib] - this.simPos[ia];
        const dy = this.simPos[ib + 1] - this.simPos[ia + 1];
        const dz = this.simPos[ib + 2] - this.simPos[ia + 2];
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;

        const restLen = this.edgeRestLen[e];
        const cVal = dist - restLen;
        if (Math.abs(cVal) < 1e-6) continue;

        const wA = 0.25 + this.activeMobility[a] * 0.75;
        const wB = 0.25 + this.activeMobility[b] * 0.75;
        const denom = wA + wB + alphaEdge;
        const lambda = -cVal / denom;
        const invDist = 1 / dist;
        const nx = dx * invDist;
        const ny = dy * invDist;
        const nz = dz * invDist;

        // Moderate relaxation (0.45) prevents over-stiffening while keeping surface silky smooth
        const relax = 0.45;
        this.simPos[ia] -= nx * lambda * wA * relax;
        this.simPos[ia + 1] -= ny * lambda * wA * relax;
        this.simPos[ia + 2] -= nz * lambda * wA * relax;

        this.simPos[ib] += nx * lambda * wB * relax;
        this.simPos[ib + 1] += ny * lambda * wB * relax;
        this.simPos[ib + 2] += nz * lambda * wB * relax;
      }

      // --- 5. Per-Lobe 3D Volume Preservation (Inward Compression -> Radial Tissue Bulge) ---
      for (let l = 0; l < this.lobes.length; l++) {
        const lobe = this.lobes[l];
        const members = lobe.localIndices;
        const mLen = members.length;

        let cx = 0;
        let cy = 0;
        let cz = 0;
        for (let i = 0; i < mLen; i++) {
          const k = members[i] * 3;
          cx += this.simPos[k];
          cy += this.simPos[k + 1];
          cz += this.simPos[k + 2];
        }
        cx /= mLen;
        cy /= mLen;
        cz /= mLen;

        let sumR = 0;
        for (let i = 0; i < mLen; i++) {
          const k = members[i] * 3;
          sumR += Math.hypot(this.simPos[k] - cx, this.simPos[k + 1] - cy, this.simPos[k + 2] - cz);
        }
        const liveRadius = sumR / mLen;
        const radiusError = lobe.restRadius - liveRadius;

        // Only expand/restore gently when volumetric compression or expansion exceeds 0.15 mm
        if (Math.abs(radiusError) > 0.00015) {
          const bulge = clamp(radiusError * 0.42, -0.004, 0.0055);
          for (let i = 0; i < mLen; i++) {
            const li = members[i];
            const k = li * 3;
            const vx = this.simPos[k] - cx;
            const vy = this.simPos[k + 1] - cy;
            const vz = this.simPos[k + 2] - cz;
            const len = Math.hypot(vx, vy, vz);
            if (len < 1e-5) continue;
            const w = this.activeMobility[li];
            const push = (bulge * w) / len;
            this.simPos[k] += vx * push;
            this.simPos[k + 1] += vy * push;
            this.simPos[k + 2] += vz * push;
          }
        }
      }

      // --- 6. Internal Skeletal Capsule Collision & Max Displacement Safety Clamp ---
      for (let li = 0; li < nActive; li++) {
        const k = li * 3;
        const code = this.activeRegionCodes[li];

        // Project strictly outside anatomically matched bony capsules (thorax for breasts, pelvis for glutes)
        for (let c = 0; c < this.colliders.length; c++) {
          const cap = this.colliders[c];
          const isThorax = cap.name === 'thorax_core';
          const isPelvis = cap.name === 'pelvis_core';
          if (isThorax && code !== REGION_CODE.leftBust && code !== REGION_CODE.rightBust) continue;
          if (isPelvis && code !== REGION_CODE.leftGlute && code !== REGION_CODE.rightGlute) continue;
          projectOutsideCapsule(
            this.simPos[k],
            this.simPos[k + 1],
            this.simPos[k + 2],
            cap,
            this.simPos,
            k,
          );
        }

        // Clamp maximum anatomical displacement from morphed rest position
        const dx = this.simPos[k] - this.restPos[k];
        const dy = this.simPos[k + 1] - this.restPos[k + 1];
        const dz = this.simPos[k + 2] - this.restPos[k + 2];
        const disp = Math.hypot(dx, dy, dz);
        const cap = maxDispGlobal * (0.35 + this.activeMobility[li] * 0.65);
        if (disp > cap && disp > 1e-6) {
          const s = cap / disp;
          this.simPos[k] = this.restPos[k] + dx * s;
          this.simPos[k + 1] = this.restPos[k + 1] + dy * s;
          this.simPos[k + 2] = this.restPos[k + 2] + dz * s;
        }

        // --- 7. XPBD Velocity Derivation ---
        const invH = 1 / h;
        this.vel[k] = clamp((this.simPos[k] - this.prevPos[k]) * invH, -1.2, 1.2);
        this.vel[k + 1] = clamp((this.simPos[k + 1] - this.prevPos[k + 1]) * invH, -1.2, 1.2);
        this.vel[k + 2] = clamp((this.simPos[k + 2] - this.prevPos[k + 2]) * invH, -1.2, 1.2);
      }
    }

    // --- 8. Commit Deformed Positions Back to Main 3D Vertex Buffer & Measure Energy ---
    let peakDisp = 0;
    let sumVelSq = 0;
    for (let li = 0; li < nActive; li++) {
      const gk = this.activeGlobalIndices[li] * 3;
      const lk = li * 3;

      const x = this.simPos[lk];
      const y = this.simPos[lk + 1];
      const z = this.simPos[lk + 2];
      outFullPositions[gk] = x;
      outFullPositions[gk + 1] = y;
      outFullPositions[gk + 2] = z;

      const disp = Math.hypot(
        x - this.restPos[lk],
        y - this.restPos[lk + 1],
        z - this.restPos[lk + 2],
      );
      if (disp > peakDisp) peakDisp = disp;

      const vx = this.vel[lk];
      const vy = this.vel[lk + 1];
      const vz = this.vel[lk + 2];
      sumVelSq += vx * vx + vy * vy + vz * vz;
    }

    this.lastPeakDisplacement = peakDisp;
    this.lastMeanKineticEnergy = nActive > 0 ? (0.5 * sumVelSq) / nActive : 0;

    // --- 9. Fast Partial Normal Recomputation on Affected Soft-Tissue Triangles ---
    if (outFullNormals) {
      this.recomputeActiveNormals(outFullPositions, outFullNormals);
    }

    // --- 10. Automatic Sleep Detection (Phase 7 Efficiency) ---
    if (!hasExternalMotion && this.lastMeanKineticEnergy < 1.2e-5) {
      this.sleepTimer += dtClamped;
      if (this.sleepTimer > 0.45) {
        this.sleeping = true;
      }
    } else {
      this.sleepTimer = 0;
    }

    return true;
  }

  /**
   * Recomputes smooth area-weighted normals strictly on triangles touching active soft-tissue vertices.
   */
  private recomputeActiveNormals(positions: Float32Array, normals: Float32Array): void {
    const touched = this.normalCache.touchedVertices;
    const tris = this.normalCache.triIndices;

    for (let i = 0; i < touched.length; i++) {
      const k = touched[i] * 3;
      normals[k] = 0;
      normals[k + 1] = 0;
      normals[k + 2] = 0;
    }

    for (let i = 0; i < tris.length; i += 3) {
      const ia = tris[i] * 3;
      const ib = tris[i + 1] * 3;
      const ic = tris[i + 2] * 3;

      const ax = positions[ia];
      const ay = positions[ia + 1];
      const az = positions[ia + 2];

      const abx = positions[ib] - ax;
      const aby = positions[ib + 1] - ay;
      const abz = positions[ib + 2] - az;

      const acx = positions[ic] - ax;
      const acy = positions[ic + 1] - ay;
      const acz = positions[ic + 2] - az;

      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;

      normals[ia] += nx;
      normals[ia + 1] += ny;
      normals[ia + 2] += nz;

      normals[ib] += nx;
      normals[ib + 1] += ny;
      normals[ib + 2] += nz;

      normals[ic] += nx;
      normals[ic + 1] += ny;
      normals[ic + 2] += nz;
    }

    for (let i = 0; i < touched.length; i++) {
      const k = touched[i] * 3;
      const nx = normals[k];
      const ny = normals[k + 1];
      const nz = normals[k + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        const inv = 1 / len;
        normals[k] = nx * inv;
        normals[k + 1] = ny * inv;
        normals[k + 2] = nz * inv;
      } else {
        normals[k] = 0;
        normals[k + 1] = 0;
        normals[k + 2] = 1;
      }
    }
  }
}
