import * as THREE from 'three';
import {
  computeInteractiveModelFit,
  GARMENT_STYLES,
  getCameraPresetById,
  getFabricColorById,
  getFabricMaterialById,
  getGarmentById,
  getOutfitById,
  getStudioLookById,
  getUnderwearCutById,
  type AnatomicalAnchors,
  type BodySizeId,
  type BrandBandStyleId,
  type CameraAngleId,
  type CampaignConfig,
  type FabricColorId,
  type FabricMaterialId,
  type GarmentStyleId,
  type MotionModeId,
  type OutfitId,
  type StudioLookId,
  type UnderwearCutId,
  type ViewSide,
} from '../data/catalog';
import { computeOutfitBandSpecs, createGarmentOverlayCanvas } from '../engine/garmentOverlay';
import {
  computeHotspotUv,
  getHotspotsForView,
  type HotspotScreenPosition,
  type StageHotspotSpec,
} from '../engine/hotspots';
import { buildModelStageMaps } from '../engine/modelMaps';
import { evaluatePhotoVertexWarp, type BodyMorphParams } from '../engine/photoWarp';
import {
  applyImpulse,
  applyRealisticShake,
  beginTouchInteraction,
  computeLiveStabilityPercent,
  createInitialPhysicsState,
  releaseTouchInteraction,
  stepSupportPhysics,
  updateTouchInteraction,
  type SupportPhysicsState,
} from '../engine/supportPhysics';

export type StageInteractionMode = 'touch' | 'turn';

export interface PhotoStageState {
  styleId: GarmentStyleId;
  outfitId: OutfitId;
  viewSide: ViewSide;
  underwearCutId: UnderwearCutId;
  fabricMaterialId: FabricMaterialId;
  fabricColorId: FabricColorId;
  bodySizeId: BodySizeId;
  sizeValue: number;
  bustFine: number;
  hipFine: number;
  studioLookId: StudioLookId;
  motionMode: MotionModeId;
  cameraAngle: CameraAngleId;
  campaign: CampaignConfig;
}

export interface PhotoStageCallbacks {
  onStabilityUpdate?: (stabilityPercent: number, testCount: number) => void;
  onImpulseTriggered?: () => void;
  onModelLoaded?: (styleId: GarmentStyleId, viewSide: ViewSide) => void;
  onViewSideSwiped?: (nextSide: ViewSide) => void;
  onZoomChange?: (zoom: number) => void;
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec4 uUvCrop; // vec4(uMin, uMax, vMin, vMax)

  // Pixel-exact connected-component masks (R=garment, G=body silhouette, B=torso-only)
  // + Multi-grid Laplace skin-inpainted clean body texture (zero signature garment residue)
  uniform sampler2D uMaskMap;
  uniform sampler2D uCleanBodyMap;
  uniform float uHasMaps;

  uniform sampler2D uBrandMap;
  uniform float uShowBrand;
  // vec4(uMin, uMax, vCenter, vHalfH)
  uniform vec4 uBand1;
  uniform float uBand1Dip;
  uniform vec4 uBand2;
  uniform float uBand2Dip;

  // Universal fitted bra & panty dressing layer
  uniform sampler2D uOutfitMap;
  uniform float uHasOutfit;
  uniform vec3 uOutfitColor; // linear RGB
  uniform vec3 uSkinTone; // linear RGB

  // Garment fabric texture & color swatch uniforms
  uniform float uFabricType; // 0=cotton, 1=satin, 2=silk, 3=lace
  uniform float uNativeFabricType;
  uniform vec3 uNativeFabricColor; // linear RGB
  uniform float uUseSwatch;
  uniform vec3 uFabricColor; // linear RGB
  uniform float uFabricBaseLuma;

  // Live soft-tissue shading feedback (dynamic specular & indentation lighting)
  uniform vec2 uLeftCenter;
  uniform vec2 uRightCenter;
  uniform vec2 uZoneRadius;
  uniform vec2 uLeftDisp;
  uniform vec2 uRightDisp;
  uniform vec2 uTouchUv;
  uniform float uTouchPressure;
  uniform vec2 uFabricTension;

  uniform vec3 uBgColor;
  uniform float uExposure;
  uniform float uContrast;
  uniform float uSaturation;
  uniform vec3 uTint;
  uniform float uTintStrength;
  uniform float uVignette;

  varying vec2 vUv;

  vec3 applyFabricMaterial(
    vec3 baseCol,
    vec3 cleanSkinCol,
    vec2 uv,
    float gMask,
    vec2 curveMotion,
    float allowSwatch
  ) {
    if (gMask <= 0.002) return baseCol;

    vec3 outCol = baseCol;
    float baseLuma = dot(baseCol, vec3(0.2126, 0.7152, 0.0722));

    // 1. Strict Fabric-Only Color Swatch Recoloring (zero skin/hair bleed via exact gMask)
    if (allowSwatch > 0.5 && uUseSwatch > 0.5) {
      float normShade = clamp(baseLuma / max(0.026, uFabricBaseLuma), 0.16, 2.05);
      float shaped = pow(normShade, 0.88);
      vec3 tinted = uFabricColor * shaped;
      float crest = smoothstep(1.38, 2.05, normShade) * 0.042;
      tinted += vec3(crest);
      outCol = mix(outCol, tinted, gMask * 0.96);
    }

    // Local body-curve coordinate for realistic directional specular & weave orientation
    float lx = (uv.x - uLeftCenter.x) / max(0.05, uZoneRadius.x);
    float ly = (uv.y - uLeftCenter.y) / max(0.05, uZoneRadius.y);
    float rx = (uv.x - uRightCenter.x) / max(0.05, uZoneRadius.x);
    float ry = (uv.y - uRightCenter.y) / max(0.05, uZoneRadius.y);
    float curveL = exp(-(lx * lx + ly * ly) * 1.42);
    float curveR = exp(-(rx * rx + ry * ry) * 1.42);
    float curveGlow = clamp(curveL + curveR, 0.0, 1.12);
    float curLuma = dot(outCol, vec3(0.2126, 0.7152, 0.0722));

    // 2. Physically Calibrated Linear-Space Material Micro-Texture (Cotton / Satin / Silk / Lace)
    if (uFabricType < 0.5) {
      // COTTON: Fine matte vertical knit ribs + soft organic jersey grain (zero harsh sheen)
      float rib = sin(uv.x * 620.0 + sin(uv.y * 16.0) * 0.45) * 0.5 + 0.5;
      float crossWeave = sin(uv.y * 460.0) * 0.5 + 0.5;
      float cottonGrain = mix(0.91, 1.07, rib * 0.74 + crossWeave * 0.26);
      vec3 matteCol = outCol * cottonGrain * 0.96;
      outCol = mix(outCol, matteCol, gMask);
    } else if (uFabricType < 1.5) {
      // SATIN: Crisp liquid specular ribbon scaled to base luminance so dark shades stay jewel-deep
      vec2 flowUv = uv + curveMotion * 0.65;
      float ribbonL = exp(-pow((flowUv.x - uLeftCenter.x) * 10.5 + sin(flowUv.y * 14.0) * 0.28, 2.0));
      float ribbonR = exp(-pow((flowUv.x - uRightCenter.x) * 10.5 - sin(flowUv.y * 14.0) * 0.28, 2.0));
      float foldGloss = pow(0.5 + 0.5 * sin(flowUv.x * 30.0 + flowUv.y * 18.0), 3.6);
      float sheen = (ribbonL * 0.68 + ribbonR * 0.68 + foldGloss * 0.28) * (0.30 + curveGlow * 0.95);
      vec3 specTint = outCol * 1.48 + vec3(0.058 + curLuma * 0.24);
      vec3 satinCol = outCol * 0.96 + specTint * sheen * 0.44;
      outCol = mix(outCol, satinCol, gMask);
    } else if (uFabricType < 2.5) {
      // SILK: Liquid charmeuse luster following 3D bust/torso curves (zero periodic stripes!)
      vec2 flowUv = uv + curveMotion * 0.85;
      float midX = (uLeftCenter.x + uRightCenter.x) * 0.5;
      float curveHighlightL = exp(-pow((flowUv.x - uLeftCenter.x) * 8.2 + (flowUv.y - uLeftCenter.y) * 2.4, 2.0));
      float curveHighlightR = exp(-pow((flowUv.x - uRightCenter.x) * 8.2 - (flowUv.y - uRightCenter.y) * 2.4, 2.0));
      float centerDrape = exp(-pow((flowUv.x - midX) * 5.2 + sin(flowUv.y * 9.0) * 0.24, 2.0)) * 0.36;
      float sheen = (curveHighlightL * 0.62 + curveHighlightR * 0.62 + centerDrape) * (0.38 + curveGlow * 0.72);
      float iridPhase = clamp(0.5 + (flowUv.x - midX) * 2.2 + (flowUv.y - 0.45) * 1.4, 0.0, 1.0);
      vec3 pearlTint = mix(vec3(0.96, 0.97, 1.0), vec3(1.0, 0.97, 0.92), iridPhase);
      vec3 silkSpec = (outCol * 1.32 + pearlTint * (0.048 + curLuma * 0.18)) * sheen * 0.42;
      vec3 silkCol = outCol * 0.97 + silkSpec;
      outCol = mix(outCol, silkCol, gMask);
    } else {
      // LACE: Fine-gauge organic Chantilly floral filigree + delicate sheer net revealing clean skin
      vec2 warp = vec2(sin(uv.y * 28.0) * 0.004, cos(uv.x * 24.0) * 0.004);
      vec2 p = (uv + warp) * vec2(210.0, 275.0);
      vec2 cell = fract(p) - 0.5;
      float r = length(cell);
      float ang = atan(cell.y, cell.x);
      float petals = 0.30 + 0.12 * cos(ang * 5.0 + floor(p.y) * 1.3);
      float flower = smoothstep(petals + 0.08, petals - 0.06, r) * (1.0 - smoothstep(0.10, 0.03, r));
      float diagA = abs(fract(p.x * 1.5 + p.y * 1.5) - 0.5);
      float diagB = abs(fract(p.x * 1.5 - p.y * 1.5) - 0.5);
      float mesh = max(smoothstep(0.11, 0.03, diagA), smoothstep(0.11, 0.03, diagB)) * 0.44;
      float laceThread = clamp(flower * 0.88 + mesh, 0.0, 1.0);
      vec3 sheerSkinUnder = mix(outCol * 0.62, cleanSkinCol * 0.56 + outCol * 0.38, 0.52);
      vec3 threadCol = outCol * 1.24 + vec3(0.018);
      vec3 laceCol = mix(sheerSkinUnder, threadCol, laceThread);
      outCol = mix(outCol, laceCol, gMask * 0.82);
    }

    return outCol;
  }

  vec3 compositeBand(vec3 baseCol, vec2 uv, vec4 band, float dip, float fabricLuma, float fabricMask) {
    float spanU = band.y - band.x;
    if (spanU <= 0.01) return baseCol;
    float bu = (uv.x - band.x) / spanU;
    if (bu < 0.0 || bu > 1.0) return baseCol;

    float centered = (bu - 0.5) * 2.0;
    float vArch = band.z + dip * (1.0 - centered * centered);
    float bv = (uv.y - (vArch - band.w)) / max(0.001, band.w * 2.0);
    if (bv < 0.0 || bv > 1.0) return baseCol;

    vec4 ink = texture2D(uBrandMap, vec2(bu, bv));
    float sideFade = smoothstep(0.0, 0.13, bu) * smoothstep(1.0, 0.87, bu);
    float vertFade = smoothstep(0.0, 0.12, bv) * smoothstep(1.0, 0.88, bv);
    float onFabric = smoothstep(0.32, 0.72, fabricMask);
    float shade = clamp(0.58 + fabricLuma * 1.15, 0.52, 1.12);
    float alpha = ink.a * sideFade * vertFade * onFabric * 0.88;

    return mix(baseCol, ink.rgb * shade, alpha);
  }

  void main() {
    if (uHasMap < 0.5) {
      gl_FragColor = vec4(uBgColor, 1.0);
      #include <colorspace_fragment>
      return;
    }

    vec2 sampleUv = vec2(
      mix(uUvCrop.x, uUvCrop.y, vUv.x),
      mix(uUvCrop.z, uUvCrop.w, vUv.y)
    );
    vec4 tex = texture2D(uMap, sampleUv);
    vec3 origCol = tex.rgb;
    vec3 cleanBodyCol = uHasMaps > 0.5 ? texture2D(uCleanBodyMap, vUv).rgb : origCol;
    vec4 masks = uHasMaps > 0.5 ? texture2D(uMaskMap, vUv) : vec4(0.0, 1.0, 1.0, 1.0);

    float exactGarmentMask = masks.r;
    float bodySilMask = masks.g;
    float torsoOnlyMask = masks.b;

    vec3 col = origCol;
    float effectiveMask = exactGarmentMask;
    vec2 avgMotion = (uLeftDisp + uRightDisp) * 0.5;

    float torsoMid = (uLeftCenter.x + uRightCenter.x) * 0.5;
    float bodyCyl = clamp(1.0 - pow((vUv.x - torsoMid) * 2.15, 2.0) * 0.34, 0.56, 1.04);
    float cleanLuma = dot(cleanBodyCol, vec3(0.2126, 0.7152, 0.0722));
    float skinRefLuma = max(0.04, dot(uSkinTone, vec3(0.2126, 0.7152, 0.0722)));
    float smoothBodyLight = clamp(pow(cleanLuma / skinRefLuma, 0.54), 0.62, 1.24);

    if (uHasOutfit > 0.5) {
      // TOTAL REPLACEMENT: start from the seamlessly skin-inpainted clean body —
      // 100% of the model's signature bra, straps, clasp, seams, and panty are completely gone!
      col = cleanBodyCol;

      vec4 ov = texture2D(uOutfitMap, vUv);
      float clipMask = bodySilMask * torsoOnlyMask;
      float ovAlpha = clamp(ov.a, 0.0, 1.0) * clipMask;

      // Subtle photographic contact ambient-occlusion shadow directly beneath bra & panty edges on skin
      float ovAbove = max(
        texture2D(uOutfitMap, vUv + vec2(0.0, 0.0048)).a,
        texture2D(uOutfitMap, vUv + vec2(0.0028, 0.0036)).a
      );
      float contactAo = clamp(ovAbove - ov.a, 0.0, 1.0) * clipMask;
      col *= (1.0 - contactAo * 0.24);

      if (ovAlpha > 0.005) {
        vec3 outfitBase = uUseSwatch > 0.5 ? uFabricColor : uOutfitColor;
        float contourShade = clamp(ov.r * 1.46, 0.24, 1.50);
        float microRelief = ov.g;
        float sheer = ov.b;

        vec3 dressed = outfitBase * contourShade * mix(bodyCyl, smoothBodyLight, 0.54);
        dressed += (outfitBase * 0.52 + vec3(0.068)) * microRelief * 0.30;

        // Delicate sheer Chantilly lace reveals the real seamless clean skin underneath
        if (sheer > 0.05) {
          dressed = mix(dressed, cleanBodyCol * 0.80 + dressed * 0.30, sheer * 0.56);
        }

        col = mix(col, dressed, ovAlpha);
      }

      effectiveMask = ovAlpha;
      col = applyFabricMaterial(col, cleanBodyCol, vUv, effectiveMask, avgMotion, 0.0);
    } else {
      // SIGNATURE SET: strict pixel-exact garment-only material replacement & color swatching
      float matChanged = step(0.5, abs(uFabricType - uNativeFabricType));
      if (matChanged > 0.5 && exactGarmentMask > 0.005) {
        // When user switches fabric material away from the model's native texture (e.g. Lace -> Satin/Cotton),
        // completely replace native high-frequency texture/holes with smooth 3D contour-shaded fabric so fabrics never stack!
        vec3 baseTarget = uUseSwatch > 0.5 ? uFabricColor : uNativeFabricColor;
        float origLuma = dot(origCol, vec3(0.2126, 0.7152, 0.0722));
        float softFold = clamp(pow(origLuma / max(0.028, uFabricBaseLuma), 0.22), 0.80, 1.14);
        vec2 dlC = (vUv - uLeftCenter) / max(vec2(0.05), uZoneRadius);
        vec2 drC = (vUv - uRightCenter) / max(vec2(0.05), uZoneRadius);
        float cupLift = clamp(exp(-dot(dlC, dlC) * 1.25) + exp(-dot(drC, drC) * 1.25), 0.0, 1.0);
        float domeShade = mix(0.84, 1.14, cupLift) * bodyCyl;
        vec3 cleanFabric = baseTarget * mix(domeShade * smoothBodyLight, softFold * smoothBodyLight, 0.16);
        col = mix(col, cleanFabric, exactGarmentMask * 0.985);
        // Swatch color already applied cleanly inside replaced base; now apply pure new material finish
        col = applyFabricMaterial(col, cleanBodyCol, vUv, exactGarmentMask, avgMotion, 0.0);
      } else if (uUseSwatch > 0.5 && exactGarmentMask > 0.005) {
        // Native fabric material preserved + user chose a Color Swatch:
        // Recolor strictly inside exactGarmentMask preserving 100% of the real photographed lace/satin/knit!
        float baseLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float normShade = clamp(baseLuma / max(0.026, uFabricBaseLuma), 0.16, 2.05);
        float shaped = pow(normShade, 0.88);
        vec3 tinted = uFabricColor * shaped + vec3(smoothstep(1.38, 2.05, normShade) * 0.042);
        col = mix(col, tinted, exactGarmentMask * 0.96);
      }
      // When Signature is on Original color AND native material, keep 100% crisp untouched studio photography!
    }

    // Subtle real-time 3D shading shift from mass-inertia motion, fabric tension & contact compression
    vec2 dL = (vUv - uLeftCenter) / max(vec2(0.05), uZoneRadius);
    vec2 dR = (vUv - uRightCenter) / max(vec2(0.05), uZoneRadius);
    float wL = exp(-dot(dL, dL) * 1.38);
    float wR = exp(-dot(dR, dR) * 1.38);
    float motionLight =
      wL * (dL.y * uLeftDisp.y * 1.05 + dL.x * uLeftDisp.x * 0.78) +
      wR * (dR.y * uRightDisp.y * 1.05 + dR.x * uRightDisp.x * 0.78);
    float fabricStretch = effectiveMask * (wL * uFabricTension.x + wR * uFabricTension.y) * 0.038;
    col *= clamp(1.0 + motionLight + fabricStretch, 0.955, 1.065);

    if (uTouchPressure > 0.008) {
      vec2 dt = (vUv - uTouchUv) / vec2(0.068, 0.06);
      float rSq = dot(dt, dt);
      float compShadow = exp(-rSq * 2.2) * uTouchPressure * 0.048;
      float ringLift = max(0.0, exp(-rSq * 0.95) - exp(-rSq * 2.2)) * uTouchPressure * 0.018;
      col *= (1.0 - compShadow + ringLift);
    }

    // Weave live custom brand typography strictly onto underwear/swimwear fabric bands
    if (uShowBrand > 0.5) {
      float fabricLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = compositeBand(col, vUv, uBand1, uBand1Dip, fabricLuma, effectiveMask);
      col = compositeBand(col, vUv, uBand2, uBand2Dip, fabricLuma, effectiveMask);
    }

    // Studio lighting grade in linear space
    col *= uExposure;
    col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);
    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(luma), col, uSaturation);
    col = mix(col, col * uTint, uTintStrength);

    // Gentle studio editorial vignette
    vec2 centered = vUv - 0.5;
    float dist = length(centered * vec2(1.08, 0.92));
    float vig = 1.0 - smoothstep(0.52, 0.94, dist) * uVignette;
    col *= vig;

    // Feather outer edges of the 3:4 photograph invisibly into uBgColor cyclorama
    float fadeLeft = smoothstep(0.0, 0.14, vUv.x);
    float fadeRight = smoothstep(0.0, 0.14, 1.0 - vUv.x);
    float fadeTop = smoothstep(0.0, 0.06, 1.0 - vUv.y);
    float fadeBottom = smoothstep(0.0, 0.14, vUv.y);
    float edgeMask = fadeLeft * fadeRight * fadeTop * fadeBottom;

    vec3 finalCol = mix(uBgColor, max(vec3(0.0), col), edgeMask);

    gl_FragColor = vec4(finalCol, 1.0);
    #include <colorspace_fragment>
  }
`;

function getNativeBaseLuma(styleId: GarmentStyleId): number {
  switch (styleId) {
    case 'sculpt':
      return 0.048;
    case 'sport':
      return 0.024;
    case 'satin':
      return 0.52;
    case 'seamless':
      return 0.21;
    case 'bikini_beach':
      return 0.24;
    case 'onepiece_beach':
      return 0.065;
  }
}

function getNativeFabricHex(styleId: GarmentStyleId): string {
  switch (styleId) {
    case 'sculpt':
      return '#261D1C';
    case 'sport':
      return '#222428';
    case 'satin':
      return '#D8C2A8';
    case 'seamless':
      return '#8E6B6B';
    case 'bikini_beach':
      return '#B94D3B';
    case 'onepiece_beach':
      return '#185A6C';
  }
}

function createWovenBrandTexture(
  brandName: string,
  inkHex: string,
  bandStyle: BrandBandStyleId,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  const label = (brandName.trim() || 'ATELIER FORM').toUpperCase().slice(0, 22);

  ctx.fillStyle = inkHex;
  ctx.globalAlpha = 0.24;
  ctx.fillRect(0, 12, w, 3);
  ctx.fillRect(0, h - 15, w, 3);

  ctx.globalAlpha = 0.96;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  if (bandStyle === 'centered') {
    ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(label, w * 0.5, h * 0.52);

    ctx.globalAlpha = 0.36;
    ctx.fillRect(w * 0.12, h * 0.5 - 1, w * 0.14, 2);
    ctx.fillRect(w * 0.74, h * 0.5 - 1, w * 0.14, 2);
  } else if (bandStyle === 'bold') {
    ctx.font = '700 58px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(label, w * 0.5, h * 0.52);
  } else {
    ctx.font = '600 42px "Plus Jakarta Sans", system-ui, sans-serif';
    const repeats = 3;
    const slot = w / repeats;
    for (let i = 0; i < repeats; i++) {
      ctx.fillText(label, slot * (i + 0.5), h * 0.53);
      if (i > 0) {
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.translate(slot * i, h * 0.52);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
      }
    }
  }

  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
  for (let x = 0; x < w; x += 6) {
    ctx.fillRect(x, 0, 2, h);
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function detectSoftwareGl(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl =
      testCanvas.getContext('webgl2') ||
      testCanvas.getContext('webgl') ||
      testCanvas.getContext('experimental-webgl');
    if (!gl) return true;
    const ext = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(
      (gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) || '',
    );
    return /SwiftShader|Software|llvmpipe|Mesa/i.test(rendererStr);
  } catch {
    return false;
  }
}

export class PhotoModelStage {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;

  private mesh: THREE.Mesh;
  private geometry: THREE.PlaneGeometry;
  private material: THREE.ShaderMaterial;
  private basePositions: Float32Array;
  private uvCoords: Float32Array;
  private vertexCount: number;

  private textureLoader: THREE.TextureLoader;
  private textureCache = new Map<string, THREE.Texture>();
  private modelMapsCache = new Map<
    string,
    { maskTex: THREE.CanvasTexture; cleanBodyTex: THREE.CanvasTexture }
  >();
  private outfitTexCache = new Map<string, THREE.CanvasTexture>();
  private brandTex: THREE.CanvasTexture | null = null;
  private hotspotUpdater: ((positions: HotspotScreenPosition[]) => void) | null = null;
  private projVec = new THREE.Vector3();

  private state: PhotoStageState;
  private callbacks: PhotoStageCallbacks;
  private physics: SupportPhysicsState = createInitialPhysicsState();

  private currentMorph: BodyMorphParams = {
    bustBoost: 0,
    hipBoost: 0,
    torsoWidth: 0,
    waistShift: 0,
    thighBoost: 0,
  };
  private targetMorph: BodyMorphParams = {
    bustBoost: 0,
    hipBoost: 0,
    torsoWidth: 0,
    waistShift: 0,
    thighBoost: 0,
  };
  private currentMotionScale = 1.0;
  private currentMassScale = 1.0;

  private currentZoom = 1.0;
  private targetZoom = 1.0;
  private currentPanY = 0.0;
  private targetPanY = 0.0;
  private currentPanX = 0.0;
  private targetPanX = 0.0;

  // Interactive 3D swipe-to-turn state
  private interactionMode: StageInteractionMode = 'touch';
  private turnYaw = 0;
  private prevTurnYaw = 0;
  private prevTurnVel = 0;
  private targetTurnYaw = 0;
  private flipPendingSide: ViewSide | null = null;
  private flipDir = 1;
  private flipPhase: 'idle' | 'out' | 'in' = 'idle';

  // Pointer & multitouch pinch tracking
  private activePointers = new Map<number, { x: number; y: number }>();
  private pinchStartDist = 0;
  private pinchStartZoom = 1;

  private gestureKind: 'none' | 'touch' | 'turn' = 'none';
  private activeSide: 'left' | 'right' | 'both' = 'both';
  private dragStartX = 0;
  private dragStartY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastVelX = 0;
  private lastVelY = 0;
  private dragMoved = false;
  private lastHoverX = -1;
  private lastHoverY = -1;
  private lastHoverBrushMs = 0;

  private frameId = 0;
  private lastTime = 0;
  private lastHudPush = 0;
  private lastReportedZoom = 1.0;
  private disposed = false;

  private readonly planeW = 0.75;
  private readonly planeH = 1.0;
  private readonly camFovDeg = 28;

  constructor(
    container: HTMLElement,
    initialState: PhotoStageState,
    callbacks: PhotoStageCallbacks = {},
  ) {
    this.container = container;
    this.state = { ...initialState, campaign: { ...initialState.campaign } };
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.setSize(container.clientWidth || 1, container.clientHeight || 1);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const aspect = (container.clientWidth || 1) / Math.max(1, container.clientHeight || 1);
    this.camera = new THREE.PerspectiveCamera(this.camFovDeg, aspect, 0.1, 20);
    this.camera.position.set(0, 0, 2.4);

    // High-density 80x108 mesh for buttery smooth soft-tissue curves & fingertip indentation
    this.geometry = new THREE.PlaneGeometry(this.planeW, this.planeH, 80, 108);
    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const uvAttr = this.geometry.attributes.uv as THREE.BufferAttribute;
    this.vertexCount = posAttr.count;
    this.basePositions = new Float32Array(posAttr.array as Float32Array);
    this.uvCoords = new Float32Array(uvAttr.array as Float32Array);

    const look = getStudioLookById(initialState.studioLookId);
    const style = getGarmentById(initialState.styleId);
    const outfit = getOutfitById(initialState.outfitId);
    const anchors = this.getActiveAnchors();
    const bands = computeOutfitBandSpecs(initialState.outfitId, anchors, initialState.viewSide);
    const fabricMat = getFabricMaterialById(initialState.fabricMaterialId);
    const nativeFabricMat = getFabricMaterialById(style.defaultFabric);
    const fabricCol = getFabricColorById(initialState.fabricColorId);
    const crop = anchors.uvCrop ?? [0, 1, 0, 1];

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uUvCrop: { value: new THREE.Vector4(...crop) },

        uMaskMap: { value: null },
        uCleanBodyMap: { value: null },
        uHasMaps: { value: 0 },

        uBrandMap: { value: null },
        uShowBrand: { value: initialState.campaign.showWaistbandLogo ? 1 : 0 },
        uBand1: {
          value: new THREE.Vector4(
            bands.underband.uMin,
            bands.underband.uMax,
            bands.underband.vCenter,
            bands.underband.vHalfH,
          ),
        },
        uBand1Dip: { value: bands.underband.curveDip },
        uBand2: {
          value: new THREE.Vector4(
            bands.waistband.uMin,
            bands.waistband.uMax,
            bands.waistband.vCenter,
            bands.waistband.vHalfH,
          ),
        },
        uBand2Dip: { value: bands.waistband.curveDip },

        uOutfitMap: { value: null },
        uHasOutfit: { value: initialState.outfitId === 'signature' ? 0 : 1 },
        uOutfitColor: { value: new THREE.Color(outfit.defaultColorHex) },
        uSkinTone: { value: new THREE.Color(style.skinToneHex) },

        uFabricType: { value: fabricMat.shaderId },
        uNativeFabricType: { value: nativeFabricMat.shaderId },
        uNativeFabricColor: { value: new THREE.Color(getNativeFabricHex(style.id)) },
        uUseSwatch: { value: initialState.fabricColorId === 'original' ? 0 : 1 },
        uFabricColor: { value: new THREE.Color(fabricCol.hex) },
        uFabricBaseLuma: { value: getNativeBaseLuma(style.id) },

        uLeftCenter: { value: new THREE.Vector2(...anchors.leftZone) },
        uRightCenter: { value: new THREE.Vector2(...anchors.rightZone) },
        uZoneRadius: { value: new THREE.Vector2(...anchors.zoneRadius) },
        uLeftDisp: { value: new THREE.Vector2(0, 0) },
        uRightDisp: { value: new THREE.Vector2(0, 0) },
        uTouchUv: { value: new THREE.Vector2(0.5, 0.5) },
        uTouchPressure: { value: 0 },
        uFabricTension: { value: new THREE.Vector2(0, 0) },

        uBgColor: { value: new THREE.Color(look.bgHex) },
        uExposure: { value: look.exposure },
        uContrast: { value: look.contrast },
        uSaturation: { value: look.saturation },
        uTint: { value: new THREE.Color(look.tintHex) },
        uTintStrength: { value: look.tintStrength },
        uVignette: { value: look.vignetteStrength },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.scene.add(this.mesh);
    this.scene.background = new THREE.Color(look.bgHex);

    this.textureLoader = new THREE.TextureLoader();

    this.recomputeMorphTargets(true);
    this.applyCameraPreset(initialState.cameraAngle, true);
    this.updateCameraProjection();
    this.rebuildBrandBandTexture();
    this.syncOutfitTexture();
    this.syncStyleAndBandUniforms();

    // Load active view immediately, then preload opposite side + all other models
    this.loadModelTexture(initialState.styleId, initialState.viewSide, true);
    this.loadModelTexture(
      initialState.styleId,
      initialState.viewSide === 'front' ? 'back' : 'front',
      false,
    );
    for (const item of GARMENT_STYLES) {
      if (item.id !== initialState.styleId) {
        this.loadModelTexture(item.id, 'front', false);
        this.loadModelTexture(item.id, 'back', false);
      }
    }

    this.bindEvents();
    this.lastTime = performance.now();
    this.tick();
  }

  private getActiveAnchors(): AnatomicalAnchors {
    const style = getGarmentById(this.state.styleId);
    return this.state.viewSide === 'back' ? style.backAnchors : style.frontAnchors;
  }

  private syncOutfitTexture(): void {
    const { outfitId, styleId, viewSide } = this.state;
    if (outfitId === 'signature') {
      this.material.uniforms.uHasOutfit.value = 0;
      return;
    }

    const cacheKey = `${styleId}:${viewSide}:${outfitId}`;
    let tex = this.outfitTexCache.get(cacheKey);
    if (!tex) {
      const anchors = this.getActiveAnchors();
      const canvas = createGarmentOverlayCanvas(outfitId, anchors, viewSide);
      tex = new THREE.CanvasTexture(canvas);
      // Keep linear raw data channels (R=shading, G=relief, B=sheer, A=coverage)
      tex.colorSpace = THREE.NoColorSpace;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      tex.needsUpdate = true;
      this.outfitTexCache.set(cacheKey, tex);
    }

    const outfit = getOutfitById(outfitId);
    this.material.uniforms.uOutfitMap.value = tex;
    this.material.uniforms.uHasOutfit.value = 1;
    (this.material.uniforms.uOutfitColor.value as THREE.Color).set(outfit.defaultColorHex);
  }

  private syncStyleAndBandUniforms(): void {
    const anchors = this.getActiveAnchors();
    const style = getGarmentById(this.state.styleId);
    const outfit = getOutfitById(this.state.outfitId);
    const bands = computeOutfitBandSpecs(this.state.outfitId, anchors, this.state.viewSide);
    const fabricMat = getFabricMaterialById(this.state.fabricMaterialId);
    const nativeFabricMat = getFabricMaterialById(style.defaultFabric);
    const fabricCol = getFabricColorById(this.state.fabricColorId);
    const crop = anchors.uvCrop ?? [0, 1, 0, 1];

    (this.material.uniforms.uUvCrop.value as THREE.Vector4).set(...crop);

    (this.material.uniforms.uBand1.value as THREE.Vector4).set(
      bands.underband.uMin,
      bands.underband.uMax,
      bands.underband.vCenter,
      bands.underband.vHalfH,
    );
    this.material.uniforms.uBand1Dip.value = bands.underband.curveDip;

    (this.material.uniforms.uBand2.value as THREE.Vector4).set(
      bands.waistband.uMin,
      bands.waistband.uMax,
      bands.waistband.vCenter,
      bands.waistband.vHalfH,
    );
    this.material.uniforms.uBand2Dip.value = bands.waistband.curveDip;

    (this.material.uniforms.uSkinTone.value as THREE.Color).set(style.skinToneHex);
    (this.material.uniforms.uOutfitColor.value as THREE.Color).set(outfit.defaultColorHex);

    this.material.uniforms.uFabricType.value = fabricMat.shaderId;
    this.material.uniforms.uNativeFabricType.value = nativeFabricMat.shaderId;
    (this.material.uniforms.uNativeFabricColor.value as THREE.Color).set(
      getNativeFabricHex(style.id),
    );
    this.material.uniforms.uUseSwatch.value = this.state.fabricColorId === 'original' ? 0 : 1;
    (this.material.uniforms.uFabricColor.value as THREE.Color).set(fabricCol.hex);
    this.material.uniforms.uFabricBaseLuma.value = getNativeBaseLuma(style.id);

    (this.material.uniforms.uLeftCenter.value as THREE.Vector2).set(...anchors.leftZone);
    (this.material.uniforms.uRightCenter.value as THREE.Vector2).set(...anchors.rightZone);
    (this.material.uniforms.uZoneRadius.value as THREE.Vector2).set(...anchors.zoneRadius);

    this.material.uniforms.uShowBrand.value = this.state.campaign.showWaistbandLogo ? 1 : 0;

    const look = getStudioLookById(this.state.studioLookId);
    const bias = this.state.viewSide === 'back' ? style.backExposureBias : 1.0;
    this.material.uniforms.uExposure.value = look.exposure * bias;
  }

  private ensureModelMaps(
    styleId: GarmentStyleId,
    viewSide: ViewSide,
    tex: THREE.Texture,
  ): { maskTex: THREE.CanvasTexture; cleanBodyTex: THREE.CanvasTexture } | null {
    const key = `${styleId}:${viewSide}`;
    const cached = this.modelMapsCache.get(key);
    if (cached) return cached;

    const img = tex.image as HTMLImageElement | undefined;
    if (!img || !(img.naturalWidth || img.width)) return null;

    const style = getGarmentById(styleId);
    const anchors = viewSide === 'back' ? style.backAnchors : style.frontAnchors;
    const { maskCanvas, cleanBodyCanvas } = buildModelStageMaps(img, style, anchors, viewSide);

    const maskTex = new THREE.CanvasTexture(maskCanvas);
    maskTex.colorSpace = THREE.NoColorSpace;
    maskTex.minFilter = THREE.LinearFilter;
    maskTex.magFilter = THREE.LinearFilter;
    maskTex.generateMipmaps = false;
    maskTex.needsUpdate = true;

    const cleanBodyTex = new THREE.CanvasTexture(cleanBodyCanvas);
    cleanBodyTex.colorSpace = THREE.SRGBColorSpace;
    cleanBodyTex.minFilter = THREE.LinearFilter;
    cleanBodyTex.magFilter = THREE.LinearFilter;
    cleanBodyTex.generateMipmaps = false;
    cleanBodyTex.needsUpdate = true;

    const entry = { maskTex, cleanBodyTex };
    this.modelMapsCache.set(key, entry);
    return entry;
  }

  private rebuildBrandBandTexture(): void {
    const style = getGarmentById(this.state.styleId);
    const outfit = getOutfitById(this.state.outfitId);
    const swatch = getFabricColorById(this.state.fabricColorId);
    const baseInk = this.state.outfitId === 'signature' ? style.bandInkHex : outfit.bandInkHex;
    const inkHex = this.state.fabricColorId === 'original' ? baseInk : swatch.bandInkHex;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const prev = this.brandTex;
    this.brandTex = createWovenBrandTexture(
      this.state.campaign.brandName,
      inkHex,
      this.state.campaign.bandStyle,
      maxAniso,
    );
    this.material.uniforms.uBrandMap.value = this.brandTex;
    this.material.uniforms.uShowBrand.value = this.state.campaign.showWaistbandLogo ? 1 : 0;
    prev?.dispose();
  }

  private loadModelTexture(styleId: GarmentStyleId, viewSide: ViewSide, makeActive: boolean): void {
    const key = `${styleId}:${viewSide}`;
    const cached = this.textureCache.get(key);
    if (cached) {
      if (makeActive) {
        this.applyTexture(cached, styleId, viewSide);
      }
      return;
    }

    const style = getGarmentById(styleId);
    const url = viewSide === 'back' ? style.backImageUrl : style.frontImageUrl;
    this.textureLoader.load(
      url,
      (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        tex.needsUpdate = true;
        this.textureCache.set(key, tex);

        if (this.state.styleId === styleId && this.state.viewSide === viewSide) {
          this.applyTexture(tex, styleId, viewSide);
          this.callbacks.onModelLoaded?.(styleId, viewSide);
        }
      },
      undefined,
      () => {
        // Silent graceful fallback
      },
    );
  }

  private applyTexture(tex: THREE.Texture, styleId: GarmentStyleId, viewSide: ViewSide): void {
    this.material.uniforms.uMap.value = tex;
    this.material.uniforms.uHasMap.value = 1;

    const maps = this.ensureModelMaps(styleId, viewSide, tex);
    if (maps) {
      this.material.uniforms.uMaskMap.value = maps.maskTex;
      this.material.uniforms.uCleanBodyMap.value = maps.cleanBodyTex;
      this.material.uniforms.uHasMaps.value = 1;
    } else {
      this.material.uniforms.uHasMaps.value = 0;
    }

    this.syncOutfitTexture();
    this.syncStyleAndBandUniforms();
    this.applyMeshDeformation();
    this.renderer.render(this.scene, this.camera);
    this.pushHotspotScreenPositions();
  }

  private recomputeMorphTargets(snapImmediately = false): void {
    const style = getGarmentById(this.state.styleId);
    const fit = computeInteractiveModelFit(
      style,
      this.state.sizeValue,
      this.state.bustFine,
      this.state.hipFine,
    );

    this.targetMorph = { ...fit.morph };
    this.currentMotionScale = fit.motionScale;
    this.currentMassScale = fit.massScale;

    if (snapImmediately) {
      this.currentMorph = { ...this.targetMorph };
    }
  }

  private updateCameraProjection(): void {
    const w = this.container.clientWidth || window.innerWidth || 1;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 1);
    const viewAspect = w / h;
    const isMobile = w < 640;

    const baseHalfH = isMobile ? 0.65 : 0.59;
    const halfH = baseHalfH / this.currentZoom;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camFovDeg * 0.5));
    const camZ = halfH / tanHalfFov;

    const baseCenterY = isMobile ? -0.045 : -0.035;
    const maxPanY = Math.max(0.16, (this.currentZoom - 1.0) * 0.34);
    const maxPanX = Math.max(0.0, (this.currentZoom - 1.0) * 0.2);
    const panY = THREE.MathUtils.clamp(this.currentPanY, -maxPanY, maxPanY);
    const panX = THREE.MathUtils.clamp(this.currentPanX, -maxPanX, maxPanX);

    this.camera.aspect = viewAspect;
    this.camera.position.set(panX, baseCenterY + panY, camZ);
    this.camera.lookAt(panX, baseCenterY + panY, 0);
    this.camera.updateProjectionMatrix();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('webglcontextlost', this.handleContextLost, false);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.updateCameraProjection();
    this.renderer.render(this.scene, this.camera);
    this.pushHotspotScreenPositions();
  };

  private screenToPhotoUv(clientX: number, clientY: number): { u: number; v: number } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const hit = new THREE.Vector3();
    ray.ray.intersectPlane(plane, hit);

    return {
      u: hit.x / this.planeW + 0.5,
      v: hit.y / this.planeH + 0.5,
    };
  }

  private isInsideSoftTissueZone(u: number, v: number, anchors: AnatomicalAnchors): boolean {
    const [lzU, lzV] = anchors.leftZone;
    const [rzU, rzV] = anchors.rightZone;
    const [zrX, zrY] = anchors.zoneRadius;
    const [hU, hV] = anchors.hipCenter;
    const [hrX, hrY] = anchors.hipRadius;

    const dl = Math.hypot((u - lzU) / (zrX * 1.4), (v - lzV) / (zrY * 1.45));
    const dr = Math.hypot((u - rzU) / (zrX * 1.4), (v - rzV) / (zrY * 1.45));
    const dh = Math.hypot((u - hU) / (hrX * 1.1), (v - hV) / (hrY * 1.15));
    return dl <= 1.05 || dr <= 1.05 || dh <= 1.0;
  }

  private triggerAnimatedFlip(nextSide: ViewSide, direction = 1): void {
    if (this.state.viewSide === nextSide && this.flipPhase === 'idle') return;
    this.flipPendingSide = nextSide;
    this.flipDir = direction >= 0 ? 1 : -1;
    this.flipPhase = 'out';
    this.targetTurnYaw = this.flipDir * (Math.PI * 0.48);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger touch pinch-to-zoom
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      this.pinchStartZoom = this.targetZoom;
      if (this.gestureKind === 'touch') {
        releaseTouchInteraction(this.physics, 0, 0, this.activeSide);
      }
      this.gestureKind = 'none';
      return;
    }

    if (e.button !== 0 && e.button !== 2) return;

    const { u, v } = this.screenToPhotoUv(e.clientX, e.clientY);
    const anchors = this.getActiveAnchors();

    this.dragMoved = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.lastVelX = 0;
    this.lastVelY = 0;

    // Right-click, Shift-drag, explicit Turn mode, OR dragging outside the breast/hip/glute zone => Swipe-to-Turn 3D
    const onSoftZone =
      u >= 0.12 &&
      u <= 0.88 &&
      v >= 0.06 &&
      v <= anchors.headLockV + 0.01 &&
      this.isInsideSoftTissueZone(u, v, anchors);

    if (e.button === 2 || e.shiftKey || this.interactionMode === 'turn' || !onSoftZone) {
      this.gestureKind = 'turn';
      this.flipPhase = 'idle';
      this.renderer.domElement.style.cursor = 'ew-resize';
      return;
    }

    this.gestureKind = 'touch';
    const midU = (anchors.leftZone[0] + anchors.rightZone[0]) * 0.5;
    if (Math.abs(u - midU) < 0.032) {
      this.activeSide = 'both';
    } else {
      this.activeSide = u < midU ? 'left' : 'right';
    }

    beginTouchInteraction(this.physics, u, v);
    this.renderer.domElement.style.cursor = 'grabbing';
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle 2-finger pinch zoom
    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.pinchStartDist > 12) {
        const scale = dist / this.pinchStartDist;
        this.targetZoom = THREE.MathUtils.clamp(this.pinchStartZoom * scale, 0.85, 2.35);
      }
      return;
    }

    if (this.gestureKind === 'none') {
      if (e.pointerType === 'mouse' && this.interactionMode === 'touch') {
        const now = performance.now();
        if (this.lastHoverX >= 0 && now - this.lastHoverBrushMs > 190) {
          const hdx = e.clientX - this.lastHoverX;
          const hdy = e.clientY - this.lastHoverY;
          const speed = Math.hypot(hdx, hdy);
          if (speed > 14) {
            const { u, v } = this.screenToPhotoUv(e.clientX, e.clientY);
            const anchors = this.getActiveAnchors();
            if (
              u >= 0.18 &&
              u <= 0.82 &&
              v >= 0.12 &&
              v <= anchors.headLockV - 0.02 &&
              this.isInsideSoftTissueZone(u, v, anchors)
            ) {
              const midU = (anchors.leftZone[0] + anchors.rightZone[0]) * 0.5;
              const asym = Math.abs(u - midU) < 0.03 ? 0.1 : u < midU ? 0.55 : -0.55;
              const bx = THREE.MathUtils.clamp(hdx * 0.0024, -0.085, 0.085);
              const by = THREE.MathUtils.clamp(-hdy * 0.0024, -0.085, 0.085);
              applyImpulse(this.physics, bx, by - 0.025, 0.012, asym);
              this.lastHoverBrushMs = now;
            }
          }
        }
        this.lastHoverX = e.clientX;
        this.lastHoverY = e.clientY;
      }
      return;
    }

    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const totalDx = e.clientX - this.dragStartX;
    const totalDy = e.clientY - this.dragStartY;

    if (Math.abs(dx) + Math.abs(dy) > 1.5) {
      this.dragMoved = true;
    }

    const rect = this.renderer.domElement.getBoundingClientRect();

    if (this.gestureKind === 'turn') {
      const yawRatio = totalDx / Math.max(190, rect.width * 0.36);
      this.targetTurnYaw = THREE.MathUtils.clamp(yawRatio * 1.15, -1.25, 1.25);

      if (this.currentZoom > 1.06) {
        this.targetPanY = THREE.MathUtils.clamp(
          this.targetPanY + (dy / Math.max(240, rect.height)) * 0.72,
          -0.36,
          0.34,
        );
      }
      return;
    }

    if (
      Math.abs(totalDx) > Math.max(88, rect.width * 0.14) &&
      Math.abs(totalDx) > Math.abs(totalDy) * 1.9
    ) {
      releaseTouchInteraction(this.physics, 0, 0, this.activeSide);
      this.gestureKind = 'turn';
      this.renderer.domElement.style.cursor = 'ew-resize';
      const nextSide: ViewSide = this.state.viewSide === 'front' ? 'back' : 'front';
      this.triggerAnimatedFlip(nextSide, totalDx >= 0 ? 1 : -1);
      this.callbacks.onViewSideSwiped?.(nextSide);
      return;
    }

    const pullX = (totalDx / Math.max(170, rect.width)) * 0.36 * this.currentMotionScale;
    const pullY = -(totalDy / Math.max(200, rect.height)) * 0.36 * this.currentMotionScale;

    updateTouchInteraction(this.physics, pullX, pullY, 0.026 * this.currentMotionScale);

    const scale = 0.0044 * this.currentMotionScale;
    const vx = THREE.MathUtils.clamp(dx * scale, -0.22, 0.22);
    const vy = THREE.MathUtils.clamp(-dy * scale, -0.22, 0.22);
    this.lastVelX = vx;
    this.lastVelY = vy;

    if (this.activeSide === 'left') {
      this.physics.left.vx += vx * 0.56;
      this.physics.left.vy += vy * 0.56;
      this.physics.leftRipple.vx += vx * 0.18;
      this.physics.leftRipple.vy += vy * 0.18;
      this.physics.right.vx += vx * 0.14;
      this.physics.right.vy += vy * 0.14;
    } else if (this.activeSide === 'right') {
      this.physics.right.vx += vx * 0.56;
      this.physics.right.vy += vy * 0.56;
      this.physics.rightRipple.vx += vx * 0.18;
      this.physics.rightRipple.vy += vy * 0.18;
      this.physics.left.vx += vx * 0.14;
      this.physics.left.vy += vy * 0.14;
    } else {
      this.physics.left.vx += vx * 0.45;
      this.physics.left.vy += vy * 0.45;
      this.physics.right.vx += vx * 0.45;
      this.physics.right.vy += vy * 0.45;
    }
    this.physics.hip.vx += vx * 0.12;
    this.physics.hip.vy += vy * 0.1;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.pinchStartDist = 0;
    }

    if (this.gestureKind === 'none') return;
    const prevKind = this.gestureKind;
    this.gestureKind = 'none';
    this.renderer.domElement.style.cursor = this.interactionMode === 'turn' ? 'ew-resize' : 'grab';

    if (prevKind === 'turn') {
      if (this.flipPhase === 'idle') {
        if (Math.abs(this.targetTurnYaw) > 0.28) {
          const nextSide: ViewSide = this.state.viewSide === 'front' ? 'back' : 'front';
          this.triggerAnimatedFlip(nextSide, this.targetTurnYaw >= 0 ? 1 : -1);
          this.callbacks.onViewSideSwiped?.(nextSide);
        } else {
          this.targetTurnYaw = 0;
        }
      }
      return;
    }

    if (!this.dragMoved) {
      const tapVx =
        (this.activeSide === 'left' ? -0.11 : this.activeSide === 'right' ? 0.11 : 0.06) *
        this.currentMotionScale;
      const tapVy = -0.26 * this.currentMotionScale;
      releaseTouchInteraction(this.physics, tapVx, tapVy, this.activeSide);
      this.callbacks.onImpulseTriggered?.();
    } else {
      releaseTouchInteraction(
        this.physics,
        this.lastVelX * 0.85,
        this.lastVelY * 0.85,
        this.activeSide,
      );
      this.callbacks.onImpulseTriggered?.();
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const step = e.ctrlKey ? -e.deltaY * 0.01 : e.deltaY > 0 ? -0.14 : 0.14;
    this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + step, 0.85, 2.35);
    if (this.targetZoom <= 1.02) {
      this.targetPanX = 0;
      this.targetPanY = 0;
    }
  };

  /** Direct 60Hz hotspot projection callback without causing React re-renders */
  public setHotspotPositionUpdater(
    updater: ((positions: HotspotScreenPosition[]) => void) | null,
  ): void {
    this.hotspotUpdater = updater;
    if (updater) {
      this.pushHotspotScreenPositions();
    }
  }

  /** Seamlessly initiate live soft-tissue drag from an interactive hotspot button */
  public startHotspotDrag(clientX: number, clientY: number, pointerId: number, spec: StageHotspotSpec): void {
    const anchors = this.getActiveAnchors();
    const { u, v } = computeHotspotUv(spec.id, anchors);
    this.activePointers.set(pointerId, { x: clientX, y: clientY });
    this.gestureKind = 'touch';
    this.activeSide = spec.side;
    this.dragMoved = false;
    this.dragStartX = clientX;
    this.dragStartY = clientY;
    this.lastPointerX = clientX;
    this.lastPointerY = clientY;
    this.lastVelX = 0;
    this.lastVelY = 0;
    beginTouchInteraction(this.physics, u, v);
  }

  /** Tap an interactive hotspot marker to feel natural localized compression & elastic recoil */
  public triggerHotspotTouch(spec: StageHotspotSpec): void {
    const anchors = this.getActiveAnchors();
    const { u, v } = computeHotspotUv(spec.id, anchors);
    beginTouchInteraction(this.physics, u, v);
    const [vx, vy] = spec.tapImpulse;
    window.setTimeout(() => {
      if (this.disposed) return;
      releaseTouchInteraction(
        this.physics,
        vx * this.currentMotionScale,
        vy * this.currentMotionScale,
        spec.side,
      );
      this.callbacks.onImpulseTriggered?.();
    }, 95);
  }

  private pushHotspotScreenPositions(): void {
    if (!this.hotspotUpdater) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const anchors = this.getActiveAnchors();
    const hotspots = getHotspotsForView(this.state.viewSide);
    const isFlippingHidden = Math.abs(this.turnYaw) > Math.PI * 0.34;
    this.mesh.updateMatrixWorld();

    const out: HotspotScreenPosition[] = hotspots.map((spec) => {
      const { u, v } = computeHotspotUv(spec.id, anchors);
      const warp = evaluatePhotoVertexWarp(
        u,
        v,
        anchors,
        this.currentMorph,
        this.physics,
        this.currentMotionScale,
        this.state.viewSide,
      );
      const localX = (u - 0.5 + warp.dx) * this.planeW;
      const localY = (v - 0.5 + warp.dy) * this.planeH;
      this.projVec.set(localX, localY, 0).applyMatrix4(this.mesh.matrixWorld).project(this.camera);

      const sx = rect.left + (this.projVec.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-this.projVec.y * 0.5 + 0.5) * rect.height;
      const inView =
        !isFlippingHidden &&
        sx >= rect.left + 12 &&
        sx <= rect.right - 12 &&
        sy >= rect.top + 64 &&
        sy <= rect.bottom - 12;

      return { id: spec.id, x: sx, y: sy, visible: inView };
    });

    this.hotspotUpdater(out);
  }

  public setInteractionMode(mode: StageInteractionMode): void {
    this.interactionMode = mode;
    this.renderer.domElement.style.cursor = mode === 'turn' ? 'ew-resize' : 'grab';
  }

  public setStyle(styleId: GarmentStyleId): void {
    if (this.state.styleId === styleId) return;
    this.state.styleId = styleId;
    this.recomputeMorphTargets(false);
    this.rebuildBrandBandTexture();
    this.syncOutfitTexture();
    this.syncStyleAndBandUniforms();
    this.loadModelTexture(styleId, this.state.viewSide, true);
    applyImpulse(this.physics, 0.06, -0.14, 0.03, 0.12);
    this.applyMeshDeformation();
    this.renderer.render(this.scene, this.camera);
    this.pushHotspotScreenPositions();
  }

  public setOutfit(outfitId: OutfitId): void {
    if (this.state.outfitId === outfitId) return;
    this.state.outfitId = outfitId;
    this.rebuildBrandBandTexture();
    this.syncOutfitTexture();
    this.syncStyleAndBandUniforms();
    applyImpulse(this.physics, 0.05, -0.11, 0.02, 0.1);
    this.renderer.render(this.scene, this.camera);
  }

  public setViewSide(viewSide: ViewSide, animate = true): void {
    if (this.state.viewSide === viewSide && this.flipPhase === 'idle') return;
    if (animate && !this.isSoftwareGl) {
      this.triggerAnimatedFlip(viewSide, viewSide === 'back' ? 1 : -1);
      return;
    }
    this.commitViewSideSwap(viewSide);
  }

  private commitViewSideSwap(viewSide: ViewSide): void {
    this.state.viewSide = viewSide;
    this.syncOutfitTexture();
    this.syncStyleAndBandUniforms();
    this.loadModelTexture(this.state.styleId, viewSide, true);
    applyImpulse(this.physics, viewSide === 'back' ? 0.12 : -0.12, -0.1, 0.03, 0.16);
    this.applyMeshDeformation();
    this.renderer.render(this.scene, this.camera);
    this.pushHotspotScreenPositions();
  }

  public setUnderwearCut(cutId: UnderwearCutId): void {
    this.state.underwearCutId = cutId;
  }

  public setFabricMaterial(materialId: FabricMaterialId): void {
    this.state.fabricMaterialId = materialId;
    this.syncStyleAndBandUniforms();
    applyImpulse(this.physics, 0.04, -0.09, 0.02, 0.1);
    this.renderer.render(this.scene, this.camera);
  }

  public setFabricColor(colorId: FabricColorId): void {
    this.state.fabricColorId = colorId;
    this.rebuildBrandBandTexture();
    this.syncStyleAndBandUniforms();
    this.renderer.render(this.scene, this.camera);
  }

  public setCampaign(campaign: CampaignConfig): void {
    this.state.campaign = { ...campaign };
    this.rebuildBrandBandTexture();
    this.syncStyleAndBandUniforms();
    this.renderer.render(this.scene, this.camera);
  }

  public setInteractiveFit(
    sizeValue: number,
    bustFine: number,
    hipFine: number,
    bodySizeId: BodySizeId,
    triggerImpulse = true,
  ): void {
    this.state.sizeValue = sizeValue;
    this.state.bustFine = bustFine;
    this.state.hipFine = hipFine;
    this.state.bodySizeId = bodySizeId;
    this.recomputeMorphTargets(false);
    if (triggerImpulse) {
      applyImpulse(this.physics, 0.035, -0.09, 0.02, 0.08);
    }
  }

  public applyStudioLook(lookId: StudioLookId): void {
    this.state.studioLookId = lookId;
    const look = getStudioLookById(lookId);
    const style = getGarmentById(this.state.styleId);
    const bias = this.state.viewSide === 'back' ? style.backExposureBias : 1.0;

    this.scene.background = new THREE.Color(look.bgHex);
    (this.material.uniforms.uBgColor.value as THREE.Color).set(look.bgHex);
    this.material.uniforms.uExposure.value = look.exposure * bias;
    this.material.uniforms.uContrast.value = look.contrast;
    this.material.uniforms.uSaturation.value = look.saturation;
    (this.material.uniforms.uTint.value as THREE.Color).set(look.tintHex);
    this.material.uniforms.uTintStrength.value = look.tintStrength;
    this.material.uniforms.uVignette.value = look.vignetteStrength;
    this.renderer.render(this.scene, this.camera);
  }

  public setMotionMode(mode: MotionModeId): void {
    this.state.motionMode = mode;
    if (mode !== 'still') {
      applyImpulse(this.physics, 0.08, -0.15, 0.03, 0.14);
    }
  }

  public triggerBounceTest(intensity = 1): void {
    const s = intensity * Math.min(1.15, this.currentMotionScale);
    applyRealisticShake(this.physics, 0.25, -0.85, 0.72 * s);
    this.callbacks.onImpulseTriggered?.();
  }

  public triggerPhoneShake(): void {
    const s = Math.min(1.18, this.currentMotionScale);
    applyRealisticShake(this.physics, 0.92, -0.58, 0.95 * s);
    this.callbacks.onImpulseTriggered?.();

    window.setTimeout(() => {
      if (!this.disposed) {
        applyRealisticShake(this.physics, -0.82, 0.42, 0.78 * s);
      }
    }, 95);
    window.setTimeout(() => {
      if (!this.disposed) {
        applyRealisticShake(this.physics, 0.54, -0.35, 0.52 * s);
      }
    }, 190);
    window.setTimeout(() => {
      if (!this.disposed) {
        applyRealisticShake(this.physics, -0.28, 0.18, 0.3 * s);
      }
    }, 285);
  }

  public applyShakeAcceleration(ax: number, ay: number): void {
    const s = Math.min(1.18, this.currentMotionScale);
    const dx = THREE.MathUtils.clamp(ax * 0.14, -1.1, 1.1);
    const dy = THREE.MathUtils.clamp(ay * 0.14, -1.1, 1.1);
    applyRealisticShake(this.physics, dx, dy, 0.85 * s);
    this.callbacks.onImpulseTriggered?.();
  }

  public applyCameraPreset(angleId: CameraAngleId, snapImmediately = false): void {
    this.state.cameraAngle = angleId;
    const preset = getCameraPresetById(angleId);
    this.targetZoom = preset.zoom;
    this.targetPanY = preset.panY;
    this.targetPanX = 0;
    if (snapImmediately) {
      this.currentZoom = preset.zoom;
      this.currentPanY = preset.panY;
      this.currentPanX = 0;
      this.updateCameraProjection();
    }
  }

  public zoomBy(factor: number): void {
    const next = factor < 1 ? this.targetZoom * 1.24 : this.targetZoom / 1.24;
    this.targetZoom = THREE.MathUtils.clamp(next, 0.85, 2.35);
    if (this.targetZoom <= 1.02) {
      this.targetPanX = 0;
      this.targetPanY = 0;
    }
  }

  public resetZoom(): void {
    this.targetZoom = 1.0;
    this.targetPanX = 0;
    this.targetPanY = 0;
  }

  public exportCampaignPoster(meta: {
    brandName: string;
    productName: string;
    sizeNote: string;
    price: string;
    tagline: string;
  }): string {
    this.applyMeshDeformation();
    this.renderer.render(this.scene, this.camera);

    const out = document.createElement('canvas');
    out.width = 1200;
    out.height = 1500;
    const ctx = out.getContext('2d')!;

    const look = getStudioLookById(this.state.studioLookId);
    ctx.fillStyle = look.bgHex;
    ctx.fillRect(0, 0, out.width, out.height);

    const src = this.renderer.domElement;
    const scale = Math.max(
      out.width / Math.max(1, src.width),
      out.height / Math.max(1, src.height),
    );
    const drawW = src.width * scale;
    const drawH = src.height * scale;
    const dx = (out.width - drawW) / 2;
    const dy = (out.height - drawH) / 2;
    ctx.drawImage(src, dx, dy, drawW, drawH);

    const scrim = ctx.createLinearGradient(0, out.height * 0.62, 0, out.height);
    scrim.addColorStop(0, 'rgba(14,14,16,0)');
    scrim.addColorStop(1, 'rgba(14,14,16,0.84)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, out.height * 0.62, out.width, out.height * 0.38);

    ctx.fillStyle = '#F5F1EC';
    ctx.font = '500 32px "Cormorant Garamond", Georgia, serif';
    ctx.fillText((meta.brandName || 'ATELIER FORM').toUpperCase(), 64, 88);

    ctx.font = '500 54px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(meta.productName, 64, out.height - 148);

    ctx.fillStyle = 'rgba(245,241,236,0.82)';
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(`${meta.price}  ·  ${meta.sizeNote}`, 64, out.height - 102);

    ctx.fillStyle = 'rgba(245,241,236,0.68)';
    ctx.font = '400 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(meta.tagline, 64, out.height - 62);

    return out.toDataURL('image/png');
  }

  private applyMeshDeformation(): void {
    const anchors = this.getActiveAnchors();
    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const base = this.basePositions;
    const uvs = this.uvCoords;

    for (let i = 0; i < this.vertexCount; i++) {
      const u = uvs[i * 2];
      const v = uvs[i * 2 + 1];
      const warp = evaluatePhotoVertexWarp(
        u,
        v,
        anchors,
        this.currentMorph,
        this.physics,
        this.currentMotionScale,
        this.state.viewSide,
      );

      const idx = i * 3;
      posArr[idx] = base[idx] + warp.dx * this.planeW;
      posArr[idx + 1] = base[idx + 1] + warp.dy * this.planeH;
      posArr[idx + 2] = base[idx + 2];
    }

    posAttr.needsUpdate = true;

    (this.material.uniforms.uLeftDisp.value as THREE.Vector2).set(
      (this.physics.left.x + this.physics.leftRipple.x * 0.25) * this.currentMotionScale,
      (this.physics.left.y + this.physics.leftRipple.y * 0.25 + this.physics.gravitySagY * 0.25) *
        this.currentMotionScale,
    );
    (this.material.uniforms.uRightDisp.value as THREE.Vector2).set(
      (this.physics.right.x + this.physics.rightRipple.x * 0.25) * this.currentMotionScale,
      (this.physics.right.y + this.physics.rightRipple.y * 0.25 + this.physics.gravitySagY * 0.25) *
        this.currentMotionScale,
    );
    (this.material.uniforms.uTouchUv.value as THREE.Vector2).set(
      this.physics.touch.u,
      this.physics.touch.v,
    );
    this.material.uniforms.uTouchPressure.value = this.physics.touch.compression;
    (this.material.uniforms.uFabricTension.value as THREE.Vector2).set(
      this.physics.fabric.tensionL,
      this.physics.fabric.tensionR,
    );
  }

  private afterDraw(fn: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (!sync) {
      this.frameId = window.setTimeout(fn, 24);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        gl.deleteSync(sync);
        return;
      }
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(fn, 18);
      } else {
        this.frameId = window.setTimeout(poll, 16);
      }
    };
    this.frameId = window.setTimeout(poll, 16);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    const style = getGarmentById(this.state.styleId);
    const outfit = getOutfitById(this.state.outfitId);
    const cut = getUnderwearCutById(this.state.underwearCutId);
    const fabric = getFabricMaterialById(this.state.fabricMaterialId);

    const turnRate = 1 - Math.exp(-dt * (this.flipPhase === 'out' ? 14 : 11));
    this.turnYaw += (this.targetTurnYaw - this.turnYaw) * turnRate;
    let swapped = false;
    if (this.flipPhase === 'out' && Math.abs(this.turnYaw) > Math.PI * 0.41) {
      if (this.flipPendingSide) {
        this.commitViewSideSwap(this.flipPendingSide);
        this.flipPendingSide = null;
      }
      this.turnYaw = -this.flipDir * (Math.PI * 0.41);
      this.prevTurnYaw = this.turnYaw;
      this.targetTurnYaw = 0;
      this.flipPhase = 'in';
      swapped = true;
    } else if (this.flipPhase === 'in' && Math.abs(this.turnYaw) < 0.01) {
      this.turnYaw = 0;
      this.flipPhase = 'idle';
    }
    const turnVel = swapped ? 0 : (this.turnYaw - this.prevTurnYaw) / Math.max(0.004, dt);
    const turnAcc = swapped
      ? 0
      : THREE.MathUtils.clamp((turnVel - this.prevTurnVel) / Math.max(0.008, dt), -18, 18);
    this.prevTurnYaw = this.turnYaw;
    this.prevTurnVel = turnVel;

    const outfitStiff = this.state.outfitId === 'signature' ? cut.stiffnessMult : outfit.stiffnessMult;
    const outfitDamp = this.state.outfitId === 'signature' ? cut.dampingMult : outfit.dampingMult;

    stepSupportPhysics(
      this.physics,
      {
        stiffness: style.stiffness * outfitStiff * fabric.stiffnessMult,
        damping: style.damping * outfitDamp * fabric.dampingMult,
        maxDisplacement: Math.min(
          0.03,
          style.maxDisplacement * Math.min(1.12, this.currentMotionScale),
        ),
        isBackView: this.state.viewSide === 'back',
        massScale: this.currentMassScale,
        bodyYaw: this.turnYaw,
        bodyYawAcc: turnAcc,
      },
      this.state.motionMode,
      dt,
    );

    const morphRate = 1 - Math.exp(-dt * 9.5);
    this.currentMorph.bustBoost += (this.targetMorph.bustBoost - this.currentMorph.bustBoost) * morphRate;
    this.currentMorph.hipBoost += (this.targetMorph.hipBoost - this.currentMorph.hipBoost) * morphRate;
    this.currentMorph.torsoWidth += (this.targetMorph.torsoWidth - this.currentMorph.torsoWidth) * morphRate;
    this.currentMorph.waistShift += (this.targetMorph.waistShift - this.currentMorph.waistShift) * morphRate;
    this.currentMorph.thighBoost += (this.targetMorph.thighBoost - this.currentMorph.thighBoost) * morphRate;

    this.mesh.rotation.y = this.turnYaw;
    this.mesh.position.x = this.physics.bodyShake.x;
    this.mesh.position.y = this.physics.bodyShake.y;
    this.mesh.rotation.z = this.physics.bodyShake.tilt;

    const camRate = 1 - Math.exp(-dt * 8.5);
    const zoomDiff = Math.abs(this.targetZoom - this.currentZoom);
    const panYDiff = Math.abs(this.targetPanY - this.currentPanY);
    const panXDiff = Math.abs(this.targetPanX - this.currentPanX);
    if (zoomDiff > 0.0005 || panYDiff > 0.0005 || panXDiff > 0.0005) {
      this.currentZoom += (this.targetZoom - this.currentZoom) * camRate;
      this.currentPanY += (this.targetPanY - this.currentPanY) * camRate;
      this.currentPanX += (this.targetPanX - this.currentPanX) * camRate;
      this.updateCameraProjection();

      if (Math.abs(this.currentZoom - this.lastReportedZoom) > 0.03) {
        this.lastReportedZoom = this.currentZoom;
        this.callbacks.onZoomChange?.(this.currentZoom);
      }
    }

    this.applyMeshDeformation();
    this.renderer.render(this.scene, this.camera);
    this.pushHotspotScreenPositions();

    if (now - this.lastHudPush > 180) {
      this.lastHudPush = now;
      const baseScore =
        this.state.outfitId === 'signature' ? style.supportScore : outfit.supportScore;
      const stability = computeLiveStabilityPercent(baseScore, this.physics.peakDisplacement);
      this.callbacks.onStabilityUpdate?.(stability, this.physics.testCount);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = window.requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.textureCache.forEach((tex) => tex.dispose());
    this.textureCache.clear();
    this.modelMapsCache.forEach((entry) => {
      entry.maskTex.dispose();
      entry.cleanBodyTex.dispose();
    });
    this.modelMapsCache.clear();
    this.outfitTexCache.forEach((tex) => tex.dispose());
    this.outfitTexCache.clear();
    this.brandTex?.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
