import { describe, expect, it } from 'vitest';
import { selectOccluderEdgeRaySlopes } from './benchRaysBuilder';

describe('selectOccluderEdgeRaySlopes', () => {
  it('returns only extreme boundary slopes in 2-ray mode', () => {
    const res = selectOccluderEdgeRaySlopes({
      mMin: -0.1,
      mMax: 0.25,
      maxRays: 2,
      occluderXCm: -16,
      activeYB: 1.5,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
    });
    expect(res).toHaveLength(2);
    expect(res[0]).toEqual({ slope: -0.1, role: 'lower-bound', specialKind: 'bound' });
    expect(res[1]).toEqual({ slope: 0.25, role: 'upper-bound', specialKind: 'bound' });
  });

  it('prefers the parallel-to-axis ray (m = 0) as the middle ray when strictly inside the usable span', () => {
    const res = selectOccluderEdgeRaySlopes({
      mMin: -0.12,
      mMax: 0.18,
      maxRays: 3,
      occluderXCm: -16,
      activeYB: 1.5,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
    });
    expect(res).toHaveLength(3);
    expect(res[1]?.role).toBe('middle');
    expect(res[1]?.specialKind).toBe('parallel');
    expect(res[1]?.slope).toBe(0);
  });

  it('falls back to the optical-center ray when parallel ray is outside the usable span', () => {
    // activeYB = 1.6, occluderXCm = -16 => mCenter = -1.6 / 16 = -0.10
    const res = selectOccluderEdgeRaySlopes({
      mMin: -0.22,
      mMax: -0.02,
      maxRays: 3,
      occluderXCm: -16,
      activeYB: 1.6,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
    });
    expect(res).toHaveLength(3);
    expect(res[1]?.specialKind).toBe('optical-center');
    expect(res[1]?.slope).toBeCloseTo(-0.1, 6);
  });

  it('falls back to the left-focus ray when neither parallel nor optical-center ray is usable', () => {
    // activeYB = 1.5, occluderXCm = -15, f = 10 => dxToLeftFocus = +5 => mFocus = -1.5 / 5 = -0.30
    // mCenter = -1.5 / 15 = -0.10 (outside [-0.45, -0.18])
    const res = selectOccluderEdgeRaySlopes({
      mMin: -0.45,
      mMax: -0.18,
      maxRays: 3,
      occluderXCm: -15,
      activeYB: 1.5,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
    });
    expect(res).toHaveLength(3);
    expect(res[1]?.specialKind).toBe('left-focus');
    expect(res[1]?.slope).toBeCloseTo(-0.3, 6);
  });

  it('falls back to exact arithmetic midpoint when no special ray fits comfortably inside [mMin, mMax]', () => {
    // All slopes strictly positive => m=0, mCenter<0, mFocus<0 are all outside
    const res = selectOccluderEdgeRaySlopes({
      mMin: 0.05,
      mMax: 0.25,
      maxRays: 3,
      occluderXCm: -16,
      activeYB: 1.5,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
    });
    expect(res).toHaveLength(3);
    expect(res[1]?.specialKind).toBe('midpoint');
    expect(res[1]?.slope).toBeCloseTo(0.15, 6);
  });

  it('returns empty array for degenerate or invalid slope intervals', () => {
    expect(
      selectOccluderEdgeRaySlopes({
        mMin: 0.1,
        mMax: 0.1,
        maxRays: 3,
        occluderXCm: -16,
        activeYB: 1.5,
        lensOffsetYCm: 0,
        focalLengthCm: 10,
      }),
    ).toEqual([]);
  });
});
