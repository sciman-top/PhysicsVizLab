import { describe, expect, it } from 'vitest';
import {
  analyticCoCDiameterCm,
  analyticRightShadowMagnification,
  computeLensPlaneOpenFraction,
  computeSourceTextureLod,
  evaluateCollimatedParallelIrradiance,
  evaluateScreenIrradiance,
  evaluateSourceRadiance,
  exactSolidAngleWeight,
  generateFibonacciDiskSamples,
  isPointOccluded,
  type ApertureOccluder,
} from './apertureIntegration.ts';
import {
  CANDLE_FLAME_MAX_RADIUS_CM,
  F_LED_CHIP_HALF_SIDE_CM,
  HALF_CARD_HEIGHT_CM,
} from './presets.ts';

describe('apertureIntegration — lens-plane open fraction (OCC-09)', () => {
  const R = 4;

  it('OCC-09a: finite-height half-lens card follows circular-segment strip formula exactly', () => {
    const card = (cutEdgeYCm: number) => ({ kind: 'half-lens-top' as const, xCm: 0, cutEdgeYCm });
    expect(computeLensPlaneOpenFraction(R, card(0))).toBeCloseTo(0.5, 12);
    expect(computeLensPlaneOpenFraction(R, card(-R))).toBe(0);
    // Dragging the finite card down so its top edge sits at +2.7 cm (< R = 4) opens the top sliver.
    const topEdge = 2.7;
    const cutForTopSliver = topEdge - HALF_CARD_HEIGHT_CM;
    const topSliver = (Math.acos(topEdge / R) - (topEdge / R) * Math.sqrt(1 - (topEdge / R) ** 2)) / Math.PI;
    expect(computeLensPlaneOpenFraction(R, card(cutForTopSliver))).toBeCloseTo(topSliver, 12);
    expect(computeLensPlaneOpenFraction(R, card(R))).toBe(1);
    expect(computeLensPlaneOpenFraction(R, card(9))).toBe(1);
    // edge at +R/2: open = 1 - (acos(0.5) - 0.5·sqrt(0.75)) / π
    const expected = 1 - (Math.acos(0.5) - 0.5 * Math.sqrt(0.75)) / Math.PI;
    expect(computeLensPlaneOpenFraction(R, card(R / 2))).toBeCloseTo(expected, 12);
    // Monotone on [-R, +R] where the finite 8.2 cm card top edge stays above +R.
    let prev = -1;
    for (let e = -R; e <= R; e += 0.25) {
      const f = computeLensPlaneOpenFraction(R, card(e));
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      prev = f;
    }
    // Bottom card is the mirror image; a missing / non-finite edge means the centred half card.
    expect(computeLensPlaneOpenFraction(R, { kind: 'half-lens-bottom' as const, xCm: 0, cutEdgeYCm: R / 2 })).toBeCloseTo(1 - expected, 12);
    expect(computeLensPlaneOpenFraction(R, { kind: 'half-lens-top' as const, xCm: 0 })).toBeCloseTo(0.5, 12);
    expect(computeLensPlaneOpenFraction(R, card(Number.NaN))).toBeCloseTo(0.5, 12);
  });

  it('OCC-09c: radiometric flux conservation scales in-focus irradiance proportionally to aperture area (R^2)', () => {
    const r4 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 2 },
      samples: generateFibonacciDiskSamples(256),
    });
    const r2 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 2,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 2 },
      samples: generateFibonacciDiskSamples(256),
    });
    // Halving lens radius reduces collecting area by 4× (tiny cos^4 edge correction makes ratio ≈ 0.25–0.26).
    const ratio = r2.irradiance / r4.irradiance;
    expect(ratio).toBeGreaterThan(0.24);
    expect(ratio).toBeLessThan(0.27);
  });

  it('OCC-09b: degenerate inputs and the "1"-plate agree with the isPointOccluded truth on the lens disk', () => {
    expect(computeLensPlaneOpenFraction(R, { kind: 'none' })).toBe(1);
    expect(computeLensPlaneOpenFraction(0, { kind: 'half-lens-top', xCm: 0 })).toBe(0);
    expect(computeLensPlaneOpenFraction(Number.NaN, { kind: 'one-shape', xCm: 0 })).toBe(0);
    const one = computeLensPlaneOpenFraction(R, { kind: 'one-shape', xCm: 0, centerYCm: 0.4 }, 0.3);
    // Window r = 2.65 minus stem ≈ 20 cm² of the 50.3 cm² lens.
    expect(one).toBeGreaterThan(0.3);
    expect(one).toBeLessThan(0.6);
    // Brute force on a fine Cartesian grid over the same disk.
    const n = 1600;
    let open = 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        const y = -R + ((i + 0.5) / n) * 2 * R;
        const z = -R + ((k + 0.5) / n) * 2 * R;
        if (y * y + z * z > R * R) continue;
        total++;
        if (!isPointOccluded({ kind: 'one-shape', xCm: 0, centerYCm: 0.4 }, 0.3 + y, z)) open++;
      }
    }
    expect(Math.abs(one - open / total)).toBeLessThan(0.02);
  });
});

describe('apertureIntegration — Section 3: Backward aperture integration, solid angle & occlusion (OCC-01~08)', () => {
  const samples144 = generateFibonacciDiskSamples(144);
  const samples512 = generateFibonacciDiskSamples(512);

  it('OCC-01: u = f = 10, small disk source r_src = 0.50 cm, x_s = 20 -> FWHM radius = 4.0 ± 0.2 cm', () => {
    const center = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 10,
      screenXCm: 20,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
      samples: samples512,
    });
    expect(center.irradiance).toBeGreaterThan(0);

    // Scan radially along +y to find half-maximum radius (integer steps to avoid float drift)
    const halfMax = 0.5 * center.irradiance;
    let fwhmRadius = 0;
    for (let k = 0; k <= 120; k++) {
      const y = k * 0.05;
      const val = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 10,
        screenXCm: 20,
        screenYCm: y,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
        samples: samples512,
      }).irradiance;
      if (val >= halfMax) {
        fwhmRadius = y;
      }
    }
    expect(Math.abs(fwhmRadius - 4.0)).toBeLessThanOrEqual(0.2);
  });

  it('OCC-02: extended source u = f = 10, h = 3.0, x_s = 20 -> envelope half-height = 10.0 ± 0.2; analytic CoC at u=20, x_s=30 -> 4.0 cm', () => {
    expect(analyticCoCDiameterCm(4, 30, 20)).toBeCloseTo(4.0, 6);

    let maxLitY = 0;
    for (let k = 0; k <= 110; k++) {
      const y = k * 0.1;
      const res = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 10,
        screenXCm: 20,
        screenYCm: y,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
        samples: samples512,
      });
      if (res.hitFraction > 0) {
        maxLitY = y;
      }
    }
    expect(Math.abs(maxLitY - 10.0)).toBeLessThanOrEqual(0.2);
  });

  it('OCC-03: Preset A half-lens occlusion preserves complete image at 0.50 ± 0.03 relative transmittance', () => {
    const full = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: -1.95,
      screenZCm: -0.9,
      lensRadiusCm: 4,
      source: { kind: 'f-led' },
      samples: samples144,
    });
    const half = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: -1.95,
      screenZCm: -0.9,
      lensRadiusCm: 4,
      source: { kind: 'f-led' },
      occluder: { kind: 'half-lens-top', xCm: 0 },
      samples: samples144,
    });

    expect(full.irradiance).toBeGreaterThan(0);
    expect(half.openApertureFraction).toBeCloseTo(0.5, 1);
    const ratio = half.irradiance / full.irradiance;
    expect(Math.abs(ratio - 0.5)).toBeLessThanOrEqual(0.03);
  });

  it('OCC-04: Preset B1 (u_source=16, D=12, u_occ=15, x_s=30) — unvignetted |y_s|<=6, conjugate hit y_o=-0.5*y_s (std<1e-6), 2x inverted sharp shadow', () => {
    const occluder: ApertureOccluder = { kind: 'one-shape', xCm: -15 };
    for (const ys of [-6, -3, 0, 3, 6]) {
      // Unoccluded check for vignetting-free background
      const bg = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 16,
        screenXCm: 30,
        screenYCm: ys,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 6 },
        samples: samples144,
      });
      expect(bg.hitFraction).toBe(1);

      // Occluder hit sharpness check
      const withOcc = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 16,
        screenXCm: 30,
        screenYCm: ys,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 6 },
        occluder,
        samples: samples144,
      });
      expect(withOcc.meanOccluderHitYCm).toBeCloseTo(-0.5 * ys, 6);
      expect(withOcc.occluderHitYStdCm!).toBeLessThan(1e-6);
    }

    // Center of "1" stem (y_o=0, z_o=0) casts completely black shadow at (y_s=0, z_s=0),
    // and top of "1" stem (y_o=+1.9) maps to inverted y_s=-3.8 (2x magnified)
    const stemShadow = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 16,
      screenXCm: 30,
      screenYCm: -3.8,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 6 },
      occluder,
      samples: samples144,
    });
    expect(stemShadow.irradiance).toBe(0);
  });

  it('OCC-05: u_source=40, D=20, u_occ=30, x_s=15 — unvignetted |y_s|<=3, conjugate hit y_o=-2.0*y_s, 0.5x inverted sharp shadow', () => {
    const occluder: ApertureOccluder = { kind: 'one-shape', xCm: -30 };
    for (const ys of [-3, 0, 3]) {
      const bg = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 40,
        screenXCm: 15,
        screenYCm: ys,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 10 },
        samples: samples144,
      });
      expect(bg.hitFraction).toBe(1);

      const withOcc = evaluateScreenIrradiance({
        focalLengthCm: 10,
        objectDistanceCm: 40,
        screenXCm: 15,
        screenYCm: ys,
        screenZCm: 0,
        lensRadiusCm: 4,
        source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 10 },
        occluder,
        samples: samples144,
      });
      expect(withOcc.meanOccluderHitYCm).toBeCloseTo(-2.0 * ys, 6);
      expect(withOcc.occluderHitYStdCm!).toBeLessThan(1e-6);
    }

    // Top of "1" stem (y_o=+1.8) maps to inverted 0.5x y_s=-0.9
    const shadow = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 40,
      screenXCm: 15,
      screenYCm: -0.9,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 10 },
      occluder,
      samples: samples144,
    });
    expect(shadow.irradiance).toBe(0);
  });

  it('OCC-06: right-side non-singular occlusion (u=20 -> v=20) matches M_shadow = (1-x_s/v)/(1-x_o/v) = {+0.5, +3.0, -1.0}', () => {
    expect(analyticRightShadowMagnification(20, 10, 15)).toBeCloseTo(0.5, 6);
    expect(analyticRightShadowMagnification(20, 25, 35)).toBeCloseTo(3.0, 6);
    expect(analyticRightShadowMagnification(20, 10, 30)).toBeCloseTo(-1.0, 6);
    expect(analyticRightShadowMagnification(20, 20, 30)).toBeNull();

    // Verify inverted shadow at x_o = 10, x_s = 30 (M = -1.0) using off-axis disk occluder at y_o = +1.0 -> shadow at y_s = -1.0
    const offAxisOcc: ApertureOccluder = {
      kind: 'disk',
      xCm: 10,
      centerYCm: 1.0,
      centerZCm: 0,
      radiusCm: 0.4,
    };
    const invertedSpot = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: -1.0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.2 },
      occluder: offAxisOcc,
      samples: samples144,
    });
    const unblockedSpot = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: 1.0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.2 },
      occluder: offAxisOcc,
      samples: samples144,
    });
    expect(invertedSpot.irradiance).toBe(0);
    expect(unblockedSpot.irradiance).toBeGreaterThan(0);
  });

  it('OCC-07: special image-plane per-ray occlusion (x_o=v, x_s=v, x_o=x_s)', () => {
    // a) x_o = v = 20, x_s = 30 with extended source (r = 3.0) and central disk occluder (r = 1.5 > R_lens*(x_s-v)/x_s = 1.333)
    const occAtV: ApertureOccluder = { kind: 'disk', xCm: 20, centerYCm: 0, centerZCm: 0, radiusCm: 1.5 };
    const centerA = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      occluder: occAtV,
      samples: samples144,
    });
    const edgeABase = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: 4.0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      samples: samples144,
    });
    const edgeAOcc = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: 4.0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      occluder: occAtV,
      samples: samples144,
    });
    expect(centerA.irradiance).toBe(0);
    expect(edgeAOcc.irradiance / edgeABase.irradiance).toBeGreaterThan(0.8);

    // b) x_o = 10, x_s = v = 20 -> large occluder dims image point by >= 30% without cutting out only half the object
    const occMid: ApertureOccluder = { kind: 'disk', xCm: 10, centerYCm: 0, centerZCm: 0, radiusCm: 1.5 };
    const baseB = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      samples: samples144,
    });
    const occB = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      occluder: occMid,
      samples: samples144,
    });
    expect(1 - occB.irradiance / baseB.irradiance).toBeGreaterThanOrEqual(0.3);

    // c) x_o = x_s = 25 -> 1:1 physical blocking on the screen
    const occOnScreen: ApertureOccluder = { kind: 'disk', xCm: 25, centerYCm: 1.5, centerZCm: 0, radiusCm: 0.8 };
    const insideC = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 25,
      screenYCm: 1.5,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 3.0 },
      occluder: occOnScreen,
      samples: samples144,
    });
    expect(insideC.irradiance).toBe(0);
  });

  it('OCC-08: exact geometric form-factor weight, collimated/post-focus decay ratios, and B3 parallel focal-area integral', () => {
    // a) Exact form-factor ratio (cosθ_lens·cosθ_screen/d²) at x_s = 15, corner (8, 8) vs center (0, 0):
    //    (x_s² / (x_s²+128)²) / (x_s² / x_s⁴) = x_s⁴ / (x_s²+128)² = 225² / 353² = 0.40625
    const wCenter = exactSolidAngleWeight(15, 0, 0, 0, 0, 20);
    const wCorner = exactSolidAngleWeight(15, 8, 8, 0, 0, 20);
    expect(Math.abs(wCorner / wCenter - 0.40625)).toBeLessThanOrEqual(0.001);

    // b) u = f = 10, r_src = 0.50 cm -> axial irradiance at x_s = 15 vs 30 ratio = 1.00 ± 0.05
    const denseSamples = generateFibonacciDiskSamples(512);
    const col15 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 10,
      screenXCm: 15,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
      samples: denseSamples,
    });
    const col30 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 10,
      screenXCm: 30,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
      samples: denseSamples,
    });
    expect(Math.abs(col30.irradiance / col15.irradiance - 1.0)).toBeLessThanOrEqual(0.05);

    // Post-real-image decay (u = 20 -> v = 20): x_s = 30 vs x_s = 40 -> ((30-20)/(40-20))^2 = 0.25 ± 0.03
    const post30 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 30,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
      samples: denseSamples,
    });
    const post40 = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 40,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'disk', centerYCm: 0, centerZCm: 0, radiusCm: 0.5 },
      samples: denseSamples,
    });
    expect(Math.abs(post40.irradiance / post30.irradiance - 0.25)).toBeLessThanOrEqual(0.03);

    // c) Preset B3 collimated parallel beam: x_s in {5, 15, 20, 30} -> M in {+0.5, -0.5, -1, -2}
    const b3Expected = [
      { xs: 5, M: 0.5 },
      { xs: 15, M: -0.5 },
      { xs: 20, M: -1.0 },
      { xs: 30, M: -2.0 },
    ];
    for (const c of b3Expected) {
      const r1 = evaluateCollimatedParallelIrradiance({
        focalLengthCm: 10,
        screenXCm: c.xs,
        screenYCm: 0,
        screenZCm: 0,
        lensRadiusCm: 4,
        occluder: { kind: 'one-shape', xCm: -10 },
      });
      const r2 = evaluateCollimatedParallelIrradiance({
        focalLengthCm: 10,
        screenXCm: c.xs,
        screenYCm: 0,
        screenZCm: 0,
        lensRadiusCm: 4,
        occluder: { kind: 'one-shape', xCm: -30 },
      });
      expect(r1.magnification).toBeCloseTo(c.M, 6);
      expect(r1.irradiance).toBe(r2.irradiance); // Independent of u_occ
    }

    // At x_s = f = 10 with disk occluder radius 2.0 inside lens radius 4.0:
    // Open fraction = 1 - (2/4)^2 = 0.75
    const focalRes = evaluateCollimatedParallelIrradiance({
      focalLengthCm: 10,
      screenXCm: 10,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      occluder: { kind: 'disk', xCm: -10, centerYCm: 0, centerZCm: 0, radiusCm: 2.0 },
      focalAreaSampleCount: 1024,
    });
    expect(focalRes.isFocalPlane).toBe(true);
    expect(Math.abs(focalRes.focalOpenApertureFraction! - 0.75)).toBeLessThan(0.02);
    expect(Math.abs(focalRes.irradiance - 0.75)).toBeLessThan(0.02);

    // Mipmap LOD sanity check (K = 0 -> lod = 0; defocused -> bounded in [0, 6])
    expect(computeSourceTextureLod(20, 10, 20, 4, 144)).toBe(0);
    const lodDefocus = computeSourceTextureLod(20, 10, 40, 4, 96);
    expect(lodDefocus).toBeGreaterThan(0);
    expect(lodDefocus).toBeLessThanOrEqual(6);

    // Collimated focal-plane occluder X position semantics:
    // 1) Behind screen (x_o = 15 > f = 10) cannot block rays arriving at x_s = f = 10 -> openFrac = 1
    const occBehind = evaluateCollimatedParallelIrradiance({
      focalLengthCm: 10,
      screenXCm: 10,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      occluder: { kind: 'disk', xCm: 15, centerYCm: 0, centerZCm: 0, radiusCm: 2.0 },
    });
    expect(occBehind.focalOpenApertureFraction).toBe(1);

    // 2) Halfway to focus (x_o = 5 = f/2): converging beam shrinks to radius 2.0 cm, so a radius 2.0 cm disk blocks 100%
    const occHalfway = evaluateCollimatedParallelIrradiance({
      focalLengthCm: 10,
      screenXCm: 10,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      occluder: { kind: 'disk', xCm: 5, centerYCm: 0, centerZCm: 0, radiusCm: 2.0 },
    });
    expect(occHalfway.focalOpenApertureFraction).toBe(0);

    // 3) Defensive zero/NaN guards return finite zero instead of NaN
    expect(generateFibonacciDiskSamples(Number.NaN).length).toBe(1);
    expect(computeSourceTextureLod(20, 0, 0, 4, Number.NaN)).toBe(0);
    expect(analyticRightShadowMagnification(0, 10, 20)).toBeNull();

    // 4) Unified ONE_OCCLUDER_SPEC single source of truth (perforated plate + circular window + stem + +z serif)
    const oneOcc: ApertureOccluder = { kind: 'one-shape', xCm: -15 };
    expect(isPointOccluded(oneOcc, 0, 0)).toBe(true); // stem center
    expect(isPointOccluded(oneOcc, 1.9, 0)).toBe(true); // upper stem (OCC-04)
    expect(isPointOccluded(oneOcc, 1.5, 0.6)).toBe(true); // +z top-left serif hook
    expect(isPointOccluded(oneOcc, 0, 1.5)).toBe(false); // open window area
    expect(isPointOccluded(oneOcc, 3.2, 0)).toBe(true); // opaque black plate outside 2.65 cm hole
    expect(isPointOccluded(oneOcc, 6.5, 0)).toBe(false); // outside 12.4 x 12.4 cm plate
  });

  it('OCC-10: numerical robustness guards (C-1/H-2/M-1/M-2) block NaN/Infinity/negative leaks and honor cutEdgeYCm & CANDLE_FLAME_MAX_RADIUS_CM', () => {
    // [C-1] evaluateCollimatedParallelIrradiance guards ys/zs/lensOffsetY and clamps threshold
    for (const bad of [
      { screenYCm: Number.NaN, screenZCm: 0, lensOffsetYCm: 0 },
      { screenYCm: 0, screenZCm: Number.POSITIVE_INFINITY, lensOffsetYCm: 0 },
      { screenYCm: 0, screenZCm: 0, lensOffsetYCm: Number.NaN },
    ]) {
      const r = evaluateCollimatedParallelIrradiance({
        focalLengthCm: 10,
        screenXCm: 20,
        lensRadiusCm: 4,
        ...bad,
      });
      expect(r.irradiance).toBe(0);
      expect(r.magnification).toBe(0);
      expect(r.isFocalPlane).toBe(false);
    }
    const negThresh = evaluateCollimatedParallelIrradiance({
      focalLengthCm: 10,
      screenXCm: 10,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      focalPixelThresholdCm: -5,
    });
    expect(negThresh.isFocalPlane).toBe(true);
    expect(Number.isFinite(negThresh.irradiance)).toBe(true);
    const nanThresh = evaluateCollimatedParallelIrradiance({
      focalLengthCm: 10,
      screenXCm: 10,
      screenYCm: 0,
      screenZCm: 0,
      lensRadiusCm: 4,
      focalPixelThresholdCm: Number.NaN,
    });
    expect(nanThresh.isFocalPlane).toBe(true);
    expect(nanThresh.irradiance).toBe(1);

    // [H-2] isPointOccluded honors cutEdgeYCm on half-lens-top and half-lens-bottom
    expect(isPointOccluded({ kind: 'half-lens-top', xCm: 0, cutEdgeYCm: 1.5 }, 1.0, 0)).toBe(false);
    expect(isPointOccluded({ kind: 'half-lens-top', xCm: 0, cutEdgeYCm: 1.5 }, 1.6, 0)).toBe(true);
    expect(isPointOccluded({ kind: 'half-lens-bottom', xCm: 0, cutEdgeYCm: -1.5 }, -1.0, 0)).toBe(false);
    expect(isPointOccluded({ kind: 'half-lens-bottom', xCm: 0, cutEdgeYCm: -1.5 }, -1.6, 0)).toBe(true);

    // [M-1] Candle default halfWidthCm uses CANDLE_FLAME_MAX_RADIUS_CM (0.58 cm)
    const candleSrc = { kind: 'candle' as const, flameBottomYCm: 0, flameHeightCm: 3.2 };
    expect(evaluateSourceRadiance(candleSrc, 1.6, 0.45)).toBeGreaterThan(0);
    expect(evaluateSourceRadiance(candleSrc, 1.6, CANDLE_FLAME_MAX_RADIUS_CM + 0.05)).toBe(0);

    // [M-2] analyticCoCDiameterCm, exactSolidAngleWeight, computeSourceTextureLod, evaluateScreenIrradiance finite & non-negative guards
    expect(analyticCoCDiameterCm(-4, 30, 20)).toBe(0);
    expect(analyticCoCDiameterCm(Number.NaN, 30, 20)).toBe(0);
    expect(analyticCoCDiameterCm(4, Number.NaN, 20)).toBe(0);
    // Collimated limit v -> ±Infinity (u = f): spot diameter equals full lens diameter 2*R; NaN/0 still throw RangeError
    expect(analyticCoCDiameterCm(4, 30, Number.POSITIVE_INFINITY)).toBeCloseTo(8, 12);
    expect(analyticCoCDiameterCm(4, 30, Number.NEGATIVE_INFINITY)).toBeCloseTo(8, 12);
    expect(analyticCoCDiameterCm(-4, 30, Number.POSITIVE_INFINITY)).toBe(0);
    expect(() => analyticCoCDiameterCm(4, 30, Number.NaN)).toThrow(RangeError);
    expect(() => analyticCoCDiameterCm(4, 30, 0)).toThrow(RangeError);
    expect(exactSolidAngleWeight(Number.NaN, 0, 0, 0, 0, 20)).toBe(0);
    expect(exactSolidAngleWeight(15, Number.POSITIVE_INFINITY, 0, 0, 0, 20)).toBe(0);
    expect(computeSourceTextureLod(20, 10, 40, -4, 96)).toBe(0);
    expect(computeSourceTextureLod(20, 10, 40, 4, 96, Number.NaN, 24, 6)).toBe(0);
    expect(computeSourceTextureLod(20, 10, 40, 4, 96, 256, Number.NaN, 6)).toBe(0);
    expect(computeSourceTextureLod(20, 10, 40, 4, 96, 256, 24, Number.NaN)).toBe(0);
    expect(computeSourceTextureLod(20, 10, 40, 4, 96, 256, 24, -1)).toBe(0);

    const badScreen = evaluateScreenIrradiance({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      screenXCm: 20,
      screenYCm: Number.NaN,
      screenZCm: 0,
      lensRadiusCm: 4,
      source: { kind: 'f-led' },
    });
    expect(badScreen.irradiance).toBe(0);
    expect(badScreen.hitFraction).toBe(0);

    // Regression: large-aperture sampling fallback (lensRadiusCm > 4.6) with lensOffsetYCm !== 0
    // uses lens-local frame for half-lens-top card, matching centered lens with identical cutEdgeYCm
    const halfCard = { kind: 'half-lens-top' as const, xCm: 0, cutEdgeYCm: 0 };
    const largeCentered = computeLensPlaneOpenFraction(5.5, halfCard, 0);
    const largeShifted = computeLensPlaneOpenFraction(5.5, halfCard, 2.0);
    expect(largeShifted).toBeCloseTo(largeCentered, 10);

    // Custom square cardSizeCm (4 × 4 cm on R = 5 cm lens): blocks |z| <= 2, y ∈ [0, 4],
    // leaving lateral & upper aperture open (analytic area = 16 cm² out of π*25 ≈ 78.54 cm² -> open ≈ 0.796)
    const smallSquare = { kind: 'half-lens-top' as const, xCm: 0, cutEdgeYCm: 0, cardSizeCm: 4.0 };
    expect(isPointOccluded(smallSquare, 2.0, 1.5)).toBe(true);
    expect(isPointOccluded(smallSquare, 2.0, 2.5)).toBe(false);
    expect(isPointOccluded(smallSquare, 4.5, 0.0)).toBe(false);
    const smallOpen = computeLensPlaneOpenFraction(5.0, smallSquare, 0);
    expect(smallOpen).toBeCloseTo(1 - 16 / (Math.PI * 25), 2);

    // [2-M7] F-LED chip radiance uses square-box predicate matching GPU/3D (half-side = F_LED_CHIP_HALF_SIDE_CM)
    const fLedSrc = { kind: 'f-led' as const };
    // Corner inside square box (dy = dz = 0.15 -> r ≈ 0.212 > 0.14, but |dy|, |dz| <= 0.165)
    expect(evaluateSourceRadiance(fLedSrc, 0.2 + 0.15, 0.9 + 0.15)).toBe(1);
    expect(evaluateSourceRadiance(fLedSrc, 0.2 + F_LED_CHIP_HALF_SIDE_CM + 0.005, 0.9)).toBe(0);
    expect(evaluateSourceRadiance(fLedSrc, 0.2, 0.9 + F_LED_CHIP_HALF_SIDE_CM + 0.005)).toBe(0);
  });
});
