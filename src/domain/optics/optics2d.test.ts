import { describe, expect, it } from 'vitest';
import {
  evaluateConvexLens,
  findFocalBoundaryCm,
  snapOpticalDistance,
  type ConvexLensInput,
} from './optics2d';

const BASE: ConvexLensInput = {
  focalLengthCm: 10,
  objectDistanceCm: 25,
  objectHeightCm: 4,
  screenDistanceCm: 16.6667,
  lensHalfApertureCm: 6.5,
  benchMaxXCm: 50,
  benchMinXCm: -50,
};

describe('optics2d analytical thin-lens solver (1/u + 1/v = 1/f)', () => {
  it('keeps near-f and near-2f inputs consistent with the continuous ray equation', () => {
    for (const u of [9.8, 10.2, 19.8, 20.2]) {
      const state = evaluateConvexLens({ ...BASE, objectDistanceCm: u });
      expect(state.imageDistanceCm).toBeCloseTo(10 * u / (u - 10), 8);
      expect(state.regime).not.toBe('u_eq_f');
      expect(state.regime).not.toBe('u_eq_2f');
      expect(state.imageType).toBe(u < 10 ? 'virtual' : 'real');
    }
  });
  it('reproduces all five junior-high convex-lens imaging regimes with exact Gauss equation', () => {
    // 1. u > 2f (camera): real, inverted, diminished
    const r1 = evaluateConvexLens({ ...BASE, objectDistanceCm: 30, screenDistanceCm: 15 });
    expect(r1.regime).toBe('u_gt_2f');
    expect(r1.imageType).toBe('real');
    expect(r1.imageDistanceCm).toBeCloseTo(15, 5);
    expect(r1.imageHeightCm).toBeCloseTo(-2, 5);
    expect(r1.magnification).toBeCloseTo(0.5, 5);
    expect(r1.screenSharpness).toBeGreaterThan(0.99);

    // 2. u = 2f: real, inverted, same size (v = 2f)
    const r2 = evaluateConvexLens({ ...BASE, objectDistanceCm: 20, screenDistanceCm: 20 });
    expect(r2.regime).toBe('u_eq_2f');
    expect(r2.imageDistanceCm).toBeCloseTo(20, 5);
    expect(r2.imageHeightCm).toBeCloseTo(-4, 5);
    expect(r2.magnification).toBeCloseTo(1, 5);

    // 3. f < u < 2f (projector): real, inverted, magnified
    const r3 = evaluateConvexLens({ ...BASE, objectDistanceCm: 15, screenDistanceCm: 30 });
    expect(r3.regime).toBe('f_lt_u_lt_2f');
    expect(r3.imageDistanceCm).toBeCloseTo(30, 5);
    expect(r3.imageHeightCm).toBeCloseTo(-8, 5);
    expect(r3.magnification).toBeCloseTo(2, 5);

    // 4. u = f: parallel emergent beam, no image
    const r4 = evaluateConvexLens({ ...BASE, objectDistanceCm: 10 });
    expect(r4.regime).toBe('u_eq_f');
    expect(r4.imageType).toBe('none');
    expect(r4.imageDistanceCm).toBeNull();
    expect(r4.screenSharpness).toBe(0);

    // 5. u < f (magnifying glass): virtual, upright, magnified, same side
    const r5 = evaluateConvexLens({ ...BASE, objectDistanceCm: 6 });
    expect(r5.regime).toBe('u_lt_f');
    expect(r5.imageType).toBe('virtual');
    expect(r5.imageDistanceCm).toBeCloseTo(-15, 5);
    expect(r5.imageHeightCm).toBeCloseTo(10, 5);
    expect(r5.magnification).toBeCloseTo(2.5, 5);
    expect(r5.screenSharpness).toBe(0);
    expect(r5.principalRays[0]?.virtualExtension).not.toBeNull();
  });

  it('converges all principal rays through the exact image point (v, h_i) and tracks defocus blur', () => {
    const focused = evaluateConvexLens({ ...BASE, objectDistanceCm: 15, screenDistanceCm: 30 });
    expect(focused.screenBlurRadiusCm).toBeCloseTo(0, 4);
    expect(focused.screenSharpness).toBeCloseTo(1, 4);

    // Moving screen away from v = 30 increases blur circle monotonically and lowers sharpness
    const defocused = evaluateConvexLens({ ...BASE, objectDistanceCm: 15, screenDistanceCm: 20 });
    expect(defocused.screenBlurRadiusCm).toBeGreaterThan(1.5);
    expect(defocused.screenSharpness).toBeLessThan(0.15);

    // Every principal ray passes exactly through (v, h_i) = (30, -8)
    for (const ray of focused.principalRays) {
      const [p0, p1] = ray.refracted;
      const t = (30 - p0.x) / (p1.x - p0.x);
      const yAtV = p0.y + (p1.y - p0.y) * t;
      expect(yAtV).toBeCloseTo(-8, 4);
    }
  });

  it('snaps magnetic landmarks (u=f, u=2f) and locates focal boundary via bisection', () => {
    expect(snapOpticalDistance(10.4, 10)).toBe(10);
    expect(snapOpticalDistance(19.6, 10)).toBe(20);
    expect(snapOpticalDistance(14.5, 10)).toBe(14.5);
    expect(findFocalBoundaryCm(10, 2, 40)).toBeCloseTo(10, 5);
  });

  it('converges virtual extensions at exact (-15, +10), computes full-aperture CoC, and rejects invalid bounds', () => {
    const virt = evaluateConvexLens({ ...BASE, objectDistanceCm: 6 });
    expect(virt.principalRays.length).toBeGreaterThanOrEqual(2);
    for (const ray of virt.principalRays) {
      expect(ray.virtualExtension).not.toBeNull();
      const [, end] = ray.virtualExtension!;
      expect(end.x).toBeCloseTo(-15, 5);
      expect(end.y).toBeCloseTo(10, 5);
    }

    // Full-aperture CoC formula: r = halfAp * |1 - screenX / v|
    const defocus = evaluateConvexLens({ ...BASE, objectDistanceCm: 15, screenDistanceCm: 20 });
    expect(defocus.screenBlurRadiusCm).toBeCloseTo(BASE.lensHalfApertureCm * Math.abs(1 - 20 / 30), 6);

    // Boundary & invalid input guards
    expect(() => evaluateConvexLens({ ...BASE, lensHalfApertureCm: 0 })).toThrow(RangeError);
    expect(() => evaluateConvexLens({ ...BASE, benchMaxXCm: 0 })).toThrow(RangeError);
    expect(() => evaluateConvexLens({ ...BASE, benchMinXCm: 5 })).toThrow(RangeError);
    expect(() => findFocalBoundaryCm(10, 0, 20)).toThrow(RangeError);

    // Parallel principal ray is clipped when objectHeightCm exceeds lensHalfApertureCm
    const clipped = evaluateConvexLens({ ...BASE, objectHeightCm: BASE.lensHalfApertureCm + 1 });
    expect(clipped.principalRays.some((r) => r.kind === 'parallel')).toBe(false);
    expect(clipped.principalRays.some((r) => r.kind === 'center')).toBe(true);
  });

  it('handles near-singularity u = f ± 1e-9 / 2f ± 1e-9 and satisfies optical reversibility', () => {
    const eps = 1e-9;
    const fPlus = evaluateConvexLens({ ...BASE, objectDistanceCm: 10 + eps });
    const fMinus = evaluateConvexLens({ ...BASE, objectDistanceCm: 10 - eps });
    expect(fPlus.imageType).toBe('none');
    expect(fMinus.imageType).toBe('none');
    expect(Number.isFinite(fPlus.screenBlurRadiusCm)).toBe(true);
    expect(Number.isFinite(fMinus.screenBlurRadiusCm)).toBe(true);

    const twoFPlus = evaluateConvexLens({ ...BASE, objectDistanceCm: 20 + eps });
    const twoFMinus = evaluateConvexLens({ ...BASE, objectDistanceCm: 20 - eps });
    expect(twoFPlus.regime).toBe('u_eq_2f');
    expect(twoFMinus.regime).toBe('u_eq_2f');
    expect(twoFPlus.imageDistanceCm).toBeCloseTo(20, 5);
    expect(twoFMinus.imageDistanceCm).toBeCloseTo(20, 5);

    // Optical reversibility: swapping u and v preserves conjugate focus and inverts magnification
    const forward = evaluateConvexLens({ ...BASE, objectDistanceCm: 30, screenDistanceCm: 15 });
    expect(forward.imageDistanceCm).toBeCloseTo(15, 6);
    const reverse = evaluateConvexLens({ ...BASE, objectDistanceCm: 15, screenDistanceCm: 30 });
    expect(reverse.imageDistanceCm).toBeCloseTo(30, 6);
    expect(forward.magnification! * reverse.magnification!).toBeCloseTo(1, 6);
  });
});
