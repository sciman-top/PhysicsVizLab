import { describe, expect, it } from 'vitest';
import {
  adaptiveFocalClipEps,
  checkOpticalReversibility,
  classifySphereConjugateState,
  clipMappedTriangleToAABB,
  clipMeshAgainstFocalPlane,
  computePointSourceFanRays3D,
  computeThreePrincipalRays3D,
  createFocalClipPool,
  evaluateCandleBurnDown,
  evaluateModeBObjectImaging,
  getModeBMinObjectDistanceCm,
  getSpherePresetAvailability,
  getSphereSnapTargets,
  jacobianThinLens3D,
  LENS_INCIDENT_EPS_CM,
  mapNormalThinLens3D,
  mapPointThinLens3D,
  MODE_B_IMAGE_BOUND_CM,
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

  it('computes point-bulb multi-ray fan across u > f (converging), u = f (parallel), and u < f (diverging but bent inward)', () => {
    // 1. u = f: strictly parallel emergence (slopeOut === 0)
    const parallelFan = computePointSourceFanRays3D(10, 10, 0, 0, 4.0, 55, 5);
    expect(parallelFan).toHaveLength(5);
    for (const ray of parallelFan) {
      expect(ray.slopeOut).toBeCloseTo(0, 9);
      expect(ray.unrefractedForwardGuide).toBeNull();
    }

    // 2. u > f (u = 20, f = 10): all rays converge strictly at real image x = v = 20 cm
    const convergingFan = computePointSourceFanRays3D(10, 20, 0, 0, 4.0, 55, 5);
    for (const ray of convergingFan) {
      const yAtV = ray.incident[1].y + ray.slopeOut * 20;
      expect(yAtV).toBeCloseTo(0, 9);
      expect(ray.unrefractedForwardGuide).toBeNull();
    }

    // 3. u < f (u = 6, f = 10): rays still diverge, but strictly less than incident direction (bent toward axis)
    const divergingFan = computePointSourceFanRays3D(10, 6, 0, 0, 4.0, 55, 3);
    expect(divergingFan).toHaveLength(3);
    const upperRay = divergingFan[2]!;
    expect(upperRay.slopeIn).toBeGreaterThan(0);
    expect(upperRay.slopeOut).toBeGreaterThan(0);
    expect(upperRay.slopeOut).toBeLessThan(upperRay.slopeIn);
    expect(upperRay.unrefractedForwardGuide).not.toBeNull();
    const lowerRay = divergingFan[0]!;
    expect(lowerRay.slopeIn).toBeLessThan(0);
    expect(lowerRay.slopeOut).toBeLessThan(0);
    expect(lowerRay.slopeOut).toBeGreaterThan(lowerRay.slopeIn);
    expect(lowerRay.unrefractedForwardGuide).not.toBeNull();

    // 4. rayCount = 2 emits symmetric upper/lower extreme rays at +/-0.82 aperture
    const twoRayFan = computePointSourceFanRays3D(10, 20, 0, 0, 4.0, 55, 2);
    expect(twoRayFan).toHaveLength(2);
    expect(twoRayFan[0]!.incident[1].y).toBeCloseTo(-0.82 * 4.0, 9);
    expect(twoRayFan[1]!.incident[1].y).toBeCloseTo(0.82 * 4.0, 9);
    for (const ray of twoRayFan) {
      expect(ray.incident[1].y + ray.slopeOut * 20).toBeCloseTo(0, 9);
    }
  });

  it('emits real lens-rim edge rays alongside virtual construction rays when object exceeds lens aperture', () => {
    // f = 10, u = 20, objectTipY = 5.5 > lensRadius = 4.0 -> conjugate real image at (20, -5.5, 0)
    const rays = computeThreePrincipalRays3D(10, 20, 5.5, 0, -50, 55, 4.0, true);
    const parallelRay = rays.find((r) => r.kind === 'parallel');
    const edgeRays = rays.filter((r) => r.kind === 'edge');
    const centerRay = rays.find((r) => r.kind === 'center');
    const focalRay = rays.find((r) => r.kind === 'focal');

    expect(parallelRay?.isVirtualApertureRay).toBe(true);
    expect(focalRay).toBeUndefined();
    expect(centerRay?.isVirtualApertureRay).toBeUndefined();
    expect(edgeRays).toHaveLength(1);
    expect(edgeRays[0]!.incident[1].y).toBeGreaterThan(0);

    // Every real & virtual ray intersects strictly at the conjugate real image (x = 20, y = -5.5)
    for (const ray of rays) {
      const hitY = ray.incident[1].y;
      const endY = ray.refracted[1].y;
      const slope = (endY - hitY) / (ray.refracted[1].x - ray.refracted[0].x);
      const yAtV = hitY + slope * 20;
      expect(yAtV).toBeCloseTo(-5.5, 6);
    }

    // When object stays within lens height (tip.y = 2.0 <= 4.0) even if focal ray misses aperture (u = 6 < f = 10),
    // no rim-edge or virtual aperture rays should appear.
    const inBoundsVirtual = computeThreePrincipalRays3D(10, 6, 2.0, 0, -50, 55, 4.0, true);
    expect(inBoundsVirtual.filter((r) => r.kind === 'edge')).toHaveLength(0);
    expect(inBoundsVirtual.some((r) => r.isVirtualApertureRay)).toBe(false);
    expect(inBoundsVirtual.find((r) => r.kind === 'focal')).toBeUndefined();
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

  it('M3D-07: solveThinLensParaxial accounts for lensXCm when reporting isOutOfBenchRange', () => {
    // f = 10, u = 13 -> v = 43.33 cm: fits bench at lensX = 0, overflows at lensX = +15 (58.33 > 50)
    expect(solveThinLensParaxial(10, 13, 0, 0).isOutOfBenchRange).toBe(false);
    expect(solveThinLensParaxial(10, 13, 0, 15).isOutOfBenchRange).toBe(true);
    // f = 10, u = 12 -> v = 60 cm: overflows at lensX = 0, fits when lens shifts left to -10 (50 <= 50)
    expect(solveThinLensParaxial(10, 12, 0, 0).isOutOfBenchRange).toBe(true);
    expect(solveThinLensParaxial(10, 12, 0, -10).isOutOfBenchRange).toBe(false);
  });

  it('M3D-08: H-6 finite/positive guards & safe out-of-bounds / invalid-eps focal clipping', () => {
    expect(() => computeThreePrincipalRays3D(10, 20, Number.NaN)).toThrow(RangeError);
    expect(() => computeThreePrincipalRays3D(10, 20, 3, 0, -50, 55, -2)).toThrow(RangeError);
    expect(() => mapPointThinLens3D({ x: -20, y: 0, z: 0 }, 0)).toThrow(RangeError);
    expect(() => mapPointThinLens3D({ x: Number.NaN, y: 0, z: 0 }, 10)).toThrow(RangeError);
    expect(() => jacobianThinLens3D({ x: -20, y: 0, z: 0 }, -5)).toThrow(RangeError);
    expect(() => mapNormalThinLens3D({ x: -20, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 10, 0, undefined, 0)).toThrow(
      RangeError,
    );
    expect(() => classifySphereConjugateState(10, 20, -1)).toThrow(RangeError);
    expect(() => classifySphereConjugateState(10, Number.NaN, 3)).toThrow(RangeError);

    // clipMeshAgainstFocalPlane falls back safely on clipEps <= 0 / NaN and skips out-of-bounds indices
    const pool = createFocalClipPool(4);
    const pos = new Float32Array([-15, 0, 0, -5, 0, 0, -10, 2, 0]);
    const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uvs = new Float32Array([0, 0, 1, 0, 0.5, 1]);
    const oobIdx = new Uint16Array([0, 1, 2, 0, 1, 99]); // second triangle has OOB index 99
    const clipped = clipMeshAgainstFocalPlane(pos, norm, uvs, oobIdx, 10, pool, -1);
    expect(clipped.clipEps).toBeCloseTo(adaptiveFocalClipEps(10), 6);
    expect(clipped.realVertexCount).toBeGreaterThan(0);
    expect(clipped.virtualVertexCount).toBeGreaterThan(0);
    for (let i = 0; i < clipped.realVertexCount * 3; i++) {
      expect(Number.isFinite(pool.realPositions[i]!)).toBe(true);
    }
    const clippedNanEps = clipMeshAgainstFocalPlane(pos, norm, uvs, oobIdx, 10, pool, Number.NaN);
    expect(clippedNanEps.clipEps).toBeCloseTo(adaptiveFocalClipEps(10), 6);
  });

  it('M3D-09: incident-side guard clips vertices past the thin lens plane (x1 > 0) so no right-side pseudo-virtual image forms', () => {
    const pool = createFocalClipPool(4);
    // Triangle straddling the lens plane x1 = 0 (simulating a protruding spear tip penetrating to x1 = +2 cm)
    const pos = new Float32Array([-4, -1, 0, +2, 0, 0, -4, +1, 0]);
    const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uvs = new Float32Array([0, 0, 1, 0.5, 0, 1]);
    const clipped = clipMeshAgainstFocalPlane(pos, norm, uvs, null, 10, pool);

    expect(clipped.realVertexCount).toBe(0);
    expect(clipped.virtualVertexCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < clipped.virtualVertexCount; i++) {
      const vx = pool.virtualPositions[i * 3]!;
      expect(vx).toBeLessThanOrEqual(-LENS_INCIDENT_EPS_CM + 1e-5);
      const mapped = mapPointThinLens3D(
        { x: vx, y: pool.virtualPositions[i * 3 + 1]!, z: pool.virtualPositions[i * 3 + 2]! },
        10,
      );
      // Every valid virtual image vertex must lie strictly on the object (left) side (x2 < 0)
      expect(mapped.x).toBeLessThan(0);
    }

    // Triangle completely behind the lens (x1 > 0) must be rejected completely
    const behindPos = new Float32Array([0.5, 0, 0, 3, 1, 0, 2, -1, 0]);
    const behindClip = clipMeshAgainstFocalPlane(behindPos, norm, uvs, null, 10, pool);
    expect(behindClip.realVertexCount).toBe(0);
    expect(behindClip.virtualVertexCount).toBe(0);
  });

  it('M3D-10: clipMappedTriangleToAABB smoothly clips oversized triangles against ±75 cm bounds without whole-triangle dropout', () => {
    const pool = createFocalClipPool(4);
    const outPos = new Float32Array(pool.maxVertices * 3);
    const outNorm = new Float32Array(pool.maxVertices * 3);
    const outUv = new Float32Array(pool.maxVertices * 2);

    // Triangle straddling x = +75 cm boundary (previously dropped completely, causing jagged holes)
    const a = pool._polyA;
    const verts = [
      [50, -5, 0, 0, 0, 1, 0, 0],
      [120, 0, 0, 0, 0, 1, 1, 0.5],
      [50, 5, 0, 0, 0, 1, 0, 1],
    ];
    verts.forEach((v, idx) => {
      for (let k = 0; k < 8; k++) a[idx * 8 + k] = v[k]!;
    });

    const outCount = clipMappedTriangleToAABB(pool, MODE_B_IMAGE_BOUND_CM, outPos, outNorm, outUv, 0, pool.maxVertices);
    // Clipped quad triangulates cleanly into 2 triangles (6 vertices)
    expect(outCount).toBe(6);
    let hitsBoundary = false;
    for (let i = 0; i < outCount; i++) {
      const x = outPos[i * 3]!;
      const y = outPos[i * 3 + 1]!;
      const z = outPos[i * 3 + 2]!;
      expect(Math.abs(x)).toBeLessThanOrEqual(MODE_B_IMAGE_BOUND_CM + 1e-5);
      expect(Math.abs(y)).toBeLessThanOrEqual(MODE_B_IMAGE_BOUND_CM + 1e-5);
      expect(Math.abs(z)).toBeLessThanOrEqual(MODE_B_IMAGE_BOUND_CM + 1e-5);
      if (Math.abs(x - MODE_B_IMAGE_BOUND_CM) < 1e-4) hitsBoundary = true;
      const nLen = Math.hypot(outNorm[i * 3]!, outNorm[i * 3 + 1]!, outNorm[i * 3 + 2]!);
      expect(nLen).toBeCloseTo(1, 5);
    }
    expect(hitsBoundary).toBe(true);
  });

  it('M3D-11: Mode B minimum object distances, exact 3D image heights, focal straddling & out-of-bounds detection', () => {
    // Air-mode minimum distances preserve sphere 3.5 cm contract
    expect(getModeBMinObjectDistanceCm('sphere', 10)).toBe(3.5);
    expect(getModeBMinObjectDistanceCm('cube', 10)).toBeGreaterThanOrEqual(3.5);
    // Reduced-eye mode (f = 1.7 cm) keeps all objects safely outside the front focal plane and prevents oversized images behind the eyeball
    const eyeSphereMinU = getModeBMinObjectDistanceCm('sphere', 1.7);
    expect(eyeSphereMinU).toBeCloseTo(8.5, 2);
    expect(getModeBMinObjectDistanceCm('cone', 1.7)).toBeGreaterThan(1.7 + 3.0 + 3.5);
    const eyeSphereMinImg = evaluateModeBObjectImaging('sphere', 1.7, eyeSphereMinU, 1.336);
    expect(eyeSphereMinImg.regime).toBe('real');
    expect(eyeSphereMinImg.maxRealImageHeightCm!).toBeLessThan(1.8);
    expect(eyeSphereMinImg.realImageFarXCm!).toBeLessThan(3.5);

    // Cube at f=10, u=15: near face at u-2.8 = 12.2 => true max frustum height = 5.6 * 10 / 2.2 = 25.4545 cm
    const cubeReal = evaluateModeBObjectImaging('cube', 10, 15);
    expect(cubeReal.regime).toBe('real');
    expect(cubeReal.maxRealImageHeightCm!).toBeCloseTo((5.6 * 10) / (15 - 2.8 - 10), 4);

    // Cone at f=10, u=15: base (diameter 6.0) at u+3.0 = 18.0 => true max image diameter = 6.0 * 10 / 8 = 7.5 cm
    const coneReal = evaluateModeBObjectImaging('cone', 10, 15);
    expect(coneReal.regime).toBe('real');
    expect(coneReal.maxRealImageHeightCm!).toBeCloseTo(7.5, 4);

    // Straddling focus detection for cube & cone (u = 11.5 with f = 10 => front face inside f)
    expect(evaluateModeBObjectImaging('cube', 10, 11.5).regime).toBe('straddling-focus');
    expect(evaluateModeBObjectImaging('cube', 10, 11.5).maxRealImageHeightCm).toBeNull();
    expect(evaluateModeBObjectImaging('cone', 10, 11.5).regime).toBe('straddling-focus');

    // Out-of-bounds real image detection at large focal length (f = 20, u = 25 => nearest face v_back = 20*28/8 = 70 <= 75; at u = 24 => v_back = 20*27/7 = 77.14 > 75)
    expect(evaluateModeBObjectImaging('sphere', 20, 24).isRealImageCompletelyOutOfBounds).toBe(true);
    expect(evaluateModeBObjectImaging('sphere', 10, 25).isRealImageCompletelyOutOfBounds).toBe(false);
  });

  it('M3D-12: virtual principal-ray extensions stop at virtual image plane x = max(benchMinX, v), and dual-plane virtual clipping never truncates pentagons', () => {
    // 1. Virtual image inside bench bounds: f=10, u=6, tip y=3 => v = -15, y_img = +7.5
    const raysInBounds = computeThreePrincipalRays3D(10, 6, 3, 0, -50, 55);
    expect(raysInBounds).toHaveLength(3);
    for (const ray of raysInBounds) {
      expect(ray.virtualExtension).not.toBeNull();
      const [, end] = ray.virtualExtension!;
      expect(end.x).toBeCloseTo(-15, 6);
      expect(end.y).toBeCloseTo(7.5, 6);
    }

    // 2. Virtual image beyond bench left bound: f=10, u=9.5 => v = -190 < -50 -> clamps at benchMinX = -50
    const raysOutOfBounds = computeThreePrincipalRays3D(10, 9.5, 2, 0, -50, 55);
    for (const ray of raysOutOfBounds) {
      expect(ray.virtualExtension).not.toBeNull();
      const [, end] = ray.virtualExtension!;
      expect(end.x).toBeCloseTo(-50, 6);
    }

    // 3. Dual-plane pentagon clip: 2 triangles each straddling BOTH focal plane (x = -10 + eps) AND lens plane (x = -0.05)
    //    Each triangle becomes a 5-gon (3 triangles = 9 vertices); 2 triangles require 18 vertices (would truncate at *6 = 12).
    const srcPos = new Float32Array([
      -12, 0, 0,   2, 0, 0,   -5, 4, 0,
      -12, 0, 1,   2, 0, 1,   -5, -4, 1,
    ]);
    const srcNorm = new Float32Array([
      0, 0, 1,   0, 0, 1,   0, 0, 1,
      0, 0, 1,   0, 0, 1,   0, 0, 1,
    ]);
    const srcUv = new Float32Array([0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1]);
    const pool = createFocalClipPool(2);
    expect(pool.maxVertices).toBeGreaterThanOrEqual(18);

    const res = clipMeshAgainstFocalPlane(srcPos, srcNorm, srcUv, null, 10, pool, 0.15);
    expect(res.virtualVertexCount).toBe(18);
    for (let i = 0; i < res.virtualVertexCount; i++) {
      const x = pool.virtualPositions[i * 3]!;
      expect(Number.isFinite(x)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(-10 + 0.15 - 1e-4);
      expect(x).toBeLessThanOrEqual(-0.05 + 1e-4);
    }

    const snapTargets = getSphereSnapTargets(10);
    expect(snapTargets[0]).toBeCloseTo(10 + Math.hypot(10, 3), 5);
    expect(classifySphereConjugateState(10, snapTargets[0]!).state).toBe(2);
  });

  it('keeps evaluateModeBObjectImaging height contract consistent near focal boundary and validates inputs', () => {
    // Previously (f + 0.05, f + 0.15] returned regime='real' with maxRealImageHeightCm=null
    const nearFocusSphere = evaluateModeBObjectImaging('sphere', 10, 13.1);
    expect(nearFocusSphere.regime).toBe('real');
    expect(nearFocusSphere.maxRealImageHeightCm).not.toBeNull();
    expect(nearFocusSphere.maxRealImageHeightCm!).toBeGreaterThan(0);

    const nearFocusCube = evaluateModeBObjectImaging('cube', 10, 12.9);
    expect(nearFocusCube.regime).toBe('real');
    expect(nearFocusCube.maxRealImageHeightCm).not.toBeNull();

    // Off-axis lens principal rays still converge to exact off-axis image point
    const offAxis = computeThreePrincipalRays3D(10, 20, 3.0, 1.5, -50, 55, 4.0);
    expect(offAxis.length).toBeGreaterThanOrEqual(2);
    for (const ray of offAxis) {
      const [p0, p1] = ray.refracted;
      const t = (20 - p0.x) / (p1.x - p0.x);
      const yAtV = p0.y + (p1.y - p0.y) * t;
      // With lensOffsetY = 1.5, m = -1 => y_img = 1.5 + (-1)*(3.0 - 1.5) = 0.0
      expect(yAtV).toBeCloseTo(0.0, 4);
    }

    expect(() => evaluateModeBObjectImaging('sphere', 0, 20)).toThrow(RangeError);
    expect(() => evaluateModeBObjectImaging('sphere', 10, -5)).toThrow(RangeError);
  });
});
