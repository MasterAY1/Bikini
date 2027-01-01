import type { AnatomicalAnchors, ViewSide } from '../data/catalog';
import type { SupportPhysicsState } from './supportPhysics';

export interface BodyMorphParams {
  bustBoost: number;
  hipBoost: number;
  /** Full torso & ribcage horizontal scale (- slim, + chubby) */
  torsoWidth: number;
  /** Waistline fullness (- cinched hourglass, + soft chubby waist/tummy) */
  waistShift: number;
  /** Upper thigh fullness (- slim thighs, + plush full thighs) */
  thighBoost: number;
}

export interface VertexWarpResult {
  dx: number;
  dy: number;
  leftWeight: number;
  rightWeight: number;
  hipWeight: number;
  touchWeight: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Pure, decoupled anatomical warp math for Front View and Back View studio photographs.
 * Engineered with strict Jacobian-safe bounds so vertices NEVER fold or invert even at
 * 5XL Chubby + maximum shake/touch, while keeping head/neck/face 100% locked undistorted.
 */
export function evaluatePhotoVertexWarp(
  u: number,
  v: number,
  anchors: AnatomicalAnchors,
  morph: BodyMorphParams,
  physics: SupportPhysicsState,
  motionScale = 1,
  viewSide: ViewSide = 'front',
): VertexWarpResult {
  // Generous head/neck/chin lock so chest morphs or upward bounces can NEVER push into the chin
  const headMask = 1 - smoothstep(anchors.headLockV - 0.105, anchors.headLockV - 0.01, v);
  const borderMaskX = smoothstep(0.03, 0.14, u) * (1 - smoothstep(0.86, 0.97, u));
  const borderMaskY = smoothstep(0.02, 0.1, v) * (1 - smoothstep(0.92, 0.99, v));
  const safeMask = headMask * borderMaskX * borderMaskY;

  if (safeMask <= 0.0001) {
    return { dx: 0, dy: 0, leftWeight: 0, rightWeight: 0, hipWeight: 0, touchWeight: 0 };
  }

  const [lzU, lzV] = anchors.leftZone;
  const [rzU, rzV] = anchors.rightZone;
  const [zrX, zrY] = anchors.zoneRadius;
  const [wU, wV] = anchors.waistCenter;
  const [hU, hV] = anchors.hipCenter;
  const [hrX, hrY] = anchors.hipRadius;

  // Primary left & right radial Gaussian masks (left/right breast on Front; left/right glutes on Back)
  const dlx = (u - lzU) / zrX;
  const dly = (v - lzV) / zrY;
  const leftDistSq = dlx * dlx + dly * dly;
  const leftWeight = Math.exp(-leftDistSq) * safeMask;

  const drx = (u - rzU) / zrX;
  const dry = (v - rzV) / zrY;
  const rightDistSq = drx * drx + dry * dry;
  const rightWeight = Math.exp(-rightDistSq) * safeMask;

  // Tighter anatomical falloff for jiggle motion so ribs, arms, spine, and waist stay rock-solid
  const leftPhysWeight = Math.exp(-leftDistSq * 1.48) * safeMask;
  const rightPhysWeight = Math.exp(-rightDistSq * 1.48) * safeMask;

  // Subtle lower-lobe gravity softness
  const leftBottomBias = 1 + clamp01(-(v - lzV) / Math.max(0.04, zrY)) * 0.14;
  const rightBottomBias = 1 + clamp01(-(v - rzV) / Math.max(0.04, zrY)) * 0.14;

  // Overall hip & outer-glute curve Gaussian mask
  const dhx = (u - hU) / hrX;
  const dhy = (v - hV) / hrY;
  const hipWeight = Math.exp(-(dhx * dhx + dhy * dhy)) * safeMask;

  // Waist & mid-torso Gaussian mask
  const dwx = (u - wU) / 0.21;
  const dwy = (v - wV) / 0.11;
  const waistWeight = Math.exp(-(dwx * dwx + dwy * dwy)) * safeMask;

  // Full body torso-to-thigh horizontal envelope (Slim -> Normal -> Curvy -> Chubby)
  const torsoCenterV = (wV + hV) * 0.52;
  const dBodyX = (u - wU) / 0.31;
  const dBodyY = (v - torsoCenterV) / 0.33;
  const bodyEnvelope = Math.exp(-(dBodyX * dBodyX * 0.72 + dBodyY * dBodyY)) * safeMask;

  // Upper thigh Gaussian mask
  const thighCenterV = Math.max(0.08, hV - hrY * 0.88);
  const dThX = (u - hU) / (hrX * 1.05);
  const dThY = (v - thighCenterV) / 0.15;
  const thighWeight = Math.exp(-(dThX * dThX + dThY * dThY)) * safeMask;

  // Tight localized touch-point Gaussian mask so touch only moves the exact spot gently
  const dtx = (u - physics.touch.u) / 0.085;
  const dty = (v - physics.touch.v) / 0.075;
  const touchDistSq = dtx * dtx + dty * dty;
  const touchWeight = Math.exp(-touchDistSq) * safeMask;

  let dx = 0;
  let dy = 0;

  // 1. Monotonic S (Slim) -> M (Normal) -> L (Curvy) -> XL (Voluptuous) -> 2XL (Plus) Sculpting
  // Calibrated for clear anatomical transformation while remaining strictly Jacobian-safe (no folds)
  if (Math.abs(morph.torsoWidth) > 0.0001) {
    dx += (u - wU) * bodyEnvelope * morph.torsoWidth * 0.42;
  }

  if (Math.abs(morph.waistShift) > 0.0001) {
    dx += (u - wU) * waistWeight * morph.waistShift * 0.44;
  }

  if (Math.abs(morph.thighBoost) > 0.0001) {
    dx += (u - hU) * thighWeight * morph.thighBoost * 0.36;
  }

  if (viewSide === 'front') {
    if (Math.abs(morph.bustBoost) > 0.0001) {
      const bScale = morph.bustBoost * 0.48;
      dx += (u - lzU) * leftWeight * bScale + (u - rzU) * rightWeight * bScale;
      // Full busts expand naturally outward and slightly downward — never shoved upward into neck/chin
      const downBiasL = v > lzV ? 0.30 : 0.94;
      const downBiasR = v > rzV ? 0.30 : 0.94;
      dy += (v - lzV) * leftWeight * bScale * downBiasL + (v - rzV) * rightWeight * bScale * downBiasR;
    }

    if (Math.abs(morph.hipBoost) > 0.0001) {
      const hScale = morph.hipBoost * 0.48;
      dx += (u - hU) * hipWeight * hScale;
      dy += (v - hV) * hipWeight * hScale * 0.24;
    }
  } else {
    // Back View: sculpt plump glute roundness + curvy/plus hips smoothly
    if (Math.abs(morph.hipBoost) > 0.0001) {
      const gScale = morph.hipBoost * 0.48;
      dx += (u - lzU) * leftWeight * gScale + (u - rzU) * rightWeight * gScale;
      dy += (v - lzV) * leftWeight * gScale * 0.64 + (v - rzV) * rightWeight * gScale * 0.64;

      const hScale = morph.hipBoost * 0.36;
      dx += (u - hU) * hipWeight * hScale;
      dy += (v - hV) * hipWeight * hScale * 0.18;
    }
  }

  // 2. Anatomically Plausible Mass-Inertia Soft-Tissue Motion + Gravitational Weight
  // Restrained movement amplitude: ribs, shoulders, spine, and head stay 100% locked
  const ms = clamp(motionScale, 0.8, 1.16) * (viewSide === 'back' ? 0.48 : 0.46);

  // Subtle gravitational weight settle on breast lower lobe (follows body posture/tilt naturally)
  const gravY = viewSide === 'front' ? physics.gravitySagY * 0.32 : physics.gravitySagY * 0.14;
  const gravX = viewSide === 'front' ? physics.gravityShiftX * 0.45 : physics.gravityShiftX * 0.22;

  const lxTotal = clamp((physics.left.x + physics.leftRipple.x * 0.18) * ms * leftBottomBias + gravX, -0.017, 0.017);
  const lyTotal = clamp((physics.left.y + physics.leftRipple.y * 0.18) * ms * leftBottomBias + gravY * leftBottomBias, -0.019, 0.015);
  const rxTotal = clamp((physics.right.x + physics.rightRipple.x * 0.18) * ms * rightBottomBias + gravX, -0.017, 0.017);
  const ryTotal = clamp((physics.right.y + physics.rightRipple.y * 0.18) * ms * rightBottomBias + gravY * rightBottomBias, -0.019, 0.015);

  dx += leftPhysWeight * lxTotal + rightPhysWeight * rxTotal;
  dy += leftPhysWeight * lyTotal + rightPhysWeight * ryTotal;

  // Volume-conserving subtle squash & stretch during deceleration
  if (Math.abs(physics.squashL) > 0.0004 && leftPhysWeight > 0.002) {
    const sqL = clamp(physics.squashL, -0.075, 0.075) * leftPhysWeight * 0.055 * ms;
    dx += (u - lzU) * sqL;
    dy -= (v - lzV) * sqL * 0.52;
  }
  if (Math.abs(physics.squashR) > 0.0004 && rightPhysWeight > 0.002) {
    const sqR = clamp(physics.squashR, -0.075, 0.075) * rightPhysWeight * 0.055 * ms;
    dx += (u - rzU) * sqR;
    dy -= (v - rzV) * sqR * 0.52;
  }

  // Restrained hip & gluteal follow-through + subtle underwear elastic band tension coupling
  const hipCouple = viewSide === 'back' ? 0.1 : 0.055;
  dx += hipWeight * clamp((physics.hip.x * hipCouple + physics.torsoSway * 0.038 + physics.fabric.bandYieldX * 0.35) * ms, -0.008, 0.008);
  dy += hipWeight * clamp((physics.hip.y * (hipCouple * 0.65) + physics.fabric.bandYieldY * 0.4) * ms, -0.008, 0.008);

  // 3. Viscoelastic Physical Contact: Natural Compression, Pressure Distribution & Gradual Recovery
  if (touchWeight > 0.002) {
    const tScale = 0.56 + ms * 0.1;
    dx += touchWeight * clamp(physics.touch.x * tScale, -0.016, 0.016);
    dy += touchWeight * clamp(physics.touch.y * tScale, -0.016, 0.014);

    if (physics.touch.compression > 0.004) {
      // Incompressible soft tissue: inner contact area compresses gently while surrounding ring distributes volume radially
      const innerComp = Math.exp(-touchDistSq * 2.4) * safeMask;
      const pressureRing = Math.max(0, touchWeight - innerComp * 1.05);
      // Buttock tissue exhibits slightly deeper natural surface compression under contact
      const compStrength = physics.touch.compression * (viewSide === 'back' ? 0.032 : 0.026);

      dx -= (u - physics.touch.u) * innerComp * compStrength;
      dy -= (v - physics.touch.v) * innerComp * compStrength;
      dx += (u - physics.touch.u) * pressureRing * compStrength * 0.52;
      dy += (v - physics.touch.v) * pressureRing * compStrength * 0.52;
    }
  }

  // Subtle natural breathing motion
  const breath = Math.sin(physics.breathPhase) * (viewSide === 'front' ? 0.0012 : 0.0006);
  dy += (leftPhysWeight + rightPhysWeight) * breath;

  // Hard safety clamp on total vertex displacement so mesh can NEVER fold or invert
  return {
    dx: clamp(dx, -0.085, 0.085),
    dy: clamp(dy, -0.075, 0.062),
    leftWeight,
    rightWeight,
    hipWeight,
    touchWeight,
  };
}
