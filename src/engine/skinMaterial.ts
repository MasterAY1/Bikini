/**
 * Physically Based Realistic Skin Rendering (v2 Anti-Plastic PBR + Directional Terminator SSS + AO)
 * & Sculpted 360°-Consistent Persona Hairstyles
 *
 * Implements:
 *   - 512x512 dual-scale dermal micro-pore & skin-grain normal map (breaks up synthetic plastic sheen)
 *   - 512x512 anatomical roughness map (0.44 collarbones/bust/cheekbones -> 0.66 matte flanks/back)
 *   - 512x512 anatomical ambient occlusion map (inframammary, clavicle, cleavage, navel, spine, cleft)
 *   - Multi-octave chromatic epidermal albedo map (melanin/hemoglobin micro-mottling + warm vascular blush)
 *   - Human-calibrated dielectric specular (ior = 1.40, specularIntensity = 0.42, zero clearcoat)
 *   - Directional light-terminator wrap-diffuse Subsurface Scattering via onBeforeCompile
 *   - Silky 360°-consistent layered persona hairstyles with procedural hair-strand anisotropic sheen
 */

import * as THREE from 'three';
import type { GarmentStyleId } from '../data/catalog';
import { applyDualLobeSkinSssShader } from './digitalHumanMaterials';
import { buildSculptedSalonHairGroup } from './sculptedHair';

export interface PersonaHairStyle {
  id: GarmentStyleId;
  hairHex: string;
  sheenHex: string;
  style: 'longWaves' | 'highBun' | 'layeredBob' | 'highPonytail' | 'resortWaves' | 'lowChignon';
}

export const PERSONA_HAIR_STYLES: Record<GarmentStyleId, PersonaHairStyle> = {
  sculpt: {
    id: 'sculpt',
    hairHex: '#1D1513',
    sheenHex: '#563D32',
    style: 'longWaves',
  },
  satin: {
    id: 'satin',
    hairHex: '#151213',
    sheenHex: '#43332F',
    style: 'highBun',
  },
  seamless: {
    id: 'seamless',
    hairHex: '#694734',
    sheenHex: '#BA8F68',
    style: 'layeredBob',
  },
  sport: {
    id: 'sport',
    hairHex: '#161417',
    sheenHex: '#41383D',
    style: 'highPonytail',
  },
  bikini_beach: {
    id: 'bikini_beach',
    hairHex: '#4D2F1F',
    sheenHex: '#A0704A',
    style: 'resortWaves',
  },
  onepiece_beach: {
    id: 'onepiece_beach',
    hairHex: '#251B18',
    sheenHex: '#5E443B',
    style: 'lowChignon',
  },
};

export interface SkinMaterialBundle {
  material: THREE.MeshPhysicalMaterial;
  setSkinTone: (skinHex: string) => void;
  setKeyLightDirection: (dir: THREE.Vector3) => void;
  dispose: () => void;
}

function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothValueNoise2D(x: number, y: number, period: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2D(x0, y0);
  const b = hash2D(x1, y0);
  const c = hash2D(x0, y1);
  const d = hash2D(x1, y1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Generates a tileable 512x512 dual-scale dermal micro-pore & fine epidermal ridge normal map.
 * Breaks up synthetic CG highlights so skin responds softly and organically to studio lights.
 */
function buildSkinPoreNormalTexture(maxAnisotropy: number, resolution: number): THREE.CanvasTexture {
  const size = resolution;
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Macro organic dermis undulation + mid skin cell grid + crisp micro-pores
      const macro = smoothValueNoise2D(u * 12, v * 12, 12);
      const mid = smoothValueNoise2D(u * 36, v * 36, 36);
      const fine = hash2D(x, y);
      // Subtle cross-hatched micro skin creases (Langer's lines)
      const diag1 = Math.sin((u * 28 + v * 14) * Math.PI * 2) * 0.5 + 0.5;
      const diag2 = Math.sin((u * 18 - v * 26) * Math.PI * 2) * 0.5 + 0.5;
      const pores = fine < 0.08 ? -0.45 : 0; // Tiny recessed micro-pores

      height[y * size + x] =
        macro * 0.30 + mid * 0.28 + fine * 0.22 + (diag1 * diag2) * 0.20 + pores;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const strength = 1.25;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const gx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const gy = (height[yp * size + x] - height[ym * size + x]) * strength;

      let nx = -gx;
      let ny = -gy;
      let nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;

      const i4 = (y * size + x) * 4;
      d[i4] = Math.round((nx * 0.5 + 0.5) * 255);
      d[i4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[i4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      d[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an anatomical roughness map calibrated to real human skin (0.44..0.68):
 * - Subtle satin skin luster (~0.45) on collarbones, shoulders, cheekbones, bust upper poles
 * - Velvety matte skin (~0.62) on mid-abdomen, flanks, lower back, and arms
 */
function buildAnatomicalRoughnessTexture(maxAnisotropy: number, resolution: number): THREE.CanvasTexture {
  const size = resolution;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const v = 1 - y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      // Organic base human skin roughness (~0.60)
      let rough = 0.60;

      const collarHighlight = Math.exp(-Math.pow((v - 0.65) / 0.048, 2)) * 0.12;
      const bustL = Math.exp(-Math.pow((u - 0.43) / 0.062, 2) - Math.pow((v - 0.52) / 0.052, 2));
      const bustR = Math.exp(-Math.pow((u - 0.57) / 0.062, 2) - Math.pow((v - 0.52) / 0.052, 2));
      const faceTzone = Math.exp(-Math.pow((u - 0.5) / 0.065, 2) - Math.pow((v - 0.885) / 0.048, 2)) * 0.12;
      const gluteTop =
        (Math.exp(-Math.pow((u - 0.07) / 0.07, 2)) + Math.exp(-Math.pow((u - 0.93) / 0.07, 2))) *
        Math.exp(-Math.pow((v - 0.15) / 0.06, 2)) *
        0.10;

      // Multi-scale dermal oil/dryness micro-variation so specular highlights NEVER look uniform plastic
      const mottle = (smoothValueNoise2D(u * 22, v * 22, 22) - 0.5) * 0.09;
      const microGrain = (hash2D(x * 1.1, y * 1.1) - 0.5) * 0.05;
      rough = Math.max(
        0.43,
        Math.min(0.74, rough - collarHighlight - (bustL + bustR) * 0.09 - faceTzone - gluteTop + mottle + microGrain),
      );

      const byte = Math.round(rough * 255);
      const i4 = (y * size + x) * 4;
      d[i4] = byte;
      d[i4 + 1] = byte;
      d[i4 + 2] = byte;
      d[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an anatomical Ambient Occlusion map (bound via uv2) giving genuine soft sculptural depth
 * under clavicles, inframammary creases, sternum valley, navel, spine furrow, and gluteal folds.
 */
function buildAnatomicalAOTexture(maxAnisotropy: number, resolution: number): THREE.CanvasTexture {
  const size = resolution;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);

  const paintOcclusion = (u: number, v: number, rx: number, ry: number, strength: number) => {
    const cx = u * size;
    const cy = (1 - v) * size;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx * size, ry * size);
    const rg = ctx.createRadialGradient(0, 0, 0.08, 0, 0, 1);
    rg.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Inframammary folds & sternum cleavage
  paintOcclusion(0.43, 0.455, 0.062, 0.018, 0.34);
  paintOcclusion(0.57, 0.455, 0.062, 0.018, 0.34);
  paintOcclusion(0.50, 0.515, 0.024, 0.055, 0.28);

  // Clavicular hollows, suprasternal notch & under-jaw neck shadow
  paintOcclusion(0.40, 0.672, 0.050, 0.014, 0.22);
  paintOcclusion(0.60, 0.672, 0.050, 0.014, 0.22);
  paintOcclusion(0.50, 0.658, 0.018, 0.014, 0.26);
  paintOcclusion(0.50, 0.805, 0.075, 0.025, 0.26); // Under chin

  // Navel recess & subtle abdominal linea alba
  paintOcclusion(0.50, 0.306, 0.013, 0.014, 0.42);
  paintOcclusion(0.50, 0.36, 0.016, 0.065, 0.14);

  // Axilla / lateral deltoid crease
  paintOcclusion(0.26, 0.58, 0.045, 0.055, 0.22);
  paintOcclusion(0.74, 0.58, 0.045, 0.055, 0.22);

  // Back spinal valley, dimples of Venus, intergluteal cleft & sub-gluteal fold
  paintOcclusion(0.0, 0.44, 0.028, 0.18, 0.26);
  paintOcclusion(1.0, 0.44, 0.028, 0.18, 0.26);
  paintOcclusion(0.05, 0.252, 0.014, 0.014, 0.24);
  paintOcclusion(0.95, 0.252, 0.014, 0.014, 0.24);
  paintOcclusion(0.0, 0.15, 0.026, 0.088, 0.38);
  paintOcclusion(1.0, 0.15, 0.026, 0.088, 0.38);
  paintOcclusion(0.09, 0.08, 0.075, 0.018, 0.28);
  paintOcclusion(0.91, 0.08, 0.075, 0.018, 0.28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Renders an organic multi-zone chromatic epidermal albedo texture with sub-dermal melanin/hemoglobin
 * micro-mottling, warm vascular blush, anatomical contour warmth, and refined editorial facial features.
 */
function renderSkinAlbedoCanvas(canvas: HTMLCanvasElement, skinHex: string): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;

  // Calibrate human complexion: slightly desaturate artificial orange-tan toward natural studio skin
  const base = new THREE.Color(skinHex);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  base.setHSL(hsl.h, Math.max(0.18, hsl.s * 0.84), Math.min(0.76, hsl.l * 1.03));

  const warmCapillary = base.clone().offsetHSL(-0.022, 0.09, -0.035);
  const deepUndertone = base.clone().offsetHSL(0.010, -0.05, -0.105);
  const bonyNeutral = base.clone().lerp(new THREE.Color('#F3E8DE'), 0.16);
  const freckleColor = base.clone().multiplyScalar(0.74);

  // 1. Base epidermal pixel synthesis with multi-octave organic melanin/vascular variation
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const br = base.r * 255;
  const bg = base.g * 255;
  const bb = base.b * 255;

  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1);
    const vertShift = (v - 0.5) * 6.5;
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const nMacro = smoothValueNoise2D(u * 12, v * 12, 12) - 0.5;
      const nMid = smoothValueNoise2D(u * 34, v * 34, 34) - 0.5;
      const nMicro = smoothValueNoise2D(u * 78, v * 78, 78) - 0.5;
      const nFine = hash2D(x, y) - 0.5;

      // Chromatic dermis variation: subtle vascular red-shift + organic melanin micro-depth
      const rShift = nMacro * 11.0 + nMid * 6.2 + nMicro * 3.4 + nFine * 2.8 + vertShift * 0.9;
      const gShift = nMacro * 7.8 + nMid * 4.9 + nMicro * 2.9 + nFine * 2.5 + vertShift * 0.85;
      const bShift = nMacro * 6.8 + nMid * 4.4 + nMicro * 2.6 + nFine * 2.3 + vertShift * 0.78;

      const i4 = (y * w + x) * 4;
      d[i4] = Math.max(0, Math.min(255, Math.round(br + rShift)));
      d[i4 + 1] = Math.max(0, Math.min(255, Math.round(bg + gShift)));
      d[i4 + 2] = Math.max(0, Math.min(255, Math.round(bb + bShift)));
      d[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const paintSpot = (u: number, v: number, rx: number, ry: number, colHex: string, alpha: number) => {
    const cx = u * w;
    const cy = (1 - v) * h;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx * w, ry * h);
    const rg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
    rg.addColorStop(0, colHex);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const shadowHex = `#${deepUndertone.getHexString()}`;
  const warmHex = `#${warmCapillary.getHexString()}`;
  const bonyHex = `#${bonyNeutral.getHexString()}`;
  const freckleHex = `#${freckleColor.getHexString()}`;

  // 2. Natural Anatomical Tonal Depth & Vascular Warmth (calibrated to global y-UV 0.675..1.708)
  paintSpot(0.50, 0.51, 0.025, 0.058, shadowHex, 0.24); // Sternum cleavage depth
  paintSpot(0.43, 0.455, 0.060, 0.018, shadowHex, 0.26); // Left underbust fold
  paintSpot(0.57, 0.455, 0.060, 0.018, shadowHex, 0.26); // Right underbust fold
  paintSpot(0.43, 0.535, 0.064, 0.050, bonyHex, 0.16); // Left bust upper light
  paintSpot(0.57, 0.535, 0.064, 0.050, bonyHex, 0.16); // Right bust upper light
  paintSpot(0.50, 0.306, 0.013, 0.014, shadowHex, 0.38); // Navel recess
  paintSpot(0.40, 0.655, 0.058, 0.016, bonyHex, 0.22); // Left collarbone crest
  paintSpot(0.60, 0.655, 0.058, 0.016, bonyHex, 0.22); // Right collarbone crest
  paintSpot(0.40, 0.674, 0.050, 0.012, shadowHex, 0.18); // Supraclavicular hollow L
  paintOcclusionHelper(ctx, w, h, 0.60, 0.674, 0.050, 0.012, shadowHex, 0.18); // Supraclavicular hollow R

  // Back spine valley, scapular shade & intergluteal depth
  paintSpot(0.0, 0.44, 0.028, 0.17, shadowHex, 0.24);
  paintSpot(1.0, 0.44, 0.028, 0.17, shadowHex, 0.24);
  paintSpot(0.0, 0.15, 0.026, 0.088, shadowHex, 0.34);
  paintSpot(1.0, 0.15, 0.026, 0.088, shadowHex, 0.34);

  // Subtle vascular warmth on cheeks, nose bridge, shoulders & upper knees
  paintSpot(0.442, 0.876, 0.038, 0.026, warmHex, 0.24);
  paintSpot(0.558, 0.876, 0.038, 0.026, warmHex, 0.24);
  paintSpot(0.50, 0.892, 0.018, 0.028, bonyHex, 0.12);
  paintSpot(0.32, 0.63, 0.048, 0.035, warmHex, 0.14);
  paintSpot(0.68, 0.63, 0.048, 0.035, warmHex, 0.14);
  // Subtle natural brow/orbital recess warmth matching sculpted 3D head UVs
  paintSpot(0.448, 0.896, 0.022, 0.012, shadowHex, 0.14);
  paintSpot(0.552, 0.896, 0.022, 0.012, shadowHex, 0.14);

  // Delicate realistic beauty marks & sunlit micro-freckles across shoulders & decolletage
  ctx.save();
  ctx.fillStyle = freckleHex;
  for (let i = 0; i < 64; i++) {
    const fu = 0.28 + hash2D(i * 3.1, 7.3) * 0.44;
    const fv = 0.56 + hash2D(i * 5.7, 13.9) * 0.16;
    const r = Math.max(0.6, (0.0012 + hash2D(i, 2.3) * 0.0015) * w);
    ctx.globalAlpha = 0.07 + hash2D(i, 19.1) * 0.10;
    ctx.beginPath();
    ctx.arc(fu * w, (1 - fv) * h, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function paintOcclusionHelper(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  u: number,
  v: number,
  rx: number,
  ry: number,
  colHex: string,
  alpha: number,
): void {
  const cx = u * w;
  const cy = (1 - v) * h;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx * w, ry * h);
  const rg = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1);
  rg.addColorStop(0, colHex);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = alpha;
  ctx.fillStyle = rg;
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}


/**
 * Creates a physically based human skin MeshPhysicalMaterial calibrated to eliminate synthetic
 * plastic reflections, using human dielectric IOR (1.40), dual-scale dermal micro-pore normals,
 * anatomical AO, multi-zone epidermal albedo, and directional light-terminator Subsurface Scattering.
 */
export function createRealisticSkinMaterial(
  initialSkinHex: string,
  maxAnisotropy: number,
  isMobileTier = false,
): SkinMaterialBundle {
  // High-resolution 1024px desktop / 512px mobile epidermal textures (eliminates blurry plastic skin!)
  const albedoRes = isMobileTier ? 512 : 1024;
  const dataRes = isMobileTier ? 256 : 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = albedoRes;
  albedoCanvas.height = albedoRes;
  renderSkinAlbedoCanvas(albedoCanvas, initialSkinHex);

  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.ClampToEdgeWrapping;
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = maxAnisotropy;

  const poreNormalTex = buildSkinPoreNormalTexture(maxAnisotropy, dataRes);
  const roughTex = buildAnatomicalRoughnessTexture(maxAnisotropy, dataRes);
  const aoTex = buildAnatomicalAOTexture(maxAnisotropy, dataRes);

  const sssColorUniform = { value: new THREE.Color('#B44634') };
  const keyLightDirUniform = { value: new THREE.Vector3(0.45, 0.72, 0.52).normalize() };

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: albedoTex,
    normalMap: poreNormalTex,
    normalScale: new THREE.Vector2(0.56, 0.56),
    roughnessMap: roughTex,
    roughness: 1.0, // Driven per-pixel by anatomical roughnessMap (0.43..0.74)
    aoMap: aoTex,
    aoMapIntensity: 0.54,
    metalness: 0.0,
    ior: 1.38, // Realistic human stratum corneum dielectric IOR (non-plastic!)
    specularIntensity: 0.34, // Restrained sebum specular
    specularColor: new THREE.Color('#FFF2EA'),
    clearcoat: 0.0,
    sheen: 0.28, // Vellus micro-hair grazing scatter
    sheenRoughness: 0.82,
    sheenColor: new THREE.Color('#F2D9CC'),
    envMapIntensity: 0.62,
  });

  // Shared Dual-Lobe Specular + Pre-Tonemapped Dermal Wrap-Diffuse SSS
  applyDualLobeSkinSssShader(
    material,
    keyLightDirUniform,
    sssColorUniform,
    'bikini-ref-skin-sss-v2',
  );

  const setSkinTone = (skinHex: string) => {
    renderSkinAlbedoCanvas(albedoCanvas, skinHex);
    albedoTex.needsUpdate = true;

    const c = new THREE.Color(skinHex);
    const sheen = c.clone().lerp(new THREE.Color('#F6E4D8'), 0.42);
    material.sheenColor.copy(sheen);

    // Richer warm terracotta hemoglobin scatter on deeper complexions, rose-peach on fair/olive
    const lum = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
    sssColorUniform.value.set(lum < 0.35 ? '#8D3324' : '#B84D3B');
  };

  const setKeyLightDirection = (dir: THREE.Vector3) => {
    keyLightDirUniform.value.copy(dir).normalize();
  };

  const dispose = () => {
    albedoTex.dispose();
    poreNormalTex.dispose();
    roughTex.dispose();
    aoTex.dispose();
    material.dispose();
  };

  return { material, setSkinTone, setKeyLightDirection, dispose };
}


/**
 * Delegates to the replaced multi-layered 3D sculpted strand-ribbon salon hair engine.
 */
export function buildPersonaHairGroup(
  styleId: GarmentStyleId,
  maxAnisotropy = 4,
  isMobileTier = false,
): THREE.Group {
  return buildSculptedSalonHairGroup(styleId, maxAnisotropy, isMobileTier);
}
