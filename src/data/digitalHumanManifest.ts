/**
 * Production Per-Persona Digital Human GLB Asset Manifest & Automatic LOD Resolver
 *
 * Maps each of the 6 BIKINI studio personas to optional Desktop (high-detail 2K/4K, 22k-35k tris)
 * and Mobile (1K KTX2/Draco, 10k-15k tris) photorealistic GLB character exports created via
 * Blender MPFB2 (see public/blender-kit/BLENDER_MPFB2_WORKFLOW.md).
 *
 * Entries default to `enabled: false` so the app never triggers 404 network errors before
 * studio GLB assets are placed into `public/models/`. Flip `enabled: true` per persona once
 * you drop the corresponding `.glb` files into `public/models/`.
 */

import type { GarmentStyleId } from './catalog';

export type DigitalHumanLodTier = 'desktop' | 'mobile';

export interface PersonaAssetEntry {
  styleId: GarmentStyleId;
  personaName: string;
  /** Desktop LOD URL (recommended 20k–35k tris, 2K–4K KTX2/PNG textures, Draco/Meshopt) */
  desktopGlbUrl: string;
  /** Mobile LOD URL (recommended 10k–16k tris, 1K KTX2 textures, Draco/Meshopt) */
  mobileGlbUrl: string;
  /** Set to true once the corresponding `.glb` files are placed in `public/models/` */
  enabled: boolean;
  /** Optional native underwear preference when outfitId === 'signature' */
  preferNativeSignatureGarment?: boolean;
}

export const DIGITAL_HUMAN_MANIFEST: Record<GarmentStyleId, PersonaAssetEntry> = {
  sculpt: {
    styleId: 'sculpt',
    personaName: 'Maya',
    desktopGlbUrl: '/models/maya-high.glb',
    mobileGlbUrl: '/models/maya-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
  satin: {
    styleId: 'satin',
    personaName: 'Zara',
    desktopGlbUrl: '/models/zara-high.glb',
    mobileGlbUrl: '/models/zara-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
  seamless: {
    styleId: 'seamless',
    personaName: 'Chloe',
    desktopGlbUrl: '/models/chloe-high.glb',
    mobileGlbUrl: '/models/chloe-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
  sport: {
    styleId: 'sport',
    personaName: 'Amara',
    desktopGlbUrl: '/models/amara-high.glb',
    mobileGlbUrl: '/models/amara-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
  bikini_beach: {
    styleId: 'bikini_beach',
    personaName: 'Sienna',
    desktopGlbUrl: '/models/sienna-high.glb',
    mobileGlbUrl: '/models/sienna-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
  onepiece_beach: {
    styleId: 'onepiece_beach',
    personaName: 'Nadia',
    desktopGlbUrl: '/models/nadia-high.glb',
    mobileGlbUrl: '/models/nadia-mobile.glb',
    enabled: false,
    preferNativeSignatureGarment: true,
  },
};

export interface ResolvedPersonaAsset {
  url: string;
  lodTier: DigitalHumanLodTier;
  entry: PersonaAssetEntry;
}

/**
 * Pure LOD URL selector for a given persona and device performance tier.
 * Returns null if the persona does not yet have an enabled studio GLB asset in the manifest.
 */
export function resolvePersonaGlbUrl(
  styleId: GarmentStyleId,
  isMobileTier: boolean,
  manifestOverride?: Partial<Record<GarmentStyleId, PersonaAssetEntry>>,
): ResolvedPersonaAsset | null {
  const entry = manifestOverride?.[styleId] ?? DIGITAL_HUMAN_MANIFEST[styleId];
  if (!entry || !entry.enabled) {
    return null;
  }
  const lodTier: DigitalHumanLodTier = isMobileTier ? 'mobile' : 'desktop';
  const url = isMobileTier ? entry.mobileGlbUrl || entry.desktopGlbUrl : entry.desktopGlbUrl;
  if (!url) return null;
  return { url, lodTier, entry };
}
