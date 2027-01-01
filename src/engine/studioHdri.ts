/**
 * Physically Based Equirectangular Studio HDRI Environment Generator & Custom .HDR Loader
 *
 * Synthesizes high-dynamic-range floating-point (RGBA Float32) fashion photography studio
 * light domes — featuring overhead octabox key lights, dual left/right soft strip-boxes,
 * warm separation rim reflectors, and subtle curved cyclorama floor bounce — tailored to
 * each of the 4 BIKINI Studio Looks ('noir' | 'velvet' | 'golden' | 'runway').
 *
 * Pure HDR pixel synthesis is decoupled from WebGL so luminance peaks (> 1.0 HDR) and
 * finiteness invariants are directly unit-testable in Node.
 */

import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import type { StudioLookId } from '../data/catalog';

interface SoftboxLightSpec {
  /** Azimuth in radians (0 = +Z front, +PI/2 = +X right, PI = -Z back) */
  azimuth: number;
  /** Elevation in radians (0 = horizon, +PI/2 = zenith) */
  elevation: number;
  /** Half-width in radians */
  halfWidth: number;
  /** Half-height in radians */
  halfHeight: number;
  /** Soft diffuser edge feather in radians */
  feather: number;
  /** Linear HDR radiance [R, G, B] — values > 1.0 produce crisp specular & cornea catchlights */
  radiance: [number, number, number];
}

interface StudioDomePreset {
  ambientTop: [number, number, number];
  ambientHorizon: [number, number, number];
  floorBounce: [number, number, number];
  softboxes: SoftboxLightSpec[];
}

const STUDIO_DOME_PRESETS: Record<StudioLookId, StudioDomePreset> = {
  noir: {
    ambientTop: [0.16, 0.19, 0.24],
    ambientHorizon: [0.10, 0.10, 0.12],
    floorBounce: [0.06, 0.058, 0.06],
    softboxes: [
      // Main overhead beauty octabox (front-right 35°, elevated 42°)
      {
        azimuth: 0.62,
        elevation: 0.72,
        halfWidth: 0.34,
        halfHeight: 0.26,
        feather: 0.14,
        radiance: [5.4, 5.05, 4.65],
      },
      // Cool left fill strip-box
      {
        azimuth: -0.92,
        elevation: 0.28,
        halfWidth: 0.24,
        halfHeight: 0.48,
        feather: 0.18,
        radiance: [1.85, 2.08, 2.45],
      },
      // Warm back-left hair/shoulder separation rim strip
      {
        azimuth: -2.42,
        elevation: 0.52,
        halfWidth: 0.22,
        halfHeight: 0.46,
        feather: 0.14,
        radiance: [4.2, 3.65, 3.05],
      },
      // Subtle eye-level front catchlight beauty reflector
      {
        azimuth: 0.12,
        elevation: 0.14,
        halfWidth: 0.18,
        halfHeight: 0.12,
        feather: 0.08,
        radiance: [3.2, 3.1, 2.95],
      },
    ],
  },
  velvet: {
    ambientTop: [0.22, 0.18, 0.19],
    ambientHorizon: [0.15, 0.11, 0.12],
    floorBounce: [0.09, 0.07, 0.068],
    softboxes: [
      // Soft rose-warm beauty dish key
      {
        azimuth: 0.54,
        elevation: 0.66,
        halfWidth: 0.38,
        halfHeight: 0.30,
        feather: 0.18,
        radiance: [5.2, 4.55, 4.05],
      },
      // Warm peach side fill
      {
        azimuth: -0.88,
        elevation: 0.24,
        halfWidth: 0.30,
        halfHeight: 0.50,
        feather: 0.20,
        radiance: [2.2, 1.92, 1.96],
      },
      // Champagne rim accent
      {
        azimuth: -2.35,
        elevation: 0.48,
        halfWidth: 0.24,
        halfHeight: 0.44,
        feather: 0.15,
        radiance: [4.4, 3.55, 2.95],
      },
      // Front catchlight
      {
        azimuth: 0.08,
        elevation: 0.16,
        halfWidth: 0.19,
        halfHeight: 0.12,
        feather: 0.09,
        radiance: [3.0, 2.75, 2.55],
      },
    ],
  },
  golden: {
    ambientTop: [0.24, 0.20, 0.16],
    ambientHorizon: [0.20, 0.13, 0.09],
    floorBounce: [0.11, 0.08, 0.055],
    softboxes: [
      // Low golden-hour key bank
      {
        azimuth: 0.72,
        elevation: 0.46,
        halfWidth: 0.36,
        halfHeight: 0.28,
        feather: 0.16,
        radiance: [6.2, 4.65, 3.15],
      },
      // Soft skylight cool-amber fill
      {
        azimuth: -0.96,
        elevation: 0.38,
        halfWidth: 0.34,
        halfHeight: 0.44,
        feather: 0.22,
        radiance: [2.05, 1.95, 2.15],
      },
      // Glowing sunset back rim
      {
        azimuth: -2.28,
        elevation: 0.34,
        halfWidth: 0.28,
        halfHeight: 0.42,
        feather: 0.16,
        radiance: [5.8, 3.85, 2.15],
      },
      // Warm front eye catchlight
      {
        azimuth: 0.15,
        elevation: 0.14,
        halfWidth: 0.17,
        halfHeight: 0.11,
        feather: 0.08,
        radiance: [3.4, 2.8, 2.15],
      },
    ],
  },
  runway: {
    ambientTop: [0.24, 0.28, 0.34],
    ambientHorizon: [0.15, 0.17, 0.21],
    floorBounce: [0.09, 0.10, 0.12],
    softboxes: [
      // High-output overhead runway truss key
      {
        azimuth: 0.42,
        elevation: 0.78,
        halfWidth: 0.34,
        halfHeight: 0.24,
        feather: 0.12,
        radiance: [6.5, 6.65, 6.95],
      },
      // Crisp symmetric right & left runway strip reflectors
      {
        azimuth: -1.02,
        elevation: 0.32,
        halfWidth: 0.22,
        halfHeight: 0.52,
        feather: 0.14,
        radiance: [2.9, 3.15, 3.55],
      },
      {
        azimuth: 1.28,
        elevation: 0.30,
        halfWidth: 0.20,
        halfHeight: 0.48,
        feather: 0.14,
        radiance: [2.45, 2.65, 3.05],
      },
      // Bright editorial rim bar
      {
        azimuth: -2.55,
        elevation: 0.56,
        halfWidth: 0.26,
        halfHeight: 0.42,
        feather: 0.12,
        radiance: [4.9, 5.2, 5.8],
      },
      // Crisp front flash catchlight
      {
        azimuth: 0.0,
        elevation: 0.15,
        halfWidth: 0.16,
        halfHeight: 0.11,
        feather: 0.06,
        radiance: [3.9, 4.0, 4.25],
      },
    ],
  },
};

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Pure equirectangular Float32 HDR studio light-dome synthesizer (RGBA linear float).
 * Produces genuine HDR dynamic range (softbox peaks 3.0–7.0, ambient 0.06–0.35)
 * with smooth diffuser falloff and zero seam discontinuities at u=0 / u=1.
 */
export function generateStudioHdriFloatData(
  lookId: StudioLookId,
  width = 256,
  height = 128,
): Float32Array {
  const preset = STUDIO_DOME_PRESETS[lookId] ?? STUDIO_DOME_PRESETS.noir;
  const data = new Float32Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    // v=0 at bottom (-PI/2), v=1 at zenith (+PI/2) for DataTexture flipY=false / standard equirect
    const v = (y + 0.5) / height;
    const elevation = (v - 0.5) * Math.PI; // -PI/2 .. +PI/2
    const upFactor = smoothstep(-0.12, 0.72, elevation);
    const floorFactor = 1.0 - smoothstep(-0.65, 0.08, elevation);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      // Equirectangular azimuth aligned so front camera (+Z) maps cleanly to azimuth 0
      const azimuth = (u - 0.5) * Math.PI * 2;

      // Base cyclorama dome ambient gradient
      let r =
        preset.ambientHorizon[0] * (1 - upFactor) +
        preset.ambientTop[0] * upFactor;
      let g =
        preset.ambientHorizon[1] * (1 - upFactor) +
        preset.ambientTop[1] * upFactor;
      let b =
        preset.ambientHorizon[2] * (1 - upFactor) +
        preset.ambientTop[2] * upFactor;

      // Subtle floor bounce below horizon
      r = r * (1 - floorFactor) + preset.floorBounce[0] * floorFactor;
      g = g * (1 - floorFactor) + preset.floorBounce[1] * floorFactor;
      b = b * (1 - floorFactor) + preset.floorBounce[2] * floorFactor;

      // Evaluate studio softbox diffusers with physically smooth cosine-weighted hot center
      for (let i = 0; i < preset.softboxes.length; i++) {
        const sb = preset.softboxes[i];
        const dAz = Math.abs(wrapAngleDiff(azimuth, sb.azimuth));
        const dEl = Math.abs(elevation - sb.elevation);

        const maskAz = 1.0 - smoothstep(sb.halfWidth, sb.halfWidth + sb.feather, dAz);
        const maskEl = 1.0 - smoothstep(sb.halfHeight, sb.halfHeight + sb.feather, dEl);
        const mask = maskAz * maskEl;
        if (mask > 1e-4) {
          // Slight natural softbox center hotspot (brighter center, softer silk edge)
          const centerHot =
            0.78 +
            0.22 *
              Math.exp(
                -0.5 *
                  (Math.pow(dAz / Math.max(0.05, sb.halfWidth), 2) +
                    Math.pow(dEl / Math.max(0.05, sb.halfHeight), 2)),
              );
          const gain = mask * centerHot;
          r += sb.radiance[0] * gain;
          g += sb.radiance[1] * gain;
          b += sb.radiance[2] * gain;
        }
      }

      const i4 = (y * width + x) * 4;
      data[i4] = r;
      data[i4 + 1] = g;
      data[i4 + 2] = b;
      data[i4 + 3] = 1.0;
    }
  }

  return data;
}

/**
 * Generates a pre-filtered PMREM Studio HDRI environment texture ready for scene.environment.
 * Automatically disposes the intermediate equirectangular DataTexture and PMREMGenerator.
 */
export function createStudioHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  lookId: StudioLookId,
  isMobileTier = false,
): THREE.Texture {
  const width = isMobileTier ? 128 : 256;
  const height = isMobileTier ? 64 : 128;
  const floatData = generateStudioHdriFloatData(lookId, width, height);

  // Use HalfFloatType on mobile WebGL2 if float linear filtering isn't supported, otherwise FloatType
  const equirect = new THREE.DataTexture(
    floatData,
    width,
    height,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  equirect.mapping = THREE.EquirectangularReflectionMapping;
  equirect.colorSpace = THREE.LinearSRGBColorSpace;
  equirect.magFilter = THREE.LinearFilter;
  equirect.minFilter = THREE.LinearFilter;
  equirect.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRt = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();

  return envRt.texture;
}

/**
 * Loads an external studio .HDR (Radiance RGBE) environment file or URL via RGBELoader
 * and converts it into a PMREM environment map for production studio lighting parity.
 */
export async function loadExternalHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  source: string | File,
): Promise<THREE.Texture> {
  const loader = new RGBELoader();
  let equirect: THREE.DataTexture;

  if (typeof source === 'string') {
    equirect = await loader.loadAsync(source);
  } else {
    const objectUrl = URL.createObjectURL(source);
    try {
      equirect = await loader.loadAsync(objectUrl);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  equirect.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRt = pmrem.fromEquirectangular(equirect);
  equirect.dispose();
  pmrem.dispose();

  return envRt.texture;
}
