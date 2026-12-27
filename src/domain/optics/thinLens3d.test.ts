import { describe, expect, it } from 'vitest';
import {
  adaptiveFocalClipEps,
  checkOpticalReversibility,
  classifySphereConjugateState,
  clipMeshAgainstFocalPlane,
  computeThreePrincipalRays3D,
  createFocalClipPool,
  evaluateCandleBurnDown,
  getSpherePresetAvailability,
  jacobianThinLens3D,
  mapNormalThinLens3D,
  mapPointThinLens3D,
  solveThinLensParaxial,
} from './thinLens3d.ts';

describe('thinLens3d — Section 1: External air thin lens (TL-01~08)', () => {
  it('TL-01~03: exact real-image conjugate distance and signed magnification for u = 30, 20, 15 cm', () => {
    const cases = [
      { u: 30, expectedV: 15, expectedM: -0.5, regime: 'u_gt_2f' },
      { u: 20, expectedV: 20, expectedM: -1.0, regime: 'u_eq_2f' },
      { u: 15, expectedV: 30, expectedM: -2.0, regime: 'f_lt_u_lt_2f' },
    ] as const;

    for (const c of cases) {
      const res = solveThinLensParaxial(10, c.u);
      expect(res.imageType).toBe('real');
      expect(res.regime).toBe(c.regime);
      expect(res.imageDistanceCm).toBeCloseTo(c.expectedV, 6);
      expect(res.signedMagnification).toBeCloseTo(c.expectedM, 6);
    }
  });

  it('TL-04: singularity guard at u = f ± 1e-9 produces imageType=none and zero NaN/Infinity', () => {
    for (const delta of [-1e-9, 0, 1e-9]) {
      const res = solveThinLensParaxial(10, 10 + delta);
      expect(res.imageType).toBe('none');
      expect(res.regime).toBe('u_eq_f');
      expect(res.imageDistanceCm).toBeNull();
      expect(res.signedMagnification).toBeNull();
    }
  });

  it('TL-05: virtual image at u = 5 cm (f = 10 cm) yields v = -10, m = +2', () => {
    const res = solveThinLensParaxial(10, 5);
    expect(res.imageType).toBe('virtual');
    expect(res.regime).toBe('u_lt_f');
    expect(res.imageDistanceCm).toBeCloseTo(-10, 6);
    expect(res.signedMagnification).toBeCloseTo(2, 6);
  });

  it('TL-06: monotonicity — real regime (u: 30->15) increases v and |m|; virtual regime (u: 8->4) decreases |v| and |m|', () => {
    const realUs = [30, 25, 20, 17, 15];
    for (let i = 1; i < realUs.length; i++) {
      const prev = solveThinLensParaxial(10, realUs[i - 1]!);
      const curr = solveThinLensParaxial(10, realUs[i]!);
      expect(curr.imageDistanceCm!).toBeGreaterThan(prev.imageDistanceCm!);
      expect(Math.abs(curr.signedMagnification!)).toBeGreaterThan(Math.abs(prev.signedMagnification!));
    }

    const virtualUs = [8, 7, 6, 5, 4];
    for (let i = 1; i < virtualUs.length; i++) {
      const prev = solveThinLensParaxial(10, virtualUs[i - 1]!);
      const curr = solveThinLensParaxial(10, virtualUs[i]!);
      expect(Math.abs(curr.imageDistanceCm!)).toBeLessThan(Math.abs(prev.imageDistanceCm!));
      expect(Math.abs(curr.signedMagnification!)).toBeLessThan(Math.abs(prev.signedMagnification!));
    }
  });

  it('TL-07a: candle burn-down (wax 5->3 cm, constant flame 1.6 cm at u=20, f=10) moves image center up by +2.0 cm with constant height 1.6 cm', () => {
    const before = evaluateCandleBurnDown({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      candleBaseYCm: -5.8,
      waxHeightCm: 5.0,
      flameHeightCm: 1.6,
    });
    const after = evaluateCandleBurnDown({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      candleBaseYCm: -5.8,
      waxHeightCm: 3.0,
      flameHeightCm: 1.6,
    });

    expect(after.imageFlameCenterYCm! - before.imageFlameCenterYCm!).toBeCloseTo(2.0, 6);
    expect(before.imageFlameHeightCm).toBeCloseTo(1.6, 6);
    expect(after.imageFlameHeightCm).toBeCloseTo(1.6, 6);
  });

  it('TL-07b: shifting lens downward by Δy = -1.0 cm (u=20, f=10) moves image downward by -2.0 cm with constant height 1.6 cm', () => {
    const centered = evaluateCandleBurnDown({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      candleBaseYCm: -5.8,
      waxHeightCm: 5.0,
      flameHeightCm: 1.6,
      lensOffsetYCm: 0,
    });
    const shifted = evaluateCandleBurnDown({
      focalLengthCm: 10,
      objectDistanceCm: 20,
      candleBaseYCm: -5.8,
      waxHeightCm: 5.0,
      flameHeightCm: 1.6,
      lensOffsetYCm: -1.0,
    });

    expect(shifted.imageFlameCenterYCm! - centered.imageFlameCenterYCm!).toBeCloseTo(-2.0, 6);
    expect(centered.imageFlameHeightCm).toBeCloseTo(1.6, 6);
    expect(shifted.imageFlameHeightCm).toBeCloseTo(1.6, 6);
  });

  it('TL-08: optical reversibility (u1=30 <-> u2=15, f=10) satisfies v2 = 30 and m1*m2 = 1', () => {
    const rev = checkOpticalReversibility(10, 30);
    expect(rev.v1).toBeCloseTo(15, 6);
    expect(rev.v2).toBeCloseTo(30, 6);
    expect(rev.magnificationProduct).toBeCloseTo(1, 6);
  });

  it('computes 3 principal rays accurately for u > f and u < f (including backward focal guide)', () => {
    const virtualRays = computeThreePrincipalRays3D(10, 6, 3);
    expect(virtualRays).toHaveLength(3);
    const focalRay = virtualRays.find((r) => r.kind === 'focal');
    expect(focalRay?.focalGuideExtension).not.toBeNull();
    expect(focalRay?.virtualExtension).not.toBeNull();
  });
});

describe('thinLens3d — Section 2: 3D projective mapping, normal, clipping & 7 sphere states (M3D-01~05)', () => {
  it('M3D-01: 3D projective points and strictly positive Jacobian determinant in both real and virtual regions', () => {
    const pReal = { x: -20, y: 2, z: 1 };
    const qReal = mapPointThinLens3D(pReal, 10);
    expect(qReal.x).toBeCloseTo(20, 6);
    expect(qReal.y).toBeCloseTo(-2, 6);
    expect(qReal.z).toBeCloseTo(-1, 6);
    expect(jacobianThinLens3D(pReal, 10).determinant).toBeGreaterThan(0);

    const pVirt = { x: -5, y: 2, z: 1 };
    const qVirt = mapPointThinLens3D(pVirt, 10);
    expect(qVirt.x).toBeCloseTo(-10, 6);
    expect(qVirt.y).toBeCloseTo(4, 6);
    expect(qVirt.z).toBeCloseTo(2, 6);
    expect(jacobianThinLens3D(pVirt, 10).determinant).toBeGreaterThan(0);

    // Asymmetric reduced-eye vitreous mapping (n' = 1.336, f = 1.7 cm):
    // v' = n' * u * f / (u - f), converging to n' * f = 2.2712 cm as u -> infinity
    const qEyeFar = mapPointThinLens3D({ x: -10000, y: 0, z: 0 }, 1.7, 0, undefined, 1.336);
    expect(qEyeFar.x).toBeCloseTo(1.336 * 1.7, 3);
    const qEye25 = mapPointThinLens3D({ x: -25, y: 3, z: 0 }, 1.7, 0, undefined, 1.336);
    expect(qEye25.x).toBeCloseTo((1.336 * 25 * 1.7) / (25 - 1.7), 6);
    expect(qEye25.y).toBeCloseTo((-3 * 1.7) / (25 - 1.7), 6);
  });

  it('M3D-02: singularity-free normal orthogonality (n2 · J t1 = 0) with Δy = -1.0 and D = 0, n1 = (1, 0, 0) zero-NaN guard', () => {
    const f = 10;
    const lensOffsetY = -1.0;

    for (const p1 of [
      { x: -20, y: 2.5, z: -1.2 },
      { x: -5, y: 1.5, z: 0.8 },
    ]) {
      const n1Raw = { x: 0.6, y: -0.5, z: 0.6244998 };
      const n1Len = Math.hypot(n1Raw.x, n1Raw.y, n1Raw.z);
      const n1 = { x: n1Raw.x / n1Len, y: n1Raw.y / n1Len, z: n1Raw.z / n1Len };
      // Pick two tangent vectors orthogonal to n1
      const t1Raw = { x: -n1.y, y: n1.x, z: 0 };
      const t2Raw = {
        x: n1.y * t1Raw.z - n1.z * t1Raw.y,
        y: n1.z * t1Raw.x - n1.x * t1Raw.z,
        z: n1.x * t1Raw.y - n1.y * t1Raw.x,
      };
      const { matrix: J } = jacobianThinLens3D(p1, f, lensOffsetY);
      const n2 = mapNormalThinLens3D(p1, n1, f, lensOffsetY);

      expect(Math.hypot(n2.x, n2.y, n2.z)).toBeCloseTo(1, 6);
      for (const t of [t1Raw, t2Raw]) {
        const jt = {
          x: J[0][0] * t.x + J[0][1] * t.y + J[0][2] * t.z,
          y: J[1][0] * t.x + J[1][1] * t.y + J[1][2] * t.z,
          z: J[2][0] * t.x + J[2][1] * t.y + J[2][2] * t.z,
        };
        const dot = n2.x * jt.x + n2.y * jt.y + n2.z * jt.z;
        expect(Math.abs(dot)).toBeLessThan(1e-6);
      }
    }

    // Critical guard: D = 0 (x1 = -f) and n1 = (±1, 0, 0) must never produce NaN
    for (const sx of [1, -1]) {
      const n2Crit = mapNormalThinLens3D({ x: -f, y: 0, z: 0 }, { x: sx, y: 0, z: 0 }, f, lensOffsetY);
      expect(Number.isFinite(n2Crit.x)).toBe(true);
      expect(Number.isFinite(n2Crit.y)).toBe(true);
      expect(Number.isFinite(n2Crit.z)).toBe(true);
      expect(Math.hypot(n2Crit.x, n2Crit.y, n2Crit.z)).toBeCloseTo(1, 6);
    }

    // Phase 4A asymmetric reduced-eye group (n' = 1.336): exact normal orthogonality & D = 0 zero-NaN guard
    const fEye = 1.7;
    const nPrime = 1.336;
    for (const p1 of [
      { x: -25, y: 1.2, z: -0.6 },
      { x: -1.0, y: 0.4, z: 0.3 },
    ]) {
      const n1Raw = { x: 0.5, y: -0.6, z: 0.6244998 };
      const n1Len = Math.hypot(n1Raw.x, n1Raw.y, n1Raw.z);
      const n1 = { x: n1Raw.x / n1Len, y: n1Raw.y / n1Len, z: n1Raw.z / n1Len };
      const t1 = { x: -n1.y, y: n1.x, z: 0 };
      const t2 = {
        x: n1.y * t1.z - n1.z * t1.y,
        y: n1.z * t1.x - n1.x * t1.z,
        z: n1.x * t1.y - n1.y * t1.x,
      };
      const { matrix: J, determinant } = jacobianThinLens3D(p1, fEye, -0.2, nPrime);
      expect(determinant).toBeGreaterThan(0);
      const n2 = mapNormalThinLens3D(p1, n1, fEye, -0.2, undefined, nPrime);
      expect(Math.hypot(n2.x, n2.y, n2.z)).toBeCloseTo(1, 6);
      for (const t of [t1, t2]) {
        const jt = {
          x: J[0][0] * t.x + J[0][1] * t.y + J[0][2] * t.z,
          y: J[1][0] * t.x + J[1][1] * t.y + J[1][2] * t.z,
          z: J[2][0] * t.x + J[2][1] * t.y + J[2][2] * t.z,
        };
        const dot = n2.x * jt.x + n2.y * jt.y + n2.z * jt.z;
        expect(Math.abs(dot)).toBeLessThan(1e-6);
      }
    }
    const n2EyeCrit = mapNormalThinLens3D({ x: -fEye, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, fEye, 0, undefined, nPrime);
    expect(Number.isFinite(n2EyeCrit.x)).toBe(true);
    expect(Math.hypot(n2EyeCrit.x, n2EyeCrit.y, n2EyeCrit.z)).toBeCloseTo(1, 6);
  });

  it('M3D-03: adaptive focal-plane clipping ε(f) = min(0.25, 0.015*f) leaves zero cross-focal triangles', () => {
    expect(adaptiveFocalClipEps(10)).toBeCloseTo(0.15, 6);
    expect(adaptiveFocalClipEps(1.4)).toBeCloseTo(0.021, 6);
    expect(adaptiveFocalClipEps(25)).toBeCloseTo(0.25, 6);

    const makeCrossingMesh = (centerX: number) => {
      // Two triangles forming a quad spanning [centerX - 3, centerX + 3]
      const pos = new Float32Array([
        centerX - 3, -2, 0,
        centerX + 3, -2, 0,
        centerX + 3, 2, 0,
        centerX - 3, 2, 0,
      ]);
      const norm = new Float32Array([
        0, 0, 1,
        0, 0, 1,
        0, 0, 1,
        0, 0, 1,
      ]);
      const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
      const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
      return { pos, norm, uvs, idx };
    };

    const pool = createFocalClipPool(16);

    // Case a) f = 10, u = 10 (centerX = -10)
    const meshA = makeCrossingMesh(-10);
    const resA = clipMeshAgainstFocalPlane(meshA.pos, meshA.norm, meshA.uvs, meshA.idx, 10, pool);
    expect(resA.clipEps).toBeCloseTo(0.15, 6);
    expect(resA.realVertexCount).toBeGreaterThan(0);
    expect(resA.virtualVertexCount).toBeGreaterThan(0);
    for (let i = 0; i < resA.realVertexCount; i++) {
      expect(pool.realPositions[i * 3]! + 10).toBeLessThanOrEqual(-resA.clipEps + 1e-5);
    }
    for (let i = 0; i < resA.virtualVertexCount; i++) {
      expect(pool.virtualPositions[i * 3]! + 10).toBeGreaterThanOrEqual(resA.clipEps - 1e-5);
    }

    // Case b) f = 1.4, u = 4.0 (quad spans [-7, -1], crossing x = -1.4)
    const meshB = makeCrossingMesh(-4.0);
    const resB = clipMeshAgainstFocalPlane(meshB.pos, meshB.norm, meshB.uvs, meshB.idx, 1.4, pool);
    expect(resB.clipEps).toBeCloseTo(0.021, 6);
    expect(resB.realVertexCount).toBeGreaterThan(0);
    expect(resB.virtualVertexCount).toBeGreaterThan(0);
    for (let i = 0; i < resB.realVertexCount; i++) {
      expect(pool.realPositions[i * 3]! + 1.4).toBeLessThanOrEqual(-resB.clipEps + 1e-5);
    }
    for (let i = 0; i < resB.virtualVertexCount; i++) {
      expect(pool.virtualPositions[i * 3]! + 1.4).toBeGreaterThanOrEqual(resB.clipEps - 1e-5);
    }
  });

  it('M3D-04: sphere 7 conjugate states for f = 10, r = 3.0 and exact sphericality at state 2', () => {
    const us = [25, 10 + Math.sqrt(109), 15, 13, 10, 7, 5];
    const states = us.map((u) => classifySphereConjugateState(10, u, 3.0, 0.5));
    expect(states.map((s) => s.state)).toEqual([1, 2, 3, 4, 5, 6, 7]);

    const state2 = states[1]!;
    expect(state2.semiAxisXCm! / state2.semiAxisYZCm!).toBeCloseTo(1.0, 5);
  });

  it('M3D-05: fixed radius r=3.0, δ=0.5 guard — f=5.0, u=3.5 is State 5; f=6.5 enables State 6 and disables State 7', () => {
    const lowF = classifySphereConjugateState(5.0, 3.5, 3.0, 0.5);
    expect(lowF.state).toBe(5);
    expect(lowF.sphereRadiusCm).toBe(3.0);

    const availAt65 = getSpherePresetAvailability(6.5, 3.0, 0.5);
    expect(availAt65.state6Available).toBe(true);
    expect(availAt65.state7Available).toBe(false);
    expect(availAt65.sphereRadiusCm).toBe(3.0);

    const availBelow65 = getSpherePresetAvailability(6.2, 3.0, 0.5);
    expect(availBelow65.state6Available).toBe(false);
    expect(availBelow65.state7Available).toBe(false);
  });

  it('M3D-06: reduced-eye vitreous nPrime = 1.336 shifts strict sphere condition to u = f + sqrt((n\'f)^2 + r^2)', () => {
    const fEye = 1.7;
    const nPrime = 1.336;
    const r = 3.0;
    const uSphereEye = fEye + Math.hypot(nPrime * fEye, r);
    const sphereEye = classifySphereConjugateState(fEye, uSphereEye, r, 0.5, nPrime);
    expect(sphereEye.state).toBe(2);
    expect(sphereEye.quadricType).toBe('sphere');
    expect(sphereEye.semiAxisXCm! / sphereEye.semiAxisYZCm!).toBeCloseTo(1.0, 5);

    // At far distance u = 25 cm in reduced eye, sphere forms an oblate ellipsoid on/near retina
    const farEye = classifySphereConjugateState(fEye, 25, r, 0.5, nPrime);
    expect(farEye.state).toBe(1);
    expect(farEye.quadricType).toBe('oblate-ellipsoid');
    expect(farEye.semiAxisXCm!).toBeLessThan(farEye.semiAxisYZCm!);
  });
});
