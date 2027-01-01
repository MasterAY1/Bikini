/**
 * Cohesive Multi-Tier 3D Sculpted Salon Hair Engine
 *
 * Fits cleanly over the dedicated sculpted cranium (center y = 1.542, z = 0.010)
 * from every 360° viewing angle with:
 *  - Rich, natural melanin-calibrated PBR hair shading (zero metallic-grey sheen washout!)
 *  - Continuous anatomically contoured scalp & hairline dome with natural parting
 *  - Lush sculpted volumetric cascading wave shells + organic layered accent locks
 *    (zero angular sticking-out crown corners, zero rigid vertical plastic strips!)
 *  - Distinct editorial salon hairstyles per persona clearing the back bra clasp cleanly
 */

import * as THREE from 'three';
import type { GarmentStyleId } from '../data/catalog';
import { SCULPTED_HEAD_CENTER_Y } from './anatomicalHead';

const HY = SCULPTED_HEAD_CENTER_Y; // 1.542m

export interface PersonaHairProfile {
  baseHex: string;
  rootHex: string;
  highlightHex: string;
  sheenHex: string;
  style: 'longWaves' | 'layeredBob' | 'highBun' | 'highPonytail' | 'lowChignon';
  partOffset: number;
}

export const PERSONA_HAIR_PROFILES: Record<GarmentStyleId, PersonaHairProfile> = {
  sculpt: {
    // Maya — rich espresso-chocolate brunette with subtle warm chestnut waves
    baseHex: '#1C120E',
    rootHex: '#0D0806',
    highlightHex: '#42291C',
    sheenHex: '#5E3E2E',
    style: 'longWaves',
    partOffset: 0.012,
  },
  satin: {
    // Zara — deep glossy raven Parisian layered bob
    baseHex: '#120F12',
    rootHex: '#080708',
    highlightHex: '#2B242E',
    sheenHex: '#453D4B',
    style: 'layeredBob',
    partOffset: -0.014,
  },
  seamless: {
    // Chloe — warm honey-wheat blonde sculpted high chignon
    baseHex: '#A88450',
    rootHex: '#6B4F2C',
    highlightHex: '#D8BC8C',
    sheenHex: '#E5CFA3',
    style: 'highBun',
    partOffset: 0.0,
  },
  sport: {
    // Amara — deep obsidian sleek high runway ponytail
    baseHex: '#110E11',
    rootHex: '#070607',
    highlightHex: '#27222B',
    sheenHex: '#3E3845',
    style: 'highPonytail',
    partOffset: 0.0,
  },
  bikini_beach: {
    // Sienna — rich copper-auburn sunlit loose waves
    baseHex: '#5B2816',
    rootHex: '#32140A',
    highlightHex: '#9C4F2C',
    sheenHex: '#BD7049',
    style: 'longWaves',
    partOffset: -0.010,
  },
  onepiece_beach: {
    // Nadia — warm mocha-chestnut sculpted low chignon
    baseHex: '#261812',
    rootHex: '#130B08',
    highlightHex: '#523526',
    sheenHex: '#6E4C3B',
    style: 'lowChignon',
    partOffset: 0.010,
  },
};

interface HairTextureSet {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildHairStrandMaterialMaps(
  profile: PersonaHairProfile,
  maxAnisotropy: number,
  resolution = 512,
): HairTextureSet {
  const w = resolution;
  const h = resolution;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(w, h);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(w, h);

  const normCanvas = document.createElement('canvas');
  normCanvas.width = w;
  normCanvas.height = h;
  const nCtx = normCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(w, h);

  const cBase = new THREE.Color(profile.baseHex);
  const cRoot = new THREE.Color(profile.rootHex);
  const cHigh = new THREE.Color(profile.highlightHex);

  const colStrandTone = new Float32Array(w);
  const colStrandHeight = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const coarse = Math.sin(u * Math.PI * 2 * 22) * 0.5 + 0.5;
    const mid = Math.sin(u * Math.PI * 2 * 76 + hash1(Math.floor(u * 56)) * 6.28) * 0.5 + 0.5;
    const fine = hash1(x * 1.73);
    colStrandTone[x] = coarse * 0.34 + mid * 0.42 + fine * 0.24;
    colStrandHeight[x] = mid * 0.62 + fine * 0.38;
  }

  const tmpCol = new THREE.Color();
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    const rootDarken = Math.exp(-Math.pow(v / 0.20, 2));
    const midSheen = Math.exp(-Math.pow((v - 0.48) / 0.25, 2));

    for (let x = 0; x < w; x++) {
      const i4 = (y * w + x) * 4;
      const waveShift = Math.sin(v * Math.PI * 4.5 + x * 0.03) * 1.6;
      const sx = ((Math.round(x + waveShift) % w) + w) % w;
      const sxPrev = (sx - 1 + w) % w;
      const sxNext = (sx + 1) % w;

      const tone = colStrandTone[sx];
      const highlightAmt = Math.max(0, (tone - 0.52) * 1.35) * (0.35 + midSheen * 0.55);

      tmpCol.copy(cBase);
      tmpCol.lerp(cRoot, rootDarken * 0.58);
      tmpCol.lerp(cHigh, highlightAmt * 0.52);

      aImg.data[i4] = Math.round(tmpCol.r * 255);
      aImg.data[i4 + 1] = Math.round(tmpCol.g * 255);
      aImg.data[i4 + 2] = Math.round(tmpCol.b * 255);
      aImg.data[i4 + 3] = 255;

      // Natural silky hair roughness (0.44..0.68 avoids washed-out metallic grey reflection!)
      const rVal = 0.44 + (1 - tone) * 0.22 + rootDarken * 0.06;
      const rByte = Math.round(Math.min(1, Math.max(0.38, rVal)) * 255);
      rImg.data[i4] = rImg.data[i4 + 1] = rImg.data[i4 + 2] = rByte;
      rImg.data[i4 + 3] = 255;

      const dX = (colStrandHeight[sxNext] - colStrandHeight[sxPrev]) * 2.4;
      let nx = -dX;
      let ny = 0;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      nImg.data[i4] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[i4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[i4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[i4 + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.ClampToEdgeWrapping;
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.anisotropy = maxAnisotropy;

  const normalMap = new THREE.CanvasTexture(normCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.ClampToEdgeWrapping;
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAnisotropy;

  return { albedoMap, normalMap, roughnessMap };
}

/**
 * Builds a plush, anatomically contoured cranial hair cap with soft natural parting
 * and curved hairline hugging the forehead, temples, and occiput cleanly.
 */
function buildContouredScalpBaseGeometry(partOffset: number): THREE.BufferGeometry {
  const latSegs = 30;
  const lonSegs = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= latSegs; r++) {
    const v = r / latSegs;
    for (let c = 0; c <= lonSegs; c++) {
      const u = c / lonSegs;
      const theta = (u - 0.5) * Math.PI * 2; // 0 = front (+Z), ±PI = back (-Z)
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const frontFactor = Math.max(0, cosT);
      const templeDip = Math.exp(-Math.pow((Math.abs(theta) - 1.15) / 0.42, 2)) * 0.08;
      const partDip =
        Math.exp(-Math.pow((sinT * 0.075 - partOffset) / 0.015, 2)) *
        0.0042 *
        (1 - v * 0.4);

      const maxPhi = Math.PI * (0.76 - Math.pow(frontFactor, 1.35) * 0.42 + templeDip);
      const phi = 0.015 + v * maxPhi;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      const edgeTaper = 1 - Math.pow(v, 3.0) * 0.52;
      const crownLift = (0.0105 - partDip) * edgeTaper;

      const rx = 0.0765 + crownLift;
      const ry = 0.1055 + crownLift * 1.05;
      const rz = (cosT >= 0 ? 0.0875 : 0.099) + crownLift;

      // Soft sculpted side volume along temples
      const sideFull = Math.sin(phi) * Math.abs(sinT) * 0.0065 * (1 - frontFactor * 0.45);

      const x = (rx + sideFull) * sinP * sinT;
      const y = HY + 0.003 + ry * cosP;
      const z = 0.004 + rz * sinP * cosT;

      positions.push(x, y, z);
      uvs.push(u * 3.0, v);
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
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lush, cohesive, volumetric cascading 3D hair shell (outer wave layer + tapered tips)
 * that flows smoothly from the crown/temples around the ears and down the nape/upper shoulders
 * with sculpted 3D longitudinal wave ridges — ZERO gaps, ZERO spiky corners, ZERO rigid vertical strips!
 */
function buildSculptedCascadingHairShell(params: {
  lengthY: number;
  waveAmp: number;
  sideWrapRad: number;
  flareBottom: number;
  thickness: number;
  rows: number;
  cols: number;
}): THREE.BufferGeometry {
  const { lengthY, waveAmp, sideWrapRad, flareBottom, thickness, rows, cols } = params;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rows; r++) {
    const v = r / rows; // 0 = seamlessly blended inside upper crown, 1 = feathered wavy tips
    const crownBlend = Math.min(1, v / 0.24);
    const crownEase = crownBlend * crownBlend * (3 - 2 * crownBlend);

    // Organic curved hem: longer at center back, softly layered shorter toward front cheekbones
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const s = u * 2 - 1; // -1 left side .. 0 center back .. +1 right side
      const ang = s * sideWrapRad; // wraps smoothly from front-of-ear temple around full back
      const sinA = Math.sin(ang);
      const cosA = Math.cos(ang); // +1 center back, ~0.2 at cheekbones

      // Feathered organic layered hem (subtle scallop waves along tips)
      const layerFactor = 0.72 + 0.28 * Math.max(0, cosA);
      const tipFeather = Math.sin(u * Math.PI * 14) * 0.008 * Math.pow(v, 2.0);
      const localDrop = lengthY * layerFactor + tipFeather;
      const y = HY + 0.088 - v * localDrop;

      // Sculpted longitudinal salon lock flutes (gives genuine 3D sculpted strand definition!)
      const lockFlute =
        Math.sin(u * Math.PI * 24 + Math.sin(v * Math.PI * 2.2) * 1.1) *
        0.0042 *
        Math.sin(v * Math.PI * 0.92);

      // Natural S-wave along length
      const sWave = Math.sin(v * Math.PI * 2.6 + Math.abs(s) * 1.8) * waveAmp * Math.sin(v * Math.PI);

      // Smooth anatomical radius wrapping over parietal skull -> curving softly past jaw -> resting behind shoulders
      const skullHug = 0.082 + crownEase * 0.014;
      const midSwell = Math.sin(v * Math.PI * 0.85) * 0.012;
      const bottomShape = Math.pow(v, 1.35) * flareBottom;
      const radX = skullHug + midSwell + bottomShape + lockFlute;

      // Back Z depth hugs nape and upper back closely (clears back bra clasp cleanly!)
      const napeInCurve = Math.sin(v * Math.PI * 0.9) * 0.014;
      const radZ = 0.086 + crownEase * 0.014 + thickness * (1 - v * 0.55) + lockFlute;

      const x = sinA * radX + sWave * 0.45 * Math.sign(s || 1);
      // Center of hair wrap is slightly behind skull center (z = -0.006)
      const z = -0.006 - cosA * radZ - napeInCurve * Math.max(0, cosA) + sWave;

      positions.push(x, y, z);
      uvs.push(u * 4.0, v);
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
 * Builds a smooth, rounded 3D Catmull-Rom sculpted hair lock ribbon (for updos, ponytails & soft face-frame sweeps).
 */
function buildHairStrandRibbon(params: {
  points: [number, number, number][];
  widthStart: number;
  widthMid: number;
  widthTip: number;
  thickness: number;
  lengthSegs?: number;
  crossSegs?: number;
  twistRad?: number;
}): THREE.BufferGeometry {
  const {
    points,
    widthStart,
    widthMid,
    widthTip,
    thickness,
    lengthSegs = 18,
    crossSegs = 8,
    twistRad = 0,
  } = params;

  const vecPts = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vecPts, false, 'centripetal', 0.5);

  const headCenter = new THREE.Vector3(0, HY, 0.002);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tang = new THREE.Vector3();
  const outDir = new THREE.Vector3();
  const sideDir = new THREE.Vector3();
  const normalDir = new THREE.Vector3();

  for (let i = 0; i <= lengthSegs; i++) {
    const v = i / lengthSegs;
    curve.getPoint(v, pt);
    curve.getTangent(v, tang).normalize();

    outDir.subVectors(pt, headCenter);
    outDir.y *= 0.35;
    if (outDir.lengthSq() < 1e-5) outDir.set(0, 0, -1);
    outDir.normalize();

    sideDir.crossVectors(tang, outDir);
    if (sideDir.lengthSq() < 1e-5) sideDir.set(1, 0, 0);
    sideDir.normalize();

    normalDir.crossVectors(sideDir, tang).normalize();

    if (twistRad !== 0) {
      const ang = twistRad * v * v;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const sx = sideDir.x * ca + normalDir.x * sa;
      const sy = sideDir.y * ca + normalDir.y * sa;
      const sz = sideDir.z * ca + normalDir.z * sa;
      const nx = -sideDir.x * sa + normalDir.x * ca;
      const ny = -sideDir.y * sa + normalDir.y * ca;
      const nz = -sideDir.z * sa + normalDir.z * ca;
      sideDir.set(sx, sy, sz);
      normalDir.set(nx, ny, nz);
    }

    const halfW =
      v < 0.45
        ? THREE.MathUtils.lerp(widthStart, widthMid, Math.sin((v / 0.45) * Math.PI * 0.5))
        : THREE.MathUtils.lerp(widthMid, widthTip, Math.pow((v - 0.45) / 0.55, 1.35));
    const localThick = thickness * (1 - Math.pow(v, 1.8) * 0.72);

    for (let j = 0; j <= crossSegs; j++) {
      const u = j / crossSegs;
      const a = u * Math.PI * 2;
      const cx = Math.cos(a) * halfW;
      const sinA = Math.sin(a);
      const cy = sinA >= 0 ? sinA * localThick : sinA * localThick * 0.4;

      positions.push(
        pt.x + sideDir.x * cx + normalDir.x * cy,
        pt.y + sideDir.y * cx + normalDir.y * cy,
        pt.z + sideDir.z * cx + normalDir.z * cy,
      );
      uvs.push(u, v);
    }
  }

  const stride = crossSegs + 1;
  for (let i = 0; i < lengthSegs; i++) {
    for (let j = 0; j < crossSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const d = (i + 1) * stride + (j + 1);
      const e = i * stride + (j + 1);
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
 * Generates the complete cohesive sculpted salon hairstyle group for any studio persona.
 */
export function buildSculptedSalonHairGroup(
  styleId: GarmentStyleId,
  maxAnisotropy = 4,
  isMobileTier = false,
): THREE.Group {
  const profile = PERSONA_HAIR_PROFILES[styleId] ?? PERSONA_HAIR_PROFILES.sculpt;
  const group = new THREE.Group();
  group.name = `sculpted_salon_hair_${styleId}`;

  const maps = buildHairStrandMaterialMaps(profile, maxAnisotropy, isMobileTier ? 256 : 512);
  const hairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: maps.albedoMap,
    normalMap: maps.normalMap,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughnessMap: maps.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.16,
    sheenRoughness: 0.62,
    sheenColor: new THREE.Color(profile.sheenHex),
    envMapIntensity: 0.24,
    side: THREE.DoubleSide,
  });

  // 1. Plush Contoured Anatomical Scalp Dome (flush to cranium, zero spiky gaps!)
  const scalpGeo = buildContouredScalpBaseGeometry(profile.partOffset);
  const scalpMesh = new THREE.Mesh(scalpGeo, hairMat);
  scalpMesh.castShadow = true;
  scalpMesh.receiveShadow = true;
  group.add(scalpMesh);

  const addRibbon = (spec: Parameters<typeof buildHairStrandRibbon>[0]) => {
    const geo = buildHairStrandRibbon(spec);
    const mesh = new THREE.Mesh(geo, hairMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const segs = isMobileTier ? 14 : 20;
  const cross = isMobileTier ? 6 : 8;

  // 2. Style-Specific Sculpted Salon Silhouette
  if (profile.style === 'longWaves' || profile.style === 'layeredBob') {
    const isLong = profile.style === 'longWaves';

    // Primary lush sculpted volumetric hair cascade (smooth from temples around entire back!)
    const mainShell = buildSculptedCascadingHairShell({
      lengthY: isLong ? 0.305 : 0.212,
      waveAmp: isLong ? 0.011 : 0.004,
      sideWrapRad: Math.PI * 0.70, // frames cheeks/ears softly without any protruding temple wings
      flareBottom: isLong ? 0.018 : -0.014,
      thickness: 0.016,
      rows: isMobileTier ? 20 : 30,
      cols: isMobileTier ? 28 : 42,
    });
    const mainMesh = new THREE.Mesh(mainShell, hairMat);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    group.add(mainMesh);
  } else if (profile.style === 'highBun') {
    // Sleek sculpted high editorial chignon/bun with twisted ribbons + gold hair cuff
    for (let b = 0; b < 5; b++) {
      const phase = (b / 5) * Math.PI * 2;
      const pts: [number, number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const ang = phase + t * Math.PI * 1.65;
        const r = 0.042 * (1 - t * 0.42);
        pts.push([
          Math.cos(ang) * r,
          HY + 0.106 + Math.sin(t * Math.PI) * 0.034 + t * 0.014,
          -0.052 + Math.sin(ang) * r * 0.92,
        ]);
      }
      addRibbon({
        points: pts,
        widthStart: 0.019,
        widthMid: 0.021,
        widthTip: 0.010,
        thickness: 0.0105,
        lengthSegs: 14,
        crossSegs: 6,
      });
    }

    const tieGeo = new THREE.TorusGeometry(0.035, 0.0038, 10, 26);
    const tieMat = new THREE.MeshPhysicalMaterial({
      color: '#D8BA8E',
      metalness: 0.92,
      roughness: 0.22,
      clearcoat: 0.3,
    });
    const tie = new THREE.Mesh(tieGeo, tieMat);
    tie.position.set(0, HY + 0.100, -0.048);
    tie.rotation.x = Math.PI * 0.44;
    group.add(tie);
  } else if (profile.style === 'lowChignon') {
    for (let b = 0; b < 5; b++) {
      const phase = (b / 5) * Math.PI * 2;
      const pts: [number, number, number][] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        const ang = phase + t * Math.PI * 1.5;
        const rx = 0.046 * (1 - t * 0.32);
        const ry = 0.030 * (1 - t * 0.32);
        pts.push([
          Math.cos(ang) * rx,
          HY - 0.052 + Math.sin(ang) * ry,
          -0.092 - Math.sin(t * Math.PI) * 0.024,
        ]);
      }
      addRibbon({
        points: pts,
        widthStart: 0.019,
        widthMid: 0.021,
        widthTip: 0.010,
        thickness: 0.0105,
        lengthSegs: 14,
        crossSegs: 6,
      });
    }
  } else if (profile.style === 'highPonytail') {
    const cuffGeo = new THREE.TorusGeometry(0.023, 0.0042, 10, 24);
    const cuffMat = new THREE.MeshStandardMaterial({ color: '#1F1D21', roughness: 0.58 });
    const cuff = new THREE.Mesh(cuffGeo, cuffMat);
    cuff.position.set(0, HY + 0.068, -0.090);
    cuff.rotation.x = Math.PI * 0.38;
    group.add(cuff);

    const tailStrands = isMobileTier ? 7 : 10;
    for (let i = 0; i < tailStrands; i++) {
      const a = (i / tailStrands) * Math.PI * 2;
      const sx = Math.cos(a);
      const sz = Math.sin(a);
      const len = 0.260 + (hash1(i * 7.1) - 0.5) * 0.032;
      addRibbon({
        points: [
          [sx * 0.010, HY + 0.068, -0.090 + sz * 0.008],
          [sx * 0.024, HY + 0.042, -0.128 + sz * 0.015],
          [sx * 0.030, HY - 0.032, -0.142 + sz * 0.020],
          [sx * 0.022, HY + 0.068 - len * 0.72, -0.134 + sz * 0.016],
          [sx * 0.011, HY + 0.068 - len, -0.122 + sz * 0.010],
        ],
        widthStart: 0.015,
        widthMid: 0.021,
        widthTip: 0.006,
        thickness: 0.008,
        lengthSegs: segs,
        crossSegs: cross,
        twistRad: sx * 0.28,
      });
    }
  }

  return group;
}
