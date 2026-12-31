import { describe, expect, it } from 'vitest';
import {
  solveThinLensViewCamera,
  tracePointThroughThinLensToCamera,
  type ThinLensViewCameraSolution,
} from './thinLensCamera';

/**
 * Projects a 3D world point A through the virtual conjugate camera frustum returned by
 * `solveThinLensViewCamera` and converts the resulting texture UV back to lens-disk coordinates
 * (yP, zP) in world space — proving exact equivalence with first-principles thin-lens ray tracing.
 */
function projectPointViaVirtualCamera(
  sol: ThinLensViewCameraSolution,
  pointWorld: readonly [number, number, number],
  lensXCm: number,
  lensOffsetYCm: number,
  lensRadiusCm: number,
): { zone: 'near' | 'far'; yP: number; zP: number } {
  expect(sol.active).toBe(true);
  const [ax, ay, az] = pointWorld;
  const s = sol.observerWorldSide;

  if (sol.mode === 'inside-focal') {
    const [cx, cy, cz] = sol.conjugatePos!;
    const fr = sol.nearFrustum!;
    // forward = (-s, 0, 0), up = (0, 1, 0), right = (0, 0, -s)
    const depth = (ax - cx) * -s;
    const camX = (az - cz) * -s;
    const camY = ay - cy;
    const projX = (camX * fr.refDist) / depth;
    const projY = (camY * fr.refDist) / depth;
    const u = (projX - fr.left) / (fr.right - fr.left);
    const v = (projY - fr.bottom) / (fr.top - fr.bottom);
    // Shader samples u = (-s * z_local / R) * 0.5 + 0.5, v = (y_local / R) * 0.5 + 0.5
    const zP = -s * (u * 2 - 1) * lensRadiusCm;
    const yP = lensOffsetYCm + (v * 2 - 1) * lensRadiusCm;
    return { zone: 'near', yP, zP };
  }

  if (sol.mode === 'beyond-focal') {
    const [cx, cy, cz] = sol.conjugatePos!;
    const isNearZone = (ax - cx) * s > 0; // between C* and lens
    if (isNearZone) {
      const fr = sol.nearFrustum!;
      // forward = (+s, 0, 0), up = (0, 1, 0), right = (0, 0, +s)
      const depth = (ax - cx) * s;
      const camX = (az - cz) * s;
      const camY = ay - cy;
      const projX = (camX * fr.refDist) / depth;
      const projY = (camY * fr.refDist) / depth;
      const u = (projX - fr.left) / (fr.right - fr.left);
      const v = (projY - fr.bottom) / (fr.top - fr.bottom);
      // Shader samples uNear = (s * z_local / R) * 0.5 + 0.5, v = (y_local / R) * 0.5 + 0.5
      const zP = s * (u * 2 - 1) * lensRadiusCm;
      const yP = lensOffsetYCm + (v * 2 - 1) * lensRadiusCm;
      return { zone: 'near', yP, zP };
    } else {
      const fr = sol.farFrustum!;
      // forward = (-s, 0, 0), up = (0, -1, 0), right = (0, 0, +s)
      const depth = (ax - cx) * -s;
      const camX = (az - cz) * s;
      const camY = -(ay - cy);
      const projX = (camX * fr.refDist) / depth;
      const projY = (camY * fr.refDist) / depth;
      const u = (projX - fr.left) / (fr.right - fr.left);
      const v = (projY - fr.bottom) / (fr.top - fr.bottom);
      // Shader samples uFar = 1 - uNear = (-s * z_local / R) * 0.5 + 0.5, v = (y_local / R) * 0.5 + 0.5
      const zP = -s * (u * 2 - 1) * lensRadiusCm;
      const yP = lensOffsetYCm + (v * 2 - 1) * lensRadiusCm;
      return { zone: 'far', yP, zP };
    }
  }

  throw new Error(`Unsupported mode in helper: ${sol.mode} (lensX=${lensXCm})`);
}

describe('solveThinLensViewCamera — exact optical equivalence & Wang Yaoqiang regimes', () => {
  const f = 10;
  const R = 4.0;

  it('matches exact thin-lens ray tracing for beyond-focal far zone (camera right of real image -> inverted)', () => {
    // f=10, u=25 -> v=16.67; camera at x=30 (right of real image v=16.67)
    const cam: [number, number, number] = [30, 3.5, 5.2];
    const point: [number, number, number] = [-25, 2.1, -1.4];
    const sol = solveThinLensViewCamera({
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      objectDistanceCm: 25,
    });
    expect(sol.mode).toBe('beyond-focal');
    expect(sol.viewingZone).toBe('beyond-near-point-inverted');
    expect(sol.perceivedOrientation).toBe('inverted');
    expect(sol.defocusBlurUv).toBe(0);

    const exact = tracePointThroughThinLensToCamera({
      pointWorld: point,
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
    })!;
    const proj = projectPointViaVirtualCamera(sol, point, 0, 0, R);
    expect(proj.zone).toBe('far');
    expect(proj.yP).toBeCloseTo(exact.yP, 5);
    expect(proj.zP).toBeCloseTo(exact.zP, 5);
  });

  it('matches exact thin-lens ray tracing for beyond-focal near zone: u < f (virtual upright magnified)', () => {
    const cam: [number, number, number] = [30, -2.4, 4.1];
    const point: [number, number, number] = [-7, 1.5, 0.8];
    const sol = solveThinLensViewCamera({
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      objectDistanceCm: 7,
    });
    expect(sol.mode).toBe('beyond-focal');
    expect(sol.viewingZone).toBe('virtual-image-upright');
    expect(sol.perceivedOrientation).toBe('upright');
    expect(sol.defocusBlurUv).toBe(0);

    const exact = tracePointThroughThinLensToCamera({
      pointWorld: point,
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
    })!;
    const proj = projectPointViaVirtualCamera(sol, point, 0, 0, R);
    expect(proj.zone).toBe('near');
    expect(proj.yP).toBeCloseTo(exact.yP, 5);
    expect(proj.zP).toBeCloseTo(exact.zP, 5);
  });

  it('reproduces Wang Yaoqiang core theorem: u > f with camera LEFT of real image -> UPRIGHT & defocused', () => {
    // f=10, u=12 -> real image at v=60; camera at x=30 (left of S'!)
    // Conjugate plane |x*| = 15 > u = 12 -> point lies in NEAR zone -> UPRIGHT!
    const cam: [number, number, number] = [30, 0, 0];
    const pointTop: [number, number, number] = [-12, 1.5, 0];
    const sol = solveThinLensViewCamera({
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      objectDistanceCm: 12,
    });
    expect(sol.mode).toBe('beyond-focal');
    expect(sol.perceivedOrientation).toBe('upright');
    expect(sol.defocusBlurUv).toBeGreaterThan(0);

    const exact = tracePointThroughThinLensToCamera({
      pointWorld: pointTop,
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
    })!;
    const proj = projectPointViaVirtualCamera(sol, pointTop, 0, 0, R);
    expect(proj.zone).toBe('near');
    expect(proj.yP).toBeGreaterThan(0); // UPRIGHT!
    expect(proj.yP).toBeCloseTo(exact.yP, 5);
  });

  it('reproduces Wang Yaoqiang focal-plane theorem: u == f -> SHARP UPRIGHT magnified image', () => {
    const cam: [number, number, number] = [30, 0, 0];
    const pointTop: [number, number, number] = [-10, 1.0, 0];
    const sol = solveThinLensViewCamera({
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      objectDistanceCm: 10,
    });
    expect(sol.defocusBlurUv).toBe(0);
    const proj = projectPointViaVirtualCamera(sol, pointTop, 0, 0, R);
    expect(proj.zone).toBe('near');
    expect(proj.yP).toBeCloseTo(3.0, 5); // magnified 3x upright: yP = yA * (D / f) = 1 * 30 / 10
  });

  it('reproduces Wang Yaoqiang blind zone: camera right at real image v -> maximum defocus blur', () => {
    // f=10, u=15 -> v=30; camera at x=30
    const sol = solveThinLensViewCamera({
      cameraPos: [30, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      objectDistanceCm: 15,
    });
    expect(sol.viewingZone).toBe('at-real-image-blind');
    expect(sol.defocusBlurUv).toBeGreaterThan(0.06);
  });

  it('reproduces Wang Yaoqiang reading-glasses theorem: camera inside f (D < f) -> ALL objects upright', () => {
    const cam: [number, number, number] = [6, 1.2, -2.5];
    for (const u of [5, 10, 25, 45]) {
      const point: [number, number, number] = [-u, 1.8, 1.1];
      const sol = solveThinLensViewCamera({
        cameraPos: cam,
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: f,
        lensRadiusCm: R,
        objectDistanceCm: u,
      });
      expect(sol.mode).toBe('inside-focal');
      const exact = tracePointThroughThinLensToCamera({
        pointWorld: point,
        cameraPos: cam,
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: f,
      })!;
      const proj = projectPointViaVirtualCamera(sol, point, 0, 0, R);
      expect(proj.yP).toBeCloseTo(exact.yP, 5);
      expect(proj.zP).toBeCloseTo(exact.zP, 5);
    }
  });

  it('supports displaced lens (lensXCm, lensOffsetYCm) and observer on object side (-X)', () => {
    const cam: [number, number, number] = [-28, 2.0, 3.0];
    const point: [number, number, number] = [26, 3.5, -1.5];
    const sol = solveThinLensViewCamera({
      cameraPos: cam,
      lensXCm: 4,
      lensOffsetYCm: 1.5,
      focalLengthCm: f,
      lensRadiusCm: R,
    });
    expect(sol.observerWorldSide).toBe(-1);
    expect(sol.mode).toBe('beyond-focal');
    const exact = tracePointThroughThinLensToCamera({
      pointWorld: point,
      cameraPos: cam,
      lensXCm: 4,
      lensOffsetYCm: 1.5,
      focalLengthCm: f,
    })!;
    const proj = projectPointViaVirtualCamera(sol, point, 4, 1.5, R);
    expect(proj.yP).toBeCloseTo(exact.yP, 5);
    expect(proj.zP).toBeCloseTo(exact.zP, 5);
  });

  it('disables refraction gracefully at extreme edge-on grazing angle', () => {
    const sol = solveThinLensViewCamera({
      cameraPos: [0.2, 0, 100],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
    });
    expect(sol.active).toBe(false);
    expect(sol.mode).toBe('grazing');
  });

  it('does not trigger axial D==v blind-spot defocus and stays continuous across D=v when observing obliquely at z=40', () => {
    const solAfter = solveThinLensViewCamera({
      cameraPos: [20.1, 0, 40],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    });
    const solBefore = solveThinLensViewCamera({
      cameraPos: [19.9, 0, 40],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    });
    expect(solAfter.active).toBe(true);
    expect(solBefore.active).toBe(true);
    expect(solAfter.viewingZone).not.toBe('at-real-image-blind');
    expect(solBefore.viewingZone).toBe('virtual-object-in-front-of-retina');
    expect(solBefore.perceivedOrientation).toBe('upright');
    expect(solAfter.defocusBlurUv).toBeLessThan(0.01);
    expect(solBefore.defocusBlurUv).toBeLessThan(0.01);
    expect(Math.abs(solAfter.defocusBlurUv - solBefore.defocusBlurUv)).toBeLessThan(0.002);

    // Smoothly transitions across the blind-band boundary (|D - vReal| = 0.65) without a cliff jump
    const solInsideEdge = solveThinLensViewCamera({
      cameraPos: [19.36, 0, 40],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    });
    const solOutsideEdge = solveThinLensViewCamera({
      cameraPos: [19.34, 0, 40],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    });
    expect(Math.abs(solInsideEdge.defocusBlurUv - solOutsideEdge.defocusBlurUv)).toBeLessThan(0.02);
  });

  it('classifies oblique observer in front of real image (D < vReal) as virtual-object upright, not inverted', () => {
    // f=10, u=20 -> vReal=20; observer at D=12 < vReal, off-axis z=10
    const sol = solveThinLensViewCamera({
      cameraPos: [12, 0, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    });
    expect(sol.active).toBe(true);
    expect(sol.viewingZone).toBe('virtual-object-in-front-of-retina');
    expect(sol.perceivedOrientation).toBe('upright');
    expect(sol.defocusBlurUv).toBeGreaterThan(0.01);
  });

  it('rejects non-positive focalLengthCm / lensRadiusCm and invalid ray-trace inputs', () => {
    expect(
      solveThinLensViewCamera({
        cameraPos: [25, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: 0,
        lensRadiusCm: R,
      }).active,
    ).toBe(false);
    expect(
      solveThinLensViewCamera({
        cameraPos: [25, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: -10,
        lensRadiusCm: R,
      }).active,
    ).toBe(false);
    expect(
      solveThinLensViewCamera({
        cameraPos: [25, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: 10,
        lensRadiusCm: 0,
      }).active,
    ).toBe(false);
    expect(
      tracePointThroughThinLensToCamera({
        pointWorld: [Number.NaN, 0, 0],
        cameraPos: [25, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: 10,
      }),
    ).toBeNull();
    expect(
      tracePointThroughThinLensToCamera({
        pointWorld: [-20, 1, 0],
        cameraPos: [25, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: 0,
      }),
    ).toBeNull();
  });

  it('guards against non-finite inputs without propagating NaN', () => {
    const sol = solveThinLensViewCamera({
      cameraPos: [Number.NaN, 0, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
    });
    expect(sol.active).toBe(false);
    expect(Number.isFinite(sol.defocusBlurUv)).toBe(true);
  });

  it('transitions defocus monotonically across oblique blind-band boundary without spiking to 0.075', () => {
    // f=10, u=20 -> vReal=20; off-axis z=40, move outward from 20 across 19.65..19.34
    const samples = [20.0, 19.6, 19.45, 19.36, 19.34].map((x) =>
      solveThinLensViewCamera({
        cameraPos: [x, 0, 40],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: 10,
        lensRadiusCm: R,
        objectDistanceCm: 20,
      }).defocusBlurUv,
    );
    // Must stay smooth and never spike above the outside-edge blur value
    const outsideEdgeBlur = samples[samples.length - 1]!;
    for (let i = 0; i < samples.length - 1; i += 1) {
      expect(samples[i]!).toBeLessThanOrEqual(outsideEdgeBlur + 1e-4);
    }
    expect(Math.abs(samples[3]! - samples[4]!)).toBeLessThan(0.005);

    // Regression guard: oblique observer at z=10 crossing x=vReal (20) from D=22 -> 18 must not show
    // a non-physical sharp blur spike at D = vReal + 0.66 (20.66 cm)
    const blurAt22 = solveThinLensViewCamera({
      cameraPos: [22.0, 0, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    }).defocusBlurUv;
    const blurAt2066 = solveThinLensViewCamera({
      cameraPos: [20.66, 0, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    }).defocusBlurUv;
    const blurAt20 = solveThinLensViewCamera({
      cameraPos: [20.0, 0, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    }).defocusBlurUv;
    expect(blurAt2066).toBeLessThan(0.015);
    expect(Math.abs(blurAt2066 - blurAt20)).toBeLessThan(0.005);
    expect(Math.abs(blurAt2066 - blurAt22)).toBeLessThan(0.005);

    // Regression guard: crossing offAxisDist = 0.5 cm inside |D - vReal| <= 0.65 cm stays C1-continuous
    const blurOff049 = solveThinLensViewCamera({
      cameraPos: [19.4, 0, 0.49],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    }).defocusBlurUv;
    const blurOff051 = solveThinLensViewCamera({
      cameraPos: [19.4, 0, 0.51],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
    }).defocusBlurUv;
    expect(Math.abs(blurOff051 - blurOff049)).toBeLessThan(0.001);
  });

  it('handles at-focal mode, collimatedParallel suppression, and mirrored xSign = -1', () => {
    const atFocal = solveThinLensViewCamera({
      cameraPos: [10.05, 2, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 25,
    });
    expect(atFocal.active).toBe(true);
    expect(atFocal.mode).toBe('at-focal');
    expect(atFocal.parallelDirWorld).not.toBeNull();
    const len = Math.hypot(
      atFocal.parallelDirWorld![0],
      atFocal.parallelDirWorld![1],
      atFocal.parallelDirWorld![2],
    );
    expect(len).toBeCloseTo(1, 5);

    const parallelSol = solveThinLensViewCamera({
      cameraPos: [20, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 20,
      collimatedParallel: true,
    });
    expect(parallelSol.active).toBe(true);
    expect(parallelSol.defocusBlurUv).toBe(0);
    expect(parallelSol.viewingZone).toBeNull();

    const mirrored = solveThinLensViewCamera({
      cameraPos: [-25, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: R,
      objectDistanceCm: 25,
      xSign: -1,
    });
    expect(mirrored.active).toBe(true);
    expect(mirrored.isObserverOnImageSide).toBe(true);
    expect(mirrored.mode).toBe('beyond-focal');
  });
});
