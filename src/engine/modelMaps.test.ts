import assert from 'node:assert/strict';
import test from 'node:test';
import { getGarmentById } from '../data/catalog.ts';
import { computeModelMapsFromPixels } from './modelMaps.ts';

function createSyntheticStudioImage(
  w: number,
  h: number,
  bgRgb: [number, number, number],
  skinRgb: [number, number, number],
  garmentRgb: [number, number, number],
  hairRgb: [number, number, number],
  anchors: ReturnType<typeof getGarmentById>['frontAnchors'],
  includeLaceEyelet = false,
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  const setPx = (x: number, y: number, rgb: [number, number, number]) => {
    const p = (y * w + x) * 4;
    buf[p] = rgb[0];
    buf[p + 1] = rgb[1];
    buf[p + 2] = rgb[2];
    buf[p + 3] = 255;
  };

  for (let y = 0; y < h; y++) {
    const v = 1 - (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      setPx(x, y, bgRgb);

      // Torso silhouette inside [0.30..0.70]
      const inTorso = u >= 0.31 && u <= 0.69 && v >= 0.08 && v <= 0.88;
      // Separate hanging right arm beyond dark studio gap [0.76..0.85]
      const inHangingArm = u >= 0.76 && u <= 0.85 && v >= 0.18 && v <= 0.68;

      if (inTorso || inHangingArm) {
        setPx(x, y, skinRgb);
      }

      // Disconnected dark hair strand near upper left shoulder (must NEVER be tagged as garment!)
      if (u >= 0.32 && u <= 0.39 && v >= 0.66 && v <= 0.79) {
        setPx(x, y, hairRgb);
      }

      // Bra cups centered at leftZone / rightZone + underband
      const [lzU, lzV] = anchors.leftZone;
      const [rzU, rzV] = anchors.rightZone;
      const inLeftCup = Math.hypot((u - lzU) / 0.065, (v - lzV) / 0.055) <= 1;
      const inRightCup = Math.hypot((u - rzU) / 0.065, (v - rzV) / 0.055) <= 1;
      const inBand =
        u >= anchors.underband.uMin + 0.02 &&
        u <= anchors.underband.uMax - 0.02 &&
        Math.abs(v - anchors.underband.vCenter) <= 0.015;

      // Panty centered at hipCenter
      const [hU, hV] = anchors.hipCenter;
      const inPanty = Math.hypot((u - hU) / 0.14, (v - hV) / 0.065) <= 1;

      if (inLeftCup || inRightCup || inBand || inPanty) {
        setPx(x, y, garmentRgb);
      }

      // Optional tiny sheer lace eyelet inside left cup
      if (includeLaceEyelet && Math.hypot((u - lzU) / 0.012, (v - lzV) / 0.012) <= 1) {
        setPx(x, y, skinRgb);
      }
    }
  }
  return buf;
}

test('connected-component garment mask isolates bra & panty cleanly with zero bleed onto hair, bare skin, or hanging arms', () => {
  const maya = getGarmentById('sculpt');
  const w = 96;
  const h = 128;
  const rgba = createSyntheticStudioImage(
    w,
    h,
    [20, 23, 26], // #14171A dark charcoal studio bg
    [186, 134, 96], // warm olive-tan skin
    [24, 20, 22], // espresso-black lace garment
    [22, 18, 18], // dark brunette hair
    maya.frontAnchors,
    true,
  );

  const { maskData } = computeModelMapsFromPixels(
    rgba,
    w,
    h,
    maya.maskMode,
    maya.skinToneHex,
    maya.frontAnchors,
    'front',
  );

  const sampleMask = (u: number, v: number) => {
    const x = Math.min(w - 1, Math.max(0, Math.floor(u * w)));
    const y = Math.min(h - 1, Math.max(0, Math.floor((1 - v) * h)));
    const p = (y * w + x) * 4;
    return { g: maskData[p], body: maskData[p + 1], torso: maskData[p + 2] };
  };

  // Left bra cup center (including closed lace eyelet!) must be masked as garment AND inside body
  const cupSample = sampleMask(maya.frontAnchors.leftZone[0], maya.frontAnchors.leftZone[1]);
  assert.ok(cupSample.g >= 200, `expected bra cup garment mask >= 200, got ${cupSample.g}`);
  assert.ok(cupSample.body >= 220, `expected dark bra inside torso to stay inside bodyMask, got ${cupSample.body}`);

  // Panty center must be masked as garment
  const pantySample = sampleMask(maya.frontAnchors.hipCenter[0], maya.frontAnchors.hipCenter[1]);
  assert.ok(pantySample.g >= 200, `expected panty garment mask >= 200, got ${pantySample.g}`);

  // Bare midriff skin between bra & panty must have 0 garment mask
  const midriffSample = sampleMask(0.5, maya.frontAnchors.waistCenter[1]);
  assert.equal(midriffSample.g, 0, `expected 0 garment mask on bare midriff skin, got ${midriffSample.g}`);

  // Disconnected dark hair strand on upper shoulder must have 0 garment mask
  const hairSample = sampleMask(0.35, 0.72);
  assert.equal(hairSample.g, 0, `expected 0 garment mask on dark shoulder hair, got ${hairSample.g}`);

  // Studio background must have 0 bodyMask and 0 garmentMask
  const bgSample = sampleMask(0.05, 0.5);
  assert.equal(bgSample.body, 0, `expected 0 bodyMask on studio backdrop, got ${bgSample.body}`);
  assert.equal(bgSample.g, 0);

  // Hanging right arm separated by studio gap must be excluded from torsoMask
  const armSample = sampleMask(0.8, 0.4);
  assert.equal(armSample.torso, 0, `expected 0 torsoMask on separated hanging arm, got ${armSample.torso}`);
});

test('multi-grid Laplace skin inpainting completely removes bright champagne satin garment on deep bronze skin', () => {
  const zara = getGarmentById('satin');
  const w = 96;
  const h = 128;
  const skinRgb: [number, number, number] = [132, 78, 52];
  const satinRgb: [number, number, number] = [232, 214, 192];

  const rgba = createSyntheticStudioImage(
    w,
    h,
    [20, 23, 26],
    skinRgb,
    satinRgb,
    [25, 20, 18],
    zara.frontAnchors,
    false,
  );

  const { cleanBodyData } = computeModelMapsFromPixels(
    rgba,
    w,
    h,
    zara.maskMode,
    zara.skinToneHex,
    zara.frontAnchors,
    'front',
  );

  // Sample right inside where the bright champagne bra cup and panty used to be
  const checkCleanSkinAt = (u: number, v: number, label: string) => {
    const x = Math.min(w - 1, Math.max(0, Math.floor(u * w)));
    const y = Math.min(h - 1, Math.max(0, Math.floor((1 - v) * h)));
    const p = (y * w + x) * 4;
    const r = cleanBodyData[p];
    const g = cleanBodyData[p + 1];
    const b = cleanBodyData[p + 2];
    const distToSkin = Math.hypot(r - skinRgb[0], g - skinRgb[1], b - skinRgb[2]);
    const distToSatin = Math.hypot(r - satinRgb[0], g - satinRgb[1], b - satinRgb[2]);
    assert.ok(
      distToSkin < 22 && distToSatin > 120,
      `${label} should be cleanly inpainted to bronze skin (got rgb(${r},${g},${b}), distToSkin=${distToSkin.toFixed(1)})`,
    );
  };

  checkCleanSkinAt(zara.frontAnchors.leftZone[0], zara.frontAnchors.leftZone[1], 'left bra cup');
  checkCleanSkinAt(zara.frontAnchors.rightZone[0], zara.frontAnchors.rightZone[1], 'right bra cup');
  checkCleanSkinAt(zara.frontAnchors.hipCenter[0], zara.frontAnchors.hipCenter[1], 'panty center');
});
