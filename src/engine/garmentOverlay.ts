import type { AnatomicalAnchors, OutfitId, ViewSide } from '../data/catalog';

export interface GarmentGeometryRegions {
  centerU: number;
  shoulderTopV: number;
  braTopV: number;
  braBottomV: number;
  braLeftU: number;
  braRightU: number;
  waistLeftU: number;
  waistRightU: number;
  pantyTopV: number;
  pantyBottomV: number;
  pantyLeftU: number;
  pantyRightU: number;
  leftCupU: number;
  rightCupU: number;
  cupCenterV: number;
  cupRx: number;
  cupRy: number;
}

/**
 * Pure anatomical coordinate calculation mapping any outfit tightly onto any model's
 * front or back torso landmarks — preserving true waist-to-hip hourglass taper and shoulder bounds.
 */
export function computeGarmentRegions(
  outfitId: OutfitId,
  anchors: AnatomicalAnchors,
  viewSide: ViewSide,
): GarmentGeometryRegions {
  const leftU = anchors.leftZone[0];
  const rightU = anchors.rightZone[0];
  const centerU = (leftU + rightU) * 0.5;
  const cupSpan = Math.max(0.11, rightU - leftU);

  const uBand = anchors.underband;
  const wBand = anchors.waistband;
  // Extend straps up to the real shoulder contour (bodySilMask clips cleanly at the shoulder edge)
  const shoulderTopV = anchors.headLockV - 0.006;

  // Hug the real ribcage tightly (use underband span rather than wider arms)
  const braHalfW = Math.min((uBand.uMax - uBand.uMin) * 0.51, cupSpan * 0.94);
  const braLeftU = centerU - braHalfW;
  const braRightU = centerU + braHalfW;
  const braBottomV = uBand.vCenter - uBand.vHalfH * 0.85;

  const cupCenterV = viewSide === 'front' ? anchors.leftZone[1] : uBand.vCenter + 0.028;
  const cupRx = Math.max(0.062, Math.min(braHalfW * 0.54, anchors.zoneRadius[0] * 0.78));
  const cupRy = Math.max(0.052, anchors.zoneRadius[1] * 0.78);

  let braTopV = viewSide === 'front' ? cupCenterV + cupRy * 0.92 : uBand.vCenter + 0.048;
  if (outfitId === 'balconette-high') {
    braTopV = viewSide === 'front' ? cupCenterV + cupRy * 0.64 : uBand.vCenter + 0.042;
  } else if (outfitId === 'bandeau-hipster') {
    braTopV = viewSide === 'front' ? cupCenterV + cupRy * 0.62 : uBand.vCenter + 0.042;
  } else if (outfitId === 'sport-boyshort') {
    braTopV = viewSide === 'front' ? cupCenterV + cupRy * 1.06 : uBand.vCenter + 0.088;
  } else if (outfitId === 'bralette-bikini' || outfitId === 'halter-bikini') {
    braTopV = viewSide === 'front' ? cupCenterV + cupRy * 1.02 : uBand.vCenter + 0.04;
  }

  // Natural hourglass taper: waist is noticeably narrower than outer hip!
  const hipCenterU = anchors.hipCenter[0];
  const hipHalfW = Math.min((wBand.uMax - wBand.uMin) * 0.495, anchors.hipRadius[0] * 0.76);
  const waistHalfW = Math.min(braHalfW * 0.88, hipHalfW * 0.82);

  const waistLeftU = hipCenterU - waistHalfW;
  const waistRightU = hipCenterU + waistHalfW;
  const pantyLeftU = Math.max(0.24, hipCenterU - hipHalfW);
  const pantyRightU = Math.min(0.76, hipCenterU + hipHalfW);

  let pantyTopV = wBand.vCenter + wBand.vHalfH * 0.7;
  let pantyBottomV = Math.max(0.135, anchors.bottomBox[2] + 0.024);

  if (outfitId === 'balconette-high') {
    pantyTopV = Math.min(anchors.waistCenter[1] + 0.018, braBottomV - 0.045);
    pantyBottomV = Math.max(0.145, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.48);
  } else if (outfitId === 'tshirt-brief') {
    pantyTopV = Math.min(anchors.waistCenter[1] + 0.004, braBottomV - 0.06);
    pantyBottomV = Math.max(0.145, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.48);
  } else if (outfitId === 'sport-boyshort') {
    pantyTopV = Math.min(anchors.waistCenter[1] + 0.008, braBottomV - 0.055);
    pantyBottomV = Math.max(0.105, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.68);
  } else if (outfitId === 'bralette-bikini' || outfitId === 'halter-bikini') {
    pantyTopV = Math.max(anchors.hipCenter[1] + 0.052, wBand.vCenter - 0.006);
    pantyBottomV = Math.max(0.148, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.45);
  } else if (outfitId === 'bandeau-hipster') {
    pantyTopV = wBand.vCenter + 0.002;
    pantyBottomV = Math.max(0.145, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.46);
  } else if (outfitId === 'plunge-lace') {
    pantyTopV = wBand.vCenter + 0.004;
    pantyBottomV = Math.max(0.148, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.46);
  } else if (outfitId === 'scoop-onepiece') {
    pantyTopV = braTopV;
    pantyBottomV = Math.max(0.145, anchors.hipCenter[1] - anchors.hipRadius[1] * 0.48);
  }

  return {
    centerU,
    shoulderTopV,
    braTopV,
    braBottomV,
    braLeftU,
    braRightU,
    waistLeftU,
    waistRightU,
    pantyTopV,
    pantyBottomV,
    pantyLeftU,
    pantyRightU,
    leftCupU: leftU,
    rightCupU: rightU,
    cupCenterV,
    cupRx,
    cupRy,
  };
}

/**
 * Computes aligned woven brand typography band coordinates for any universal outfit
 * so brand lettering sits cleanly on the dressed bra underband & panty waistband.
 */
export function computeOutfitBandSpecs(
  outfitId: OutfitId,
  anchors: AnatomicalAnchors,
  viewSide: ViewSide,
): {
  underband: AnatomicalAnchors['underband'];
  waistband: AnatomicalAnchors['waistband'];
} {
  if (outfitId === 'signature') {
    return { underband: anchors.underband, waistband: anchors.waistband };
  }
  const reg = computeGarmentRegions(outfitId, anchors, viewSide);
  const isHighRise =
    outfitId === 'balconette-high' || outfitId === 'tshirt-brief' || outfitId === 'sport-boyshort';

  const band1: AnatomicalAnchors['underband'] =
    outfitId === 'scoop-onepiece'
      ? {
          uMin: reg.waistLeftU + 0.02,
          uMax: reg.waistRightU - 0.02,
          vCenter: anchors.waistCenter[1],
          vHalfH: 0.014,
          curveDip: 0.004,
        }
      : {
          uMin: reg.braLeftU + 0.018,
          uMax: reg.braRightU - 0.018,
          vCenter: viewSide === 'front' ? reg.braBottomV - 0.004 : anchors.underband.vCenter,
          vHalfH: outfitId === 'sport-boyshort' ? 0.016 : 0.012,
          curveDip: viewSide === 'front' ? 0.006 : -0.003,
        };

  const wMinU = isHighRise ? reg.waistLeftU + 0.012 : reg.pantyLeftU + 0.018;
  const wMaxU = isHighRise ? reg.waistRightU - 0.012 : reg.pantyRightU - 0.018;
  const band2: AnatomicalAnchors['waistband'] =
    outfitId === 'scoop-onepiece'
      ? { uMin: 0, uMax: 0, vCenter: 0, vHalfH: 0.001, curveDip: 0 }
      : {
          uMin: wMinU,
          uMax: wMaxU,
          vCenter: reg.pantyTopV - (outfitId === 'sport-boyshort' ? 0.016 : 0.011),
          vHalfH: outfitId === 'sport-boyshort' ? 0.015 : 0.012,
          curveDip: viewSide === 'front' ? (isHighRise ? -0.012 : -0.02) : -0.006,
        };

  return { underband: band1, waistband: band2 };
}

/**
 * Generates a high-resolution 1024x1024 photometric garment dressing texture fitted
 * tightly to a model's UV landmarks with rounded sculpted cups, natural hourglass
 * waist-to-hip tailoring, fine lace embroidery, hardware details, and soft contact edges.
 *
 * Channel packing (linear):
 * - R: 3D photometric contour shading + cup volume + tailoring seams + clasp detail
 * - G: micro-relief specular / lace thread highlight / elastic trim / metallic hardware
 * - B: sheer Chantilly lace skin-peek translucency (0 = opaque, 0.45..0.68 = sheer mesh)
 * - A: soft anti-aliased garment coverage mask
 */
export function createGarmentOverlayCanvas(
  outfitId: OutfitId,
  anchors: AnatomicalAnchors,
  viewSide: ViewSide,
): HTMLCanvasElement {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx || outfitId === 'signature') {
    return canvas;
  }

  ctx.clearRect(0, 0, size, size);
  const reg = computeGarmentRegions(outfitId, anchors, viewSide);

  const ux = (u: number) => u * size;
  const vy = (v: number) => (1 - v) * size;

  const isLaceOutfit = outfitId === 'plunge-lace';
  const isBraletteLace = outfitId === 'bralette-bikini';
  const isSatinStructured = outfitId === 'balconette-high';

  const cx = ux(reg.centerU);
  const lx = ux(reg.leftCupU);
  const rx = ux(reg.rightCupU);
  const cupY = vy(reg.cupCenterV);
  const cupRx = reg.cupRx * size;
  const cupRy = reg.cupRy * size;

  const braL = ux(reg.braLeftU);
  const braR = ux(reg.braRightU);
  const braBotY = vy(reg.braBottomV);
  const braTopY = vy(reg.braTopV);
  const shoulderY = vy(reg.shoulderTopV);

  const wL = ux(reg.waistLeftU);
  const wR = ux(reg.waistRightU);
  const pL = ux(reg.pantyLeftU);
  const pR = ux(reg.pantyRightU);
  const pMidX = (pL + pR) * 0.5;
  const pTopY = vy(reg.pantyTopV);
  const pBotY = vy(reg.pantyBottomV);
  const pW = pR - pL;
  const pH = Math.max(40, pBotY - pTopY);

  // Subtle horizontal cylindrical studio lighting across torso
  const fillCylindricalBase = (leftPx: number, rightPx: number, sheerAmount = 0) => {
    const grad = ctx.createLinearGradient(leftPx, 0, rightPx, 0);
    const bVal = Math.round(sheerAmount * 255);
    grad.addColorStop(0.0, `rgb(106, 52, ${bVal})`);
    grad.addColorStop(0.16, `rgb(154, 92, ${bVal})`);
    grad.addColorStop(0.42, `rgb(184, 128, ${bVal})`);
    grad.addColorStop(0.64, `rgb(172, 114, ${bVal})`);
    grad.addColorStop(0.86, `rgb(142, 82, ${bVal})`);
    grad.addColorStop(1.0, `rgb(98, 48, ${bVal})`);
    ctx.fillStyle = grad;
    ctx.fill();
  };

  // Sculpted 3D radial dome shading over breast cup or glute hemisphere
  const paintDomeShading = (
    dx: number,
    dy: number,
    radX: number,
    radY: number,
    intensity = 0.44,
  ) => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.scale(1, radY / Math.max(1, radX));
    const g = ctx.createRadialGradient(
      -radX * 0.16,
      -radX * 0.24,
      radX * 0.06,
      0,
      radX * 0.08,
      radX * 1.05,
    );
    g.addColorStop(0.0, `rgba(216, 178, 0, ${intensity * 0.72})`);
    g.addColorStop(0.55, `rgba(176, 126, 0, ${intensity * 0.28})`);
    g.addColorStop(0.88, `rgba(68, 36, 0, ${intensity * 0.48})`);
    g.addColorStop(1.0, 'rgba(32, 14, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, radX * 1.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Soft tailored hem shading along outer contour so garment hugs skin seamlessly
  const strokeEdgeContour = (widthPx = 3.2) => {
    ctx.save();
    ctx.strokeStyle = 'rgba(78, 46, 0, 0.45)';
    ctx.lineWidth = widthPx;
    ctx.stroke();
    ctx.restore();
  };

  // Delicate scalloped floral lace trim along curved neckline / leg hems
  const strokeScallopedLace = (
    x0: number,
    y0: number,
    cx1: number,
    cy1: number,
    x1: number,
    y1: number,
    scallopRadius = 5.2,
  ) => {
    const steps = Math.max(12, Math.floor(Math.hypot(x1 - x0, y1 - y0) / (scallopRadius * 1.7)));
    ctx.save();
    ctx.fillStyle = 'rgb(208, 198, 18)';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const px = omt * omt * x0 + 2 * omt * t * cx1 + t * t * x1;
      const py = omt * omt * y0 + 2 * omt * t * cy1 + t * t * y1;
      ctx.beginPath();
      ctx.arc(px, py, scallopRadius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // Fine Chantilly lace floral filigree inside clipped garment silhouette
  const paintLaceMotif = (leftPx: number, topPx: number, widthPx: number, heightPx: number) => {
    ctx.save();
    const step = 24;
    for (let y = topPx; y < topPx + heightPx; y += step) {
      const rowOffset = ((Math.floor((y - topPx) / step) % 2) * step) * 0.5;
      for (let x = leftPx + rowOffset; x < leftPx + widthPx; x += step) {
        ctx.strokeStyle = 'rgba(218, 210, 10, 0.68)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x, y, 6.2, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(230, 222, 12, 0.52)';
        for (let k = 0; k < 6; k++) {
          const ang = (k / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(ang) * 6.0, y + Math.sin(ang) * 6.0, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  };

  // Realistic curved bra strap with metallic adjuster slider (angles inward onto collarbone)
  const drawStrap = (xTop: number, yTop: number, xBot: number, yBot: number, widthPx: number) => {
    ctx.save();
    ctx.lineCap = 'round';
    const ctrlX = xTop * 0.55 + xBot * 0.45;
    const ctrlY = (yTop + yBot) * 0.5;

    ctx.strokeStyle = 'rgb(162, 114, 0)';
    ctx.lineWidth = widthPx;
    ctx.beginPath();
    ctx.moveTo(xTop, yTop);
    ctx.quadraticCurveTo(ctrlX, ctrlY, xBot, yBot);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 190, 0, 0.52)';
    ctx.lineWidth = Math.max(1.4, widthPx * 0.28);
    ctx.beginPath();
    ctx.moveTo(xTop - widthPx * 0.14, yTop);
    ctx.quadraticCurveTo(ctrlX - widthPx * 0.14, ctrlY, xBot - widthPx * 0.14, yBot);
    ctx.stroke();

    // Metallic ring hardware right where strap meets cup
    ctx.strokeStyle = 'rgb(236, 244, 0)';
    ctx.lineWidth = 2.2;
    ctx.strokeRect(xBot - widthPx * 0.55, yBot - 12, widthPx * 1.1, 8);
    ctx.restore();
  };

  // Realistic 3-row hook-and-eye back closure
  const drawBackClasp = (centerX: number, centerY: number, bandH: number) => {
    const claspW = 42;
    const claspH = Math.max(22, bandH * 0.94);
    ctx.save();
    ctx.fillStyle = 'rgb(142, 92, 0)';
    ctx.fillRect(centerX - claspW * 0.5, centerY - claspH * 0.5, claspW, claspH);
    ctx.strokeStyle = 'rgba(78, 46, 0, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(centerX - claspW * 0.5, centerY - claspH * 0.5, claspW, claspH);

    ctx.beginPath();
    ctx.moveTo(centerX - 3, centerY - claspH * 0.5);
    ctx.lineTo(centerX - 3, centerY + claspH * 0.5);
    ctx.stroke();

    ctx.fillStyle = 'rgb(240, 248, 0)';
    for (let col = -1; col <= 1; col++) {
      for (let row = -1; row <= 1; row++) {
        const hx = centerX + col * 10;
        const hy = centerY + row * (claspH * 0.28);
        ctx.fillRect(hx - 2, hy - 1.6, 4, 3.2);
      }
    }
    ctx.restore();
  };

  // =========================================================================
  // 1. SCOOP-BACK ONE-PIECE SWIMSUIT (Contoured Hourglass Torso)
  // =========================================================================
  if (outfitId === 'scoop-onepiece') {
    const waistY = vy(anchors.waistCenter[1]);
    const crotchW = pW * 0.135;

    ctx.save();
    ctx.beginPath();
    if (viewSide === 'front') {
      const strapL = lx - cupRx * 0.14;
      const strapR = rx + cupRx * 0.14;
      ctx.moveTo(strapL - 12, shoulderY);
      ctx.lineTo(strapL + 12, shoulderY);
      ctx.quadraticCurveTo(cx, braTopY + cupRy * 0.78, strapR - 12, shoulderY);
      ctx.lineTo(strapR + 12, shoulderY);
      ctx.quadraticCurveTo(braR + 4, cupY + cupRy * 0.24, wR, waistY);
      ctx.quadraticCurveTo(pR + 2, pTopY + pH * 0.22, pR - 6, pTopY + pH * 0.3);
      ctx.quadraticCurveTo(pMidX + crotchW * 1.85, pBotY - pH * 0.16, pMidX + crotchW, pBotY);
      ctx.lineTo(pMidX - crotchW, pBotY);
      ctx.quadraticCurveTo(pMidX - crotchW * 1.85, pBotY - pH * 0.16, pL + 6, pTopY + pH * 0.3);
      ctx.quadraticCurveTo(pL - 2, pTopY + pH * 0.22, wL, waistY);
      ctx.quadraticCurveTo(braL - 4, cupY + cupRy * 0.24, strapL - 12, shoulderY);
    } else {
      const strapL = braL + (braR - braL) * 0.22;
      const strapR = braR - (braR - braL) * 0.22;
      ctx.moveTo(strapL - 12, shoulderY);
      ctx.lineTo(strapL + 12, shoulderY);
      ctx.bezierCurveTo(
        strapL + 14,
        waistY - 18,
        strapR - 14,
        waistY - 18,
        strapR - 12,
        shoulderY,
      );
      ctx.lineTo(strapR + 12, shoulderY);
      ctx.quadraticCurveTo(braR + 2, braBotY + 24, wR + 4, waistY);
      ctx.quadraticCurveTo(pR + 2, pTopY + pH * 0.26, pR - 4, pTopY + pH * 0.44);
      ctx.quadraticCurveTo(pMidX + pW * 0.26, pBotY - pH * 0.08, pMidX + crotchW * 1.15, pBotY);
      ctx.lineTo(pMidX - crotchW * 1.15, pBotY);
      ctx.quadraticCurveTo(pMidX - pW * 0.26, pBotY - pH * 0.08, pL + 4, pTopY + pH * 0.44);
      ctx.quadraticCurveTo(pL - 2, pTopY + pH * 0.26, wL - 4, waistY);
      ctx.quadraticCurveTo(braL - 2, braBotY + 24, strapL - 12, shoulderY);
    }
    ctx.closePath();

    fillCylindricalBase(pL, pR, 0);
    strokeEdgeContour(2.8);
    ctx.clip();

    if (viewSide === 'front') {
      paintDomeShading(lx, cupY, cupRx * 1.0, cupRy * 1.0, 0.42);
      paintDomeShading(rx, cupY, cupRx * 1.0, cupRy * 1.0, 0.42);
      ctx.strokeStyle = 'rgba(72, 42, 0, 0.34)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(lx, cupY + cupRy * 0.35);
      ctx.quadraticCurveTo(lx + 10, waistY, pMidX - pW * 0.2, pTopY + pH * 0.52);
      ctx.moveTo(rx, cupY + cupRy * 0.35);
      ctx.quadraticCurveTo(rx - 10, waistY, pMidX + pW * 0.2, pTopY + pH * 0.52);
      ctx.stroke();
    } else {
      paintDomeShading(ux(anchors.leftZone[0]), vy(anchors.leftZone[1]), cupRx * 1.12, cupRy * 1.18, 0.46);
      paintDomeShading(ux(anchors.rightZone[0]), vy(anchors.rightZone[1]), cupRx * 1.12, cupRy * 1.18, 0.46);
      ctx.strokeStyle = 'rgba(62, 34, 0, 0.42)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(pMidX, waistY + 12);
      ctx.lineTo(pMidX, pBotY);
      ctx.stroke();
    }
    ctx.restore();
    return canvas;
  }

  // =========================================================================
  // 2. UPPER GARMENT — ANATOMICALLY SCULPTED REALISTIC BRAS
  // =========================================================================
  if (viewSide === 'front') {
    // Draw straps curving naturally onto collarbone (never extending past outer shoulders!)
    if (outfitId === 'halter-bikini') {
      drawStrap(cx - 26, shoulderY, lx - 4, braTopY + 18, 8);
      drawStrap(cx + 26, shoulderY, rx + 4, braTopY + 18, 8);
    } else if (outfitId === 'sport-boyshort') {
      drawStrap(lx - cupRx * 0.08, shoulderY, lx - cupRx * 0.16, braTopY + 24, 22);
      drawStrap(rx + cupRx * 0.08, shoulderY, rx + cupRx * 0.16, braTopY + 24, 22);
    } else if (outfitId === 'balconette-high') {
      // Wide-set satin straps angled slightly inward onto collarbone
      drawStrap(lx - cupRx * 0.36, shoulderY + 16, lx - cupRx * 0.52, braTopY + 16, 11);
      drawStrap(rx + cupRx * 0.36, shoulderY + 16, rx + cupRx * 0.52, braTopY + 16, 11);
    } else if (outfitId === 'plunge-lace') {
      drawStrap(lx - cupRx * 0.3, shoulderY + 14, lx - cupRx * 0.44, braTopY + 18, 6.5);
      drawStrap(rx + cupRx * 0.3, shoulderY + 14, rx + cupRx * 0.44, braTopY + 18, 6.5);
    } else if (outfitId === 'bralette-bikini' || outfitId === 'tshirt-brief') {
      drawStrap(lx - cupRx * 0.18, shoulderY + 10, lx - cupRx * 0.28, braTopY + 16, 9);
      drawStrap(rx + cupRx * 0.18, shoulderY + 10, rx + cupRx * 0.28, braTopY + 16, 9);
    }

    ctx.save();
    ctx.beginPath();

    if (outfitId === 'plunge-lace') {
      // True sculpted rounded plunge underwire cups (rounded outer swell, curved V neckline)
      const goreY = braBotY - 22;
      ctx.moveTo(braL + 2, braBotY - 14);
      ctx.bezierCurveTo(
        braL - 4,
        cupY - cupRy * 0.25,
        lx - cupRx * 0.85,
        braTopY + 6,
        lx - cupRx * 0.42,
        braTopY + 6,
      );
      ctx.bezierCurveTo(
        lx + cupRx * 0.16,
        braTopY + 8,
        cx - 24,
        cupY + cupRy * 0.05,
        cx,
        goreY,
      );
      ctx.bezierCurveTo(
        cx + 24,
        cupY + cupRy * 0.05,
        rx - cupRx * 0.16,
        braTopY + 8,
        rx + cupRx * 0.42,
        braTopY + 6,
      );
      ctx.bezierCurveTo(
        rx + cupRx * 0.85,
        braTopY + 6,
        braR + 4,
        cupY - cupRy * 0.25,
        braR - 2,
        braBotY - 14,
      );
      ctx.lineTo(braR - 4, braBotY + 4);
      ctx.quadraticCurveTo(rx, braBotY + 15, cx, braBotY - 4);
      ctx.quadraticCurveTo(lx, braBotY + 15, braL + 4, braBotY + 4);
      ctx.closePath();
    } else if (outfitId === 'balconette-high') {
      // Sculpted rounded demi-cup balconette hugging the real bust curve
      const goreY = cupY + cupRy * 0.14;
      ctx.moveTo(braL + 2, braBotY - 16);
      ctx.bezierCurveTo(
        braL - 4,
        cupY - cupRy * 0.3,
        lx - cupRx * 0.78,
        braTopY + 2,
        lx - cupRx * 0.5,
        braTopY + 4,
      );
      ctx.bezierCurveTo(
        lx - cupRx * 0.02,
        braTopY - 8,
        lx + cupRx * 0.54,
        braTopY + 4,
        cx - 9,
        goreY,
      );
      ctx.lineTo(cx + 9, goreY);
      ctx.bezierCurveTo(
        rx - cupRx * 0.54,
        braTopY + 4,
        rx + cupRx * 0.02,
        braTopY - 8,
        rx + cupRx * 0.5,
        braTopY + 4,
      );
      ctx.bezierCurveTo(
        rx + cupRx * 0.78,
        braTopY + 2,
        braR + 4,
        cupY - cupRy * 0.3,
        braR - 2,
        braBotY - 16,
      );
      ctx.lineTo(braR - 4, braBotY + 5);
      ctx.quadraticCurveTo(rx, braBotY + 14, cx, braBotY - 4);
      ctx.quadraticCurveTo(lx, braBotY + 14, braL + 4, braBotY + 5);
      ctx.closePath();
    } else if (outfitId === 'bralette-bikini' || outfitId === 'halter-bikini') {
      // Soft rounded darted triangle cups (not pointy!)
      const apexL = outfitId === 'halter-bikini' ? lx - 4 : lx - cupRx * 0.24;
      const apexR = outfitId === 'halter-bikini' ? rx + 4 : rx + cupRx * 0.24;
      const goreY = braBotY - 14;
      ctx.moveTo(braL + 6, braBotY - 8);
      ctx.quadraticCurveTo(lx - cupRx * 0.88, cupY - 6, apexL, braTopY + 6);
      ctx.quadraticCurveTo(lx + cupRx * 0.28, cupY - 2, cx, goreY);
      ctx.quadraticCurveTo(rx - cupRx * 0.28, cupY - 2, apexR, braTopY + 6);
      ctx.quadraticCurveTo(rx + cupRx * 0.88, cupY - 6, braR - 6, braBotY - 8);
      ctx.lineTo(braR - 6, braBotY + 10);
      ctx.quadraticCurveTo(cx, braBotY + 16, braL + 6, braBotY + 10);
      ctx.closePath();
    } else if (outfitId === 'sport-boyshort') {
      // High-support compression scoop sports bra
      ctx.moveTo(braL, braBotY - 20);
      ctx.quadraticCurveTo(lx - cupRx * 0.9, braTopY + 16, lx - cupRx * 0.28, braTopY - 4);
      ctx.quadraticCurveTo(cx, cupY - cupRy * 0.2, rx + cupRx * 0.28, braTopY - 4);
      ctx.quadraticCurveTo(rx + cupRx * 0.9, braTopY + 16, braR, braBotY - 20);
      ctx.lineTo(braR - 2, braBotY + 20);
      ctx.quadraticCurveTo(cx, braBotY + 25, braL + 2, braBotY + 20);
      ctx.closePath();
    } else if (outfitId === 'bandeau-hipster') {
      // Sleek strapless sweetheart bandeau
      ctx.moveTo(braL + 2, braBotY - 16);
      ctx.quadraticCurveTo(lx - cupRx * 0.78, braTopY + 10, lx, braTopY + 2);
      ctx.quadraticCurveTo(cx, braTopY + 22, rx, braTopY + 2);
      ctx.quadraticCurveTo(rx + cupRx * 0.78, braTopY + 10, braR - 2, braBotY - 16);
      ctx.lineTo(braR - 4, braBotY + 8);
      ctx.quadraticCurveTo(cx, braBotY + 14, braL + 4, braBotY + 8);
      ctx.closePath();
    } else {
      // Molded T-shirt full-cup underwire bra
      const goreY = cupY + cupRy * 0.08;
      ctx.moveTo(braL + 2, braBotY - 18);
      ctx.bezierCurveTo(
        braL - 4,
        cupY - cupRy * 0.45,
        lx - cupRx * 0.76,
        braTopY + 2,
        lx - cupRx * 0.28,
        braTopY + 2,
      );
      ctx.bezierCurveTo(lx + cupRx * 0.28, braTopY + 8, cx - 18, goreY - 8, cx, goreY);
      ctx.bezierCurveTo(
        cx + 18,
        goreY - 8,
        rx - cupRx * 0.28,
        braTopY + 8,
        rx + cupRx * 0.28,
        braTopY + 2,
      );
      ctx.bezierCurveTo(
        rx + cupRx * 0.76,
        braTopY + 2,
        braR + 4,
        cupY - cupRy * 0.45,
        braR - 2,
        braBotY - 18,
      );
      ctx.lineTo(braR - 4, braBotY + 7);
      ctx.quadraticCurveTo(rx, braBotY + 15, cx, braBotY - 4);
      ctx.quadraticCurveTo(lx, braBotY + 15, braL + 4, braBotY + 7);
      ctx.closePath();
    }

    fillCylindricalBase(braL, braR, isLaceOutfit ? 0.44 : 0);
    strokeEdgeContour(2.8);

    ctx.save();
    ctx.clip();

    paintDomeShading(lx, cupY, cupRx * 0.98, cupRy * 0.98, isSatinStructured ? 0.54 : 0.46);
    paintDomeShading(rx, cupY, cupRx * 0.98, cupRy * 0.98, isSatinStructured ? 0.54 : 0.46);

    if (isLaceOutfit) {
      paintLaceMotif(braL - 10, braTopY - 10, braR - braL + 20, braBotY - braTopY + 34);
    }

    // Underwire cradle shadow & piping on underwire bras
    if (outfitId === 'plunge-lace' || outfitId === 'balconette-high' || outfitId === 'tshirt-brief') {
      ctx.strokeStyle = 'rgba(48, 24, 0, 0.56)';
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.arc(lx, cupY - 4, cupRx * 0.84, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rx, cupY - 4, cupRx * 0.84, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(232, 206, 0, 0.44)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(lx, cupY - 8, cupRx * 0.82, 0.16 * Math.PI, 0.84 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rx, cupY - 8, cupRx * 0.82, 0.16 * Math.PI, 0.84 * Math.PI);
      ctx.stroke();
    }

    if (outfitId === 'balconette-high') {
      ctx.strokeStyle = 'rgba(78, 44, 0, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(lx - cupRx * 0.62, cupY - cupRy * 0.16);
      ctx.quadraticCurveTo(lx, cupY - cupRy * 0.26, lx + cupRx * 0.58, cupY - cupRy * 0.12);
      ctx.moveTo(lx - 4, cupY - cupRy * 0.22);
      ctx.lineTo(lx - 8, braBotY + 4);
      ctx.moveTo(rx - cupRx * 0.58, cupY - cupRy * 0.12);
      ctx.quadraticCurveTo(rx, cupY - cupRy * 0.26, rx + cupRx * 0.62, cupY - cupRy * 0.16);
      ctx.moveTo(rx + 4, cupY - cupRy * 0.22);
      ctx.lineTo(rx + 8, braBotY + 4);
      ctx.stroke();
    }

    if (outfitId === 'sport-boyshort') {
      ctx.fillStyle = 'rgba(88, 56, 0, 0.34)';
      ctx.fillRect(braL - 10, braBotY - 2, braR - braL + 20, 24);
      ctx.strokeStyle = 'rgba(220, 195, 0, 0.42)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(braL, braBotY - 2);
      ctx.lineTo(braR, braBotY - 2);
      ctx.stroke();
    }

    if (outfitId === 'bandeau-hipster') {
      ctx.strokeStyle = 'rgba(68, 38, 0, 0.42)';
      ctx.lineWidth = 2.0;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 5, braTopY + 22);
        ctx.lineTo(cx + i * 4, braBotY + 4);
        ctx.stroke();
      }
    }

    if (isBraletteLace || outfitId === 'halter-bikini') {
      ctx.strokeStyle = 'rgba(72, 42, 0, 0.4)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(lx, cupY + 4);
      ctx.lineTo(lx - 2, braBotY + 2);
      ctx.moveTo(rx, cupY + 4);
      ctx.lineTo(rx + 2, braBotY + 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(112, 78, 0, 0.28)';
      ctx.fillRect(braL, braBotY - 4, braR - braL, 16);
    }

    ctx.restore();

    if (isLaceOutfit) {
      const goreY = braBotY - 22;
      strokeScallopedLace(lx - cupRx * 0.42, braTopY + 6, lx + cupRx * 0.16, cupY - cupRy * 0.12, cx, goreY, 5.2);
      strokeScallopedLace(cx, goreY, rx - cupRx * 0.16, cupY - cupRy * 0.12, rx + cupRx * 0.42, braTopY + 6, 5.2);
      strokeScallopedLace(braL + 6, braBotY + 5, cx, braBotY + 12, braR - 6, braBotY + 5, 4.6);
    }

    if (outfitId === 'plunge-lace' || outfitId === 'balconette-high' || outfitId === 'tshirt-brief') {
      const bowY = outfitId === 'plunge-lace' ? braBotY - 14 : cupY + cupRy * 0.18;
      ctx.fillStyle = 'rgb(242, 232, 0)';
      ctx.beginPath();
      ctx.arc(cx, bowY, 4.0, 0, Math.PI * 2);
      ctx.fill();
      if (outfitId === 'balconette-high') {
        ctx.strokeStyle = 'rgb(234, 214, 0)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(cx - 7.5, bowY, 5.5, 3.4, -0.25, 0, Math.PI * 2);
        ctx.ellipse(cx + 7.5, bowY, 5.5, 3.4, 0.25, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  } else {
    // BACK VIEW — REALISTIC BRA WING BAND, STRAPS, RACERBACK YOKE, OR HALTER TIE
    const bandMidY = vy(anchors.underband.vCenter);
    const bandH = outfitId === 'sport-boyshort' ? 72 : outfitId === 'halter-bikini' ? 22 : 44;
    const strapL = braL + (braR - braL) * 0.24;
    const strapR = braR - (braR - braL) * 0.24;

    if (outfitId === 'halter-bikini') {
      drawStrap(cx - 20, shoulderY, cx - 8, shoulderY + 26, 7.5);
      drawStrap(cx + 20, shoulderY, cx + 8, shoulderY + 26, 7.5);
    } else if (outfitId === 'sport-boyshort') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(strapL - 14, shoulderY + 6);
      ctx.lineTo(strapL + 14, shoulderY + 6);
      ctx.quadraticCurveTo(cx, shoulderY + 58, strapR - 14, shoulderY + 6);
      ctx.lineTo(strapR + 14, shoulderY + 6);
      ctx.quadraticCurveTo(cx + 38, bandMidY - 36, braR, bandMidY - bandH * 0.45);
      ctx.lineTo(braR, bandMidY + bandH * 0.5);
      ctx.quadraticCurveTo(cx, bandMidY + bandH * 0.56, braL, bandMidY + bandH * 0.5);
      ctx.lineTo(braL, bandMidY - bandH * 0.45);
      ctx.quadraticCurveTo(cx - 38, bandMidY - 36, strapL - 14, shoulderY + 6);
      ctx.closePath();
      fillCylindricalBase(braL, braR, 0);
      strokeEdgeContour(2.6);
      ctx.strokeStyle = 'rgba(218, 195, 0, 0.35)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(braL, bandMidY + bandH * 0.2);
      ctx.lineTo(braR, bandMidY + bandH * 0.2);
      ctx.stroke();
      ctx.restore();
    } else if (outfitId !== 'bandeau-hipster') {
      const wPx = outfitId === 'plunge-lace' ? 7.5 : outfitId === 'balconette-high' ? 11 : 9.5;
      drawStrap(strapL - 8, shoulderY + 12, strapL + 8, bandMidY - bandH * 0.35, wPx);
      drawStrap(strapR + 8, shoulderY + 12, strapR - 8, bandMidY - bandH * 0.35, wPx);
    }

    if (outfitId !== 'sport-boyshort') {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(braL, bandMidY - bandH * 0.68);
      ctx.quadraticCurveTo(strapL + 16, bandMidY - bandH * 0.56, cx, bandMidY - bandH * 0.42);
      ctx.quadraticCurveTo(strapR - 16, bandMidY - bandH * 0.56, braR, bandMidY - bandH * 0.68);
      ctx.lineTo(braR, bandMidY + bandH * 0.46);
      ctx.quadraticCurveTo(cx, bandMidY + bandH * 0.52, braL, bandMidY + bandH * 0.46);
      ctx.closePath();

      fillCylindricalBase(braL, braR, isLaceOutfit ? 0.44 : 0);
      strokeEdgeContour(2.4);
      if (isLaceOutfit) {
        ctx.save();
        ctx.clip();
        paintLaceMotif(braL - 8, bandMidY - bandH, braR - braL + 16, bandH * 2);
        ctx.restore();
        strokeScallopedLace(braL + 4, bandMidY + bandH * 0.46, cx, bandMidY + bandH * 0.52, braR - 4, bandMidY + bandH * 0.46, 4.6);
      }
      ctx.restore();

      if (outfitId === 'halter-bikini') {
        ctx.save();
        ctx.fillStyle = 'rgb(198, 152, 0)';
        ctx.beginPath();
        ctx.ellipse(cx - 16, bandMidY + 2, 15, 7.5, -0.2, 0, Math.PI * 2);
        ctx.ellipse(cx + 16, bandMidY + 2, 15, 7.5, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgb(176, 134, 0)';
        ctx.lineWidth = 6.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 4, bandMidY + 6);
        ctx.quadraticCurveTo(cx - 14, bandMidY + 32, cx - 20, bandMidY + 52);
        ctx.moveTo(cx + 4, bandMidY + 6);
        ctx.quadraticCurveTo(cx + 14, bandMidY + 32, cx + 20, bandMidY + 52);
        ctx.stroke();
        ctx.restore();
      } else if (outfitId !== 'bandeau-hipster') {
        drawBackClasp(cx, bandMidY + 2, bandH * 0.9);
      }
    }
  }

  // =========================================================================
  // 3. LOWER GARMENT — HOURGLASS-TAPERED REALISTIC PANTIES
  // =========================================================================
  ctx.save();
  ctx.beginPath();

  const isHighRise =
    outfitId === 'balconette-high' || outfitId === 'tshirt-brief' || outfitId === 'sport-boyshort';
  // High-rise panties start at the narrower WAIST (wL..wR) and curve smoothly outward to the HIPS (pL..pR)!
  const topLeftX = isHighRise ? wL : pL + 4;
  const topRightX = isHighRise ? wR : pR - 4;

  const crotchHalfW = pW * (outfitId === 'sport-boyshort' ? 0.44 : 0.125);
  const waistDip =
    viewSide === 'front'
      ? outfitId === 'halter-bikini' || outfitId === 'bralette-bikini'
        ? 26
        : isHighRise
          ? 12
          : 20
      : 8;

  if (outfitId === 'sport-boyshort') {
    const sideDrop = pH * 0.76;
    const inseamY = pBotY - pH * 0.2;
    ctx.moveTo(topLeftX, pTopY);
    ctx.quadraticCurveTo(pMidX, pTopY + waistDip * 0.6, topRightX, pTopY);
    ctx.bezierCurveTo(
      topRightX + 10,
      pTopY + sideDrop * 0.32,
      pR + 4,
      pTopY + sideDrop * 0.65,
      pR - 2,
      pTopY + sideDrop,
    );
    ctx.quadraticCurveTo(pMidX + pW * 0.25, pBotY + 6, pMidX + 7, inseamY);
    ctx.lineTo(pMidX - 7, inseamY);
    ctx.quadraticCurveTo(pMidX - pW * 0.25, pBotY + 6, pL + 2, pTopY + sideDrop);
    ctx.bezierCurveTo(
      pL - 4,
      pTopY + sideDrop * 0.65,
      topLeftX - 10,
      pTopY + sideDrop * 0.32,
      topLeftX,
      pTopY,
    );
    ctx.closePath();
  } else if (viewSide === 'front') {
    const sideHeightRatio =
      outfitId === 'balconette-high'
        ? 0.44
        : outfitId === 'tshirt-brief'
          ? 0.38
          : outfitId === 'bandeau-hipster'
            ? 0.3
            : outfitId === 'halter-bikini'
              ? 0.12
              : 0.2;
    const sideDropY = pTopY + pH * sideHeightRatio;
    const legCtrlY =
      outfitId === 'halter-bikini'
        ? pTopY + pH * 0.54
        : isHighRise
          ? pBotY - pH * 0.16
          : pBotY - pH * 0.22;

    ctx.moveTo(topLeftX, pTopY);
    ctx.quadraticCurveTo(pMidX, pTopY + waistDip, topRightX, pTopY);
    ctx.quadraticCurveTo(pR - 2, (pTopY + sideDropY) * 0.55, pR - 4, sideDropY);
    ctx.quadraticCurveTo(pMidX + pW * 0.23, legCtrlY, pMidX + crotchHalfW, pBotY);
    ctx.lineTo(pMidX - crotchHalfW, pBotY);
    ctx.quadraticCurveTo(pMidX - pW * 0.23, legCtrlY, pL + 4, sideDropY);
    ctx.quadraticCurveTo(pL + 2, (pTopY + sideDropY) * 0.55, topLeftX, pTopY);
    ctx.closePath();
  } else {
    const isCheeky = outfitId === 'plunge-lace' || outfitId === 'halter-bikini';
    const isFull = outfitId === 'balconette-high' || outfitId === 'tshirt-brief';
    const sideDropRatio = isFull ? 0.46 : isCheeky ? 0.26 : 0.35;
    const sideDropY = pTopY + pH * sideDropRatio;
    const rearCurveX = isFull ? pW * 0.33 : isCheeky ? pW * 0.16 : pW * 0.25;
    const rearCurveY = isFull ? pBotY - pH * 0.08 : isCheeky ? pTopY + pH * 0.56 : pBotY - pH * 0.18;

    ctx.moveTo(topLeftX, pTopY);
    ctx.quadraticCurveTo(pMidX, pTopY + waistDip, topRightX, pTopY);
    ctx.quadraticCurveTo(pR, (pTopY + sideDropY) * 0.55, pR - 2, sideDropY);
    ctx.quadraticCurveTo(pMidX + rearCurveX, rearCurveY, pMidX + crotchHalfW * 0.9, pBotY);
    ctx.lineTo(pMidX - crotchHalfW * 0.9, pBotY);
    ctx.quadraticCurveTo(pMidX - rearCurveX, rearCurveY, pL + 2, sideDropY);
    ctx.quadraticCurveTo(pL, (pTopY + sideDropY) * 0.55, topLeftX, pTopY);
    ctx.closePath();
  }

  fillCylindricalBase(pL, pR, isLaceOutfit ? 0.4 : 0);
  strokeEdgeContour(2.8);

  ctx.save();
  ctx.clip();

  if (viewSide === 'back') {
    paintDomeShading(ux(anchors.leftZone[0]), vy(anchors.leftZone[1]), cupRx * 1.12, cupRy * 1.22, 0.48);
    paintDomeShading(ux(anchors.rightZone[0]), vy(anchors.rightZone[1]), cupRx * 1.12, cupRy * 1.22, 0.48);
    ctx.strokeStyle = 'rgba(54, 28, 0, 0.44)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pMidX, pTopY + 12);
    ctx.lineTo(pMidX, pBotY);
    ctx.stroke();
  } else {
    paintDomeShading(pMidX, pTopY + pH * 0.42, pW * 0.44, pH * 0.48, 0.34);
  }

  if (isLaceOutfit) {
    paintLaceMotif(pL - 10, pTopY - 8, pW + 20, pH + 20);
  }

  const bandThickness = outfitId === 'sport-boyshort' ? 20 : outfitId === 'balconette-high' ? 12 : 8;
  ctx.fillStyle = 'rgba(116, 84, 0, 0.34)';
  ctx.fillRect(pL - 8, pTopY - 2, pW + 16, bandThickness + waistDip);

  ctx.strokeStyle = 'rgba(226, 196, 0, 0.46)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(topLeftX, pTopY + bandThickness * 0.6);
  ctx.quadraticCurveTo(pMidX, pTopY + waistDip + bandThickness * 0.6, topRightX, pTopY + bandThickness * 0.6);
  ctx.stroke();

  ctx.restore();

  if (isLaceOutfit) {
    const sideDropY = pTopY + pH * (viewSide === 'back' ? 0.26 : 0.2);
    const ctrlX = viewSide === 'back' ? pW * 0.16 : pW * 0.23;
    const ctrlY = viewSide === 'back' ? pTopY + pH * 0.56 : pBotY - pH * 0.22;
    strokeScallopedLace(pL + 4, sideDropY, pMidX - ctrlX, ctrlY, pMidX - crotchHalfW, pBotY, 4.6);
    strokeScallopedLace(pMidX + crotchHalfW, pBotY, pMidX + ctrlX, ctrlY, pR - 4, sideDropY, 4.6);
  }

  ctx.restore();
  return canvas;
}
