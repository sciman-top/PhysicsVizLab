import { describe, expect, it } from 'vitest';
import {
  buildVolumetricBeamPlan,
  clampOccluderXCm,
  computeAttachedOccluderVisualXCm,
  computeHalfCardUmbraGeometry,
  computeSpatialPointOpenFraction,
  evaluateSpatialImageUmbraClip,
  getOccluderBlockedYIntervals,
  resolveEffectiveOpticalOccluderXCm,
  resolveIncidentOccluderVisualXCm,
  splitIntervalByBlockers,
  type VolumetricBeamSlice,
} from './occlusionModel.ts';
import { ONE_OCCLUDER_SPEC } from './presets.ts';

function assertSlicesWellFormed(slices: readonly VolumetricBeamSlice[]) {
  expect(slices.length).toBeGreaterThan(0);
  for (const s of slices) {
    expect(Number.isFinite(s.xA)).toBe(true);
    expect(Number.isFinite(s.xB)).toBe(true);
    expect(s.xB).toBeGreaterThan(s.xA - 1e-6);
    expect(s.rFullA).toBeGreaterThanOrEqual(0.04);
    expect(s.rFullB).toBeGreaterThanOrEqual(0.04);
    expect(s.yTopA).toBeGreaterThanOrEqual(s.yBotA - 1e-6);
    expect(s.yTopB).toBeGreaterThanOrEqual(s.yBotB - 1e-6);
    expect(s.opacity).toBeGreaterThan(0);
    expect(s.opacity).toBeLessThanOrEqual(0.3);
  }
}

describe('occlusionModel single source of truth', () => {
  it('computes attached half-card visual X strictly in front of curved lens glass', () => {
    const xF10 = computeAttachedOccluderVisualXCm(4.0, 10.0);
    const xF6 = computeAttachedOccluderVisualXCm(4.0, 6.0);
    expect(xF10).toBeLessThan(-0.7);
    expect(xF6).toBeLessThan(xF10); // shorter focal length -> thicker lens sag -> further left
  });

  it('splits intervals cleanly with overlapping and out-of-range blockers', () => {
    const res = splitIntervalByBlockers(-4, 4, [
      [-6, -2],
      [0, 1.5],
      [1.2, 2.5],
    ]);
    expect(res.passing).toEqual([
      [-2, 0],
      [2.5, 4],
    ]);
    expect(res.blocked).toEqual([
      [-4, -2],
      [0, 2.5],
    ]);
  });

  it('terminates small-card umbra at finite apex xApex with convex 3-vertex triangle', () => {
    // 5.0 cm card centered at x = -8 cm in front of R = 4.0 cm lens (diameter 8.0 cm)
    // xApex = 2 * R * xOcc / (2 * R - cardSize) = 8 * (-8) / (8 - 5) = -64 / 3 ≈ -21.333 cm
    const g = computeHalfCardUmbraGeometry({
      occluderMode: 1,
      occluderXCm: -8,
      occluderOffsetYCm: -2.5,
      occluderCardSizeCm: 5.0,
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
    });
    expect(g.active).toBe(true);
    expect(g.hasFiniteApex).toBe(true);
    expect(g.xApexCm).toBeCloseTo(-64 / 3, 4);
    expect(g.polygon2D.length).toBe(3);
    expect(g.endLower.x).toBeCloseTo(g.xApexCm, 3);
    expect(g.endUpper.x).toBeCloseTo(g.xApexCm, 3);
    expect(g.endLower.y).toBeCloseTo(g.endUpper.y, 3);
  });

  it('does not clip spatial image when small card umbra closes before object or allows horizontal bypass', () => {
    // Candle at u = 28 cm, 5.0 cm card at x = -8 cm (umbra apex is at -21.33 cm, so object is outside umbra)
    const clipOutside = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -8,
      occluderOffsetYCm: -2.5,
      occluderCardSizeCm: 5.0,
      objectDistanceCm: 28,
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      signedMagnification: -0.55,
      srcMinYCm: -1,
      srcMaxYCm: 3.5,
    });
    expect(clipOutside.isFullyOccluded).toBe(false);
    expect(clipOutside.clipActive).toBe(false);

    // Large 12 cm card at x = -15 cm covering y >= 0 with candle flame [-1, 3.5]: upper flame is in umbra
    const clipPartial = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -15,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 12.0,
      objectDistanceCm: 30,
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      signedMagnification: -0.5,
      srcMinYCm: -1,
      srcMaxYCm: 4.5,
    });
    expect(clipPartial.isFullyOccluded).toBe(false);
    expect(clipPartial.clipActive).toBe(true);
  });

  it('aligns attached baffle incident cutoff with visual front face across all three source kinds', () => {
    const expectedStopX = computeAttachedOccluderVisualXCm(4.0, 10.0);

    const col = buildVolumetricBeamPlan({
      source: { kind: 'collimated', xStartCm: -64 },
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 1,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(col);
    expect(col[0]!.xB).toBeCloseTo(expectedStopX, 4);

    const disk = buildVolumetricBeamPlan({
      source: { kind: 'extended-disk', objectDistanceCm: 25, sourceYCm: 0, sourceRadiusCm: 4.0 },
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 1,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(disk);
    expect(disk[0]!.xB).toBeCloseTo(expectedStopX, 4);

    const pt = buildVolumetricBeamPlan({
      source: { kind: 'point', objectDistanceCm: 25, sourceYCm: 2.0 },
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 1,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(pt);
    expect(pt[0]!.xB).toBeCloseTo(expectedStopX, 4);
  });

  it('evaluates attached half-card passing aperture strictly at x = 0 without parallax shrinkage', () => {
    // Near object with tall source: visualOccX is significantly negative (-2.54 cm),
    // but optical cutoff at lens plane x = 0 must still pass the full lower half [-4.5, 0].
    const pt = buildVolumetricBeamPlan({
      source: { kind: 'point', objectDistanceCm: 4, sourceYCm: 3.35 },
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      focalLengthCm: 5,
      screenXCm: 20,
      occluderMode: 1,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(pt);
    const refracted = pt.find((s) => Math.abs(s.xA) < 1e-4 && s.xB > 1);
    expect(refracted).toBeDefined();
    expect(refracted!.yTopA).toBeCloseTo(0, 3);
    expect(refracted!.yBotA).toBeCloseTo(-4.5, 3);
  });

  it('never extends unoccluded point beam past screenXCm when real focus lies slightly behind screen', () => {
    // f=10, u=25.1 -> v=16.6225 cm, screen at 16.5 cm (0 < v - screenX <= 0.15)
    const pt = buildVolumetricBeamPlan({
      source: { kind: 'point', objectDistanceCm: 25.1, sourceYCm: 0 },
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 16.5,
      occluderMode: 0,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(pt);
    for (const s of pt) {
      expect(s.xB).toBeLessThanOrEqual(16.5 + 1e-6);
    }
  });

  it('keeps extended-disk incident cone full width up to left "1"-screen before narrowing to aperture', () => {
    const slices = buildVolumetricBeamPlan({
      source: { kind: 'extended-disk', objectDistanceCm: 25, sourceYCm: 0, sourceRadiusCm: 4.0 },
      lensRadiusCm: 4.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 2,
      occluderXCm: -10,
      occluderOffsetYCm: 0,
    });
    assertSlicesWellFormed(slices);
    // First slice: source (-25) -> occluder (-10) keeps full unoccluded envelope (> holeRadiusCm 2.65)
    expect(slices[0]!.xA).toBeCloseTo(-25, 4);
    expect(slices[0]!.xB).toBeCloseTo(-10, 4);
    expect(slices[0]!.rFullB).toBeGreaterThan(ONE_OCCLUDER_SPEC.holeRadiusCm + 0.8);
    // Second slice: occluder (-10) -> lens (0) narrows through the circular aperture
    expect(slices[1]!.xA).toBeCloseTo(-10, 4);
    expect(slices[1]!.rFullA).toBeLessThanOrEqual(ONE_OCCLUDER_SPEC.holeRadiusCm + 0.05);
  });

  it('produces well-formed slices across the full matrix of sources x occluder modes x positions', () => {
    const sources = [
      { kind: 'collimated' as const, xStartCm: -64 },
      { kind: 'point' as const, objectDistanceCm: 25, sourceYCm: 2.5 },
      { kind: 'point' as const, objectDistanceCm: 8, sourceYCm: 1.5 }, // virtual image u < f
      { kind: 'extended-disk' as const, objectDistanceCm: 25, sourceYCm: 0, sourceRadiusCm: 4.0 },
    ];
    const modes = [0, 1, 2];
    const xs = [-15, -0.2, 0, 5, 10, 15];
    const offsets = [-2.5, 0, 1.5];

    for (const source of sources) {
      for (const occluderMode of modes) {
        for (const occluderXCm of xs) {
          for (const occluderOffsetYCm of offsets) {
            const slices = buildVolumetricBeamPlan({
              source,
              lensRadiusCm: 4.0,
              lensOffsetYCm: 0,
              focalLengthCm: 10,
              screenXCm: 25,
              occluderMode,
              occluderXCm,
              occluderOffsetYCm,
              occluderCardSizeCm: 6.0,
            });
            // All slices returned must be geometrically valid (zero NaN, zero inverted X/Y)
            for (const s of slices) {
              expect(Number.isFinite(s.xA) && Number.isFinite(s.xB)).toBe(true);
              expect(s.xB).toBeGreaterThanOrEqual(s.xA - 1e-6);
              expect(s.yTopA).toBeGreaterThanOrEqual(s.yBotA - 1e-6);
              expect(s.yTopB).toBeGreaterThanOrEqual(s.yBotB - 1e-6);
            }
          }
        }
      }
    }
  });

  it('returns expected blocked intervals for mode 1 and mode 2', () => {
    expect(getOccluderBlockedYIntervals(0, 0, 0)).toEqual([]);
    expect(getOccluderBlockedYIntervals(1, -1, 2, 5)).toEqual([[1, 6]]);
    expect(getOccluderBlockedYIntervals(2, 0.5, 0)).toEqual([
      [0.5 - ONE_OCCLUDER_SPEC.plateHalfHeightCm, 0.5 - ONE_OCCLUDER_SPEC.holeRadiusCm],
      [0.5 + ONE_OCCLUDER_SPEC.holeRadiusCm, 0.5 + ONE_OCCLUDER_SPEC.plateHalfHeightCm],
    ]);
  });

  it('keeps incident half-card visual X monotonically non-decreasing without jump across -0.5 cm', () => {
    const attachedX = computeAttachedOccluderVisualXCm(5.0, 10.0);
    const xs = [-10, -3, -2, -1, -0.6, -0.5, -0.2, 0];
    const vis = xs.map((x) => resolveIncidentOccluderVisualXCm(1, x, 5.0, 10.0, -30));
    for (let i = 1; i < vis.length; i++) {
      expect(vis[i]!).toBeGreaterThanOrEqual(vis[i - 1]! - 1e-9);
    }
    // Never penetrates glass sag for any x in [-1.5, 0]
    expect(resolveIncidentOccluderVisualXCm(1, -0.6, 5.0, 10.0, -30)).toBeCloseTo(attachedX, 6);
    expect(resolveIncidentOccluderVisualXCm(1, 0, 5.0, 10.0, -30)).toBeCloseTo(attachedX, 6);
  });

  it('clamps occluder X consistently for collimated light, removed screen, and shifted lens', () => {
    // Removed screen lets right-side 1-screen travel beyond old screenDistanceCm up to rail safe max
    expect(
      clampOccluderXCm({
        occluderMode: 2,
        occluderXCm: 32,
        objectDistanceCm: 20,
        screenDistanceCm: 16.5,
        screenRemoved: true,
        collimatedParallel: false,
        lensXCm: 0,
      }),
    ).toBe(32);

    // Collimated + shifted lens (-10) keeps local occluder X inside safe rail (world >= -48 => local >= -38)
    expect(
      clampOccluderXCm({
        occluderMode: 2,
        occluderXCm: -45,
        objectDistanceCm: 10,
        screenDistanceCm: 20,
        screenRemoved: false,
        collimatedParallel: true,
        lensXCm: -10,
      }),
    ).toBe(-38);

    // Collimated + mode 1 half-card is not artificially trapped by hidden objectDistanceCm = 6
    expect(
      clampOccluderXCm({
        occluderMode: 1,
        occluderXCm: -20,
        objectDistanceCm: 6,
        screenDistanceCm: 20,
        screenRemoved: false,
        collimatedParallel: true,
        lensXCm: 0,
      }),
    ).toBe(-20);
  });

  it('blocks collimated and point beams when right-side "1"-screen stem sits directly on focal/image point', () => {
    const colAtF = buildVolumetricBeamPlan({
      source: { kind: 'collimated', xStartCm: -64 },
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 2,
      occluderXCm: 10,
      occluderOffsetYCm: 0,
    });
    expect(Math.max(...colAtF.map((s) => s.xB))).toBeCloseTo(10, 4);

    const ptAtV = buildVolumetricBeamPlan({
      source: { kind: 'point', objectDistanceCm: 20, sourceYCm: 0 },
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 30,
      occluderMode: 2,
      occluderXCm: 20,
      occluderOffsetYCm: 0,
    });
    expect(Math.max(...ptAtV.map((s) => s.xB))).toBeCloseTo(20, 4);
  });

  it('preserves extended-disk bypass rays below a shifted "1"-screen plate to match GPU screen irradiance', () => {
    // Shift "1"-screen up by +3.5 cm -> bottom of opaque plate is at -2.7 cm, leaving [-4.5, -2.7] open at lens
    const slices = buildVolumetricBeamPlan({
      source: { kind: 'extended-disk', objectDistanceCm: 25, sourceYCm: 0, sourceRadiusCm: 6.0 },
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      screenXCm: 25,
      occluderMode: 2,
      occluderXCm: -10,
      occluderOffsetYCm: 3.5,
    });
    // Must include slices exiting below the plate bottom (-2.7 cm) as well as through the circular hole
    const hasLowerBypass = slices.some((s) => s.xA >= -10.05 && s.xA <= -9.95 && s.yBotA < -2.8);
    expect(hasLowerBypass).toBe(true);
  });

  it('flags 3D (Y, Z) umbra box for both full-width and partial-width umbra cones in evaluateSpatialImageUmbraClip', () => {
    // Small card creates interior umbra strictly inside a tall source [-4, +4]
    const interior = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -20,
      occluderOffsetYCm: -2.0,
      occluderCardSizeCm: 4.0,
      objectDistanceCm: 25,
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      signedMagnification: -0.67,
      srcMinYCm: -4.0,
      srcMaxYCm: 4.0,
    });
    expect(interior.hasInteriorUmbra).toBe(true);
    expect(interior.clipActive).toBe(false);
    expect(interior.interiorUmbraHalfZCm).toBeGreaterThan(0);

    // Candle at u = 20 cm (flame [-2.2, +2.2], maxAbsZ = 0.72 cm) with 4.5 cm card at x = -12.5 cm:
    // tOcc = 0.375, 2 * tOcc * R = 3.75 < 4.5 => zCrit = (2.25 - 1.875) / 0.625 = 0.6 cm (< 0.72 cm).
    // Even though card does not cover the full lateral edge of the candle, the axial 3D umbra box
    // [-0.6, +0.6] x [-0.6, +0.6] MUST still be clipped to stay 100% consistent with the 3D purple blind zone.
    const partialWidthCandle = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -12.5,
      occluderOffsetYCm: -2.25,
      occluderCardSizeCm: 4.5,
      objectDistanceCm: 20,
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      signedMagnification: -1.0,
      srcMinYCm: -2.2,
      srcMaxYCm: 2.2,
      srcMaxAbsZCm: 0.72,
    });
    expect(partialWidthCandle.isFullyOccluded).toBe(false);
    expect(partialWidthCandle.clipActive).toBe(false);
    expect(partialWidthCandle.hasInteriorUmbra).toBe(true);
    expect(partialWidthCandle.interiorUmbraMinYCm).toBeCloseTo(-0.6, 4);
    expect(partialWidthCandle.interiorUmbraMaxYCm).toBeCloseTo(0.6, 4);
    expect(partialWidthCandle.interiorUmbraHalfZCm).toBeCloseTo(0.6, 4);

    // Card exactly at apex closure (cardSize == 2 * tOcc * R) produces zero umbra
    const closedApex = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -15,
      occluderOffsetYCm: -2.5,
      occluderCardSizeCm: 5.0,
      objectDistanceCm: 30,
      lensRadiusCm: 5.0,
      lensOffsetYCm: 0,
      signedMagnification: -0.5,
      srcMinYCm: -1.0,
      srcMaxYCm: 3.5,
      srcMaxAbsZCm: 1.08,
    });
    expect(closedApex.isFullyOccluded).toBe(false);
    expect(closedApex.clipActive).toBe(false);
    expect(closedApex.hasInteriorUmbra).toBe(false);
    expect(closedApex.interiorUmbraHalfZCm).toBe(0);
  });

  it('unifies optical plane and visual plane via resolveEffectiveOpticalOccluderXCm (zero floating blind-zone gap)', () => {
    const attachedVis = computeAttachedOccluderVisualXCm(5.0, 10.0);
    // Attached half-card (|x| <= 0.05) stays strictly on optical lens plane x = 0
    expect(resolveEffectiveOpticalOccluderXCm(1, 0, 5.0, 10.0, -30)).toBe(0);
    expect(resolveEffectiveOpticalOccluderXCm(1, -0.04, 5.0, 10.0, -30)).toBe(0);
    // Detached half-card (-1.0) snaps optical plane directly onto the 3D card front face so blind-zone & shader are coplanar
    expect(resolveEffectiveOpticalOccluderXCm(1, -1.0, 5.0, 10.0, -30)).toBeCloseTo(attachedVis, 6);
    expect(resolveEffectiveOpticalOccluderXCm(1, -8.0, 5.0, 10.0, -30)).toBeCloseTo(-8.0, 6);
    // Mode 2 passes through unchanged
    expect(resolveEffectiveOpticalOccluderXCm(2, 12.0, 5.0, 10.0, -30)).toBe(12.0);
  });

  it('computes continuous umbra (0), smooth penumbra (0..1), and unoccluded (1) open fraction for 3D spatial images', () => {
    const base = {
      worldZCm: 0,
      signedMagnification: -1.0,
      lensOffsetYCm: 0,
      lensRadiusCm: 5.0,
      objectDistanceCm: 20,
      occluderXCm: -12.5,
      occluderOffsetYCm: -2.25,
      occluderCardSizeCm: 4.5,
    };
    // Center point (worldY = 0) lies strictly inside the 3D umbra cone -> openFrac == 0
    expect(computeSpatialPointOpenFraction({ ...base, worldYCm: 0 })).toBe(0);
    // Monotone smooth penumbra transition from umbra boundary (0.6 cm) outward to fully lit
    const fPen1 = computeSpatialPointOpenFraction({ ...base, worldYCm: 1.2 });
    const fPen2 = computeSpatialPointOpenFraction({ ...base, worldYCm: 2.2 });
    const fLit = computeSpatialPointOpenFraction({ ...base, worldYCm: 8.0 });
    expect(fPen1).toBeGreaterThan(0);
    expect(fPen1).toBeLessThan(fPen2);
    expect(fPen2).toBeLessThan(1);
    expect(fLit).toBe(1);
    // At lens plane (occluderXCm = 0, top half covered): reduces to exact 50% uniform open fraction
    const halfAtLens = computeSpatialPointOpenFraction({
      ...base,
      worldYCm: 1.5,
      occluderXCm: 0,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 10.2,
    });
    expect(halfAtLens).toBeCloseTo(0.5, 2);

    // Mode 2 ("1"-screen): near candle (x = -19.5 cm, u = 20 cm), center stem blocks z=0 while side of hole passes
    const oneCenterNearCandle = computeSpatialPointOpenFraction({
      ...base,
      occluderMode: 2,
      worldYCm: 0,
      worldZCm: 0,
      occluderXCm: -19.5,
      occluderOffsetYCm: 0,
    });
    const oneHoleSideNearCandle = computeSpatialPointOpenFraction({
      ...base,
      occluderMode: 2,
      worldYCm: 0,
      worldZCm: 1.4,
      occluderXCm: -19.5,
      occluderOffsetYCm: 0,
    });
    expect(oneCenterNearCandle).toBeLessThan(0.25);
    expect(oneHoleSideNearCandle).toBeGreaterThan(0.8);

    // Mode 2 on right side (x = +19.5 cm, v = +20 cm): blocks center stem at real image, passes behind image (x = +25 cm)
    const oneRightNearImage = computeSpatialPointOpenFraction({
      ...base,
      occluderMode: 2,
      imageDistanceCm: 20,
      worldYCm: 0,
      worldZCm: 0,
      occluderXCm: 19.5,
      occluderOffsetYCm: 0,
    });
    const oneBehindImage = computeSpatialPointOpenFraction({
      ...base,
      occluderMode: 2,
      imageDistanceCm: 20,
      worldYCm: 0,
      worldZCm: 0,
      occluderXCm: 25,
      occluderOffsetYCm: 0,
    });
    expect(oneRightNearImage).toBeLessThan(0.25);
    expect(oneBehindImage).toBe(1);

    // Occluder placed strictly behind the object (x < -u) must NEVER block the spatial image
    const behindSourceUmbra = evaluateSpatialImageUmbraClip({
      occluderMode: 1,
      collimatedParallel: false,
      occluderXCm: -25,
      occluderOffsetYCm: -5,
      occluderCardSizeCm: 10.2,
      objectDistanceCm: 20,
      lensRadiusCm: 5,
      lensOffsetYCm: 0,
      signedMagnification: -1,
      srcMinYCm: -2.2,
      srcMaxYCm: 2.2,
      srcMaxAbsZCm: 0.72,
    });
    expect(behindSourceUmbra.isFullyOccluded).toBe(false);
    expect(behindSourceUmbra.clipActive).toBe(false);
    expect(
      computeSpatialPointOpenFraction({
        ...base,
        occluderMode: 1,
        worldYCm: 0,
        worldZCm: 0,
        occluderXCm: -25,
        occluderOffsetYCm: -5,
      }),
    ).toBe(1);
  });
});
