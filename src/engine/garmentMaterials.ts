/**
 * High-Resolution Procedural PBR Fabric Material Library & 3D Woven Brand Band Generator
 *
 * Generates seamless tileable normal, roughness, and Chantilly lace alpha maps
 * (1024x1024 Desktop / 512x512 Mobile, zero external 404 assets) for Cotton, Satin,
 * Silk, and Lace featuring:
 *   - Authentic double-needle coverstitch seam channels & picot hem borders
 *   - Subtle elastic bias-drape micro-wrinkles & thread-level normal relief
 *   - Crisp 360°-wrapping jacquard brand typography bands & brushed metallic hardware
 *   - Live PBR fabric/color styling bridge for native underwear meshes inside imported GLBs
 */

import * as THREE from 'three';
import type { BrandBandStyleId, FabricMaterialId } from '../data/catalog';

export interface FabricTextureBundle {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture | null;
}

export interface GarmentMaterialSet {
  fabricMaterial: THREE.MeshPhysicalMaterial;
  brandBandMaterial: THREE.MeshPhysicalMaterial;
  hardwareMaterial: THREE.MeshPhysicalMaterial;
  updateAppearance: (params: {
    materialId: FabricMaterialId;
    colorHex: string;
    brandText: string;
    brandStyle: BrandBandStyleId;
    showBrand: boolean;
    bandInkHex: string;
  }) => void;
  applyToNativeGltfGarments: (
    meshes: THREE.Mesh[],
    params: {
      materialId: FabricMaterialId;
      colorHex: string;
      useOriginalColor: boolean;
    },
  ) => void;
  dispose: () => void;
}

function createHeightToNormalCanvas(
  size: number,
  heightField: Float32Array,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dY = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildFabricTextures(
  materialId: FabricMaterialId,
  maxAnisotropy: number,
  isMobileTier: boolean,
): FabricTextureBundle {
  // 1024px high-definition studio fabric maps on Desktop, 512px on Mobile
  const size = isMobileTier ? 512 : 1024;
  const height = new Float32Array(size * size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  let alphaCanvas: HTMLCanvasElement | null = null;
  let aCtx: CanvasRenderingContext2D | null = null;
  let aImg: ImageData | null = null;
  if (materialId === 'lace') {
    alphaCanvas = document.createElement('canvas');
    alphaCanvas.width = size;
    alphaCanvas.height = size;
    aCtx = alphaCanvas.getContext('2d')!;
    aImg = aCtx.createImageData(size, size);
  }

  for (let y = 0; y < size; y++) {
    const vNorm = y / size;
    const v = vNorm * Math.PI * 2;
    // Double-needle coverstitch seam channel along hem boundaries (subtle tailored realism)
    const hemBandDist = Math.min(Math.abs(vNorm - 0.045), Math.abs(vNorm - 0.955));
    const twinNeedleBand = Math.min(Math.abs(vNorm - 0.062), Math.abs(vNorm - 0.938));

    for (let x = 0; x < size; x++) {
      const uNorm = x / size;
      const u = uNorm * Math.PI * 2;
      const idx = y * size + x;
      const p4 = idx * 4;

      // Dashed coverstitch thread bumps along horizontal hem lines
      const stitchDash = Math.max(0, Math.sin(u * 48)) ** 2;
      const stitchRidge =
        (Math.exp(-Math.pow(hemBandDist / 0.0045, 2)) +
          Math.exp(-Math.pow(twinNeedleBand / 0.0045, 2))) *
        stitchDash *
        0.28;

      // Natural elastic tension micro-wrinkles radiating subtly across cloth panel
      const tensionWrinkle =
        Math.sin(u * 3 + Math.sin(v * 2) * 0.9) * 0.065 +
        Math.sin(v * 5 - Math.cos(u * 3) * 0.7) * 0.045;

      let h = 0.5;
      let roughByte = 190;

      if (materialId === 'cotton') {
        // Fine combed ribbed jersey knit (vertical wales + interlocking stitches + coverstitch hem)
        const rib = Math.sin(u * 36) * 0.56 + Math.sin(u * 72) * 0.16;
        const knit = Math.sin(v * 52 + Math.sin(u * 36) * 0.85) * 0.26;
        const stitch = Math.sin(u * 104 + v * 78) * 0.08;
        h = 0.5 + (rib + knit + stitch) * 0.30 + tensionWrinkle * 0.55 + stitchRidge;
        roughByte = Math.round(218 + rib * 15 - stitchRidge * 28); // Velvety matte cotton (~0.85)
      } else if (materialId === 'satin') {
        // Liquid satin bias-cut micro-twill with directional drape ripples & fine rolled-hem stitch
        const twill = Math.sin(u * 52 + v * 14) * 0.24 + Math.sin(v * 72) * 0.12;
        const drape = Math.sin(u * 4 + Math.cos(v * 3) * 1.55) * 0.36;
        h = 0.5 + twill * 0.16 + drape * 0.26 + tensionWrinkle * 0.7 + stitchRidge * 0.75;
        roughByte = Math.round(58 + twill * 14 + drape * 12 + stitchRidge * 44); // Liquid satin (~0.23..0.34)
      } else if (materialId === 'silk') {
        // Mulberry silk charmeuse micro-shimmer with fluid bias folds & delicate french seam
        const warp = Math.sin(u * 64) * 0.15 + Math.sin(v * 64) * 0.13;
        const shimmer = Math.sin(u * 6 - v * 4) * 0.28;
        h = 0.5 + (warp + shimmer) * 0.22 + tensionWrinkle * 0.8 + stitchRidge * 0.65;
        roughByte = Math.round(82 + shimmer * 17 + warp * 12 + stitchRidge * 38); // Luminous silk (~0.32..0.44)
      } else {
        // Couture Chantilly floral lace: 6-petal embroidered medallions + fine hexagonal tulle + picot border
        const tile = size / 4;
        const cx = ((x % tile) / tile - 0.5) * 2;
        const cy = ((y % tile) / tile - 0.5) * 2;
        const rad = Math.hypot(cx, cy);
        const ang = Math.atan2(cy, cx);
        const petal = 0.44 + 0.20 * Math.cos(ang * 6);
        const innerPetal = 0.22 + 0.08 * Math.cos(ang * 6 + 0.52);
        const flowerOuter = Math.exp(-Math.pow((rad - petal) / 0.082, 2));
        const flowerInner = Math.exp(-Math.pow((rad - innerPetal) / 0.072, 2));
        const flowerCore = Math.exp(-Math.pow(rad / 0.105, 2));
        const vineScroll =
          Math.exp(-Math.pow(Math.abs(Math.sin(u * 4 + Math.cos(v * 4) * 0.8)) / 0.135, 2)) * 0.56;
        const tulleNet =
          Math.max(
            Math.pow(Math.abs(Math.sin((u + v) * 28)), 10),
            Math.pow(Math.abs(Math.sin((u - v) * 28)), 10),
          ) * 0.48;
        // Delicate scalloped picot cord along lace hem
        const picotCord =
          Math.exp(-Math.pow((Math.min(vNorm, 1 - vNorm) - 0.032 - Math.abs(Math.sin(u * 18)) * 0.012) / 0.008, 2)) *
          0.95;
        const density = Math.min(
          1,
          flowerOuter * 0.96 +
            flowerInner * 0.78 +
            flowerCore * 0.92 +
            vineScroll +
            tulleNet +
            picotCord,
        );
        h = 0.18 + density * 0.78 + tensionWrinkle * 0.3;
        roughByte = Math.round(188 - density * 44);

        if (aImg) {
          const alphaByte = Math.round(118 + density * 137);
          aImg.data[p4] = alphaByte;
          aImg.data[p4 + 1] = alphaByte;
          aImg.data[p4 + 2] = alphaByte;
          aImg.data[p4 + 3] = 255;
        }
      }

      height[idx] = h;
      rImg.data[p4] = Math.max(0, Math.min(255, roughByte));
      rImg.data[p4 + 1] = Math.max(0, Math.min(255, roughByte));
      rImg.data[p4 + 2] = Math.max(0, Math.min(255, roughByte));
      rImg.data[p4 + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  if (aCtx && aImg) {
    aCtx.putImageData(aImg, 0, 0);
  }

  const normalStrength =
    materialId === 'cotton'
      ? 3.1
      : materialId === 'lace'
        ? 4.1
        : materialId === 'satin'
          ? 1.5
          : 1.75;
  const normalCanvas = createHeightToNormalCanvas(size, height, normalStrength);

  const setupTex = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.NoColorSpace;
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    normalMap: setupTex(normalCanvas),
    roughnessMap: setupTex(roughCanvas),
    alphaMap: alphaCanvas ? setupTex(alphaCanvas) : null,
  };
}

/**
 * Draws the 360°-wrapping woven elastic jacquard brand band texture onto an existing canvas.
 */
function renderBrandBandCanvas(
  canvas: HTMLCanvasElement,
  params: {
    baseHex: string;
    inkHex: string;
    brandText: string;
    bandStyle: BrandBandStyleId;
    showBrand: boolean;
  },
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;

  // Woven ribbed elastic base slightly deeper than main garment color for realistic band contrast
  const baseCol = new THREE.Color(params.baseHex);
  const darker = baseCol.clone().multiplyScalar(0.84);
  ctx.fillStyle = `#${darker.getHexString()}`;
  ctx.fillRect(0, 0, w, h);

  // Fine vertical woven elastic ribs
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  for (let x = 0; x < w; x += 6) {
    ctx.fillRect(x, 0, 2, h);
  }

  // Subtle top & bottom picot/coverstitch trim lines
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, 4, w, 2);
  ctx.fillRect(0, h - 6, w, 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.20)';
  ctx.fillRect(0, 7, w, 2);
  ctx.fillRect(0, h - 9, w, 2);

  const label = (params.brandText.trim() || 'ATELIER FORM').toUpperCase();
  if (!params.showBrand) return;

  ctx.fillStyle = params.inkHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Note: U=0.5 is Front Center (+Z), U=0.0/1.0 is Back Center (-Z)
  if (params.bandStyle === 'centered') {
    ctx.font = '600 44px "Georgia", "Times New Roman", serif';
    ctx.fillText(label, w * 0.5, h * 0.52);
    ctx.font = '600 32px "Georgia", "Times New Roman", serif';
    ctx.fillText(label, w * 0.0, h * 0.52);
    ctx.fillText(label, w * 1.0, h * 0.52);
  } else if (params.bandStyle === 'bold') {
    ctx.font = '800 50px "Inter", "Helvetica Neue", Arial, sans-serif';
    for (let i = 0; i < 4; i++) {
      const cx = (i / 4 + 0.0) * w;
      ctx.fillText(label, cx, h * 0.53);
    }
    ctx.fillText(label, w, h * 0.53);
  } else {
    ctx.font = '600 34px "Inter", "Helvetica Neue", Arial, sans-serif';
    const repeats = 6;
    for (let i = 0; i <= repeats; i++) {
      const cx = (i / repeats) * w;
      ctx.fillText(`${label}  ·`, cx, h * 0.52);
    }
  }
}

function configurePhysicalFabricProperties(
  mat: THREE.MeshPhysicalMaterial,
  bundle: FabricTextureBundle,
  materialId: FabricMaterialId,
  baseColor: THREE.Color,
  preserveOriginalMaps = false,
): void {
  const sheenTint = baseColor.clone().lerp(new THREE.Color('#FFFFFF'), 0.52);

  mat.color.copy(baseColor);
  if (!preserveOriginalMaps || !mat.normalMap) {
    mat.normalMap = bundle.normalMap;
  }
  if (!preserveOriginalMaps || !mat.roughnessMap) {
    mat.roughnessMap = bundle.roughnessMap;
  }
  mat.alphaMap = bundle.alphaMap;

  if (materialId === 'cotton') {
    mat.roughness = 0.88;
    mat.sheen = 0.28;
    mat.sheenRoughness = 0.82;
    mat.clearcoat = 0.0;
    mat.normalScale.set(0.68, 0.68);
    mat.transparent = false;
    mat.opacity = 1.0;
  } else if (materialId === 'satin') {
    mat.roughness = 0.40;
    mat.sheen = 0.92;
    mat.sheenRoughness = 0.28;
    mat.clearcoat = 0.14;
    mat.clearcoatRoughness = 0.32;
    mat.normalScale.set(0.38, 0.38);
    mat.transparent = false;
    mat.opacity = 1.0;
  } else if (materialId === 'silk') {
    mat.roughness = 0.40;
    mat.sheen = 0.95;
    mat.sheenRoughness = 0.32;
    mat.clearcoat = 0.16;
    mat.clearcoatRoughness = 0.34;
    mat.normalScale.set(0.40, 0.40);
    mat.transparent = false;
    mat.opacity = 1.0;
  } else {
    // Chantilly Lace: genuine sheer openwork showing 3D skin underneath!
    mat.roughness = 0.70;
    mat.sheen = 0.54;
    mat.sheenRoughness = 0.56;
    mat.clearcoat = 0.0;
    mat.normalScale.set(0.78, 0.78);
    mat.transparent = true;
    mat.opacity = 0.96;
  }

  mat.sheenColor.copy(sheenTint);
  mat.needsUpdate = true;
}

export function createGarmentMaterialSet(
  maxAnisotropy: number,
  isMobileTier = false,
): GarmentMaterialSet {
  const bundles: Record<FabricMaterialId, FabricTextureBundle> = {
    cotton: buildFabricTextures('cotton', maxAnisotropy, isMobileTier),
    satin: buildFabricTextures('satin', maxAnisotropy, isMobileTier),
    silk: buildFabricTextures('silk', maxAnisotropy, isMobileTier),
    lace: buildFabricTextures('lace', maxAnisotropy, isMobileTier),
  };

  const brandCanvas = document.createElement('canvas');
  brandCanvas.width = 1024;
  brandCanvas.height = 128;
  renderBrandBandCanvas(brandCanvas, {
    baseHex: '#231F22',
    inkHex: '#F3ECE4',
    brandText: 'ATELIER FORM',
    bandStyle: 'jacquard',
    showBrand: true,
  });

  const brandTex = new THREE.CanvasTexture(brandCanvas);
  brandTex.wrapS = THREE.RepeatWrapping;
  brandTex.wrapT = THREE.ClampToEdgeWrapping;
  brandTex.colorSpace = THREE.SRGBColorSpace;
  brandTex.anisotropy = maxAnisotropy;

  const fabricMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#231F22'),
    roughness: 0.72,
    metalness: 0.0,
    normalMap: bundles.lace.normalMap,
    normalScale: new THREE.Vector2(0.62, 0.62),
    roughnessMap: bundles.lace.roughnessMap,
    sheen: 0.45,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color('#EFE8DF'),
    side: THREE.DoubleSide,
    transparent: false,
    alphaTest: 0,
  });

  const brandBandMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff), // White so CanvasTexture albedo is never darkened
    map: brandTex,
    normalMap: bundles.cotton.normalMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
    roughness: 0.76,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.70,
    side: THREE.DoubleSide,
  });

  const hardwareMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D9B98B'),
    metalness: 0.92,
    roughness: 0.20,
    clearcoat: 0.38,
  });

  const updateAppearance: GarmentMaterialSet['updateAppearance'] = ({
    materialId,
    colorHex,
    brandText,
    brandStyle,
    showBrand,
    bandInkHex,
  }) => {
    const bundle = bundles[materialId];
    const baseColor = new THREE.Color(colorHex);
    configurePhysicalFabricProperties(fabricMaterial, bundle, materialId, baseColor, false);

    // Update 360° woven brand band canvas
    renderBrandBandCanvas(brandCanvas, {
      baseHex: colorHex,
      inkHex: bandInkHex,
      brandText,
      bandStyle: brandStyle,
      showBrand,
    });
    brandTex.needsUpdate = true;

    // Coordinate brushed hardware metal finish with color temperature
    const lum = baseColor.r * 0.3 + baseColor.g * 0.59 + baseColor.b * 0.11;
    hardwareMaterial.color.set(lum < 0.18 ? '#C8B08A' : '#DFC49B');
  };

  const applyToNativeGltfGarments: GarmentMaterialSet['applyToNativeGltfGarments'] = (
    meshes,
    { materialId, colorHex, useOriginalColor },
  ) => {
    const bundle = bundles[materialId];
    for (const mesh of meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if ((m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
          const phys = m as THREE.MeshPhysicalMaterial;
          const origHex =
            typeof phys.userData.originalColorHex === 'string'
              ? phys.userData.originalColorHex
              : '#FFFFFF';
          const targetCol = new THREE.Color(useOriginalColor ? origHex : colorHex);
          configurePhysicalFabricProperties(phys, bundle, materialId, targetCol, false);
        }
      }
    }
  };

  const dispose = () => {
    for (const b of Object.values(bundles)) {
      b.normalMap.dispose();
      b.roughnessMap.dispose();
      b.alphaMap?.dispose();
    }
    brandTex.dispose();
    fabricMaterial.dispose();
    brandBandMaterial.dispose();
    hardwareMaterial.dispose();
  };

  return {
    fabricMaterial,
    brandBandMaterial,
    hardwareMaterial,
    updateAppearance,
    applyToNativeGltfGarments,
    dispose,
  };
}
