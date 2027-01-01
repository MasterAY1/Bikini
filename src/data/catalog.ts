export type GarmentCategory = 'intimates' | 'beachwear';
export type GarmentStyleId =
  | 'sculpt'
  | 'sport'
  | 'satin'
  | 'seamless'
  | 'bikini_beach'
  | 'onepiece_beach';
export type OutfitId =
  | 'signature'
  | 'plunge-lace'
  | 'balconette-high'
  | 'bralette-bikini'
  | 'tshirt-brief'
  | 'sport-boyshort'
  | 'bandeau-hipster'
  | 'halter-bikini'
  | 'scoop-onepiece';
export type ViewSide = 'front' | 'back';
export type BodySizeId = 'S' | 'M' | 'L' | 'XL' | '2XL';
export type FabricMaterialId = 'cotton' | 'satin' | 'silk' | 'lace';
export type FabricColorId =
  | 'original'
  | 'obsidian'
  | 'espresso'
  | 'champagne'
  | 'blush'
  | 'crimson'
  | 'emerald'
  | 'cobalt'
  | 'ivory';
export type UnderwearCutId =
  | 'high-waist'
  | 'boyshort'
  | 'cheeky'
  | 'hipster'
  | 'bikini'
  | 'full-brief'
  | 'string-bikini'
  | 'sculpt-onepiece';
export type BrandBandStyleId = 'jacquard' | 'centered' | 'bold';
export type StudioLookId = 'noir' | 'velvet' | 'golden' | 'runway';
export type MotionModeId = 'still' | 'walk' | 'stride';
export type CameraAngleId = 'front' | 'upper' | 'curves' | 'portrait';

/** Garment segmentation strategy in the WebGL fabric/color shader */
export type GarmentMaskMode = 0 | 1 | 2 | 3 | 4 | 5;

export interface BandOverlaySpec {
  uMin: number;
  uMax: number;
  vCenter: number;
  vHalfH: number;
  /** Subtle upward/downward quadratic arch across the body in UV space */
  curveDip: number;
}

export interface AnatomicalAnchors {
  /** Primary left soft-body center (left bust on front view; left glute on back view) */
  leftZone: [number, number];
  /** Primary right soft-body center (right bust on front view; right glute on back view) */
  rightZone: [number, number];
  /** Gaussian falloff radius [rx, ry] for primary left/right zones */
  zoneRadius: [number, number];
  /** Waist sculpt center in UV space */
  waistCenter: [number, number];
  /** Hip & thigh curve center in UV space */
  hipCenter: [number, number];
  /** Hip Gaussian falloff radius [rx, ry] */
  hipRadius: [number, number];
  /** Normalized v above which head/face is locked completely undistorted */
  headLockV: number;
  /** Curved elastic underband strip for live woven brand typography */
  underband: BandOverlaySpec;
  /** Curved elastic waistband strip for live woven brand typography */
  waistband: BandOverlaySpec;
  /** UV bounding box [uMin, uMax, vMin, vMax] covering the upper garment */
  topBox: [number, number, number, number];
  /** UV bounding box [uMin, uMax, vMin, vMax] covering the lower garment */
  bottomBox: [number, number, number, number];
  /** Optional aspect-preserving UV crop [uMin, uMax, vMin, vMax] to align full-body shots to head-to-mid-thigh framing */
  uvCrop?: [number, number, number, number];
}

export interface GarmentStyle {
  id: GarmentStyleId;
  category: GarmentCategory;
  name: string;
  shortLabel: string;
  braType: string;
  defaultCut: UnderwearCutId;
  defaultFabric: FabricMaterialId;
  defaultOutfitId: OutfitId;
  price: number;
  materialNote: string;
  modelName: string;
  modelFirstName: string;
  skinToneHex: string;
  baseSize: BodySizeId;
  /** Model's natural photographed build along the 0 (S Slim) .. 4 (2XL Plus) continuum for per-model size calibration */
  naturalSizeIndex: number;
  frontImageUrl: string;
  backImageUrl: string;
  /** Contrast ink color used when weaving brand lettering onto this garment's elastic bands */
  bandInkHex: string;
  /** Shader garment isolation preset tailored to this garment's native color vs skin */
  maskMode: GarmentMaskMode;
  /** Subtle background exposure adjustment for back view lighting consistency */
  backExposureBias: number;
  supportLevel: 'Light Lounge' | 'Medium Sculpt' | 'High Support' | 'Structured' | 'Swim Sculpt';
  supportScore: number;
  stiffness: number;
  damping: number;
  maxDisplacement: number;
  frontAnchors: AnatomicalAnchors;
  backAnchors: AnatomicalAnchors;
}

export interface UnderwearOutfitSpec {
  id: OutfitId;
  category: GarmentCategory;
  name: string;
  shortLabel: string;
  braType: string;
  pantyType: string;
  cutId: UnderwearCutId;
  defaultFabric: FabricMaterialId;
  defaultColorHex: string;
  bandInkHex: string;
  price: number;
  coverage: string;
  rise: string;
  supportScore: number;
  stiffnessMult: number;
  dampingMult: number;
  description: string;
}

export interface FabricMaterialSpec {
  id: FabricMaterialId;
  label: string;
  subtitle: string;
  shaderId: number;
  stiffnessMult: number;
  dampingMult: number;
}

export interface FabricColorSpec {
  id: FabricColorId;
  label: string;
  hex: string;
  /** Ink hex for woven band lettering when this swatch is applied */
  bandInkHex: string;
}

export interface UnderwearCutSpec {
  id: UnderwearCutId;
  category: GarmentCategory;
  name: string;
  coverage: string;
  rise: string;
  description: string;
  recommendedStyleId: GarmentStyleId;
  outfitId: OutfitId;
  stiffnessMult: number;
  dampingMult: number;
}

export interface BodySizeSpec {
  id: BodySizeId;
  sizeIndex: number;
  label: string;
  usRange: string;
  subtitle: string;
  bustInches: number;
  waistInches: number;
  hipInches: number;
  /** Full-range target silhouette coordinates */
  bustBoost: number;
  hipBoost: number;
  torsoWidth: number;
  waistShift: number;
  thighBoost: number;
  /** Soft-tissue mass/inertia multiplier */
  massScale: number;
  motionScale: number;
  measurements: string;
}

export interface InteractiveFitResult {
  nearestSize: BodySizeSpec;
  sizeValue: number;
  bustInches: number;
  waistInches: number;
  hipInches: number;
  measurementsLabel: string;
  morph: {
    bustBoost: number;
    hipBoost: number;
    torsoWidth: number;
    waistShift: number;
    thighBoost: number;
  };
  massScale: number;
  motionScale: number;
}

export interface StudioLook {
  id: StudioLookId;
  name: string;
  bgHex: string;
  isLightUi: boolean;
  exposure: number;
  contrast: number;
  saturation: number;
  tintHex: string;
  tintStrength: number;
  vignetteStrength: number;
}

export interface CameraPreset {
  id: CameraAngleId;
  label: string;
  zoom: number;
  panY: number;
}

export interface CampaignConfig {
  brandName: string;
  collectionTagline: string;
  priceOverride: string;
  showWaistbandLogo: boolean;
  bandStyle: BrandBandStyleId;
}

export const FABRIC_MATERIALS: FabricMaterialSpec[] = [
  {
    id: 'cotton',
    label: 'Cotton',
    subtitle: 'Matte Ribbed Knit',
    shaderId: 0,
    stiffnessMult: 1.08,
    dampingMult: 1.05,
  },
  {
    id: 'satin',
    label: 'Satin',
    subtitle: 'Liquid Gloss Weave',
    shaderId: 1,
    stiffnessMult: 0.94,
    dampingMult: 0.92,
  },
  {
    id: 'silk',
    label: 'Silk',
    subtitle: 'Mulberry Shimmer',
    shaderId: 2,
    stiffnessMult: 0.87,
    dampingMult: 0.86,
  },
  {
    id: 'lace',
    label: 'Lace',
    subtitle: 'Chantilly Filigree',
    shaderId: 3,
    stiffnessMult: 0.91,
    dampingMult: 0.9,
  },
];

export const FABRIC_COLORS: FabricColorSpec[] = [
  { id: 'original', label: 'Original', hex: '#A49B94', bandInkHex: '#F3ECE4' },
  { id: 'obsidian', label: 'Obsidian', hex: '#1E2025', bandInkHex: '#F3F2F0' },
  { id: 'espresso', label: 'Espresso', hex: '#4B2B22', bandInkHex: '#F1E5D8' },
  { id: 'crimson', label: 'Ruby Red', hex: '#9A1F30', bandInkHex: '#FFF1EE' },
  { id: 'blush', label: 'Blush Rose', hex: '#C67B83', bandInkHex: '#FFF3F0' },
  { id: 'emerald', label: 'Emerald', hex: '#1B6150', bandInkHex: '#ECF9F5' },
  { id: 'cobalt', label: 'Ocean Teal', hex: '#1B5578', bandInkHex: '#EDF7FC' },
  { id: 'champagne', label: 'Champagne', hex: '#D8BE9F', bandInkHex: '#35271E' },
  { id: 'ivory', label: 'Pearl Ivory', hex: '#EFE7DC', bandInkHex: '#3E332B' },
];

/**
 * Universal realistic bra, panty, and beachwear wardrobe that fits EVERY studio model on Front & Back.
 */
export const UNDERWEAR_OUTFITS: UnderwearOutfitSpec[] = [
  {
    id: 'signature',
    category: 'intimates',
    name: 'Model Signature Set',
    shortLabel: 'Signature',
    braType: 'Studio Signature Bra',
    pantyType: 'Signature Panty',
    cutId: 'cheeky',
    defaultFabric: 'lace',
    defaultColorHex: '#382B28',
    bandInkHex: '#F3ECE4',
    price: 88,
    coverage: 'Studio Tailored',
    rise: 'Signature Fit',
    supportScore: 86,
    stiffnessMult: 1.0,
    dampingMult: 1.0,
    description: 'Each model’s photographed signature lingerie or swimwear set with live fabric & color styling.',
  },
  {
    id: 'plunge-lace',
    category: 'intimates',
    name: 'Plunge Lace Underwire & Cheeky Panty',
    shortLabel: 'Plunge Lace',
    braType: 'Plunge Lace Underwire',
    pantyType: 'Scalloped Cheeky',
    cutId: 'cheeky',
    defaultFabric: 'lace',
    defaultColorHex: '#231F22',
    bandInkHex: '#F4EDE6',
    price: 96,
    coverage: 'Sheer Scalloped Cheeky',
    rise: 'Mid-Low Rise',
    supportScore: 84,
    stiffnessMult: 0.94,
    dampingMult: 0.94,
    description: 'Deep-V plunge underwire cups with sheer Chantilly floral lace, center charm, and scalloped cheeky brief.',
  },
  {
    id: 'balconette-high',
    category: 'intimates',
    name: 'Balconette Satin Bra & High-Waist Brief',
    shortLabel: 'Balconette',
    braType: 'Balconette Underwire',
    pantyType: 'High-Waist Sculpt',
    cutId: 'high-waist',
    defaultFabric: 'satin',
    defaultColorHex: '#D8C3A8',
    bandInkHex: '#3A2B20',
    price: 104,
    coverage: 'Full Sculpted Support',
    rise: 'High Rise',
    supportScore: 90,
    stiffnessMult: 1.08,
    dampingMult: 1.04,
    description: 'Structured demi-cup balconette with princess cup seams, wide straps, and tummy-smoothing high-waist brief.',
  },
  {
    id: 'bralette-bikini',
    category: 'intimates',
    name: 'Triangle Bralette & Classic Bikini Panty',
    shortLabel: 'Bralette',
    braType: 'Triangle Lace Bralette',
    pantyType: 'Classic Bikini',
    cutId: 'bikini',
    defaultFabric: 'cotton',
    defaultColorHex: '#9A7876',
    bandInkHex: '#FFF3EE',
    price: 72,
    coverage: 'Moderate Natural',
    rise: 'Low-Mid Rise',
    supportScore: 78,
    stiffnessMult: 0.88,
    dampingMult: 0.9,
    description: 'Wireless darted triangle cups with soft elastic underband and contoured low-rise bikini panty.',
  },
  {
    id: 'tshirt-brief',
    category: 'intimates',
    name: 'Molded T-Shirt Bra & Classic Full Brief',
    shortLabel: 'T-Shirt Bra',
    braType: 'Molded T-Shirt Bra',
    pantyType: 'Classic Full Brief',
    cutId: 'full-brief',
    defaultFabric: 'silk',
    defaultColorHex: '#E9DFD4',
    bandInkHex: '#473A32',
    price: 82,
    coverage: 'Maximum Smooth Coverage',
    rise: 'Natural Waist',
    supportScore: 89,
    stiffnessMult: 1.1,
    dampingMult: 1.05,
    description: 'Smooth spacer-foam contoured full cups with sleek underwire support and full-coverage everyday brief.',
  },
  {
    id: 'sport-boyshort',
    category: 'intimates',
    name: 'Racerback Sport Bra & Athletic Boyshort',
    shortLabel: 'Sport',
    braType: 'Racerback Sport Bra',
    pantyType: 'Athletic Boyshort',
    cutId: 'boyshort',
    defaultFabric: 'cotton',
    defaultColorHex: '#23262C',
    bandInkHex: '#F2F2F2',
    price: 78,
    coverage: 'Full Compression Fit',
    rise: 'Mid-High Rise',
    supportScore: 95,
    stiffnessMult: 1.24,
    dampingMult: 1.14,
    description: 'High-support scoop compression bra with Y-racerback yoke and straight-leg no-line athletic boyshort.',
  },
  {
    id: 'bandeau-hipster',
    category: 'intimates',
    name: 'Strapless Bandeau & Seamless Hipster',
    shortLabel: 'Bandeau',
    braType: 'Strapless Contour Bandeau',
    pantyType: 'Seamless Hipster',
    cutId: 'hipster',
    defaultFabric: 'silk',
    defaultColorHex: '#C6848A',
    bandInkHex: '#FFF3F1',
    price: 68,
    coverage: 'Smooth Moderate-Full',
    rise: 'Low-Mid Rise',
    supportScore: 76,
    stiffnessMult: 0.9,
    dampingMult: 0.91,
    description: 'Clean strapless sweetheart bandeau with silicone stay-put trim and laser-cut seamless hipster panty.',
  },
  {
    id: 'halter-bikini',
    category: 'beachwear',
    name: 'Coastal Halter Bikini & High-Leg Swim',
    shortLabel: 'Beach Bikini',
    braType: 'Coastal Halter Bikini',
    pantyType: 'High-Leg Swim Bottom',
    cutId: 'string-bikini',
    defaultFabric: 'satin',
    defaultColorHex: '#B64C3A',
    bandInkHex: '#FFF3EA',
    price: 88,
    coverage: 'Resort Cheeky',
    rise: 'High-Leg Mid Rise',
    supportScore: 81,
    stiffnessMult: 0.86,
    dampingMult: 0.88,
    description: 'Sun-ready triangle halter swim top with neck-tie straps and sculpted high-leg resort bikini bottom.',
  },
  {
    id: 'scoop-onepiece',
    category: 'beachwear',
    name: 'Riviera Scoop-Back One-Piece Swimsuit',
    shortLabel: 'One-Piece',
    braType: 'Scoop-Back One-Piece',
    pantyType: 'High-Leg Swim Cut',
    cutId: 'sculpt-onepiece',
    defaultFabric: 'silk',
    defaultColorHex: '#18596B',
    bandInkHex: '#EBF7FB',
    price: 118,
    coverage: 'Contoured Full Torso',
    rise: 'Deep Scoop Back',
    supportScore: 88,
    stiffnessMult: 1.04,
    dampingMult: 1.0,
    description: 'Sculpted luxury resort one-piece swimsuit with contoured torso panels and open scoop back.',
  },
];

/**
 * Industry-authentic women's underwear & beachwear styles/cuts.
 */
export const UNDERWEAR_CUTS: UnderwearCutSpec[] = [
  {
    id: 'high-waist',
    category: 'intimates',
    name: 'High-Waist',
    coverage: 'Full Coverage',
    rise: 'High Rise',
    description: 'Extended rise above the waist for sculpted tummy smoothing and full back support.',
    recommendedStyleId: 'sculpt',
    outfitId: 'balconette-high',
    stiffnessMult: 1.06,
    dampingMult: 1.03,
  },
  {
    id: 'boyshort',
    category: 'intimates',
    name: 'Boyshort',
    coverage: 'Full Coverage',
    rise: 'Mid-High Rise',
    description: 'Straight-cut athletic legs extending over the upper thigh for zero panty lines.',
    recommendedStyleId: 'sport',
    outfitId: 'sport-boyshort',
    stiffnessMult: 1.2,
    dampingMult: 1.12,
  },
  {
    id: 'cheeky',
    category: 'intimates',
    name: 'Cheeky',
    coverage: 'Moderate-Low Back',
    rise: 'Mid-High Rise',
    description: 'Sculpted rear contour highlighting the lower curve with soft elastic flexibility.',
    recommendedStyleId: 'sculpt',
    outfitId: 'plunge-lace',
    stiffnessMult: 0.9,
    dampingMult: 0.92,
  },
  {
    id: 'hipster',
    category: 'intimates',
    name: 'Hipster',
    coverage: 'Moderate-Full',
    rise: 'Low-Mid Rise',
    description: 'Wider side panels sitting smoothly across the hip bone for everyday movement.',
    recommendedStyleId: 'seamless',
    outfitId: 'bandeau-hipster',
    stiffnessMult: 0.88,
    dampingMult: 0.9,
  },
  {
    id: 'bikini',
    category: 'intimates',
    name: 'Bikini',
    coverage: 'Moderate',
    rise: 'Low Rise',
    description: 'Classic everyday silhouette with sleek side straps and balanced rear coverage.',
    recommendedStyleId: 'satin',
    outfitId: 'bralette-bikini',
    stiffnessMult: 0.86,
    dampingMult: 0.88,
  },
  {
    id: 'full-brief',
    category: 'intimates',
    name: 'Classic Brief',
    coverage: 'Maximum Coverage',
    rise: 'Natural Waist',
    description: 'Wide supportive side panels and full rear wrap built for all-day comfort.',
    recommendedStyleId: 'satin',
    outfitId: 'tshirt-brief',
    stiffnessMult: 1.12,
    dampingMult: 1.06,
  },
  {
    id: 'string-bikini',
    category: 'beachwear',
    name: 'Beach Bikini',
    coverage: 'Resort Cheeky',
    rise: 'High-Leg Mid Rise',
    description: 'Sculpted coastal halter triangle bikini with high-leg sun-ready silhouette.',
    recommendedStyleId: 'bikini_beach',
    outfitId: 'halter-bikini',
    stiffnessMult: 0.84,
    dampingMult: 0.86,
  },
  {
    id: 'sculpt-onepiece',
    category: 'beachwear',
    name: 'One-Piece',
    coverage: 'Scoop-Back Swim',
    rise: 'Contoured Full Torso',
    description: 'Luxury contoured scoop-back one-piece beach swimsuit with sculpted hip line.',
    recommendedStyleId: 'onepiece_beach',
    outfitId: 'scoop-onepiece',
    stiffnessMult: 1.02,
    dampingMult: 0.98,
  },
];

export const GARMENT_STYLES: GarmentStyle[] = [
  {
    id: 'sculpt',
    category: 'intimates',
    name: 'Plunge Lace Underwire Bra & Scalloped Cheeky Panty',
    shortLabel: 'Maya',
    braType: 'Plunge Lace Underwire',
    defaultCut: 'cheeky',
    defaultFabric: 'lace',
    defaultOutfitId: 'signature',
    price: 96,
    materialNote: 'Espresso Noir · Chantilly Lace',
    modelName: 'Maya · Plunge Lace',
    modelFirstName: 'Maya',
    skinToneHex: '#B6825E',
    baseSize: 'L',
    naturalSizeIndex: 2.0,
    frontImageUrl: '/src/assets/images/model_rebuilt_maya_front_1798803170352.jpg',
    backImageUrl: '/src/assets/images/model_rebuilt_maya_back_1798803171921.jpg',
    bandInkHex: '#EFE5DA',
    maskMode: 0,
    backExposureBias: 1.0,
    supportLevel: 'Medium Sculpt',
    supportScore: 84,
    stiffness: 150,
    damping: 11.8,
    maxDisplacement: 0.026,
    frontAnchors: {
      leftZone: [0.418, 0.552],
      rightZone: [0.608, 0.552],
      zoneRadius: [0.124, 0.104],
      waistCenter: [0.51, 0.398],
      hipCenter: [0.506, 0.242],
      hipRadius: [0.242, 0.155],
      headLockV: 0.725,
      underband: { uMin: 0.355, uMax: 0.672, vCenter: 0.482, vHalfH: 0.015, curveDip: 0.008 },
      waistband: { uMin: 0.312, uMax: 0.692, vCenter: 0.348, vHalfH: 0.015, curveDip: -0.024 },
      topBox: [0.355, 0.674, 0.455, 0.708],
      bottomBox: [0.308, 0.694, 0.17, 0.362],
      uvCrop: [0.16, 0.84, 0.32, 1.0],
    },
    backAnchors: {
      leftZone: [0.378, 0.238],
      rightZone: [0.578, 0.238],
      zoneRadius: [0.136, 0.126],
      waistCenter: [0.476, 0.432],
      hipCenter: [0.478, 0.258],
      hipRadius: [0.236, 0.155],
      headLockV: 0.73,
      underband: { uMin: 0.31, uMax: 0.632, vCenter: 0.502, vHalfH: 0.015, curveDip: -0.004 },
      waistband: { uMin: 0.285, uMax: 0.67, vCenter: 0.366, vHalfH: 0.015, curveDip: -0.008 },
      topBox: [0.28, 0.655, 0.46, 0.725],
      bottomBox: [0.25, 0.70, 0.13, 0.395],
    },
  },
  {
    id: 'satin',
    category: 'intimates',
    name: 'Champagne Satin Balconette Bra & Bikini Brief',
    shortLabel: 'Zara',
    braType: 'Balconette Underwire',
    defaultCut: 'bikini',
    defaultFabric: 'satin',
    defaultOutfitId: 'signature',
    price: 104,
    materialNote: 'Champagne Ivory · Liquid Satin',
    modelName: 'Zara · Satin Balconette',
    modelFirstName: 'Zara',
    skinToneHex: '#7D482D',
    baseSize: 'XL',
    naturalSizeIndex: 2.4,
    frontImageUrl: '/src/assets/images/model_rebuilt_zara_front_1798803172824.jpg',
    backImageUrl: '/src/assets/images/model_rebuilt_zara_back_1798803173863.jpg',
    bandInkHex: '#3A2B20',
    maskMode: 3,
    backExposureBias: 1.0,
    supportLevel: 'Structured',
    supportScore: 88,
    stiffness: 162,
    damping: 12.2,
    maxDisplacement: 0.024,
    frontAnchors: {
      leftZone: [0.408, 0.556],
      rightZone: [0.602, 0.556],
      zoneRadius: [0.126, 0.105],
      waistCenter: [0.504, 0.412],
      hipCenter: [0.502, 0.258],
      hipRadius: [0.244, 0.158],
      headLockV: 0.725,
      underband: { uMin: 0.326, uMax: 0.684, vCenter: 0.488, vHalfH: 0.015, curveDip: 0.012 },
      waistband: { uMin: 0.296, uMax: 0.708, vCenter: 0.344, vHalfH: 0.015, curveDip: -0.026 },
      topBox: [0.295, 0.71, 0.46, 0.715],
      bottomBox: [0.265, 0.735, 0.175, 0.395],
    },
    backAnchors: {
      leftZone: [0.382, 0.244],
      rightZone: [0.576, 0.244],
      zoneRadius: [0.134, 0.126],
      waistCenter: [0.478, 0.434],
      hipCenter: [0.48, 0.268],
      hipRadius: [0.232, 0.156],
      headLockV: 0.765,
      underband: { uMin: 0.318, uMax: 0.625, vCenter: 0.526, vHalfH: 0.015, curveDip: -0.004 },
      waistband: { uMin: 0.296, uMax: 0.664, vCenter: 0.376, vHalfH: 0.015, curveDip: -0.006 },
      topBox: [0.26, 0.655, 0.48, 0.772],
      bottomBox: [0.265, 0.69, 0.145, 0.405],
    },
  },
  {
    id: 'seamless',
    category: 'intimates',
    name: 'Ribbed Modal Triangle Bralette & Contoured Hipster',
    shortLabel: 'Chloe',
    braType: 'Ribbed Triangle Bralette',
    defaultCut: 'hipster',
    defaultFabric: 'cotton',
    defaultOutfitId: 'signature',
    price: 72,
    materialNote: 'Rose Taupe · Soft Ribbed Modal',
    modelName: 'Chloe · Ribbed Bralette',
    modelFirstName: 'Chloe',
    skinToneHex: '#DFB69E',
    baseSize: 'M',
    naturalSizeIndex: 1.2,
    frontImageUrl: '/src/assets/images/model_rebuilt_chloe_front_1798803174746.jpg',
    backImageUrl: '/src/assets/images/model_rebuilt_chloe_back_1798803175437.jpg',
    bandInkHex: '#FAF3EE',
    maskMode: 2,
    backExposureBias: 1.0,
    supportLevel: 'Light Lounge',
    supportScore: 78,
    stiffness: 136,
    damping: 10.6,
    maxDisplacement: 0.028,
    frontAnchors: {
      leftZone: [0.42, 0.545],
      rightZone: [0.59, 0.545],
      zoneRadius: [0.118, 0.098],
      waistCenter: [0.504, 0.392],
      hipCenter: [0.504, 0.244],
      hipRadius: [0.236, 0.154],
      headLockV: 0.71,
      underband: { uMin: 0.36, uMax: 0.654, vCenter: 0.472, vHalfH: 0.015, curveDip: 0.008 },
      waistband: { uMin: 0.318, uMax: 0.688, vCenter: 0.336, vHalfH: 0.015, curveDip: -0.018 },
      topBox: [0.33, 0.68, 0.445, 0.658],
      bottomBox: [0.285, 0.715, 0.165, 0.37],
      uvCrop: [0.155, 0.845, 0.31, 1.0],
    },
    backAnchors: {
      leftZone: [0.4, 0.218],
      rightZone: [0.6, 0.218],
      zoneRadius: [0.138, 0.128],
      waistCenter: [0.5, 0.408],
      hipCenter: [0.5, 0.248],
      hipRadius: [0.245, 0.16],
      headLockV: 0.73,
      underband: { uMin: 0.324, uMax: 0.676, vCenter: 0.488, vHalfH: 0.016, curveDip: -0.004 },
      waistband: { uMin: 0.284, uMax: 0.716, vCenter: 0.358, vHalfH: 0.015, curveDip: -0.005 },
      topBox: [0.295, 0.705, 0.45, 0.725],
      bottomBox: [0.255, 0.745, 0.12, 0.385],
    },
  },
  {
    id: 'sport',
    category: 'intimates',
    name: 'Active Support Bra & High-Waist Boyshort',
    shortLabel: 'Amara',
    braType: 'High-Support Racerback',
    defaultCut: 'boyshort',
    defaultFabric: 'cotton',
    defaultOutfitId: 'signature',
    price: 78,
    materialNote: 'Onyx Black · Performance Knit',
    modelName: 'Amara · Active Sport',
    modelFirstName: 'Amara',
    skinToneHex: '#5B3423',
    baseSize: 'XL',
    naturalSizeIndex: 2.75,
    frontImageUrl: '/src/assets/images/model_plus_sport_2xl_1798741426507.jpg',
    backImageUrl: '/src/assets/images/model_back_sport_dark_1798743955136.jpg',
    bandInkHex: '#F2F2F2',
    maskMode: 1,
    backExposureBias: 1.0,
    supportLevel: 'High Support',
    supportScore: 95,
    stiffness: 235,
    damping: 16.5,
    maxDisplacement: 0.017,
    frontAnchors: {
      leftZone: [0.435, 0.6],
      rightZone: [0.585, 0.6],
      zoneRadius: [0.115, 0.095],
      waistCenter: [0.505, 0.495],
      hipCenter: [0.505, 0.375],
      hipRadius: [0.23, 0.15],
      headLockV: 0.74,
      underband: { uMin: 0.372, uMax: 0.648, vCenter: 0.542, vHalfH: 0.014, curveDip: 0.004 },
      waistband: { uMin: 0.348, uMax: 0.652, vCenter: 0.464, vHalfH: 0.014, curveDip: -0.012 },
      topBox: [0.34, 0.68, 0.52, 0.74],
      bottomBox: [0.31, 0.7, 0.3, 0.49],
    },
    backAnchors: {
      leftZone: [0.425, 0.365],
      rightZone: [0.595, 0.365],
      zoneRadius: [0.132, 0.125],
      waistCenter: [0.51, 0.5],
      hipCenter: [0.51, 0.385],
      hipRadius: [0.225, 0.165],
      headLockV: 0.755,
      underband: { uMin: 0.376, uMax: 0.644, vCenter: 0.54, vHalfH: 0.013, curveDip: -0.002 },
      waistband: { uMin: 0.365, uMax: 0.656, vCenter: 0.484, vHalfH: 0.013, curveDip: -0.006 },
      topBox: [0.34, 0.68, 0.51, 0.76],
      bottomBox: [0.31, 0.71, 0.28, 0.505],
    },
  },
  {
    id: 'bikini_beach',
    category: 'beachwear',
    name: 'Coastal Halter Bikini & High-Leg Swim Bottom',
    shortLabel: 'Sienna',
    braType: 'Sculpted Halter Bikini',
    defaultCut: 'string-bikini',
    defaultFabric: 'satin',
    defaultOutfitId: 'signature',
    price: 88,
    materialNote: 'Terracotta · Resort Swim Jersey',
    modelName: 'Sienna · Beach Bikini',
    modelFirstName: 'Sienna',
    skinToneHex: '#A47250',
    baseSize: 'L',
    naturalSizeIndex: 1.75,
    frontImageUrl: '/src/assets/images/beach_bikini_front_1798765067822.jpg',
    backImageUrl: '/src/assets/images/beach_bikini_back_1798765084152.jpg',
    bandInkHex: '#FFF3EA',
    maskMode: 4,
    backExposureBias: 1.0,
    supportLevel: 'Swim Sculpt',
    supportScore: 81,
    stiffness: 136,
    damping: 10.4,
    maxDisplacement: 0.028,
    frontAnchors: {
      leftZone: [0.43, 0.655],
      rightZone: [0.585, 0.655],
      zoneRadius: [0.115, 0.098],
      waistCenter: [0.505, 0.535],
      hipCenter: [0.505, 0.385],
      hipRadius: [0.22, 0.16],
      headLockV: 0.775,
      underband: { uMin: 0.378, uMax: 0.635, vCenter: 0.602, vHalfH: 0.011, curveDip: 0.01 },
      waistband: { uMin: 0.362, uMax: 0.646, vCenter: 0.468, vHalfH: 0.013, curveDip: -0.022 },
      topBox: [0.34, 0.67, 0.565, 0.785],
      bottomBox: [0.32, 0.68, 0.31, 0.52],
    },
    backAnchors: {
      leftZone: [0.425, 0.365],
      rightZone: [0.59, 0.365],
      zoneRadius: [0.125, 0.12],
      waistCenter: [0.505, 0.51],
      hipCenter: [0.505, 0.375],
      hipRadius: [0.22, 0.165],
      headLockV: 0.77,
      underband: { uMin: 0.375, uMax: 0.638, vCenter: 0.568, vHalfH: 0.01, curveDip: -0.002 },
      waistband: { uMin: 0.366, uMax: 0.654, vCenter: 0.474, vHalfH: 0.012, curveDip: -0.005 },
      topBox: [0.35, 0.66, 0.46, 0.79],
      bottomBox: [0.33, 0.68, 0.27, 0.505],
    },
  },
  {
    id: 'onepiece_beach',
    category: 'beachwear',
    name: 'Riviera Scoop-Back Sculpted One-Piece Swimsuit',
    shortLabel: 'Nadia',
    braType: 'Scoop-Back One-Piece',
    defaultCut: 'sculpt-onepiece',
    defaultFabric: 'silk',
    defaultOutfitId: 'signature',
    price: 118,
    materialNote: 'Ocean Teal · Matte Swim Sculpt',
    modelName: 'Nadia · Resort Swim',
    modelFirstName: 'Nadia',
    skinToneHex: '#B2825E',
    baseSize: 'M',
    naturalSizeIndex: 1.4,
    frontImageUrl: '/src/assets/images/beach_onepiece_front_1798765068691.jpg',
    backImageUrl: '/src/assets/images/beach_onepiece_back_1798765084363.jpg',
    bandInkHex: '#EBF7FB',
    maskMode: 5,
    backExposureBias: 1.0,
    supportLevel: 'Swim Sculpt',
    supportScore: 88,
    stiffness: 170,
    damping: 12.8,
    maxDisplacement: 0.023,
    frontAnchors: {
      leftZone: [0.445, 0.69],
      rightZone: [0.56, 0.69],
      zoneRadius: [0.095, 0.085],
      waistCenter: [0.502, 0.605],
      hipCenter: [0.502, 0.51],
      hipRadius: [0.19, 0.135],
      headLockV: 0.805,
      underband: { uMin: 0.4, uMax: 0.605, vCenter: 0.642, vHalfH: 0.011, curveDip: 0.003 },
      waistband: { uMin: 0.388, uMax: 0.618, vCenter: 0.578, vHalfH: 0.011, curveDip: -0.006 },
      topBox: [0.36, 0.65, 0.455, 0.805],
      bottomBox: [0.36, 0.65, 0.455, 0.64],
    },
    backAnchors: {
      leftZone: [0.445, 0.495],
      rightZone: [0.565, 0.495],
      zoneRadius: [0.105, 0.105],
      waistCenter: [0.505, 0.605],
      hipCenter: [0.505, 0.505],
      hipRadius: [0.195, 0.145],
      headLockV: 0.805,
      underband: { uMin: 0.405, uMax: 0.605, vCenter: 0.585, vHalfH: 0.011, curveDip: -0.006 },
      waistband: { uMin: 0.385, uMax: 0.625, vCenter: 0.542, vHalfH: 0.011, curveDip: -0.004 },
      topBox: [0.36, 0.65, 0.44, 0.805],
      bottomBox: [0.36, 0.65, 0.44, 0.62],
    },
  },
];

/**
 * 5 curated, anatomically sculpted interactive model sizes from S (Slim) to 2XL (Plus).
 * Every size calibrates smoothly against each individual model's naturalSizeIndex.
 */
export const BODY_SIZES: BodySizeSpec[] = [
  {
    id: 'S',
    sizeIndex: 0,
    label: 'S',
    usRange: 'US 2–4',
    subtitle: 'Slim',
    bustInches: 33,
    waistInches: 25,
    hipInches: 35,
    bustBoost: -0.18,
    hipBoost: -0.19,
    torsoWidth: -0.21,
    waistShift: -0.2,
    thighBoost: -0.18,
    massScale: 0.8,
    motionScale: 0.86,
    measurements: 'B 33" · W 25" · H 35"',
  },
  {
    id: 'M',
    sizeIndex: 1,
    label: 'M',
    usRange: 'US 6–8',
    subtitle: 'Normal',
    bustInches: 36,
    waistInches: 28,
    hipInches: 39,
    bustBoost: -0.07,
    hipBoost: -0.07,
    torsoWidth: -0.08,
    waistShift: -0.09,
    thighBoost: -0.07,
    massScale: 0.94,
    motionScale: 0.96,
    measurements: 'B 36" · W 28" · H 39"',
  },
  {
    id: 'L',
    sizeIndex: 2,
    label: 'L',
    usRange: 'US 10–12',
    subtitle: 'Curvy',
    bustInches: 40,
    waistInches: 31,
    hipInches: 44,
    bustBoost: 0.06,
    hipBoost: 0.07,
    torsoWidth: 0.02,
    waistShift: -0.02,
    thighBoost: 0.04,
    massScale: 1.08,
    motionScale: 1.06,
    measurements: 'B 40" · W 31" · H 44"',
  },
  {
    id: 'XL',
    sizeIndex: 3,
    label: 'XL',
    usRange: 'US 14–16',
    subtitle: 'Voluptuous',
    bustInches: 44,
    waistInches: 35,
    hipInches: 49,
    bustBoost: 0.16,
    hipBoost: 0.17,
    torsoWidth: 0.12,
    waistShift: 0.09,
    thighBoost: 0.13,
    massScale: 1.24,
    motionScale: 1.15,
    measurements: 'B 44" · W 35" · H 49"',
  },
  {
    id: '2XL',
    sizeIndex: 4,
    label: '2XL',
    usRange: 'US 18–22',
    subtitle: 'Plus',
    bustInches: 48,
    waistInches: 41,
    hipInches: 55,
    bustBoost: 0.24,
    hipBoost: 0.26,
    torsoWidth: 0.22,
    waistShift: 0.21,
    thighBoost: 0.22,
    massScale: 1.4,
    motionScale: 1.24,
    measurements: 'B 48" · W 41" · H 55"',
  },
];

export const STUDIO_LOOKS: StudioLook[] = [
  {
    id: 'noir',
    name: 'Editorial Noir',
    bgHex: '#14171A',
    isLightUi: false,
    exposure: 1.02,
    contrast: 1.04,
    saturation: 1.03,
    tintHex: '#ffffff',
    tintStrength: 0.0,
    vignetteStrength: 0.24,
  },
  {
    id: 'velvet',
    name: 'Warm Studio',
    bgHex: '#1D181A',
    isLightUi: false,
    exposure: 1.06,
    contrast: 1.02,
    saturation: 1.08,
    tintHex: '#FFDCC2',
    tintStrength: 0.14,
    vignetteStrength: 0.22,
  },
  {
    id: 'golden',
    name: 'Golden Hour',
    bgHex: '#201A16',
    isLightUi: false,
    exposure: 1.08,
    contrast: 1.06,
    saturation: 1.14,
    tintHex: '#FFC88C',
    tintStrength: 0.22,
    vignetteStrength: 0.24,
  },
  {
    id: 'runway',
    name: 'Runway Flash',
    bgHex: '#121518',
    isLightUi: false,
    exposure: 1.12,
    contrast: 1.1,
    saturation: 0.98,
    tintHex: '#E6F0FF',
    tintStrength: 0.1,
    vignetteStrength: 0.28,
  },
];

export const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'front', label: 'Full Look', zoom: 1.0, panY: 0.0 },
  { id: 'upper', label: 'Upper Fit', zoom: 1.52, panY: 0.14 },
  { id: 'curves', label: 'Hip & Back', zoom: 1.52, panY: -0.16 },
  { id: 'portrait', label: 'Editorial', zoom: 1.22, panY: 0.06 },
];

export function getGarmentById(id: GarmentStyleId): GarmentStyle {
  return GARMENT_STYLES.find((g) => g.id === id) ?? GARMENT_STYLES[0];
}

export function getOutfitById(id: OutfitId): UnderwearOutfitSpec {
  return UNDERWEAR_OUTFITS.find((o) => o.id === id) ?? UNDERWEAR_OUTFITS[0];
}

export function getFabricMaterialById(id: FabricMaterialId): FabricMaterialSpec {
  return FABRIC_MATERIALS.find((f) => f.id === id) ?? FABRIC_MATERIALS[0];
}

export function getFabricColorById(id: FabricColorId): FabricColorSpec {
  return FABRIC_COLORS.find((c) => c.id === id) ?? FABRIC_COLORS[0];
}

export function getUnderwearCutById(id: UnderwearCutId): UnderwearCutSpec {
  return UNDERWEAR_CUTS.find((c) => c.id === id) ?? UNDERWEAR_CUTS[0];
}

export function getBodySizeById(id: BodySizeId): BodySizeSpec {
  return BODY_SIZES.find((s) => s.id === id) ?? BODY_SIZES[2];
}

function clampVal(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function sampleBodySizeCurve(sizeValue: number): {
  bustBoost: number;
  hipBoost: number;
  torsoWidth: number;
  waistShift: number;
  thighBoost: number;
  bustInches: number;
  waistInches: number;
  hipInches: number;
  massScale: number;
  motionScale: number;
} {
  const sv = clampVal(sizeValue, 0, BODY_SIZES.length - 1);
  const idx0 = Math.floor(sv);
  const idx1 = Math.min(BODY_SIZES.length - 1, idx0 + 1);
  const t = sv - idx0;
  const a = BODY_SIZES[idx0];
  const b = BODY_SIZES[idx1];
  const lerp = (x: number, y: number) => x + (y - x) * t;

  return {
    bustBoost: lerp(a.bustBoost, b.bustBoost),
    hipBoost: lerp(a.hipBoost, b.hipBoost),
    torsoWidth: lerp(a.torsoWidth, b.torsoWidth),
    waistShift: lerp(a.waistShift, b.waistShift),
    thighBoost: lerp(a.thighBoost, b.thighBoost),
    bustInches: lerp(a.bustInches, b.bustInches),
    waistInches: lerp(a.waistInches, b.waistInches),
    hipInches: lerp(a.hipInches, b.hipInches),
    massScale: lerp(a.massScale, b.massScale),
    motionScale: lerp(a.motionScale, b.motionScale),
  };
}

/**
 * Calibrates interactive body sizing specifically to each individual model's natural body build
 * (naturalSizeIndex), ensuring every woman looks authentically slim at S (0) and genuinely curvy/plus
 * at 2XL (4), while supporting live continuous bust & hip proportion fine-tuning.
 */
export function computeInteractiveModelFit(
  style: GarmentStyle,
  sizeValue: number,
  bustFine = 0,
  hipFine = 0,
): InteractiveFitResult {
  const sv = clampVal(sizeValue, 0, BODY_SIZES.length - 1);
  const bf = clampVal(bustFine, -1, 1);
  const hf = clampVal(hipFine, -1, 1);

  const target = sampleBodySizeCurve(sv);
  const natural = sampleBodySizeCurve(style.naturalSizeIndex);

  // Per-model calibrated delta (so natural size sits cleanly at ~0 distortion, S slims every model, 2XL fills every model)
  const relBust = (target.bustBoost - natural.bustBoost * 0.52) + bf * 0.14;
  const relHip = (target.hipBoost - natural.hipBoost * 0.52) + hf * 0.15;
  const relTorso = (target.torsoWidth - natural.torsoWidth * 0.55);
  const relWaist = (target.waistShift - natural.waistShift * 0.55) + hf * 0.025;
  const relThigh = (target.thighBoost - natural.thighBoost * 0.52) + hf * 0.09;

  const bustIn = Math.round(target.bustInches + bf * 3.5);
  const waistIn = Math.round(target.waistInches + hf * 0.8);
  const hipIn = Math.round(target.hipInches + hf * 4.0);
  const nearestIdx = clampVal(Math.round(sv), 0, BODY_SIZES.length - 1);

  return {
    nearestSize: BODY_SIZES[nearestIdx],
    sizeValue: sv,
    bustInches: bustIn,
    waistInches: waistIn,
    hipInches: hipIn,
    measurementsLabel: `B ${bustIn}" · W ${waistIn}" · H ${hipIn}"`,
    morph: {
      bustBoost: clampVal(relBust, -0.26, 0.30),
      hipBoost: clampVal(relHip, -0.26, 0.32),
      torsoWidth: clampVal(relTorso, -0.25, 0.27),
      waistShift: clampVal(relWaist, -0.24, 0.27),
      thighBoost: clampVal(relThigh, -0.24, 0.28),
    },
    massScale: clampVal(target.massScale + (bf + hf) * 0.06, 0.76, 1.52),
    motionScale: clampVal(target.motionScale + (bf + hf) * 0.04, 0.82, 1.32),
  };
}

export function getStudioLookById(id: StudioLookId): StudioLook {
  return STUDIO_LOOKS.find((l) => l.id === id) ?? STUDIO_LOOKS[0];
}

export function getCameraPresetById(id: CameraAngleId): CameraPreset {
  return CAMERA_PRESETS.find((c) => c.id === id) ?? CAMERA_PRESETS[0];
}

export function formatDisplayPrice(
  style: GarmentStyle,
  priceOverride: string,
  outfit?: UnderwearOutfitSpec,
): string {
  const cleaned = priceOverride.trim();
  if (cleaned.length > 0) {
    return cleaned.startsWith('$') ? cleaned : `$${cleaned}`;
  }
  const activePrice = outfit && outfit.id !== 'signature' ? outfit.price : style.price;
  return `$${activePrice}`;
}
