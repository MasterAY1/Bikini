import assert from 'node:assert/strict';
import test from 'node:test';
import { GARMENT_STYLES, UNDERWEAR_CUTS, UNDERWEAR_OUTFITS, type ViewSide } from '../data/catalog';
import { computeGarmentRegions } from './garmentOverlay';
import { computeHotspotUv, getHotspotsForView } from './hotspots';

test('every model front & back hotspots stay inside valid anatomical soft-tissue bounds', () => {
  const views: ViewSide[] = ['front', 'back'];

  for (const model of GARMENT_STYLES) {
    for (const view of views) {
      const anchors = view === 'back' ? model.backAnchors : model.frontAnchors;
      const hotspots = getHotspotsForView(view);
      assert.equal(hotspots.length, 3, `${model.id} ${view} should expose 3 hotspots`);

      const coords = hotspots.map((h) => ({ h, uv: computeHotspotUv(h.id, anchors) }));
      for (const { h, uv } of coords) {
        assert.ok(uv.u > 0.2 && uv.u < 0.8, `${model.id} ${h.id} u=${uv.u} out of torso bounds`);
        assert.ok(
          uv.v > 0.12 && uv.v < anchors.headLockV,
          `${model.id} ${h.id} v=${uv.v} must stay below headLockV=${anchors.headLockV}`,
        );
      }

      const left = coords.find((c) => c.h.side === 'left');
      const right = coords.find((c) => c.h.side === 'right');
      assert.ok(left && right, 'left and right hotspots must exist');
      assert.ok(
        left.uv.u < right.uv.u,
        `${model.id} ${view}: left hotspot u (${left.uv.u}) must be left of right (${right.uv.u})`,
      );
    }
  }
});

test('every model can wear every universal bra, panty, and beachwear outfit cleanly on front & back', () => {
  const views: ViewSide[] = ['front', 'back'];

  for (const model of GARMENT_STYLES) {
    // Verify optional uvCrop preserves exact 3:4 aspect ratio when present
    for (const view of views) {
      const anchors = view === 'back' ? model.backAnchors : model.frontAnchors;
      if (anchors.uvCrop) {
        const [uMin, uMax, vMin, vMax] = anchors.uvCrop;
        const du = uMax - uMin;
        const dv = vMax - vMin;
        assert.ok(Math.abs(du - dv) < 0.015, `${model.id} ${view} uvCrop must preserve aspect ratio`);
      }

      for (const outfit of UNDERWEAR_OUTFITS) {
        const reg = computeGarmentRegions(outfit.id, anchors, view);
        assert.ok(
          reg.braRightU > reg.braLeftU + 0.12,
          `${model.id} ${outfit.id} ${view}: bra width too narrow`,
        );
        assert.ok(
          reg.pantyRightU > reg.pantyLeftU + 0.16,
          `${model.id} ${outfit.id} ${view}: panty width too narrow`,
        );
        assert.ok(
          reg.braTopV > reg.braBottomV,
          `${model.id} ${outfit.id} ${view}: bra top must be above bra bottom`,
        );
        assert.ok(
          reg.pantyTopV > reg.pantyBottomV,
          `${model.id} ${outfit.id} ${view}: panty top must be above panty bottom`,
        );
        if (outfit.id !== 'scoop-onepiece') {
          assert.ok(
            reg.braBottomV > reg.pantyTopV - 0.02,
            `${model.id} ${outfit.id} ${view}: two-piece bra should sit above panty`,
          );
        }
      }
    }
  }
});

test('every underwear cut maps to an existing universal outfit', () => {
  const outfitIds = new Set(UNDERWEAR_OUTFITS.map((o) => o.id));
  for (const cut of UNDERWEAR_CUTS) {
    assert.ok(outfitIds.has(cut.outfitId), `cut ${cut.id} references missing outfit ${cut.outfitId}`);
  }
});
