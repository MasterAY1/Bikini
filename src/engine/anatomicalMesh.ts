/**
 * Volumetric 3D Female Anatomical Reference Mesh Builder (v2 Sculpted Edition)
 *
 * Built-in volumetric anatomical reference geometry used when external studio-sculpted
 * GLB/GLTF character assets are not yet loaded. Upgraded with:
 *   - Anatomically sculpted clavicles, suprasternal notch, sternocleidomastoid neck tendons,
 *     natural ribcage-to-waist S-curve, iliac crest, navel, scapulae, lumbar furrow & Venus dimples
 *   - Continuous anatomical deltoid-shoulder transitions, gently flexed fashion-poise arms with
 *     bicep/tricep/forearm cross-sectional sculpting and articulated palm/thumb/finger silhouettes
 *   - Seamless gluteal-to-thigh anatomical blending (eliminating hip/sub-gluteal cylinder steps),
 *     quadriceps/adductor curvature, patella knee landmarks, gastrocnemius calves, Achilles tendons,
 *     and sculpted arched feet grounded solidly at y = 0.0
 *   - Refined feminine craniofacial proportions (cheekbones, orbital hollows, nose bridge, lips, jaw)
 *   - 3D volumetric morph basis fields (S..2XL + Bust/Hip/Waist/Thigh) with strict head/neck lock
 *   - Per-vertex soft-body region codes, mobility weights, and internal skeletal collision capsules
 *
 * Coordinate system (matches GLB/GLTF Asset Specification):
 *   - Right-handed Y-up, +Z forward (Front view), -Z back (Back view)
 *   - Meters (1 unit = 1 m), standing height ~1.71 m, feet grounded at y = 0.0
 */

export type SoftTissueRegionId =
  | 'rigid'
  | 'leftBust'
  | 'rightBust'
  | 'leftGlute'
  | 'rightGlute'
  | 'hip';

export interface BodyMorph3D {
  /** Overall body size offset (-1 slim S -> 0 curvy L -> +1 plus 2XL) */
  sizeDelta: number;
  /** Bust volume & projection delta (-1..+1) */
  bustDelta: number;
  /** Hip & buttock fullness delta (-1..+1) */
  hipDelta: number;
  /** Waist contour delta (- cinched, + fuller) */
  waistDelta: number;
  /** Upper thigh fullness delta */
  thighDelta: number;
}

export interface InternalCapsule {
  name: string;
  /** Bottom endpoint [x, y, z] in meters */
  a: [number, number, number];
  /** Top endpoint [x, y, z] in meters */
  b: [number, number, number];
  /** Capsule radius in meters */
  radius: number;
}

export interface AnatomicalLandmarks3D {
  leftBust: [number, number, number];
  rightBust: [number, number, number];
  waistHip: [number, number, number];
  leftGlute: [number, number, number];
  rightGlute: [number, number, number];
  backBand: [number, number, number];
  /** Center vertical heights in meters for garment tailoring */
  shoulderY: number;
  bustY: number;
  underbustY: number;
  waistY: number;
  hipY: number;
  crotchY: number;
  thighTopY: number;
}

export interface VolumetricBodyData {
  /** Indexed triangle buffer data */
  positions: Float32Array;
  restPositions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Per-vertex soft-body region enum (0=rigid, 1=leftBust, 2=rightBust, 3=leftGlute, 4=rightGlute, 5=hip) */
  regionIds: Uint8Array;
  /** Per-vertex soft-body mobility weight [0..1] (0 = pinned/rigid bone backing, 1 = peak soft tissue) */
  mobilityWeights: Float32Array;
  /** Grid topology metadata for the torso+pelvis main body shell (for cloth & neighbor graph) */
  torsoRings: number;
  torsoCols: number;
  torsoVertexCount: number;
  /** World vertical bounds [yMin, yMax] of the torso manifold grid in meters */
  torsoYMin: number;
  torsoYMax: number;
  /** Precomputed 3D morph basis offsets (delta x,y,z per unit morph weight) */
  morphSize: Float32Array;
  morphBust: Float32Array;
  morphHip: Float32Array;
  morphWaist: Float32Array;
  morphThigh: Float32Array;
  /** Internal skeletal collision capsules (ribcage, pelvis) preventing inward mesh collapse */
  colliders: InternalCapsule[];
  /** World-space 3D anatomical landmarks (updated when morphed) */
  landmarks: AnatomicalLandmarks3D;
}

export const REGION_CODE: Record<SoftTissueRegionId, number> = {
  rigid: 0,
  leftBust: 1,
  rightBust: 2,
  leftGlute: 3,
  rightGlute: 4,
  hip: 5,
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface CrossSectionSample {
  y: number;
  rx: number; // half-width (left-right)
  rzFront: number; // +Z front half-depth
  rzBack: number; // -Z back half-depth
  zOffset: number; // spine S-curve center Z
  squareness: number; // superellipse exponent tweak
}

/**
 * Catmull-Rom-smoothed anatomical torso profile from pelvic floor (y=0.675m) through
 * hips, waist, ribcage, trapezius/clavicle, and gracefully forward-tilted cervical neck (y=1.535m).
 * Dedicated sculpted 3D head mounts seamlessly atop the upper neck at y=1.49..1.702m.
 * Proportions reflect a realistic, sculpted hourglass editorial female figure (Size L baseline).
 */
const TORSO_PROFILE: CrossSectionSample[] = [
  { y: 0.675, rx: 0.032, rzFront: 0.040, rzBack: 0.048, zOffset: -0.008, squareness: 0.0 }, // Pelvic floor tucked cleanly between thighs
  { y: 0.715, rx: 0.114, rzFront: 0.082, rzBack: 0.100, zOffset: -0.009, squareness: 0.03 }, // Smooth pubic-to-thigh arch
  { y: 0.755, rx: 0.178, rzFront: 0.102, rzBack: 0.134, zOffset: -0.011, squareness: 0.05 }, // Sub-gluteal outer hip blend
  { y: 0.802, rx: 0.192, rzFront: 0.108, rzBack: 0.148, zOffset: -0.012, squareness: 0.055 }, // Lower gluteal & trochanteric curve
  { y: 0.852, rx: 0.195, rzFront: 0.110, rzBack: 0.148, zOffset: -0.011, squareness: 0.055 }, // Fullest hip / gluteal peak
  { y: 0.910, rx: 0.178, rzFront: 0.106, rzBack: 0.130, zOffset: -0.005, squareness: 0.035 }, // Iliac crest slope (smooth, non-bell transition!)
  { y: 0.968, rx: 0.148, rzFront: 0.098, rzBack: 0.106, zOffset: 0.006, squareness: 0.02 }, // Lower abdomen / oblique curve
  { y: 1.028, rx: 0.125, rzFront: 0.089, rzBack: 0.090, zOffset: 0.014, squareness: 0.015 }, // Defined sculpted hourglass waist
  { y: 1.092, rx: 0.140, rzFront: 0.095, rzBack: 0.096, zOffset: 0.010, squareness: 0.022 }, // Lower floating ribs flare
  { y: 1.154, rx: 0.152, rzFront: 0.102, rzBack: 0.105, zOffset: 0.002, squareness: 0.032 }, // Inframammary / underband
  { y: 1.220, rx: 0.164, rzFront: 0.105, rzBack: 0.112, zOffset: -0.005, squareness: 0.045 }, // Mid-chest / bust plane
  { y: 1.292, rx: 0.180, rzFront: 0.095, rzBack: 0.108, zOffset: -0.007, squareness: 0.065 }, // Axilla / upper pectoral-deltoid sweep
  { y: 1.348, rx: 0.184, rzFront: 0.078, rzBack: 0.088, zOffset: -0.005, squareness: 0.075 }, // Clavicle / acromion shelf
  { y: 1.378, rx: 0.112, rzFront: 0.060, rzBack: 0.064, zOffset: -0.001, squareness: 0.03 }, // Graceful trapezius slope
  { y: 1.408, rx: 0.051, rzFront: 0.049, rzBack: 0.052, zOffset: 0.003, squareness: 0.0 }, // Base of neck / suprasternal hollow
  { y: 1.442, rx: 0.044, rzFront: 0.045, rzBack: 0.048, zOffset: 0.006, squareness: 0.0 }, // Graceful feminine mid-neck (~9cm total neck)
  { y: 1.470, rx: 0.045, rzFront: 0.046, rzBack: 0.048, zOffset: 0.008, squareness: 0.0 }, // Upper cervical collar tucked inside jaw/cranium
  { y: 1.488, rx: 0.015, rzFront: 0.015, rzBack: 0.015, zOffset: 0.005, squareness: 0.0 }, // Closed cap nestled inside sculpted head
];

function sampleTorsoProfile(y: number): CrossSectionSample {
  if (y <= TORSO_PROFILE[0].y) return TORSO_PROFILE[0];
  const last = TORSO_PROFILE[TORSO_PROFILE.length - 1];
  if (y >= last.y) return last;

  let i = 0;
  while (i < TORSO_PROFILE.length - 2 && TORSO_PROFILE[i + 1].y < y) {
    i++;
  }
  const p0 = TORSO_PROFILE[Math.max(0, i - 1)];
  const p1 = TORSO_PROFILE[i];
  const p2 = TORSO_PROFILE[i + 1];
  const p3 = TORSO_PROFILE[Math.min(TORSO_PROFILE.length - 1, i + 2)];

  const span = Math.max(1e-5, p2.y - p1.y);
  const t = clamp01((y - p1.y) / span);
  const t2 = t * t;
  const t3 = t2 * t;

  const cr = (v0: number, v1: number, v2: number, v3: number) =>
    0.5 *
    (2 * v1 +
      (-v0 + v2) * t +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * t3);

  return {
    y,
    rx: Math.max(0.004, cr(p0.rx, p1.rx, p2.rx, p3.rx)),
    rzFront: Math.max(0.004, cr(p0.rzFront, p1.rzFront, p2.rzFront, p3.rzFront)),
    rzBack: Math.max(0.004, cr(p0.rzBack, p1.rzBack, p2.rzBack, p3.rzBack)),
    zOffset: cr(p0.zOffset, p1.zOffset, p2.zOffset, p3.zOffset),
    squareness: clamp(cr(p0.squareness, p1.squareness, p2.squareness, p3.squareness), 0, 0.2),
  };
}

/**
 * Evaluates a point on the sculpted volumetric female torso/pelvis/neck/head surface
 * given height y (meters) and azimuth angle theta (0 = +Z front center, PI/2 = +X viewer right, PI = -Z back center).
 */
export function evaluateTorsoSurfacePoint(
  y: number,
  theta: number,
): {
  x: number;
  y: number;
  z: number;
  regionId: number;
  mobility: number;
} {
  const prof = sampleTorsoProfile(y);
  const sinT = Math.sin(theta); // +X on right, -X on left
  const cosT = Math.cos(theta); // +Z front, -Z back

  const baseRz = cosT >= 0 ? prof.rzFront : prof.rzBack;
  const sq = 1 - prof.squareness * Math.pow(Math.sin(2 * theta), 2) * 0.35;

  let x = prof.rx * sinT * sq;
  let z = prof.zOffset + baseRz * cosT * sq;

  const frontMask = smoothstep(-0.15, 0.35, cosT);
  const backMask = smoothstep(-0.15, 0.35, -cosT);
  const thetaBack = Math.atan2(Math.sin(theta - Math.PI), Math.cos(theta - Math.PI));

  // --- 1. Sculpted Natural Teardrop Breasts (Concave Upper Slope + Rounded Lower Fullness) ---
  const bustY = 1.210;
  const bustThetaOffset = 0.450;
  const dThetaL = Math.atan2(Math.sin(theta + bustThetaOffset), Math.cos(theta + bustThetaOffset));
  const dThetaR = Math.atan2(Math.sin(theta - bustThetaOffset), Math.cos(theta - bustThetaOffset));

  const dyBust = y - bustY;
  // Anatomical teardrop: gentle gradual upper slope (0.074) & full rounded lower gravity pole (0.054)
  const sigmaBustY = dyBust >= 0 ? 0.074 : 0.054;
  const yProfileBust = gauss(dyBust, sigmaBustY);
  const lowerPoleFullness = gauss(dyBust + 0.016, 0.042);

  // Wider lateral sweep toward axilla for organic non-conical silhouette
  const sigmaThetaL = dThetaL < 0 ? 0.41 : 0.34;
  const sigmaThetaR = dThetaR > 0 ? 0.41 : 0.34;
  const lobeL = gauss(dThetaL, sigmaThetaL) * yProfileBust;
  const lobeR = gauss(dThetaR, sigmaThetaR) * yProfileBust;
  const breastProj = 0.064;

  // Crisp natural inframammary crease directly underneath each breast
  const underFoldY = gauss(y - (bustY - 0.066), 0.012);
  const underFoldMask = (gauss(dThetaL, 0.40) + gauss(dThetaR, 0.40)) * underFoldY;

  // Natural sternum cleavage valley between breasts
  const sternumMask = gauss(theta, 0.145) * gauss(y - (bustY + 0.006), 0.064) * smoothstep(0.2, 0.9, cosT);

  const totalBustL = lobeL * frontMask;
  const totalBustR = lobeR * frontMask;

  z += (totalBustL + totalBustR) * (breastProj + lowerPoleFullness * 0.016);
  z -= underFoldMask * 0.014 * frontMask;
  z -= sternumMask * 0.016;
  x -= totalBustL * 0.015;
  x += totalBustR * 0.015;

  // --- 2. Clavicles, Suprasternal Notch, SCM Neck Tendons, Axilla Fold, Ribs, Iliac Crest & Abdomen ---
  const collarCenterY = 1.350 + Math.abs(sinT) * 0.012;
  const collarRidge =
    gauss(y - collarCenterY, 0.009) *
    smoothstep(0.11, 0.52, Math.abs(sinT)) *
    (1 - smoothstep(0.84, 0.99, Math.abs(sinT))) *
    frontMask;
  const supraclavicularHollow =
    gauss(y - (collarCenterY + 0.019), 0.014) *
    smoothstep(0.16, 0.54, Math.abs(sinT)) *
    (1 - smoothstep(0.76, 0.96, Math.abs(sinT))) *
    frontMask;
  const sternalNotch = gauss(theta, 0.17) * gauss(y - 1.352, 0.013) * frontMask;

  // Sculpted anterior pectoral-to-deltoid sweep (blends chest smoothly into upper arm!)
  const pecFold =
    (gauss(theta + 1.05, 0.24) + gauss(theta - 1.05, 0.24)) *
    gauss(y - 1.312, 0.032) *
    frontMask;

  // Prominent V-shaped sternocleidomastoid tendons & gentle throat contour (eliminates cylinder neck!)
  const neckT = smoothstep(1.362, 1.430, y) * (1 - smoothstep(1.442, 1.482, y));
  const scmAngle = 0.15 + (y - 1.362) * 5.8;
  const scmTendon =
    (gauss(Math.abs(theta) - scmAngle, 0.15) * 0.0038 - gauss(theta, 0.16) * 0.0028) *
    neckT *
    frontMask;
  // Subtle lateral neck taper & trapezius muscle ridge on sides/back
  const neckBackHollow = gauss(thetaBack, 0.22) * neckT * backMask * 0.0032;

  z +=
    collarRidge * 0.0105 -
    supraclavicularHollow * 0.0072 -
    sternalNotch * 0.0095 +
    pecFold * 0.0065 +
    scmTendon +
    neckBackHollow;

  // Sculpted ribcage contour, oblique waist planes, linea alba, recessed navel & ASIS iliac crests
  const ribContour =
    gauss(y - 1.112, 0.032) *
    (gauss(theta + 0.44, 0.22) + gauss(theta - 0.44, 0.22)) *
    frontMask;
  const navelDist = Math.hypot(theta * 0.130, y - 0.992);
  const navelDimple = gauss(navelDist, 0.0105) * frontMask;
  const absLine = gauss(theta, 0.10) * gauss(y - 1.044, 0.072) * frontMask;
  const obliqueLine =
    (gauss(theta + 0.50, 0.16) + gauss(theta - 0.50, 0.16)) *
    gauss(y - 1.022, 0.068) *
    frontMask;
  const iliacCrest =
    (gauss(theta + 0.84, 0.20) + gauss(theta - 0.84, 0.20)) *
    gauss(y - 0.938, 0.025) *
    frontMask;

  z +=
    ribContour * 0.0045 +
    iliacCrest * 0.0060 -
    navelDimple * 0.0090 -
    absLine * 0.0048 -
    obliqueLine * 0.0040;

  // Natural anatomical hip-dip transition between iliac crest & greater trochanter
  const lateralMask = smoothstep(0.66, 0.98, Math.abs(sinT));
  const hipDip = gauss(y - 0.902, 0.026) * lateralMask;
  x *= 1 - hipDip * 0.024;

  // --- 3. Sculpted Back: Spine Valley, Scapulae, Dimples of Venus & Rounded Glutes ---
  const spineGroove =
    gauss(thetaBack, 0.13) * smoothstep(0.87, 1.03, y) * (1 - smoothstep(1.31, 1.40, y));
  const paraspinalL = gauss(thetaBack + 0.30, 0.18) * gauss(y - 1.07, 0.12);
  const paraspinalR = gauss(thetaBack - 0.30, 0.18) * gauss(y - 1.07, 0.12);
  z += spineGroove * 0.0155 * backMask;
  z -= (paraspinalL + paraspinalR) * 0.0058 * backMask;

  // Sculpted shoulder blades (scapulae) + posterior latissimus-to-deltoid taper
  const scapL = gauss(thetaBack + 0.54, 0.22) * gauss(y - 1.268, 0.054);
  const scapR = gauss(thetaBack - 0.54, 0.22) * gauss(y - 1.268, 0.054);
  z -= (scapL + scapR) * 0.0105 * backMask;

  // Subtle lumbar dimples (dimples of Venus) above sacrum
  const venusL = gauss(thetaBack + 0.28, 0.085) * gauss(y - 0.935, 0.013);
  const venusR = gauss(thetaBack - 0.28, 0.085) * gauss(y - 0.935, 0.013);
  z += (venusL + venusR) * 0.006 * backMask;

  // Curvy Sculpted Buttocks (Left & Right Gluteal Hemispheres + Intergluteal Cleft + Smooth Sub-gluteal Blend)
  const gluteY = 0.844;
  const gluteThetaOffset = 0.44;
  const dGluteL = Math.atan2(Math.sin(thetaBack + gluteThetaOffset), Math.cos(thetaBack + gluteThetaOffset));
  const dGluteR = Math.atan2(Math.sin(thetaBack - gluteThetaOffset), Math.cos(thetaBack - gluteThetaOffset));

  const dyGlute = y - gluteY;
  const sigmaGluteY = dyGlute >= 0 ? 0.088 : 0.074;
  const yProfileGlute = gauss(dyGlute, sigmaGluteY);

  const gluteL = gauss(dGluteL, 0.48) * yProfileGlute * backMask;
  const gluteR = gauss(dGluteR, 0.48) * yProfileGlute * backMask;
  const gluteProj = 0.038;

  const cleftMask = gauss(thetaBack, 0.115) * gauss(y - 0.835, 0.084) * backMask;
  const subGluteFold = gauss(y - 0.752, 0.016) * (gauss(dGluteL, 0.48) + gauss(dGluteR, 0.48)) * backMask;

  z -= (gluteL + gluteR) * gluteProj;
  z += cleftMask * 0.028;
  z += subGluteFold * 0.011;
  x -= gluteL * 0.008;
  x += gluteR * 0.008;

  // Smooth pelvic crotch taper tucked cleanly between upper thighs
  const lowerTaper = 1 - smoothstep(0.675, 0.755, y);
  const midlineTaper = gauss(Math.sin(theta), 0.28) * lowerTaper;
  z *= 1 - midlineTaper * 0.34;
  x *= 1 - lowerTaper * 0.07;

  // --- 5. Soft-Body Anatomical Region & Mobility Weight Assignment ---
  let regionId = REGION_CODE.rigid;
  let mobility = 0;

  const bustWeightL = clamp01(totalBustL * 1.38);
  const bustWeightR = clamp01(totalBustR * 1.38);
  const gluteWeightL = clamp01(gluteL * 1.34);
  const gluteWeightR = clamp01(gluteR * 1.34);
  const hipWeight =
    gauss(y - 0.85, 0.082) *
    smoothstep(0.45, 0.92, Math.abs(sinT)) *
    0.58;

  const rigidHeadLock = 1 - smoothstep(1.31, 1.37, y);
  const wLB = bustWeightL * rigidHeadLock;
  const wRB = bustWeightR * rigidHeadLock;
  const wLG = gluteWeightL * rigidHeadLock;
  const wRG = gluteWeightR * rigidHeadLock;
  const wHip = hipWeight * rigidHeadLock;

  const maxW = Math.max(wLB, wRB, wLG, wRG, wHip);
  if (maxW > 0.08) {
    if (wLB === maxW) {
      regionId = REGION_CODE.leftBust;
      mobility = clamp01(wLB);
    } else if (wRB === maxW) {
      regionId = REGION_CODE.rightBust;
      mobility = clamp01(wRB);
    } else if (wLG === maxW) {
      regionId = REGION_CODE.leftGlute;
      mobility = clamp01(wLG);
    } else if (wRG === maxW) {
      regionId = REGION_CODE.rightGlute;
      mobility = clamp01(wRG);
    } else {
      regionId = REGION_CODE.hip;
      mobility = clamp01(wHip);
    }
  }

  return { x, y, z, regionId, mobility };
}

interface AnatomicalLimbSpec {
  points: [number, number, number][]; // centerline [x,y,z]
  radiiX: number[];
  radiiZ: number[];
  rings: number;
  cols: number;
  uvUStart: number;
  uvUEnd: number;
  uvVStart: number;
  uvVEnd: number;
  /** Optional anatomical cross-section sculpt callback returning [dx, dy, dz] offset at normalized t in [0..1] and ring angle ang in [0..2PI] */
  sculptRing?: (
    t: number,
    ang: number,
    px: number,
    py: number,
    pz: number,
  ) => [number, number, number];
  /** Optional upper-thigh hip/glute mobility tagging */
  thighMobility?: boolean;
  /** Close distal tip (fingers / toe cap) smoothly so no open tube ends exist */
  closeEndCap?: boolean;
}

/**
 * Catmull-Rom smooth sculpted limb loft with real anatomical cross-section modulation
 * (replaces stiff elliptical cylinder tubes with organic deltoids, forearms, hands, thighs, knees, calves & feet).
 */
function appendSculptedAnatomicalLimb(
  spec: AnatomicalLimbSpec,
  positions: number[],
  uvs: number[],
  indices: number[],
  regionIds: number[],
  mobilityWeights: number[],
): void {
  const { points, radiiX, radiiZ, rings, cols } = spec;
  const baseVertex = positions.length / 3;
  const nCtrl = points.length;

  const cr1 = (v0: number, v1: number, v2: number, v3: number, t: number) => {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * v1 +
        (-v0 + v2) * t +
        (2 * v0 - 5 * v1 + 4 * v2 - v3) * t2 +
        (-v0 + 3 * v1 - 3 * v2 + v3) * t3)
    );
  };

  const samplePath = (t: number) => {
    const f = clamp01(t) * (nCtrl - 1);
    const i1 = Math.min(nCtrl - 2, Math.floor(f));
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(nCtrl - 1, i1 + 1);
    const i3 = Math.min(nCtrl - 1, i1 + 2);
    const local = f - i1;

    return {
      cx: cr1(points[i0][0], points[i1][0], points[i2][0], points[i3][0], local),
      cy: cr1(points[i0][1], points[i1][1], points[i2][1], points[i3][1], local),
      cz: cr1(points[i0][2], points[i1][2], points[i2][2], points[i3][2], local),
      rx: Math.max(0.002, cr1(radiiX[i0], radiiX[i1], radiiX[i2], radiiX[i3], local)),
      rz: Math.max(0.002, cr1(radiiZ[i0], radiiZ[i1], radiiZ[i2], radiiZ[i3], local)),
    };
  };

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const p = samplePath(t);
    // Compute tangent along limb axis so cross-section tilts gracefully around shoulders/ankles/wrists
    const pPrev = samplePath(Math.max(0, t - 0.015));
    const pNext = samplePath(Math.min(1, t + 0.015));
    let tx = pNext.cx - pPrev.cx;
    let ty = pNext.cy - pPrev.cy;
    let tz = pNext.cz - pPrev.cz;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    // Build smooth Frenet-free anatomical frame (sideX = cross(up/fwd, tangent))
    // Reference forward vector is +Z (0, 0, 1); limb generally runs along -Y
    let bx = ty * 1 - tz * 0; // cross(T, +Z) -> lateral X
    let by = tz * 0 - tx * 1;
    let bz = tx * 0 - ty * 0;
    const bLen = Math.hypot(bx, by, bz);
    if (bLen > 1e-4) {
      bx /= bLen;
      by /= bLen;
      bz /= bLen;
    } else {
      bx = 1;
      by = 0;
      bz = 0;
    }
    // Keep bx oriented toward +X so winding is 100% consistent
    if (bx < 0) {
      bx = -bx;
      by = -by;
      bz = -bz;
    }
    // Forward vector = cross(bx, T)
    let fx = by * tz - bz * ty;
    let fy = bz * tx - bx * tz;
    let fz = bx * ty - by * tx;
    const fLen = Math.hypot(fx, fy, fz) || 1;
    fx /= fLen;
    fy /= fLen;
    fz /= fLen;
    if (fz < 0) {
      fx = -fx;
      fy = -fy;
      fz = -fz;
    }

    const vUv = lerp(spec.uvVStart, spec.uvVEnd, t);

    for (let c = 0; c <= cols; c++) {
      const s = c / cols;
      const ang = s * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);

      let vx = p.cx + bx * (cosA * p.rx) + fx * (sinA * p.rz);
      let vy = p.cy + by * (cosA * p.rx) + fy * (sinA * p.rz);
      let vz = p.cz + bz * (cosA * p.rx) + fz * (sinA * p.rz);

      if (spec.sculptRing) {
        const [ox, oy, oz] = spec.sculptRing(t, ang, vx, vy, vz);
        vx += ox;
        vy += oy;
        vz += oz;
      }

      // Ground clamp so sculpted foot sole rests strictly at y >= 0.0
      if (vy < 0) vy = 0;

      positions.push(vx, vy, vz);
      uvs.push(lerp(spec.uvUStart, spec.uvUEnd, s), vUv);

      if (spec.thighMobility && vy > 0.56 && vy < 0.81) {
        const w = smoothstep(0.56, 0.76, vy) * 0.40;
        regionIds.push(REGION_CODE.hip);
        mobilityWeights.push(w);
      } else {
        regionIds.push(REGION_CODE.rigid);
        mobilityWeights.push(0);
      }
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rings; r++) {
    for (let c = 0; c < cols; c++) {
      const a = baseVertex + r * stride + c;
      const b = baseVertex + (r + 1) * stride + c;
      const d = baseVertex + (r + 1) * stride + (c + 1);
      const e = baseVertex + r * stride + (c + 1);
      // Outward CCW winding matching torso orientation
      indices.push(a, e, b);
      indices.push(b, e, d);
    }
  }

  if (spec.closeEndCap) {
    const tip = samplePath(1);
    const tipIdx = positions.length / 3;
    positions.push(tip.cx, Math.max(0, tip.cy), tip.cz);
    uvs.push((spec.uvUStart + spec.uvUEnd) * 0.5, spec.uvVEnd);
    regionIds.push(REGION_CODE.rigid);
    mobilityWeights.push(0);

    const lastRingStart = baseVertex + rings * stride;
    for (let c = 0; c < cols; c++) {
      indices.push(lastRingStart + c, lastRingStart + c + 1, tipIdx);
    }
  }
}

/**
 * Recomputes smooth area-weighted vertex normals in-place (pure TS, zero allocations).
 */
export function recomputeMeshNormals(
  positions: Float32Array,
  indices: Uint32Array,
  outNormals: Float32Array,
): void {
  outNormals.fill(0);
  const triCount = indices.length;
  for (let i = 0; i < triCount; i += 3) {
    const ia = indices[i] * 3;
    const ib = indices[i + 1] * 3;
    const ic = indices[i + 2] * 3;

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

    outNormals[ia] += nx;
    outNormals[ia + 1] += ny;
    outNormals[ia + 2] += nz;

    outNormals[ib] += nx;
    outNormals[ib + 1] += ny;
    outNormals[ib + 2] += nz;

    outNormals[ic] += nx;
    outNormals[ic + 1] += ny;
    outNormals[ic + 2] += nz;
  }

  for (let i = 0; i < outNormals.length; i += 3) {
    const nx = outNormals[i];
    const ny = outNormals[i + 1];
    const nz = outNormals[i + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      outNormals[i] = nx * inv;
      outNormals[i + 1] = ny * inv;
      outNormals[i + 2] = nz * inv;
    } else {
      outNormals[i] = 0;
      outNormals[i + 1] = 1;
      outNormals[i + 2] = 0;
    }
  }
}

/**
 * Welds normal continuity along the back centerline UV seam (col=0 & col=torsoCols)
 * so lighting across the spine and intergluteal cleft has zero shading crease!
 */
export function stitchTorsoSeamNormals(
  normals: Float32Array,
  torsoRings: number,
  torsoCols: number,
): void {
  const stride = torsoCols + 1;
  for (let r = 0; r <= torsoRings; r++) {
    const i0 = r * stride * 3;
    const i1 = (r * stride + torsoCols) * 3;
    const nx = normals[i0] + normals[i1];
    const ny = normals[i0 + 1] + normals[i1 + 1];
    const nz = normals[i0 + 2] + normals[i1 + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      const inv = 1 / len;
      normals[i0] = normals[i1] = nx * inv;
      normals[i0 + 1] = normals[i1 + 1] = ny * inv;
      normals[i0 + 2] = normals[i1 + 2] = nz * inv;
    }
  }
}

/**
 * Generates the complete volumetric 3D female reference anatomical mesh with
 * precomputed 3D morph target basis fields, soft-body region weights, and internal colliders.
 */
export function buildVolumetricFemaleBody(detail: 'high' | 'mobile' = 'high'): VolumetricBodyData {
  const torsoRings = detail === 'high' ? 92 : 64;
  const torsoCols = detail === 'high' ? 76 : 52;

  const posList: number[] = [];
  const uvList: number[] = [];
  const idxList: number[] = [];
  const regList: number[] = [];
  const mobList: number[] = [];

  const yMin = TORSO_PROFILE[0].y;
  const yMax = TORSO_PROFILE[TORSO_PROFILE.length - 1].y;
  const globalUvSpan = 1.708 - yMin;

  // 1. Main sculpted Torso + Pelvis + Neck manifold loft (100% of rings dedicated to body + neck!)
  for (let r = 0; r <= torsoRings; r++) {
    const vFrac = r / torsoRings;
    const y = lerp(yMin, yMax, vFrac);
    const vGlobalUv = (y - yMin) / globalUvSpan;

    for (let c = 0; c <= torsoCols; c++) {
      const uFrac = c / torsoCols;
      const theta = (uFrac - 0.5) * Math.PI * 2;
      const sample = evaluateTorsoSurfacePoint(y, theta);

      posList.push(sample.x, sample.y, sample.z);
      uvList.push(uFrac, vGlobalUv);
      regList.push(sample.regionId);
      mobList.push(sample.mobility);
    }
  }

  const stride = torsoCols + 1;
  for (let r = 0; r < torsoRings; r++) {
    for (let c = 0; c < torsoCols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      idxList.push(a, e, b);
      idxList.push(b, e, d);
    }
  }

  const torsoVertexCount = posList.length / 3;

  // 2. Anatomically Sculpted Left & Right Legs
  // Smooth trochanteric & sub-gluteal hip transition (no notch!), quadriceps curve, patella knee,
  // gastrocnemius calf contour, Achilles taper, and sculpted arched feet grounded at y = 0.0.
  const legRings = detail === 'high' ? 46 : 30;
  const legCols = detail === 'high' ? 32 : 22;
  for (const side of [-1, 1] as const) {
    appendSculptedAnatomicalLimb(
      {
        points: [
          [side * 0.095, 0.858, -0.024], // Nested cleanly inside iliac/glute volume behind front pelvis
          [side * 0.104, 0.785, -0.022], // Flush with lateral hip & lower gluteal fullness
          [side * 0.102, 0.705, -0.012], // Sub-gluteal curved upper thigh
          [side * 0.097, 0.610, -0.004], // Full sculpted mid-thigh (gentle Q-angle)
          [side * 0.090, 0.510, 0.002], // Lower thigh tapering toward knee
          [side * 0.085, 0.435, 0.005], // Sculpted knee joint
          [side * 0.086, 0.340, -0.012], // Upper gastrocnemius calf curve
          [side * 0.084, 0.235, -0.011], // Lower calf / soleus taper
          [side * 0.082, 0.130, -0.005], // Slender lower shin & Achilles
          [side * 0.082, 0.068, -0.002], // Sculpted ankle malleoli
          [side * 0.084, 0.026, 0.032], // Foot arch / instep
          [side * 0.086, 0.006, 0.072], // Rounded forefoot & toes grounded flush
        ],
        radiiX: [0.090, 0.094, 0.091, 0.080, 0.062, 0.051, 0.057, 0.048, 0.036, 0.033, 0.038, 0.034],
        radiiZ: [0.098, 0.102, 0.098, 0.086, 0.066, 0.055, 0.061, 0.050, 0.039, 0.039, 0.064, 0.034],
        rings: legRings,
        cols: legCols,
        uvUStart: side < 0 ? 0.02 : 0.52,
        uvUEnd: side < 0 ? 0.48 : 0.98,
        uvVStart: 0.02,
        uvVEnd: 0.40,
        thighMobility: true,
        closeEndCap: true,
        sculptRing: (_t, ang, _vx, vy, _vz) => {
          const sinA = Math.sin(ang); // +1 front (+Z), -1 back (-Z)
          const cosA = Math.cos(ang); // +1 +X, -1 -X
          const outerDir = cosA * side; // +1 outer leg, -1 inner leg
          let ox = 0;
          let oy = 0;
          let oz = 0;

          // 1) Seamless upper-thigh outer trochanteric curve & posterior gluteal blend
          // Anterior thigh tucks smoothly beneath the inguinal crease so briefs never clip!
          const upperBlend = gauss(vy - 0.77, 0.058);
          oz -= upperBlend * Math.max(0, -sinA) * 0.024; // Back thigh meets sub-gluteal dome cleanly
          oz -= upperBlend * Math.max(0, sinA) * 0.012; // Anterior socket tucks behind pelvic front
          ox += side * upperBlend * Math.max(0, outerDir) * 0.008;

          // 2) Inner thigh soft adductor fill just below pelvic gusset (eliminates triangular gap!)
          const innerAdductor = gauss(vy - 0.695, 0.052) * Math.max(0, -outerDir);
          ox -= side * innerAdductor * 0.012;

          // 3) Anterior quadriceps gentle fullness (mid-thigh)
          const quad = gauss(vy - 0.59, 0.085) * Math.max(0, sinA);
          oz += quad * 0.008;

          // 4) Sculpted patella (kneecap) front + popliteal hollow back at y ≈ 0.435
          const kneeY = gauss(vy - 0.438, 0.024);
          oz += kneeY * Math.pow(Math.max(0, sinA), 2) * 0.0075;
          oz += kneeY * Math.pow(Math.max(0, -sinA), 2) * 0.009; // Indents back of knee forward

          // 5) Graceful gastrocnemius calf belly (projects posteriorly & slightly medially/laterally)
          const calfY = gauss(vy - 0.315, 0.068);
          oz -= calfY * Math.max(0, -sinA) * 0.012;
          ox -= side * calfY * Math.max(0, -outerDir) * 0.004;

          // 6) Crisp anterior shin crest & sculpted ankle Achilles taper
          const shinY = gauss(vy - 0.20, 0.08);
          oz += shinY * Math.pow(Math.max(0, sinA), 3) * 0.004;

          // 7) Sculpted foot heel counter (-Z) & flat grounded sole
          const footY = 1 - smoothstep(0.01, 0.065, vy);
          if (footY > 0.01) {
            oz -= footY * Math.max(0, -sinA) * 0.018; // Defined heel projection
            oy -= footY * 0.004;
          }

          return [ox, oy, oz];
        },
      },
      posList,
      uvList,
      idxList,
      regList,
      mobList,
    );
  }

  // 3. Anatomically Sculpted Left & Right Arms (Natural Fashion Poise, Seamless Shoulder Sleeve & Hand)
  // Subtle natural asymmetry breaks stiff mirror-mannequin rigidity while keeping full hip clearance across S..2XL!
  const armRings = detail === 'high' ? 42 : 28;
  const armCols = detail === 'high' ? 28 : 18;
  for (const side of [-1, 1] as const) {
    // Subtle organic contrapposto poise: left arm curves ~1.6cm wider at elbow & rests softly inward near thigh
    const poiseExtraX = side < 0 ? 0.015 : 0.0;
    const poiseExtraZ = side < 0 ? 0.008 : 0.0;
    appendSculptedAnatomicalLimb(
      {
        points: [
          [side * 0.132, 1.334, -0.007], // Deeply blended inside clavicle/pectoral/scapular girdle
          [side * 0.178, 1.320, -0.009], // Seamless acromion & deltoid cap
          [side * 0.205, 1.268, -0.012], // Rounded outer deltoid contour
          [side * (0.218 + poiseExtraX * 0.35), 1.190, -0.015], // Sculpted bicep / tricep mid-humerus
          [side * (0.228 + poiseExtraX * 0.75), 1.104, -0.020], // Lower upper arm approaching elbow
          [side * (0.238 + poiseExtraX), 1.026, -0.022], // Graceful relaxed anatomical elbow bend (~11°)
          [side * (0.246 + poiseExtraX * 0.7), 0.938, 0.002 + poiseExtraZ * 0.5], // Forearm brachioradialis sweep
          [side * (0.248 + poiseExtraX * 0.35), 0.848, 0.024 + poiseExtraZ], // Slender tapered lower forearm
          [side * (0.246 + poiseExtraX * 0.2), 0.796, 0.034 + poiseExtraZ], // Delicate wrist with ulnar styloid
          [side * (0.242 + poiseExtraX * 0.1), 0.748, 0.038 + poiseExtraZ], // Arched palm angled softly inward
          [side * 0.237, 0.712, 0.035 + poiseExtraZ], // Softly tapered fingers
          [side * 0.234, 0.692, 0.031 + poiseExtraZ], // Soft relaxed fingertips
        ],
        radiiX: [0.042, 0.045, 0.043, 0.038, 0.034, 0.031, 0.033, 0.025, 0.019, 0.017, 0.014, 0.008],
        radiiZ: [0.048, 0.049, 0.046, 0.040, 0.035, 0.033, 0.034, 0.024, 0.021, 0.028, 0.020, 0.010],
        rings: armRings,
        cols: armCols,
        uvUStart: side < 0 ? 0.04 : 0.54,
        uvUEnd: side < 0 ? 0.46 : 0.96,
        uvVStart: 0.44,
        uvVEnd: 0.80,
        closeEndCap: true,
        sculptRing: (t, ang, _vx, vy, _vz) => {
          const sinA = Math.sin(ang); // +1 front (+Z), -1 back (-Z)
          const cosA = Math.cos(ang); // +1 +X, -1 -X
          const outerDir = cosA * side;
          let ox = 0;
          let oy = 0;
          let oz = 0;

          // 1) Continuous deltoid curve blending seamlessly out of trapezius & pectoral collar
          const deltoid = gauss(t - 0.16, 0.088);
          ox += side * deltoid * Math.max(0, outerDir) * 0.007;
          oz += deltoid * Math.max(0, sinA) * 0.003;

          // 2) Subtle bicep front & tricep back muscle planes
          const upperArm = gauss(t - 0.32, 0.11);
          oz += upperArm * Math.max(0, sinA) * 0.0045;
          oz -= upperArm * Math.max(0, -sinA) * 0.004;

          // 3) Soft olecranon elbow contour & forearm brachioradialis fullness
          const elbow = gauss(t - 0.46, 0.045);
          oz -= elbow * Math.max(0, -sinA) * 0.0035;
          const forearm = gauss(t - 0.60, 0.09);
          ox += side * forearm * Math.max(0, outerDir) * 0.0038;
          oz += forearm * Math.max(0, sinA) * 0.0035;

          // 4) Sculpted wrist bone & anterior thumb ridge + softly curled fingers
          const wristBone = gauss(t - 0.74, 0.028) * Math.max(0, outerDir);
          ox += side * wristBone * 0.0022;

          const thumbZone = gauss(t - 0.85, 0.044) * Math.pow(Math.max(0, sinA), 2.2);
          oz += thumbZone * 0.014;
          ox -= side * thumbZone * 0.0045;

          if (vy < 0.745) {
            const fingerCurl = smoothstep(0.745, 0.68, vy);
            ox -= side * fingerCurl * 0.0075;
            oz -= fingerCurl * 0.003;
          }

          return [ox, oy, oz];
        },
      },
      posList,
      uvList,
      idxList,
      regList,
      mobList,
    );
  }

  const positions = new Float32Array(posList);
  const restPositions = new Float32Array(posList);
  const normals = new Float32Array(positions.length);
  const uvs = new Float32Array(uvList);
  const indices = new Uint32Array(idxList);
  const regionIds = new Uint8Array(regList);
  const mobilityWeights = new Float32Array(mobList);

  recomputeMeshNormals(positions, indices, normals);
  stitchTorsoSeamNormals(normals, torsoRings, torsoCols);

  // 4. Precompute True 3D Volumetric Anatomical Morph Basis Fields
  // Strictly locked to 0 on head & neck (y >= 1.38) so sizing NEVER distorts head/face!
  const vCount = positions.length / 3;
  const morphSize = new Float32Array(vCount * 3);
  const morphBust = new Float32Array(vCount * 3);
  const morphHip = new Float32Array(vCount * 3);
  const morphWaist = new Float32Array(vCount * 3);
  const morphThigh = new Float32Array(vCount * 3);

  // Track exact vertex boundary between legs and arms so morph masks are 100% exact!
  const legVertexEnd = torsoVertexCount + 2 * ((legRings + 1) * (legCols + 1) + 1);

  for (let i = 0; i < vCount; i++) {
    const k = i * 3;
    const x = restPositions[k];
    const y = restPositions[k + 1];
    const z = restPositions[k + 2];

    const headLock = 1 - smoothstep(1.34, 1.40, y);
    const footLock = smoothstep(0.06, 0.24, y);
    const bodyMask = headLock * footLock;
    if (bodyMask <= 1e-4) continue;

    const signX = x >= 0 ? 1 : -1;
    const isArm = i >= legVertexEnd;

    // A) Overall body size morph (S Slim -> M Normal -> L Curvy -> XL Voluptuous -> 2XL Plus)
    if (isArm) {
      // Shift arms smoothly outward & add subtle upper-arm fullness as body size scales up
      const armShiftX = signX * 0.036 * smoothstep(0.68, 1.34, y);
      const upperArmSoft = gauss(y - 1.20, 0.14) * 0.008;
      morphSize[k] = armShiftX + signX * upperArmSoft;
      morphSize[k + 2] = z * 0.08 * smoothstep(0.85, 1.30, y);
    } else {
      const torsoEnv = smoothstep(0.18, 0.54, y) * headLock;
      const radialScale = 0.175 * torsoEnv;
      morphSize[k] = x * radialScale;
      morphSize[k + 2] = z * radialScale * (z < 0 ? 1.08 : 1.05);
    }

    // B) Bust fullness & 3D projection morph (natural teardrop forward +Z expansion)
    if (!isArm && z > 0.01 && y > 1.08 && y < 1.35) {
      const dLeft = Math.hypot(x + 0.088, y - 1.21, (z - 0.155) * 0.6);
      const dRight = Math.hypot(x - 0.088, y - 1.21, (z - 0.155) * 0.6);
      const wBust = (gauss(dLeft, 0.084) + gauss(dRight, 0.084)) * smoothstep(0.01, 0.06, z) * headLock;
      if (wBust > 0.002) {
        morphBust[k] = signX * 0.014 * wBust;
        morphBust[k + 1] = -0.008 * wBust * smoothstep(1.25, 1.15, y);
        morphBust[k + 2] = 0.036 * wBust;
      }
    }

    // C) Hip & Buttock fullness morph (shared smoothly across BOTH lower torso AND upper thighs -> zero shelf!)
    if (!isArm && y > 0.56 && y < 1.05) {
      const wHipY = gauss(y - 0.825, 0.115);
      morphHip[k] = x * 0.18 * wHipY;
      if (z < 0) {
        const wGlute = gauss(y - 0.82, 0.105) * smoothstep(0.0, -0.05, z);
        morphHip[k + 2] = -0.034 * wGlute;
        morphHip[k + 1] = -0.004 * wGlute;
      } else {
        morphHip[k + 2] = z * 0.10 * wHipY;
      }
    } else if (isArm && y < 1.02) {
      // Gently clear hands outward when hip slider increases so hands NEVER clip fuller hips!
      const clearHip = smoothstep(1.02, 0.72, y);
      morphHip[k] = signX * 0.026 * clearHip;
    }

    // D) Waist contour morph (- cinched hourglass, + soft fuller waist/tummy)
    if (!isArm && y > 0.88 && y < 1.17) {
      const wWaist = gauss(y - 1.032, 0.072);
      morphWaist[k] = x * 0.21 * wWaist;
      morphWaist[k + 2] = z * 0.19 * wWaist;
    }

    // E) Upper thigh fullness morph (flows seamlessly into hip/glute curve)
    if (!isArm && y > 0.42 && y < 0.86) {
      const wThigh = gauss(y - 0.68, 0.115);
      morphThigh[k] = x * 0.17 * wThigh;
      morphThigh[k + 2] = z * 0.18 * wThigh;
    }
  }

  // 5. Internal Skeletal Collision Capsules (thoracic ribcage + pelvic bone core)
  const colliders: InternalCapsule[] = [
    {
      name: 'thorax_core',
      a: [0, 1.13, -0.010],
      b: [0, 1.31, -0.008],
      radius: 0.072,
    },
    {
      name: 'pelvis_core',
      a: [0, 0.79, -0.006],
      b: [0, 0.93, 0.002],
      radius: 0.074,
    },
  ];

  const landmarks = computeMorphedLandmarks({
    sizeDelta: 0,
    bustDelta: 0,
    hipDelta: 0,
    waistDelta: 0,
    thighDelta: 0,
  });

  return {
    positions,
    restPositions,
    normals,
    uvs,
    indices,
    regionIds,
    mobilityWeights,
    torsoRings,
    torsoCols,
    torsoVertexCount,
    torsoYMin: yMin,
    torsoYMax: yMax,
    morphSize,
    morphBust,
    morphHip,
    morphWaist,
    morphThigh,
    colliders,
    landmarks,
  };
}

/**
 * Computes live 3D anatomical landmarks matching any BodyMorph3D state.
 */
export function computeMorphedLandmarks(morph: BodyMorph3D): AnatomicalLandmarks3D {
  const bustX = 0.088 + morph.sizeDelta * 0.015 + morph.bustDelta * 0.014;
  const bustZ = 0.172 + morph.sizeDelta * 0.022 + morph.bustDelta * 0.044;
  const bustY = 1.21 - morph.bustDelta * 0.007;

  const gluteX = 0.084 + morph.sizeDelta * 0.016 + morph.hipDelta * 0.018;
  const gluteZ = -(0.194 + morph.sizeDelta * 0.026 + morph.hipDelta * 0.044);
  const gluteY = 0.838 - morph.hipDelta * 0.004;

  const hipFrontZ = 0.114 + morph.sizeDelta * 0.022 + morph.hipDelta * 0.016;
  const backBandZ = -(0.112 + morph.sizeDelta * 0.020);

  return {
    leftBust: [-bustX, bustY, bustZ],
    rightBust: [bustX, bustY, bustZ],
    waistHip: [0, 0.905, hipFrontZ],
    leftGlute: [-gluteX, gluteY, gluteZ],
    rightGlute: [gluteX, gluteY, gluteZ],
    backBand: [0, 1.158, backBandZ],
    shoulderY: 1.352,
    bustY: 1.212,
    underbustY: 1.148,
    waistY: 1.032,
    hipY: 0.844,
    crotchY: 0.728,
    thighTopY: 0.77,
  };
}

/**
 * Evaluates morphed base 3D rest positions directly into `outPositions` (zero allocations).
 */
export function applyBodyMorph3D(
  body: VolumetricBodyData,
  morph: BodyMorph3D,
  outPositions: Float32Array,
): void {
  const rest = body.restPositions;
  const mSize = body.morphSize;
  const mBust = body.morphBust;
  const mHip = body.morphHip;
  const mWaist = body.morphWaist;
  const mThigh = body.morphThigh;

  const wSize = clamp(morph.sizeDelta, -1.15, 1.25);
  const wBust = clamp(morph.bustDelta, -1.2, 1.35);
  const wHip = clamp(morph.hipDelta, -1.2, 1.35);
  const wWaist = clamp(morph.waistDelta, -1.1, 1.25);
  const wThigh = clamp(morph.thighDelta, -1.1, 1.25);

  const len = rest.length;
  for (let i = 0; i < len; i++) {
    outPositions[i] =
      rest[i] +
      mSize[i] * wSize +
      mBust[i] * wBust +
      mHip[i] * wHip +
      mWaist[i] * wWaist +
      mThigh[i] * wThigh;
  }
}

/**
 * Computes signed volume of a closed/lofted mesh section (for anatomical volume sanity testing).
 */
export function computeTorsoSignedVolume(
  positions: Float32Array,
  indices: Uint32Array,
  maxVertexIndex: number,
): number {
  let vol6 = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    if (a >= maxVertexIndex || b >= maxVertexIndex || c >= maxVertexIndex) continue;

    const ia = a * 3;
    const ib = b * 3;
    const ic = c * 3;

    const ax = positions[ia];
    const ay = positions[ia + 1];
    const az = positions[ia + 2];
    const bx = positions[ib];
    const by = positions[ib + 1];
    const bz = positions[ib + 2];
    const cx = positions[ic];
    const cy = positions[ic + 1];
    const cz = positions[ic + 2];

    vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return Math.abs(vol6 / 6);
}
