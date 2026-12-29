import { describe, expect, it } from 'vitest';
import { BENCH_MAX_X_CM, BENCH_MIN_X_CM, ONE_OCCLUDER_SPEC } from './presets.ts';
import { clipPrincipalRaysAtOccluder, type OcclusionClippedRay } from './principalRayOcclusion.ts';
import { computeAttachedOccluderVisualXCm } from './occlusionModel.ts';
import { computeThreePrincipalRays3D } from './thinLens3d.ts';

// Teaching geometry shared by the cases below: f = 10 cm, F-LED tip 3.35 cm above the axis, 4 cm lens.
const F = 10;
const U = 20;
const TIP = 3.35;
const LENS_R = 4;
const raysFor = (tip = TIP, u = U) =>
  computeThreePrincipalRays3D(F, u, tip, 0, BENCH_MIN_X_CM, BENCH_MAX_X_CM, LENS_R);
const none = { occluderMode: 0, occluderXCm: 0, occluderOffsetYCm: 0, lensOffsetYCm: 0 } as const;
const halfAt = (xCm: number, offsetYCm = 0) =>
  ({ occluderMode: 1, occluderXCm: xCm, occluderOffsetYCm: offsetYCm, lensOffsetYCm: 0 }) as const;
const oneAt = (xCm: number, offsetYCm = 0) =>
  ({ occluderMode: 2, occluderXCm: xCm, occluderOffsetYCm: offsetYCm, lensOffsetYCm: 0 }) as const;
const NEAR = 9;
/** The three rays of an on-axis-tip configuration, as a fixed-length tuple for destructuring. */
const three = (rays: readonly OcclusionClippedRay[]) => {
  expect(rays).toHaveLength(3);
  return [rays[0]!, rays[1]!, rays[2]!] as const;
};

describe('principalRayOcclusion — no occluder', () => {
  it('PRO-01: returns the very same ray objects when no occluder is active', () => {
    const rays = raysFor();
    expect(rays.map((r) => r.kind)).toEqual(['parallel', 'center', 'focal']);
    expect(clipPrincipalRaysAtOccluder(rays, none)).toBe(rays);
  });
});

describe('principalRayOcclusion — half-lens card in the lens plane (preset A)', () => {
  it('PRO-02: the parallel ray is absorbed on the card; the centre ray on the cut line and the focal ray pass', () => {
    const [clippedParallel, clippedCenter, clippedFocal] = three(
      clipPrincipalRaysAtOccluder(raysFor(), halfAt(0)),
    );
    // Absorbed exactly at the refraction point (0, 3.35), with no refracted segment and no construction lines.
    expect(clippedParallel.refracted).toBeNull();
    expect(clippedParallel.virtualExtension).toBeNull();
    expect(clippedParallel.focalGuideExtension).toBeNull();
    expect(clippedParallel.incident[1]).toEqual({ x: 0, y: TIP, z: 0 });
    // Centre ray hits at y = 0 exactly on the cut line: drawn as passing. Focal ray hits the open lower half.
    expect(clippedCenter.refracted).not.toBeNull();
    expect(clippedFocal.refracted).not.toBeNull();
  });

  it('PRO-03: the cut line follows occluderOffsetY (card lowered by 1.5 cm blocks the centre ray as well)', () => {
    const [, loweredCenter, loweredFocal] = three(clipPrincipalRaysAtOccluder(raysFor(), halfAt(0, -1.5)));
    expect(loweredCenter.refracted).toBeNull();
    // Focal ray hits at y = -3.35, below the lowered cut line -1.5: still passes.
    expect(loweredFocal.refracted).not.toBeNull();
    const [, raisedCenter] = three(clipPrincipalRaysAtOccluder(raysFor(), halfAt(0, 1)));
    expect(raisedCenter.refracted).not.toBeNull();
  });

  it('PRO-04: the half card travels with the lens axis height', () => {
    const shifted = computeThreePrincipalRays3D(F, U, TIP + 2, 2, BENCH_MIN_X_CM, BENCH_MAX_X_CM, LENS_R);
    const [clippedParallel, clippedCenter, clippedFocal] = three(
      clipPrincipalRaysAtOccluder(shifted, { ...halfAt(0), lensOffsetYCm: 2 }),
    );
    expect(clippedParallel.refracted).toBeNull();
    expect(clippedCenter.refracted).not.toBeNull();
    expect(clippedFocal.refracted).not.toBeNull();
  });
});

describe('principalRayOcclusion — half card between source and lens (preset A2)', () => {
  it('PRO-05: all three rays of the upper tip are absorbed on the card at x = -11 with hand-computed endpoints', () => {
    const clipped = clipPrincipalRaysAtOccluder(raysFor(), halfAt(-11));
    expect(clipped.every((r) => r.refracted === null)).toBe(true);
    expect(clipped.every((r) => r.incident[0].x === -U && r.incident[1].x === -11)).toBe(true);
    // Parallel ray stays at 3.35. Centre ray (−20, 3.35)→(0, 0) keeps 11/20 of its height: 1.8425.
    // Focal ray (−20, 3.35)→(0, −3.35) drops 0.335 per cm over 9 cm: 0.335.
    const ys = clipped.map((r) => r.incident[1].y);
    expect(ys[0]).toBeCloseTo(3.35, NEAR);
    expect(ys[1]).toBeCloseTo(3.35 * (11 / 20), NEAR);
    expect(ys[2]).toBeCloseTo(3.35 - 0.335 * 9, NEAR);
  });

  it('PRO-06: a tip below the axis keeps all three rays under the card (lower part of the image survives)', () => {
    const clipped = clipPrincipalRaysAtOccluder(raysFor(-TIP), halfAt(-11));
    expect(clipped).toHaveLength(3);
    expect(clipped.every((r) => r.refracted !== null && r.incident[1].x === 0)).toBe(true);
  });

  it('PRO-07: a card behind the object plane does not intercept anything', () => {
    const rays = raysFor(TIP, 8); // tip at x = -8, card at x = -11 lies behind it
    const clipped = clipPrincipalRaysAtOccluder(rays, halfAt(-11));
    expect(clipped.every((r, i) => r === rays[i])).toBe(true);
  });
});

describe('principalRayOcclusion — "1" board on the image side (preset B2 family)', () => {
  it('PRO-08: at x = 10 all three rays meet the stem / plate and stop on the board', () => {
    const clipped = clipPrincipalRaysAtOccluder(raysFor(), oneAt(10));
    const [clippedParallel, clippedCenter, clippedFocal] = three(clipped);
    // Parallel ray passes through F′ (10, 0): stem. Centre ray: 3.35 − 0.1675·10 = −1.675: stem. Focal ray: −3.35: plate.
    expect(clippedParallel.refracted?.[1].y).toBeCloseTo(0, NEAR);
    expect(clippedCenter.refracted?.[1].y).toBeCloseTo(-(TIP / U) * 10, NEAR);
    expect(clippedFocal.refracted?.[1]).toEqual({ x: 10, y: -TIP, z: 0 });
    expect(clipped.every((r) => r.refracted !== null && r.refracted[1].x === 10)).toBe(true);
    // The incident segments are untouched by a right-side board.
    expect(clipped.every((r) => r.incident[1].x === 0)).toBe(true);
  });

  it('PRO-09: a ray through the circular window passes while the stem and the plate absorb its neighbours', () => {
    const [clippedParallel, clippedCenter, clippedFocal] = three(
      clipPrincipalRaysAtOccluder(raysFor(), oneAt(3)),
    );
    const s = ONE_OCCLUDER_SPEC;
    const yParallel = TIP - (TIP / F) * 3; // 2.345: between stem top 2.02 and window radius 2.65
    expect(yParallel).toBeGreaterThan(s.stemTopYCm);
    expect(yParallel).toBeLessThan(s.holeRadiusCm);
    expect(clippedParallel.refracted?.[1].x).toBe(BENCH_MAX_X_CM);
    // Centre ray goes through the lens centre: y = −0.1675·3 = −0.5025, on the stem. Focal ray: −3.35, on the plate.
    expect(clippedCenter.refracted?.[1].x).toBe(3);
    expect(clippedCenter.refracted?.[1].y).toBeCloseTo(-(TIP / U) * 3, NEAR);
    expect(clippedFocal.refracted?.[1]).toEqual({ x: 3, y: -TIP, z: 0 });
  });

  it('PRO-10: beyond the image the parallel ray clears the plate edge while the others are absorbed', () => {
    const [clippedParallel, clippedCenter, clippedFocal] = three(
      clipPrincipalRaysAtOccluder(raysFor(), oneAt(32)),
    );
    const yParallel = TIP - (TIP / F) * 32; // −7.37: below the plate half-height 6.2
    expect(Math.abs(yParallel)).toBeGreaterThan(ONE_OCCLUDER_SPEC.plateHalfHeightCm);
    expect(clippedParallel.refracted?.[1].x).toBe(BENCH_MAX_X_CM);
    expect(clippedCenter.refracted?.[1].x).toBe(32);
    expect(clippedFocal.refracted?.[1].x).toBe(32);
  });

  it('PRO-11: a board beyond the ray end never clips', () => {
    const rays = raysFor();
    const clipped = clipPrincipalRaysAtOccluder(rays, oneAt(BENCH_MAX_X_CM + 5));
    expect(clipped.every((r, i) => r === rays[i])).toBe(true);
  });

  it('PRO-12: the board centre follows occluderOffsetY (board raised by 7 cm clears all three rays)', () => {
    const clipped = clipPrincipalRaysAtOccluder(raysFor(), oneAt(10, 7));
    // Raised plate spans y ∈ [0.4, 9.6]; the rays arrive at y = 0, −1.675 and −3.35, all below it.
    expect(clipped.every((r) => r.refracted !== null && r.refracted[1].x === BENCH_MAX_X_CM)).toBe(true);
  });
});

describe('principalRayOcclusion — geometric invariants', () => {
  it('PRO-13: every clipped end lies on the occluder plane and absorbed rays carry no refracted light', () => {
    let seed = 20261227;
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let i = 0; i < 400; i += 1) {
      const u = 6 + next() * 40;
      const tip = -3.5 + next() * 7;
      const rays = computeThreePrincipalRays3D(F, u, tip, 0, BENCH_MIN_X_CM, BENCH_MAX_X_CM, LENS_R);
      const mode = (i % 3) as 0 | 1 | 2;
      const xOcc = -u + 1.5 + next() * (mode === 1 ? u - 1.5 : 40);
      const planeX = Math.abs(xOcc) <= 0.01 ? 0 : xOcc; // an occluder this close to the lens acts in the lens plane
      const clipped = clipPrincipalRaysAtOccluder(rays, {
        occluderMode: mode,
        occluderXCm: xOcc,
        occluderOffsetYCm: (next() - 0.5) * 4,
        lensOffsetYCm: (next() - 0.5) * 2,
      });
      expect(clipped).toHaveLength(rays.length);
      for (const ray of clipped) {
        if (ray.refracted === null) {
          expect(Math.abs(ray.incident[1].x - planeX)).toBeLessThan(1e-9);
          expect(ray.virtualExtension).toBeNull();
          expect(ray.focalGuideExtension).toBeNull();
        } else if (ray.refracted[1].x !== BENCH_MAX_X_CM) {
          expect(Math.abs(ray.refracted[1].x - planeX)).toBeLessThan(1e-9);
          expect(ray.refracted[0]).toBe(ray.incident[1]);
        }
        // Light only ever gets shorter: the incident segment never crosses the lens plane.
        expect(ray.incident[1].x).toBeLessThanOrEqual(0);
      }
    }
  });

  it('PRO-14: non-finite xOcc does not block, and occluders tight against p0.x or pEnd.x do not leak rays (H-2)', () => {
    const rays = raysFor();
    expect(clipPrincipalRaysAtOccluder(rays, halfAt(Number.NaN))).toBe(rays);
    expect(clipPrincipalRaysAtOccluder(rays, halfAt(Number.POSITIVE_INFINITY))).toBe(rays);

    // Card flush at source plane x = -u (-20) or within 0.005 cm of source must still absorb upper tip rays
    for (const xNearSource of [-U, -U + 0.005]) {
      const clippedLeft = clipPrincipalRaysAtOccluder(rays, halfAt(xNearSource));
      expect(clippedLeft.every((r) => r.refracted === null)).toBe(true);
      expect(clippedLeft.every((r) => r.incident[1].x === xNearSource)).toBe(true);
    }

    // Board flush at right end x = BENCH_MAX_X_CM (55) or within 0.005 cm must still clip blocked rays
    for (const xNearEnd of [BENCH_MAX_X_CM - 0.005, BENCH_MAX_X_CM]) {
      const clippedRight = clipPrincipalRaysAtOccluder(rays, oneAt(xNearEnd));
      const [, , clippedFocal] = three(clippedRight);
      // Focal ray travels horizontally at y = -3.35, hitting the opaque plate (|y| <= 4.6)
      expect(clippedFocal.refracted?.[1].x).toBe(xNearEnd);
    }
  });

  it('PRO-15: custom occluderCardSizeCm allows upper rays above cutEdge + cardSize to pass unblocked', () => {
    const rays = raysFor(); // tip at y = 3.35 cm, parallel ray hits lens at y = 3.35 cm
    const smallCardState = { ...halfAt(0), occluderCardSizeCm: 3.0 };
    const clipped = clipPrincipalRaysAtOccluder(rays, smallCardState);
    const [parallelRay] = three(clipped);
    // Parallel ray at y = 3.35 cm > cutEdge(0) + 3.0 cm must pass above the small square card
    expect(parallelRay.refracted).not.toBeNull();
  });

  it('PRO-16: attached half-card with focalLengthCm stops absorbed rays at the visual front face (zero penetration)', () => {
    const rays = raysFor(); // parallel ray hits upper lens at y = 3.35 cm -> blocked by half-card at y >= 0
    const expectedStopX = computeAttachedOccluderVisualXCm(LENS_R, F);
    const clipped = clipPrincipalRaysAtOccluder(rays, {
      ...halfAt(0),
      lensRadiusCm: LENS_R,
      focalLengthCm: F,
    });
    const [parallelRay] = three(clipped);
    expect(parallelRay.refracted).toBeNull();
    expect(parallelRay.incident[1].x).toBeCloseTo(expectedStopX, 6);
  });

  it('PRO-17: ignoreOneStem lets center ray pass through circular window while outer plate still blocks', () => {
    const rays = raysFor(3.35, 20);
    const blockedStem = clipPrincipalRaysAtOccluder(rays, oneAt(-10, 0));
    const ignoreStem = clipPrincipalRaysAtOccluder(rays, { ...oneAt(-10, 0), ignoreOneStem: true });
    const [, centerBlocked] = three(blockedStem);
    const [, centerPassed] = three(ignoreStem);
    // Center ray passes x = -10 at y = 1.675 cm (inside holeRadius 2.65 cm, hitting the "1" stem at z=0)
    expect(centerBlocked.refracted).toBeNull();
    expect(centerPassed.refracted).not.toBeNull();
  });

  it('PRO-18: attached half-card judges occlusion at optical truth plane x = 0 so center ray passes', () => {
    // Tip at (x=-20, y=3.35) -> center ray hits x=0 at y=0 (below cutEdge=0.2), so optically it passes
    // through the optical center consistently with resolveEffectiveOpticalOccluderXCm === 0 and screen image.
    const rays = raysFor(3.35, 20);
    const clipped = clipPrincipalRaysAtOccluder(rays, {
      ...halfAt(0, 0.2),
      lensRadiusCm: LENS_R,
      focalLengthCm: F,
    });
    const [parallelRay, centerRay] = three(clipped);
    expect(parallelRay.refracted).toBeNull();
    expect(parallelRay.incident[1].x).toBeCloseTo(computeAttachedOccluderVisualXCm(LENS_R, F), 6);
    expect(centerRay.refracted).not.toBeNull();
  });

  it('PRO-19: image-side occluder in (0.01, 0.05] never leaks incident across x = 0 and clips refracted segment', () => {
    const rays = raysFor(3.35, 20);
    const clipped = clipPrincipalRaysAtOccluder(rays, oneAt(0.03, 0));
    for (const ray of clipped) {
      expect(ray.incident[1].x).toBeLessThanOrEqual(0);
    }
    // Parallel ray hits lens at y = 3.35 (> holeRadius 2.65, <= plateHalfHeight 4.6) -> clipped at x = 0.03
    const [parallelRay] = three(clipped);
    expect(parallelRay.refracted).not.toBeNull();
    expect(parallelRay.refracted![1].x).toBeCloseTo(0.03, 9);
  });
});
