import type { AnatomicalAnchors, ViewSide } from '../data/catalog';

export type HotspotZoneId =
  | 'left-bust'
  | 'right-bust'
  | 'waist-hip'
  | 'left-glute'
  | 'right-glute'
  | 'back-band';

export interface StageHotspotSpec {
  id: HotspotZoneId;
  viewSide: ViewSide;
  label: string;
  physicsCue: string;
  side: 'left' | 'right' | 'both';
  /** Suggested impulse direction on click [vx, vy] */
  tapImpulse: [number, number];
}

export interface HotspotScreenPosition {
  id: HotspotZoneId;
  x: number;
  y: number;
  visible: boolean;
}

export const STAGE_HOTSPOTS: StageHotspotSpec[] = [
  {
    id: 'left-bust',
    viewSide: 'front',
    label: 'Left Bust',
    physicsCue: 'Soft-tissue weight & recoil',
    side: 'left',
    tapImpulse: [-0.11, -0.25],
  },
  {
    id: 'right-bust',
    viewSide: 'front',
    label: 'Right Bust',
    physicsCue: 'Natural inertia & settle',
    side: 'right',
    tapImpulse: [0.11, -0.25],
  },
  {
    id: 'waist-hip',
    viewSide: 'front',
    label: 'Hip & Brief',
    physicsCue: 'Fabric tension & contour',
    side: 'both',
    tapImpulse: [0.06, -0.16],
  },
  {
    id: 'left-glute',
    viewSide: 'back',
    label: 'Left Buttock',
    physicsCue: 'Compression & follow-through',
    side: 'left',
    tapImpulse: [-0.12, -0.24],
  },
  {
    id: 'right-glute',
    viewSide: 'back',
    label: 'Right Buttock',
    physicsCue: 'Soft recoil & damping',
    side: 'right',
    tapImpulse: [0.12, -0.24],
  },
  {
    id: 'back-band',
    viewSide: 'back',
    label: 'Back Clasp',
    physicsCue: 'Band tension & support',
    side: 'both',
    tapImpulse: [0.05, -0.15],
  },
];

export function getHotspotsForView(viewSide: ViewSide): StageHotspotSpec[] {
  return STAGE_HOTSPOTS.filter((h) => h.viewSide === viewSide);
}

/**
 * Pure anatomical UV anchor lookup for each interactive touch hotspot.
 * Guaranteed to stay cleanly below headLockV and centered on the actual soft-tissue reaction area.
 */
export function computeHotspotUv(
  id: HotspotZoneId,
  anchors: AnatomicalAnchors,
): { u: number; v: number } {
  switch (id) {
    case 'left-bust':
    case 'left-glute':
      return {
        u: anchors.leftZone[0],
        v: Math.min(anchors.headLockV - 0.03, anchors.leftZone[1]),
      };
    case 'right-bust':
    case 'right-glute':
      return {
        u: anchors.rightZone[0],
        v: Math.min(anchors.headLockV - 0.03, anchors.rightZone[1]),
      };
    case 'waist-hip':
      return {
        u: anchors.hipCenter[0],
        v: Math.max(0.14, Math.min(anchors.waistband.vCenter - 0.025, anchors.hipCenter[1] + 0.045)),
      };
    case 'back-band':
      return {
        u: (anchors.underband.uMin + anchors.underband.uMax) * 0.5,
        v: Math.min(anchors.headLockV - 0.04, anchors.underband.vCenter),
      };
  }
}
