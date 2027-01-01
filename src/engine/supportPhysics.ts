import type { MotionModeId } from '../data/catalog';

export interface SpringNodeState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface RippleNodeState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface LocalTouchSpring {
  /** Active touch anchor in normalized photo UV coordinates */
  u: number;
  v: number;
  /** Whether the user is currently holding/dragging */
  active: boolean;
  /** Tangential skin/tissue shear displacement under contact */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Target tangential shear while hand/pointer drags */
  targetX: number;
  targetY: number;
  /** Normal viscoelastic compression depth (0..1) under physical contact */
  compression: number;
  compressionVel: number;
  /** Smoothed contact pressure (0..1) used for volume distribution & subtle shading */
  pressure: number;
  targetPressure: number;
}

export interface BodyShakeState {
  x: number;
  y: number;
  tilt: number;
  vx: number;
  vy: number;
  vtilt: number;
  /** Current body-frame linear & angular acceleration driving Newtonian tissue inertia */
  ax: number;
  ay: number;
  atilt: number;
}

export interface FabricResponseState {
  /** Live fabric tensile strain on left breast/glute garment cup or panel (0..1) */
  tensionL: number;
  /** Live fabric tensile strain on right breast/glute garment cup or panel (0..1) */
  tensionR: number;
  /** Local fabric compression under touch/contact (0..1) */
  compression: number;
  /** Subtle elastic band micro-yield following adjacent tissue tension (-1..1) */
  bandYieldY: number;
  bandYieldX: number;
}

export interface SupportPhysicsState {
  /** Primary left soft-body mass node (left breast on front view, left glute on back view) */
  left: SpringNodeState;
  /** Primary right soft-body mass node (right breast on front view, right glute on back view) */
  right: SpringNodeState;
  /** Restrained secondary viscoelastic surface settle trailing left primary mass */
  leftRipple: RippleNodeState;
  /** Restrained secondary viscoelastic surface settle trailing right primary mass */
  rightRipple: RippleNodeState;
  /** Volume-conserving squash/stretch factor (+ widens horizontally, - elongates vertically) */
  squashL: number;
  squashR: number;
  /** Subtle static-plus-postural gravitational sag offset (negative Y = downward weight) */
  gravitySagY: number;
  gravityShiftX: number;
  /** Coupled lower/hip mass node for restrained anatomical follow-through */
  hip: SpringNodeState;
  /** Viscoelastic contact compression & tangential shear spring */
  touch: LocalTouchSpring;
  /** Physical body motion/shake frame driving true inertial lag */
  bodyShake: BodyShakeState;
  /** Real-time underwear/swimwear fabric tension, stretching, and contact state */
  fabric: FabricResponseState;
  torsoSway: number;
  torsoSwayVel: number;
  breathPhase: number;
  motionPhase: number;
  peakDisplacement: number;
  testCount: number;
}

export interface SupportSpringParams {
  stiffness: number;
  damping: number;
  maxDisplacement: number;
  /** Backside glutes have firmer muscular backing + deeper compressive recoil */
  isBackView?: boolean;
  /** Anatomical soft-tissue mass multiplier (0.75 slim -> 1.55 chubby) */
  massScale?: number;
  /** Optional external body turn/posture angle in radians (rotates local gravity vector) */
  bodyYaw?: number;
  /** Optional external body angular acceleration (excites inertial follow-through on turn) */
  bodyYawAcc?: number;
}

export function createInitialPhysicsState(): SupportPhysicsState {
  return {
    left: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    right: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    leftRipple: { x: 0, y: 0, vx: 0, vy: 0 },
    rightRipple: { x: 0, y: 0, vx: 0, vy: 0 },
    squashL: 0,
    squashR: 0,
    gravitySagY: 0,
    gravityShiftX: 0,
    hip: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    touch: {
      u: 0.5,
      v: 0.5,
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      targetX: 0,
      targetY: 0,
      compression: 0,
      compressionVel: 0,
      pressure: 0,
      targetPressure: 0,
    },
    bodyShake: { x: 0, y: 0, tilt: 0, vx: 0, vy: 0, vtilt: 0, ax: 0, ay: 0, atilt: 0 },
    fabric: {
      tensionL: 0,
      tensionR: 0,
      compression: 0,
      bandYieldY: 0,
      bandYieldX: 0,
    },
    torsoSway: 0,
    torsoSwayVel: 0,
    breathPhase: 0,
    motionPhase: 0,
    peakDisplacement: 0,
    testCount: 0,
  };
}

export function clampDisplacement(node: SpringNodeState, maxDisp: number): void {
  const lenSq = node.x * node.x + node.y * node.y + node.z * node.z;
  const maxSq = maxDisp * maxDisp;
  if (lenSq > maxSq && lenSq > 0) {
    const scale = maxDisp / Math.sqrt(lenSq);
    node.x *= scale;
    node.y *= scale;
    node.z *= scale;
  }
}

export function applyImpulse(
  state: SupportPhysicsState,
  ix: number,
  iy: number,
  iz: number,
  asymmetry = 0.12,
): void {
  const lFactor = 1 + asymmetry;
  const rFactor = 1 - asymmetry;

  state.left.vx += ix * lFactor;
  state.left.vy += iy * (1 + asymmetry * 0.5);
  state.left.vz += iz * (1 + asymmetry * 0.35);

  state.right.vx += ix * rFactor;
  state.right.vy += iy * (1 - asymmetry * 0.5);
  state.right.vz += iz * (1 - asymmetry * 0.35);

  // Subtle viscoelastic trailing surface settle (never cartoonish wobble)
  state.leftRipple.vx += ix * lFactor * 0.15;
  state.leftRipple.vy += iy * lFactor * 0.14;
  state.rightRipple.vx += ix * rFactor * 0.15;
  state.rightRipple.vy += iy * rFactor * 0.14;

  state.hip.vx += ix * 0.22;
  state.hip.vy += iy * 0.18;
  state.hip.vz += iz * 0.14;

  state.torsoSwayVel += ix * 0.1;
  state.testCount += 1;
}

/**
 * Applies a realistic physical body motion / shake impulse.
 * Moves the body frame slightly while soft tissue lags behind via Newtonian inertia
 * (F_inertia = -m * a_body), then settles gradually under moderate damping.
 */
export function applyRealisticShake(
  state: SupportPhysicsState,
  dirX: number,
  dirY: number,
  intensity = 1,
): void {
  const s = Math.max(0.25, Math.min(1.5, intensity));
  // Subtle physical body/posture shift + micro-tilt
  state.bodyShake.vx += dirX * 0.145 * s;
  state.bodyShake.vy += dirY * 0.105 * s;
  state.bodyShake.vtilt += -dirX * 0.105 * s;

  // Immediate inertial reaction opposite to sudden body acceleration
  applyImpulse(
    state,
    -dirX * 0.2 * s,
    -Math.abs(dirY) * 0.19 * s - 0.05 * s,
    0.03 * s,
    dirX >= 0 ? 0.14 : -0.14,
  );
}

/**
 * Begins physical contact on soft tissue at normalized UV coordinates (u, v).
 * Tissue compresses gently under contact and distributes pressure radially.
 */
export function beginTouchInteraction(
  state: SupportPhysicsState,
  u: number,
  v: number,
): void {
  state.touch.u = u;
  state.touch.v = v;
  state.touch.active = true;
  state.touch.targetX = 0;
  state.touch.targetY = 0;
  state.touch.targetPressure = 0.72;
}

/**
 * Updates tangential skin/tissue shear & compressive load while contact is held.
 */
export function updateTouchInteraction(
  state: SupportPhysicsState,
  pullX: number,
  pullY: number,
  maxPull = 0.024,
): void {
  const len = Math.hypot(pullX, pullY);
  const scale = len > maxPull && len > 0 ? maxPull / len : 1;
  state.touch.targetX = pullX * scale;
  state.touch.targetY = pullY * scale;
  // Slightly deeper natural contact compression as hand presses and glides
  state.touch.targetPressure = Math.min(0.92, 0.72 + (len / Math.max(0.001, maxPull)) * 0.18);
}

/**
 * Releases physical contact with anatomically plausible viscoelastic recovery:
 * gentle recoil followed by a gradual, moderately damped return to original shape.
 */
export function releaseTouchInteraction(
  state: SupportPhysicsState,
  releaseVelX: number,
  releaseVelY: number,
  side: 'left' | 'right' | 'both',
): void {
  state.touch.active = false;
  state.touch.targetX = 0;
  state.touch.targetY = 0;
  state.touch.targetPressure = 0;

  // Restrained elastic recovery (moderate damping — avoids rubbery snapback)
  state.touch.vx += releaseVelX * 0.45 - state.touch.x * 5.8;
  state.touch.vy += releaseVelY * 0.45 - state.touch.y * 5.8;

  const asym = side === 'left' ? 0.54 : side === 'right' ? -0.54 : 0.1;
  applyImpulse(
    state,
    releaseVelX * 0.36 - state.touch.x * 3.1,
    releaseVelY * 0.36 - state.touch.y * 3.1 - 0.04,
    0.03,
    asym,
  );
}

interface NodeStepOut {
  ax: number;
  ay: number;
  fabricTension: number;
}

/**
 * Steps a single soft-tissue mass node with:
 *  - Real mass & inertia (F = m * a)
 *  - Gravitational weight equilibrium (rest sag proportional to mass / support stiffness)
 *  - Fabric collision & progressive tensile containment (underwear resists over-stretching)
 *  - Moderate viscoelastic damping (zeta ~ 0.48-0.62 -> subtle natural settle, never cartoon bounce)
 */
function stepMassInertiaNode(
  node: SpringNodeState,
  restX: number,
  restY: number,
  restZ: number,
  mass: number,
  tissueStiffness: number,
  fabricCollisionStiffness: number,
  damping: number,
  dt: number,
  maxDisp: number,
  extForceX: number,
  extForceY: number,
): NodeStepOut {
  const dx = node.x - restX;
  const dy = node.y - restY;
  const dz = node.z - restZ;

  // Soft-body elasticity + progressive fabric collision containment
  // Near rest: soft biological tissue elasticity. Beyond fabric slack (~38% of maxDisp): underwear fabric engages tautly!
  const dispMag = Math.hypot(dx, dy);
  const fabricSlack = maxDisp * 0.36;
  const fabricOver = Math.max(0, dispMag - fabricSlack);
  const fabricRatio = Math.min(1, fabricOver / Math.max(0.004, maxDisp - fabricSlack));

  // Smooth quadratic fabric tension engagement (mimics woven/knit fabric stress-strain curve)
  const fabricGain = fabricRatio * fabricRatio;
  const effStiffX = tissueStiffness + fabricCollisionStiffness * fabricGain;
  // Subtle gravitational asymmetry: downward weight meets fabric underband collision firmly; upward motion meets upper cup
  const effStiffY =
    (dy < 0 ? tissueStiffness * 0.94 : tissueStiffness * 1.08) +
    fabricCollisionStiffness * fabricGain * (dy < 0 ? 1.18 : 1.0);

  // Strain-rate dependent viscoelastic damping (slightly firmer damping as fabric pulls taut)
  const effDamp = damping * (1 + fabricGain * 0.32);

  const fx = -effStiffX * dx - effDamp * node.vx + extForceX;
  const fy = -effStiffY * dy - effDamp * node.vy + extForceY;
  const fz = -tissueStiffness * dz - damping * node.vz;

  const invMass = 1 / Math.max(0.55, mass);
  const ax = fx * invMass;
  const ay = fy * invMass;
  const az = fz * invMass;

  // Semi-implicit Euler integration (unconditionally energy-stable at 120Hz substeps)
  node.vx += ax * dt;
  node.vy += ay * dt;
  node.vz += az * dt;

  node.x += node.vx * dt;
  node.y += node.vy * dt;
  node.z += node.vz * dt;

  clampDisplacement(node, maxDisp);

  return {
    ax,
    ay,
    fabricTension: Math.min(1, Math.hypot(node.x, node.y) / Math.max(0.008, maxDisp) * 0.65 + fabricGain * 0.35),
  };
}

function stepRippleNode(
  ripple: RippleNodeState,
  primaryAx: number,
  primaryAy: number,
  stiffness: number,
  damping: number,
  dt: number,
  maxRipple: number,
): void {
  // Restrained secondary tissue shear wave excited by primary acceleration
  const driveX = -primaryAx * 0.0012;
  const driveY = -primaryAy * 0.0014;

  const rx = -stiffness * (ripple.x - driveX) - damping * ripple.vx;
  const ry = -stiffness * (ripple.y - driveY) - damping * ripple.vy;

  ripple.vx += rx * dt;
  ripple.vy += ry * dt;
  ripple.x += ripple.vx * dt;
  ripple.y += ripple.vy * dt;

  const len = Math.hypot(ripple.x, ripple.y);
  if (len > maxRipple && len > 0) {
    const s = maxRipple / len;
    ripple.x *= s;
    ripple.y *= s;
  }
}

/**
 * Advances the anatomically realistic soft-body simulation for breast, buttock, and underwear fabric.
 * Simulates real mass, Newtonian inertia (-m * a_body), gravity/posture weight, viscoelastic
 * contact compression & pressure distribution, moderate damping, and fabric collision containment.
 */
export function stepSupportPhysics(
  state: SupportPhysicsState,
  params: SupportSpringParams,
  motionMode: MotionModeId,
  rawDt: number,
): number {
  const clampedDt = Math.min(Math.max(rawDt, 0), 0.1);
  if (clampedDt === 0) return 0;

  const subSteps = Math.max(1, Math.ceil(clampedDt / (1 / 120)));
  const dt = clampedDt / subSteps;

  // Anatomical effective tissue mass (kg-normalized: 0.72 slim -> 1.48 full/chubby)
  const massScale = Math.max(0.72, Math.min(1.52, params.massScale ?? 1.0));
  // Backside glutes have slightly higher mass backed by firm gluteal musculature
  const tissueMass = params.isBackView ? Math.pow(massScale, 0.78) * 1.12 : Math.pow(massScale, 0.72);

  // Split total garment stiffness into soft-body elasticity + fabric collision containment
  const baseK = params.isBackView ? params.stiffness * 1.04 : params.stiffness;
  const tissueK = baseK * 0.76;
  const fabricCollisionK = baseK * 0.85;

  // Moderate biomechanical damping (zeta ~ 0.50-0.62 -> crisp, natural gradual settling, zero rubber bounce)
  const criticalC = 2 * Math.sqrt(tissueK * tissueMass);
  const targetZeta = params.isBackView ? 0.58 : 0.52;
  const naturalC = Math.max(params.damping, criticalC * targetZeta);

  const couplingK = tissueK * (params.isBackView ? 0.14 : 0.11);

  // Secondary surface motion: restrained and moderately damped
  const rippleK = tissueK * 2.35;
  const rippleC = naturalC * 1.05;

  // Gravitational weight sag: realistic downward pull balanced by garment support stiffness
  // High-support sport bra (stiffness ~235) holds weight higher; light lounge/bikini (~128) allows subtle natural gravity weight
  const gravityG = params.isBackView ? 0.42 : 0.82;
  const targetGravSagY = -Math.min(
    params.maxDisplacement * 0.24,
    (tissueMass * gravityG) / Math.max(95, baseK * 1.2),
  );

  let maxStepDisp = 0;

  for (let i = 0; i < subSteps; i++) {
    state.breathPhase += dt * 1.38;

    // 1. Step physical body motion / shake frame (computes real body acceleration for inertial lag)
    const bs = state.bodyShake;
    const bsAx = -185 * bs.x - 19.5 * bs.vx;
    const bsAy = -200 * bs.y - 20.5 * bs.vy;
    const bsAt = -165 * bs.tilt - 18.0 * bs.vtilt;
    bs.ax = bsAx;
    bs.ay = bsAy;
    bs.atilt = bsAt;

    bs.vx += bsAx * dt;
    bs.vy += bsAy * dt;
    bs.vtilt += bsAt * dt;
    bs.x = Math.max(-0.015, Math.min(0.015, bs.x + bs.vx * dt));
    bs.y = Math.max(-0.012, Math.min(0.012, bs.y + bs.vy * dt));
    bs.tilt = Math.max(-0.014, Math.min(0.014, bs.tilt + bs.vtilt * dt));

    // Gravity follows body tilt / posture angle smoothly
    const postureTilt = bs.tilt + (params.bodyYaw ?? 0) * 0.045;
    const targetGravX = Math.sin(postureTilt) * Math.abs(targetGravSagY) * 1.8;
    const gRate = 1 - Math.exp(-dt * 12);
    state.gravitySagY += (targetGravSagY - state.gravitySagY) * gRate;
    state.gravityShiftX += (targetGravX - state.gravityShiftX) * gRate;

    // 2. Newtonian inertial force from body shake + body turn acceleration (F = -m * a_body)
    const yawInertiaX = -(params.bodyYawAcc ?? 0) * tissueMass * 0.0085;
    const inertiaFX = -tissueMass * bsAx * 0.095 + yawInertiaX;
    const inertiaFY = -tissueMass * bsAy * 0.115;

    // 3. Natural gait/stride body motion (vertical heel-strike deceleration + gentle hip sway)
    let driveX = 0;
    let driveY = 0;
    let driveZ = 0;
    let swayDrive = 0;

    if (motionMode === 'walk') {
      state.motionPhase += dt * 5.9;
      driveY = Math.sin(state.motionPhase * 2) * (params.isBackView ? 0.0054 : 0.0046);
      driveX = Math.sin(state.motionPhase) * (params.isBackView ? 0.0038 : 0.0028);
      driveZ = Math.cos(state.motionPhase * 2) * 0.0016;
      swayDrive = Math.sin(state.motionPhase) * (params.isBackView ? 0.018 : 0.013);
    } else if (motionMode === 'stride') {
      state.motionPhase += dt * 9.4;
      driveY = Math.sin(state.motionPhase * 2) * (params.isBackView ? 0.0125 : 0.0118);
      driveX = Math.sin(state.motionPhase) * (params.isBackView ? 0.0076 : 0.0064);
      driveZ = Math.cos(state.motionPhase * 2) * 0.0038;
      swayDrive = Math.sin(state.motionPhase) * (params.isBackView ? 0.03 : 0.024);
    }

    const phaseAmp = params.isBackView ? 0.0038 : 0.0022;
    const altY = motionMode === 'still' ? 0 : Math.sin(state.motionPhase) * phaseAmp;

    // Gentle anatomical cross-side coupling (fascia & bra bridge / gluteal fold transfer)
    const coupleLX = (state.right.x - state.left.x) * couplingK;
    const coupleLY = (state.right.y - state.left.y) * couplingK;
    const coupleRX = -coupleLX;
    const coupleRY = -coupleLY;

    // Subtle natural pendular chest-wall arc
    const arcLX = -state.left.y * tissueK * 0.04;
    const arcRX = state.right.y * tissueK * 0.04;

    const outL = stepMassInertiaNode(
      state.left,
      driveX,
      driveY + altY,
      driveZ,
      tissueMass,
      tissueK,
      fabricCollisionK,
      naturalC,
      dt,
      params.maxDisplacement,
      coupleLX + arcLX + inertiaFX,
      coupleLY + inertiaFY,
    );
    const outR = stepMassInertiaNode(
      state.right,
      driveX,
      driveY - altY,
      driveZ,
      tissueMass,
      tissueK,
      fabricCollisionK,
      naturalC,
      dt,
      params.maxDisplacement,
      coupleRX + arcRX + inertiaFX,
      coupleRY + inertiaFY,
    );

    // 4. Restrained secondary surface settle
    const maxRip = params.maxDisplacement * 0.22;
    stepRippleNode(state.leftRipple, outL.ax, outL.ay, rippleK, rippleC, dt, maxRip);
    stepRippleNode(state.rightRipple, outR.ax, outR.ay, rippleK, rippleC, dt, maxRip);

    // 5. Volume-conserving subtle squash/stretch during vertical deceleration
    const targetSquashL = Math.max(-0.075, Math.min(0.075, state.left.y * 1.15 + outL.ay * 0.006));
    const targetSquashR = Math.max(-0.075, Math.min(0.075, state.right.y * 1.15 + outR.ay * 0.006));
    const sqRate = 1 - Math.exp(-dt * 16);
    state.squashL += (targetSquashL - state.squashL) * sqRate;
    state.squashR += (targetSquashR - state.squashR) * sqRate;

    // 6. Restrained hip follow-through
    stepMassInertiaNode(
      state.hip,
      driveX * 0.55,
      driveY * 0.45,
      driveZ,
      tissueMass * 1.15,
      tissueK * 0.96,
      fabricCollisionK * 0.75,
      naturalC * 1.12,
      dt,
      params.maxDisplacement * 0.55,
      inertiaFX * 0.35,
      inertiaFY * 0.3,
    );

    // 7. Viscoelastic physical contact compression & tangential shear recovery
    // Kelvin-Voigt contact model: compresses smoothly under hand, distributes pressure, gradually recovers original shape
    const touchK = state.touch.active ? 280 : tissueK * 1.05;
    const touchC = state.touch.active ? 28 : naturalC * 1.18;
    const tax = -touchK * (state.touch.x - state.touch.targetX) - touchC * state.touch.vx;
    const tay = -touchK * (state.touch.y - state.touch.targetY) - touchC * state.touch.vy;
    state.touch.vx += tax * dt;
    state.touch.vy += tay * dt;
    state.touch.x += state.touch.vx * dt;
    state.touch.y += state.touch.vy * dt;

    const tMag = Math.hypot(state.touch.x, state.touch.y);
    const maxTouchDisp = params.maxDisplacement * 0.95;
    if (tMag > maxTouchDisp && tMag > 0) {
      const s = maxTouchDisp / tMag;
      state.touch.x *= s;
      state.touch.y *= s;
    }

    // Normal contact compression (critically/moderately damped viscoelastic recovery — zero bouncing on release!)
    const compTarget = state.touch.targetPressure;
    const compK = state.touch.active ? 190 : params.isBackView ? 68 : 82;
    const compC = state.touch.active ? 24 : params.isBackView ? 15.5 : 17.0;
    const compAcc = -compK * (state.touch.compression - compTarget) - compC * state.touch.compressionVel;
    state.touch.compressionVel += compAcc * dt;
    state.touch.compression = Math.max(0, Math.min(1, state.touch.compression + state.touch.compressionVel * dt));
    state.touch.pressure = state.touch.compression;

    // 8. Clothing physics: fabric tension, stretching, compression & elastic band coupling
    const fabRate = 1 - Math.exp(-dt * 18);
    state.fabric.tensionL += (outL.fabricTension - state.fabric.tensionL) * fabRate;
    state.fabric.tensionR += (outR.fabricTension - state.fabric.tensionR) * fabRate;
    state.fabric.compression += (state.touch.compression - state.fabric.compression) * fabRate;

    const avgY = (state.left.y + state.right.y) * 0.5;
    const avgX = (state.left.x + state.right.x) * 0.5;
    // Elastic band yields subtly (~22%) under live tissue contact & fabric tension
    state.fabric.bandYieldY += (avgY * 0.22 - state.fabric.bandYieldY) * fabRate;
    state.fabric.bandYieldX += (avgX * 0.18 - state.fabric.bandYieldX) * fabRate;

    const swayAcc = -54 * (state.torsoSway - swayDrive) - 12.2 * state.torsoSwayVel;
    state.torsoSwayVel += swayAcc * dt;
    state.torsoSway += state.torsoSwayVel * dt;

    const lMag = Math.hypot(
      state.left.x + state.leftRipple.x * 0.25,
      state.left.y + state.leftRipple.y * 0.25,
      state.left.z,
    );
    const rMag = Math.hypot(
      state.right.x + state.rightRipple.x * 0.25,
      state.right.y + state.rightRipple.y * 0.25,
      state.right.z,
    );
    const mag = Math.max(lMag, rMag, tMag * 0.8);
    if (mag > maxStepDisp) maxStepDisp = mag;
  }

  state.peakDisplacement = Math.max(state.peakDisplacement * Math.exp(-clampedDt * 2.5), maxStepDisp);
  return maxStepDisp;
}

/**
 * Computes a human-readable stability percentage (0-100) from current displacement.
 */
export function computeLiveStabilityPercent(
  baseSupportScore: number,
  currentDisplacement: number,
): number {
  const dynamicDip = Math.min(16, currentDisplacement * 440);
  return Math.round(Math.max(50, Math.min(99, baseSupportScore - dynamicDip)));
}
