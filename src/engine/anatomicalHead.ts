/**
 * Dedicated High-Resolution Sculpted 3D Female Head & Facial Anatomy Module
 *
 * Replaces the crude top-of-torso lathe cylinder with an anatomically proportioned,
 * multi-part couture digital-fashion human head assembly:
 *  - Mounted cleanly at world (0, 1.542, 0.010) atop a natural ~9cm cervical neck
 *    so chin sits at y ≈ 1.442m, eye line at y ≈ 1.548m, and crown at y ≈ 1.648m.
 *  - Clean unoccluded facial UV mapping matching the live PBR skin complexion 100% seamlessly.
 *  - Soft, classical feminine oval face, gentle editorial nose profile, recessed orbital sockets,
 *    sculpted skin-toned upper/lower 3D eyelid hoods framing natural almond eyes (zero protruding
 *    bug-eyes!), delicate tapered lash line, fine brows, satin rose lips, and anatomical ears.
 */

import * as THREE from 'three';
import type { GarmentStyleId } from '../data/catalog';

export const SCULPTED_HEAD_CENTER_Y = 1.542;
export const SCULPTED_HEAD_CENTER_Z = 0.010;

export interface PersonaFacialPalette {
  eyeIrisHex: string;
  eyeRimHex: string;
  browHex: string;
  lashHex: string;
  lipTintHex: string;
  jawScale: number;
  cheekFullness: number;
  lipFullness: number;
}

export const PERSONA_FACIAL_PALETTES: Record<GarmentStyleId, PersonaFacialPalette> = {
  sculpt: {
    // Maya — warm brunette, deep hazel-amber eyes, soft rosy-nude lip
    eyeIrisHex: '#4F3620',
    eyeRimHex: '#1F130B',
    browHex: '#231712',
    lashHex: '#151010',
    lipTintHex: '#A6635E',
    jawScale: 1.0,
    cheekFullness: 1.03,
    lipFullness: 1.02,
  },
  satin: {
    // Zara — espresso hair, deep warm brown eyes, muted rose-berry lip
    eyeIrisHex: '#352014',
    eyeRimHex: '#170D08',
    browHex: '#1A1312',
    lashHex: '#100D0E',
    lipTintHex: '#945254',
    jawScale: 0.97,
    cheekFullness: 1.0,
    lipFullness: 1.06,
  },
  seamless: {
    // Chloe — honey blonde, soft steel-blue eyes, warm peach-rose lip
    eyeIrisHex: '#4A6370',
    eyeRimHex: '#22313B',
    browHex: '#6E5238',
    lashHex: '#261C16',
    lipTintHex: '#B6776F',
    jawScale: 0.99,
    cheekFullness: 0.98,
    lipFullness: 0.96,
  },
  sport: {
    // Amara — deep ebony hair, rich dark espresso eyes, warm terracotta-plum lip
    eyeIrisHex: '#271710',
    eyeRimHex: '#110906',
    browHex: '#141011',
    lashHex: '#0E0B0C',
    lipTintHex: '#804543',
    jawScale: 1.01,
    cheekFullness: 1.04,
    lipFullness: 1.10,
  },
  bikini_beach: {
    // Sienna — warm auburn, olive-hazel eyes, warm terracotta-nude lip
    eyeIrisHex: '#495A3F',
    eyeRimHex: '#1E291B',
    browHex: '#512B1B',
    lashHex: '#1E1310',
    lipTintHex: '#A66558',
    jawScale: 1.0,
    cheekFullness: 1.02,
    lipFullness: 1.02,
  },
  onepiece_beach: {
    // Nadia — warm chestnut, amber-hazel eyes, soft dusty-rose lip
    eyeIrisHex: '#4D3F2A',
    eyeRimHex: '#1F1810',
    browHex: '#2B1E18',
    lashHex: '#151110',
    lipTintHex: '#A46564',
    jawScale: 0.98,
    cheekFullness: 1.01,
    lipFullness: 1.02,
  },
};

export interface SculptedHeadBundle {
  group: THREE.Group;
  headMesh: THREE.Mesh;
  updatePersona: (styleId: GarmentStyleId, skinHex: string) => void;
  dispose: () => void;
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
 * Generates a realistic 256x256 human eyeball texture with naturally shaded warm-ivory sclera
 * (never stark cartoon #FFF white!), soft limbal ring, fibrous iris, deep pupil, and gentle studio catchlight.
 */
function buildIrisTexture(irisHex: string, rimHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Soft warm-ivory sclera with realistic orbital ambient shading around edges
  const scleraGrad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.14, size * 0.5, size * 0.5, size * 0.56);
  scleraGrad.addColorStop(0, '#DED5CE');
  scleraGrad.addColorStop(0.52, '#CFC3BA');
  scleraGrad.addColorStop(1, '#AE9C93');
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const irisR = size * 0.235;

  // Soft limbal transition shadow
  const limbalGrad = ctx.createRadialGradient(cx, cy, irisR * 0.85, cx, cy, irisR * 1.15);
  limbalGrad.addColorStop(0, 'rgba(30,22,18,0.45)');
  limbalGrad.addColorStop(1, 'rgba(30,22,18,0)');
  ctx.fillStyle = limbalGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Outer limbal ring
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fillStyle = rimHex;
  ctx.fill();

  // Iris pigment radial gradient
  const irisGrad = ctx.createRadialGradient(cx, cy, irisR * 0.28, cx, cy, irisR * 0.94);
  irisGrad.addColorStop(0, '#140F0C');
  irisGrad.addColorStop(0.36, irisHex);
  irisGrad.addColorStop(0.76, irisHex);
  irisGrad.addColorStop(1, rimHex);
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 0.94, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();

  // Subtle iris stroma fibers
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const len = irisR * (0.48 + ((i * 19) % 10) * 0.036);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,232,205,0.14)' : 'rgba(18,10,6,0.22)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * irisR * 0.34, Math.sin(a) * irisR * 0.34);
    ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();

  // Soft upper-eyelid shadow cast over top 25% of eye (adds huge lifelike depth!)
  const lidShadow = ctx.createLinearGradient(0, cy - irisR * 1.4, 0, cy + irisR * 0.2);
  lidShadow.addColorStop(0, 'rgba(32,20,16,0.48)');
  lidShadow.addColorStop(0.55, 'rgba(32,20,16,0.16)');
  lidShadow.addColorStop(1, 'rgba(32,20,16,0)');
  ctx.fillStyle = lidShadow;
  ctx.fillRect(0, 0, size, size * 0.56);

  // Pupil
  ctx.beginPath();
  ctx.arc(cx, cy, irisR * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = '#0D0B0A';
  ctx.fill();

  // Crisp studio softbox catchlight
  ctx.beginPath();
  ctx.ellipse(cx + irisR * 0.24, cy - irisR * 0.24, irisR * 0.14, irisR * 0.11, -0.35, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 250, 244, 0.84)';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the dedicated sculpted 3D female cranium + face BufferGeometry.
 * Local center (0, 0, 0), height ≈ 0.210m (chin ≈ -0.100, crown ≈ +0.104), width ≈ 0.149m, depth ≈ 0.184m.
 */
function buildSculptedCraniumGeometry(detail: 'high' | 'mobile'): THREE.BufferGeometry {
  const latSegs = detail === 'high' ? 60 : 44;
  const lonSegs = detail === 'high' ? 76 : 52;

  const positions: number[] = [];
  const uvs: number[] = [];
  const uv2s: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= latSegs; r++) {
    const v = r / latSegs; // 0 = crown (+Y), 1 = neck socket (-Y)
    const phi = 0.03 + v * (Math.PI - 0.06);
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    for (let c = 0; c <= lonSegs; c++) {
      const u = c / lonSegs;
      const theta = (u - 0.5) * Math.PI * 2; // 0 = front (+Z), ±PI = back (-Z)
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // 1. Balanced Classical Feminine Oval Cranium
      let rx = 0.0745;
      let ry = 0.104;
      let rz = cosT >= 0 ? 0.086 : 0.095;

      // Soft feminine oval jaw taper (not sharp/pointy)
      const lowerFace = smoothstep(0.45, 0.88, v);
      rx *= 1 - lowerFace * 0.25;

      // Natural parietal fullness
      const parietal = gauss(v - 0.30, 0.17);
      rx += parietal * 0.0045;
      rz += parietal * (cosT < 0 ? 0.0085 : 0.002);

      // Occiput curve into nape
      const backMask = smoothstep(-0.1, 0.45, -cosT);
      const napeTuck = smoothstep(0.60, 0.90, v) * backMask;
      rz -= napeTuck * 0.020;

      let x = rx * sinP * sinT;
      let y = ry * cosP;
      let z = rz * sinP * cosT;

      z += -0.006 + smoothstep(0.32, 0.72, v) * 0.007;

      // Seamless underside neck-socket blend meeting torso neck cleanly at y ≈ 1.44..1.47
      const neckSocket = smoothstep(0.84, 1.0, v);
      if (neckSocket > 0) {
        const neckTargetX = 0.0445 * sinT;
        const neckTargetZ = -0.008 + 0.046 * cosT;
        x = x * (1 - neckSocket) + neckTargetX * neckSocket;
        z = z * (1 - neckSocket) + neckTargetZ * neckSocket;
        y -= neckSocket * 0.014;
      }

      // 2. Refined Classical Facial Landmarks (Front Hemisphere)
      const frontMask = smoothstep(0.05, 0.55, cosT);
      if (frontMask > 0.001 && v > 0.18 && v < 0.94) {
        // Gentle temporal contour
        const templeHollow =
          gauss(v - 0.36, 0.09) *
          (gauss(theta + 0.92, 0.22) + gauss(theta - 0.92, 0.22)) *
          frontMask;
        x *= 1 - templeHollow * 0.045;

        // Soft feminine brow arch
        const browArchY = 0.422 - Math.abs(theta) * 0.015;
        const browRidge =
          gauss(v - browArchY, 0.028) *
          smoothstep(0.06, 0.28, Math.abs(theta)) *
          (1 - smoothstep(0.56, 0.85, Math.abs(theta))) *
          frontMask;
        z += browRidge * 0.0036;

        // Deeply recessed orbital sockets (so eyes sit NATURALLY inside sockets, never bulging!)
        const eyeL = gauss(theta + 0.345, 0.145) * gauss(v - 0.490, 0.038) * frontMask;
        const eyeR = gauss(theta - 0.345, 0.145) * gauss(v - 0.490, 0.038) * frontMask;
        z -= (eyeL + eyeR) * 0.0155;

        // Soft lower orbital rim (blends cleanly into cheek)
        const lowerRim =
          (gauss(theta + 0.35, 0.16) + gauss(theta - 0.35, 0.16)) *
          gauss(v - 0.542, 0.024) *
          frontMask;
        z += lowerRim * 0.0028;

        // Soft high cheekbones & gentle cheek fullness
        const cheekL = gauss(theta + 0.62, 0.23) * gauss(v - 0.565, 0.062) * frontMask;
        const cheekR = gauss(theta - 0.62, 0.23) * gauss(v - 0.565, 0.062) * frontMask;
        const buccalL = gauss(theta + 0.56, 0.19) * gauss(v - 0.690, 0.055) * frontMask;
        const buccalR = gauss(theta - 0.56, 0.19) * gauss(v - 0.690, 0.055) * frontMask;
        z += (cheekL + cheekR) * 0.0072 - (buccalL + buccalR) * 0.0020;
        x += (cheekR - cheekL) * 0.0042;

        // Delicate Editorial Female Nose (smooth bridge, soft rounded tip — NO sharp beak!)
        const glabella = gauss(theta, 0.11) * gauss(v - 0.462, 0.026) * frontMask;
        const noseBridge =
          gauss(theta, 0.095) *
          smoothstep(0.46, 0.52, v) *
          (1 - smoothstep(0.57, 0.625, v)) *
          frontMask;
        const noseTip = gauss(theta, 0.115) * gauss(v - 0.592, 0.027) * frontMask;
        const noseAlaL = gauss(theta + 0.125, 0.070) * gauss(v - 0.604, 0.021) * frontMask;
        const noseAlaR = gauss(theta - 0.125, 0.070) * gauss(v - 0.604, 0.021) * frontMask;
        const nostrilL = gauss(theta + 0.072, 0.036) * gauss(v - 0.620, 0.011) * frontMask;
        const nostrilR = gauss(theta - 0.072, 0.036) * gauss(v - 0.620, 0.011) * frontMask;
        const noseUnderCut = gauss(theta, 0.14) * gauss(v - 0.630, 0.015) * frontMask;

        z +=
          noseBridge * 0.0068 +
          noseTip * 0.0108 +
          (noseAlaL + noseAlaR) * 0.0048 -
          glabella * 0.0018 -
          (nostrilL + nostrilR) * 0.0028 -
          noseUnderCut * 0.0032;
        y += noseTip * 0.0012 - noseUnderCut * 0.0012;

        // Subtle Philtrum, Smooth Sculpted Mouth Mound & Labiomental Curve
        const philtrum = gauss(theta, 0.055) * gauss(v - 0.658, 0.020) * frontMask;
        const mouthCurve = Math.abs(theta) * 0.020;
        const upperLipArch =
          (gauss(theta + 0.062, 0.105) + gauss(theta - 0.062, 0.105)) *
          gauss(v - (0.692 + mouthCurve), 0.017) *
          frontMask;
        const lipPartLine = gauss(theta, 0.20) * gauss(v - (0.710 + mouthCurve * 0.6), 0.008) * frontMask;
        const lowerLip =
          gauss(theta, 0.17) * gauss(v - (0.728 + mouthCurve * 0.45), 0.019) * frontMask;
        const labiomental = gauss(theta, 0.22) * gauss(v - 0.766, 0.020) * frontMask;

        z +=
          upperLipArch * 0.0068 +
          lowerLip * 0.0078 -
          philtrum * 0.0018 -
          lipPartLine * 0.0032 -
          labiomental * 0.0034;

        // Soft Rounded Feminine Chin & Gentle Jawline
        const chin = gauss(theta, 0.22) * gauss(v - 0.818, 0.038) * frontMask;
        const subMentalCut = gauss(theta, 0.42) * gauss(v - 0.888, 0.032) * frontMask;
        z += chin * 0.0088 - subMentalCut * 0.012;
        y -= chin * 0.002;

        const jawAngle =
          (gauss(theta + 1.04, 0.24) + gauss(theta - 1.04, 0.24)) *
          gauss(v - 0.725, 0.048);
        x += (theta >= 0 ? 1 : -1) * jawAngle * 0.0032;
      }

      positions.push(x, y, z);
      // Map head albedo & AO UVs cleanly into the bright, even upper-chest/decolletage zone
      // (avoids sampling the torso's dark under-chin AO band, guaranteeing 100% seamless face-to-neck color!)
      uvs.push(0.32 + u * 0.36, 0.68 - v * 0.08);
      uv2s.push(0.50, 0.66);
    }
  }

  const stride = lonSegs + 1;
  for (let r = 0; r < latSegs; r++) {
    for (let c = 0; c < lonSegs; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uv2s, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Builds sculpted 3D skin-toned upper or lower eyelid hood wrapping smoothly OVER the recessed eyeball,
 * creating a natural almond-shaped eye aperture instead of protruding white spheres!
 */
function buildEyelidHoodGeometry(side: -1 | 1, isUpper: boolean): THREE.BufferGeometry {
  const rows = 8;
  const cols = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const uv2s: number[] = [];
  const indices: number[] = [];

  const eyeCx = side * 0.0268;
  const eyeCy = 0.0036;
  const eyeCz = 0.0598;
  const lidR = 0.0114;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows; // 0 = eye opening edge, 1 = outer orbital blend into face skin
    for (let c = 0; c <= cols; c++) {
      const u = c / cols; // 0 = inner corner, 1 = outer corner
      const s = u * 2 - 1; // -1..+1
      const cornerPinch = Math.cos(s * Math.PI * 0.5);

      // Almond horizontal angle around eyeball
      const az = s * 0.78 * side;
      // Vertical elevation angle: upper lid covers top down to +18° (+pinch at corners);
      // lower lid covers bottom up to -20°
      const edgeElev = isUpper
        ? 0.08 + cornerPinch * 0.30 - (u - 0.5) * 0.04
        : -0.06 - cornerPinch * 0.26 + (u - 0.5) * 0.04;
      const outerElev = isUpper ? 1.12 : -0.95;
      const elev = edgeElev + v * (outerElev - edgeElev);

      const cosE = Math.cos(elev);
      const sinE = Math.sin(elev);
      const rad = lidR + (1 - v) * 0.0008 + Math.sin(v * Math.PI) * 0.0014;

      const x = eyeCx + Math.sin(az) * cosE * rad * 1.15;
      const y = eyeCy + sinE * rad * 1.05;
      const z = eyeCz + Math.cos(az) * cosE * rad - v * 0.0018;

      positions.push(x, y, z);
      uvs.push(0.48 + u * 0.04, 0.65);
      uv2s.push(0.50, 0.66);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      if ((isUpper && side === 1) || (!isUpper && side === -1)) {
        indices.push(a, e, b);
        indices.push(b, e, d);
      } else {
        indices.push(a, b, e);
        indices.push(b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uv2s, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted 3D anatomical ears (left or right auricle with helix ridge & concha).
 */
function buildSculptedEarGeometry(side: -1 | 1): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.0185, 18, 16);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    x *= 0.32;
    y *= 1.45;
    z *= 0.80;

    const yNorm = y / 0.027;
    z += yNorm * 0.004;
    x += side * (0.0028 * (1 - yNorm * yNorm) + (yNorm > 0.2 ? 0.0018 : -0.001));

    const concha = gauss(y + 0.002, 0.010) * gauss(z - 0.002, 0.008);
    if (x * side > 0) {
      x -= side * concha * 0.0038;
    }

    pos.setXYZ(i, x, y, z);
    uv.setXY(i, 0.50, 0.65);
  }
  geo.setAttribute('uv2', uv);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an ultra-delicate tapered upper eyelash line resting flush along the upper eyelid rim.
 */
function buildUpperLashLineGeometry(side: -1 | 1): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 10;
  const eyeCx = side * 0.0268;
  const eyeCy = 0.0036;
  const eyeCz = 0.0598;
  const rad = 0.0124;

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const s = u * 2 - 1;
    const cornerPinch = Math.cos(s * Math.PI * 0.5);
    const az = s * 0.78 * side;
    const elev = 0.08 + cornerPinch * 0.30 - (u - 0.5) * 0.04;
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    pts.push(
      new THREE.Vector3(
        eyeCx + Math.sin(az) * cosE * rad * 1.15,
        eyeCy + sinE * rad * 1.05,
        eyeCz + Math.cos(az) * cosE * rad + 0.0007,
      ),
    );
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, 14, 0.00105, 6, false);
}

/**
 * Builds a delicate, natural contoured 3D eyebrow resting flush along the supraorbital brow arch.
 */
function buildEyebrowGeometry(side: -1 | 1): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const arch = Math.sin(Math.pow(t, 0.78) * Math.PI) * 0.0044;
    const x = side * (0.0125 + t * 0.0325);
    const y = 0.0185 + arch - t * 0.0012;
    const z = 0.0752 + Math.cos(t * Math.PI * 0.55) * 0.0048 - t * 0.0092;
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 16, 0.00145, 6, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const center = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const ring = Math.floor(i / 7);
    const t = clamp01(ring / 16);
    curve.getPoint(t, center);
    const scaleX = 1.0 - t * 0.52;
    const scaleY = (1.05 - t * 0.62) * (t < 0.14 ? 0.72 + t * 2 : 1.0);
    const scaleZ = 0.38;
    pos.setXYZ(
      i,
      center.x + (pos.getX(i) - center.x) * scaleX,
      center.y + (pos.getY(i) - center.y) * scaleY,
      center.z + (pos.getZ(i) - center.z) * scaleZ,
    );
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds sculpted 3D cupid's-bow vermilion lips flush against the curved lower face plane.
 */
function buildSculptedLipsGeometry(): THREE.BufferGeometry {
  const rows = 14;
  const cols = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const s = u * 2 - 1;
      const absS = Math.abs(s);
      const widthEnv = Math.pow(Math.max(0, 1 - absS * absS), 0.75);

      const x = s * 0.021;
      const cupidsBow = 1.0 - 0.24 * Math.exp(-Math.pow(absS / 0.22, 2));
      const upperH = 0.0046 * widthEnv * cupidsBow;
      const lowerH = 0.0060 * widthEnv;
      const cornerSmile = absS * absS * 0.0014;

      let y: number;
      let bulgeZ: number;
      if (v <= 0.5) {
        const t = v / 0.5;
        y = -0.0432 + upperH * (1 - t) + cornerSmile;
        bulgeZ = Math.sin(t * Math.PI) * 0.0028 * widthEnv;
      } else {
        const t = (v - 0.5) / 0.5;
        y = -0.0432 - lowerH * t + cornerSmile;
        bulgeZ = Math.sin(t * Math.PI) * 0.0036 * widthEnv;
      }

      const archZ = 0.0748 - absS * absS * 0.0108 + bulgeZ;
      positions.push(x, y, archZ);
      uvs.push(u, v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = (r + 1) * stride + c;
      const d = (r + 1) * stride + (c + 1);
      const e = r * stride + (c + 1);
      indices.push(a, b, e);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates the complete dedicated 3D sculpted female head assembly mounted cleanly at the top
 * of the cervical spine. Shares the live PBR skin material for seamless neck-to-head continuity.
 */
export function createSculptedHeadAssembly(
  skinMaterial: THREE.MeshPhysicalMaterial,
  initialStyleId: GarmentStyleId,
  initialSkinHex: string,
  detail: 'high' | 'mobile' = 'high',
): SculptedHeadBundle {
  const palette = PERSONA_FACIAL_PALETTES[initialStyleId] ?? PERSONA_FACIAL_PALETTES.sculpt;
  const group = new THREE.Group();
  group.name = 'sculpted_anatomical_head';
  group.position.set(0, SCULPTED_HEAD_CENTER_Y, SCULPTED_HEAD_CENTER_Z);

  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Primary Sculpted Cranium & Face Mesh
  const headGeo = buildSculptedCraniumGeometry(detail);
  disposables.push(headGeo);
  const headMesh = new THREE.Mesh(headGeo, skinMaterial);
  headMesh.name = 'sculpted_head_cranium';
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  group.add(headMesh);

  // 2. Left & Right Sculpted Anatomical Ears
  for (const side of [-1, 1] as const) {
    const earGeo = buildSculptedEarGeometry(side);
    disposables.push(earGeo);
    const earMesh = new THREE.Mesh(earGeo, skinMaterial);
    earMesh.position.set(side * 0.0715, -0.004, -0.006);
    earMesh.rotation.y = side * -0.22;
    earMesh.rotation.z = side * -0.07;
    earMesh.castShadow = true;
    earMesh.receiveShadow = true;
    group.add(earMesh);
  }

  // 3. Recessed 3D Eyeballs nestled inside orbital sockets + Sculpted Skin Eyelid Hoods
  let irisTex = buildIrisTexture(palette.eyeIrisHex, palette.eyeRimHex);
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 0.85,
    clearcoatRoughness: 0.06,
    ior: 1.38,
    envMapIntensity: 0.55,
  });
  disposables.push(eyeMat);

  const eyeGeo = new THREE.SphereGeometry(0.0102, 22, 18);
  eyeGeo.rotateY(-Math.PI * 0.5);
  disposables.push(eyeGeo);

  const lashMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.lashHex),
    roughness: 0.65,
    metalness: 0.0,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.browHex),
    roughness: 0.72,
    metalness: 0.0,
  });
  disposables.push(lashMat, browMat);

  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(side * 0.0268, 0.0036, 0.0598);
    eye.rotation.y = side * 0.03;
    group.add(eye);

    // Sculpted skin-toned upper & lower eyelid hoods framing a realistic almond aperture!
    const upperLidGeo = buildEyelidHoodGeometry(side, true);
    const lowerLidGeo = buildEyelidHoodGeometry(side, false);
    const upperLashGeo = buildUpperLashLineGeometry(side);
    const browGeo = buildEyebrowGeometry(side);
    disposables.push(upperLidGeo, lowerLidGeo, upperLashGeo, browGeo);

    const upperLid = new THREE.Mesh(upperLidGeo, skinMaterial);
    const lowerLid = new THREE.Mesh(lowerLidGeo, skinMaterial);
    const upperLash = new THREE.Mesh(upperLashGeo, lashMat);
    const brow = new THREE.Mesh(browGeo, browMat);
    group.add(upperLid, lowerLid, upperLash, brow);
  }

  // 4. Sculpted 3D Vermilion Lips (Subtle Natural Satin Finish)
  const lipGeo = buildSculptedLipsGeometry();
  disposables.push(lipGeo);
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(palette.lipTintHex),
    roughness: 0.42,
    metalness: 0.0,
    ior: 1.38,
    specularIntensity: 0.36,
    sheen: 0.22,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#E8BEB9'),
    envMapIntensity: 0.38,
  });
  disposables.push(lipMat);
  const lipMesh = new THREE.Mesh(lipGeo, lipMat);
  lipMesh.name = 'sculpted_lips';
  group.add(lipMesh);

  const updatePersona = (styleId: GarmentStyleId, skinHex: string) => {
    const p = PERSONA_FACIAL_PALETTES[styleId] ?? PERSONA_FACIAL_PALETTES.sculpt;
    const prevIris = irisTex;
    irisTex = buildIrisTexture(p.eyeIrisHex, p.eyeRimHex);
    eyeMat.map = irisTex;
    eyeMat.needsUpdate = true;
    prevIris.dispose();

    lashMat.color.set(p.lashHex);
    browMat.color.set(p.browHex);

    const skinCol = new THREE.Color(skinHex);
    const lipBase = new THREE.Color(p.lipTintHex).lerp(skinCol, 0.36);
    lipMat.color.copy(lipBase);

    headMesh.scale.set(p.jawScale, 1.0, 1.0);
    lipMesh.scale.set(1.0, p.lipFullness, 1.0);
  };

  updatePersona(initialStyleId, initialSkinHex);

  const dispose = () => {
    irisTex.dispose();
    for (const d of disposables) d.dispose();
  };

  return { group, headMesh, updatePersona, dispose };
}
