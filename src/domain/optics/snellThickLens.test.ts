import { describe, expect, it } from 'vitest';
import {
  BENCHMARK_BICONVEX_NBK7,
  BENCHMARK_BICONVEX_NSF11,
  BENCHMARK_PLANOCONVEX_COMA_NBK7,
  OPTICAL_MATERIALS,
  WAVELENGTH_C_UM,
  WAVELENGTH_D_UM,
  WAVELENGTH_F_UM,
  computeMaterialDispersion,
  rayAxisInterceptX,
  rayYAtX,
  refractVector3D,
  solveCollimatedChiefRayDistortion,
  solveObliqueAstigmatismAndField,
  solveThickLensParaxial,
  surfaceSagCm,
  traceRayThroughThickLens,
  validateThickLensGeometry,
  type OpticalMaterialId,
  type Ray3D,
} from './snellThickLens.ts';

function normalizeDir(dx: number, dy: number, dz: number) {
  const len = Math.hypot(dx, dy, dz);
  return { dx: dx / len, dy: dy / len, dz: dz / len };
}

describe('snellThickLens — Section 5: Thick Lens Geometry, Materials & 6 Aberrations (THK-00~06)', () => {
  it('THK-00: benchmark lens edge thickness validation (>= 0.25 cm, zero self-intersection)', () => {
    const biconvex = validateThickLensGeometry(BENCHMARK_BICONVEX_NBK7);
    expect(biconvex.valid).toBe(true);
    expect(biconvex.edgeThicknessCm).toBeCloseTo(0.49973, 4);

    const planoconvex = validateThickLensGeometry(BENCHMARK_PLANOCONVEX_COMA_NBK7);
    expect(planoconvex.valid).toBe(true);
    expect(planoconvex.edgeThicknessCm).toBeCloseTo(0.39065, 4);
  });

  it('THK-01 / 01W: official material dispersion verification (N-BK7, N-SF11, PMMA, Water)', () => {
    const nbk7 = computeMaterialDispersion('N-BK7');
    expect(nbk7.nd).toBeCloseTo(1.5168, 4);
    expect(nbk7.abbeVd).toBeCloseTo(64.17, 2);

    const nsf11 = computeMaterialDispersion('N-SF11');
    expect(nsf11.nd).toBeCloseTo(1.78472, 4);
    expect(nsf11.abbeVd).toBeCloseTo(25.68, 2);

    const pmma = computeMaterialDispersion('PMMA');
    expect(pmma.nd).toBeCloseTo(1.49062, 4);
    expect(pmma.abbeVd).toBeCloseTo(53.18, 2);

    const water = computeMaterialDispersion('WATER_20C');
    expect(Math.abs(water.nd - 1.333)).toBeLessThan(2e-4);
  });

  it('THK-02~05: Snell precision, reversibility, global focus x_F2, spherical aberration (LSA), and N-SF11 chromatic aberration', () => {
    // Snell law check: n1 * sin(theta1) = n2 * sin(theta2)
    const dir = normalizeDir(Math.cos(0.4), Math.sin(0.4), 0);
    const refr = refractVector3D(dir.dx, dir.dy, dir.dz, -1, 0, 0, 1.0, 1.5168)!;
    const sin1 = Math.sin(0.4);
    const sin2 = Math.abs(refr.dy);
    expect(Math.abs(1.0 * sin1 - 1.5168 * sin2)).toBeLessThan(1e-9);

    // Paraxial global focus x_F2 = 10.3337 cm
    const parax = solveThickLensParaxial(BENCHMARK_BICONVEX_NBK7, WAVELENGTH_D_UM);
    expect(parax.globalBackFocusXCm).toBeCloseTo(10.33365, 4);

    // Optical reversibility of traced ray
    const fwdIn: Ray3D = { ox: -20, oy: 2.0, oz: 0, dx: 1, dy: 0, dz: 0 };
    const fwdOut = traceRayThroughThickLens(fwdIn, BENCHMARK_BICONVEX_NBK7).exitRay!;
    const revIn: Ray3D = {
      ox: fwdOut.ox + fwdOut.dx * 10,
      oy: fwdOut.oy + fwdOut.dy * 10,
      oz: 0,
      dx: -fwdOut.dx,
      dy: -fwdOut.dy,
      dz: 0,
    };
    const revOut = traceRayThroughThickLens(revIn, BENCHMARK_BICONVEX_NBK7).exitRay!;
    expect(Math.abs(rayYAtX(revOut, -20) - 2.0)).toBeLessThan(1e-6);

    // Spherical aberration (LSA): x(h=3.6) - x(h=0.5) = -2.303 ± 0.01 cm
    const rMarg = traceRayThroughThickLens({ ox: -10, oy: 3.6, oz: 0, dx: 1, dy: 0, dz: 0 }, BENCHMARK_BICONVEX_NBK7).exitRay!;
    const rPar = traceRayThroughThickLens({ ox: -10, oy: 0.5, oz: 0, dx: 1, dy: 0, dz: 0 }, BENCHMARK_BICONVEX_NBK7).exitRay!;
    const lsa = rayAxisInterceptX(rMarg) - rayAxisInterceptX(rPar);
    expect(Math.abs(lsa - -2.303)).toBeLessThan(0.01);

    // Chromatic aberration on N-SF11 at h = 1.0 cm: x_C - x_F = +0.241 ± 0.005 cm
    const rC = traceRayThroughThickLens({ ox: -10, oy: 1.0, oz: 0, dx: 1, dy: 0, dz: 0 }, BENCHMARK_BICONVEX_NSF11, WAVELENGTH_C_UM).exitRay!;
    const rF = traceRayThroughThickLens({ ox: -10, oy: 1.0, oz: 0, dx: 1, dy: 0, dz: 0 }, BENCHMARK_BICONVEX_NSF11, WAVELENGTH_F_UM).exitRay!;
    const chroma = rayAxisInterceptX(rC) - rayAxisInterceptX(rF);
    expect(Math.abs(chroma - 0.241)).toBeLessThan(0.005);
  });

  it('THK-06: Coma, Astigmatism, Field Curvature, and Front/Rear Stop Distortion quantitative benchmarks', () => {
    const traceFrom = (u: number, y1: number, ty: number, tz: number, spec = BENCHMARK_BICONVEX_NBK7) => {
      const d = normalizeDir(u, ty - y1, tz);
      return traceRayThroughThickLens({ ox: -u, oy: y1, oz: 0, dx: d.dx, dy: d.dy, dz: d.dz }, spec).exitRay!;
    };

    // 1. Coma (planoconvex d=1.5, u=30, y1=3, r_beam=2): marginal midpoint - chief = -0.252 ± 0.01 cm
    const chiefComa = traceFrom(30, 3, 0, 0, BENCHMARK_PLANOCONVEX_COMA_NBK7);
    const upperComa = traceFrom(30, 3, 2, 0, BENCHMARK_PLANOCONVEX_COMA_NBK7);
    const lowerComa = traceFrom(30, 3, -2, 0, BENCHMARK_PLANOCONVEX_COMA_NBK7);
    const xImgComa = 15.7;
    const comaShift = 0.5 * (rayYAtX(upperComa, xImgComa) + rayYAtX(lowerComa, xImgComa)) - rayYAtX(chiefComa, xImgComa);
    expect(Math.abs(comaShift - -0.252)).toBeLessThan(0.01);

    // 2. Astigmatism (biconvex d=2.0, u=25, y1=5): x_T = 15.444, x_S = 16.318, Δ_TS = 0.874 ± 0.01 cm
    const findAstigFocus = (u: number, y1: number) => {
      const eps = 0.02;
      const tPlus = traceFrom(u, y1, eps, 0);
      const tMinus = traceFrom(u, y1, -eps, 0);
      // Intersection of two tangential rays
      const m1 = tPlus.dy / tPlus.dx;
      const m2 = tMinus.dy / tMinus.dx;
      const xT = (tMinus.oy - tPlus.oy + m1 * tPlus.ox - m2 * tMinus.ox) / (m1 - m2);

      // Sagittal focus: where skew ray crosses z = 0 plane
      const sRay = traceFrom(u, y1, 0, eps);
      const xS = sRay.ox - (sRay.oz * sRay.dx) / sRay.dz;
      return { xT, xS, xMedial: 0.5 * (xT + xS) };
    };

    const astig5 = findAstigFocus(25, 5);
    expect(Math.abs(astig5.xT - 15.444)).toBeLessThan(0.02);
    expect(Math.abs(astig5.xS - 16.318)).toBeLessThan(0.02);
    expect(Math.abs(astig5.xS - astig5.xT - 0.874)).toBeLessThan(0.015);

    // 3. Field Curvature (biconvex d=2.0, u=25): y1 in {0.5, 2.0, 3.5, 5.0} -> {17.149, 16.943, 16.509, 15.881}
    const expectedMedial = [17.149, 16.943, 16.509, 15.881];
    const heights = [0.5, 2.0, 3.5, 5.0];
    heights.forEach((h, idx) => {
      const { xMedial } = findAstigFocus(25, h);
      expect(Math.abs(xMedial - expectedMedial[idx]!)).toBeLessThan(0.02);
    });

    // 4. Distortion (biconvex d=2.0, u=20, y1=5, x_img_par=20.7123, y_ideal=-5.1810):
    //    front stop x=-4 -> -5.27% (barrel); rear stop x=+4 -> +6.15% (pincushion)
    const xImgPar = 20.7123;
    const yIdeal = -5.181;

    // Front stop at x = -4: chief ray passes through (-4, 0)
    const dFront = normalizeDir(-4 - -20, 0 - 5, 0);
    const frontExit = traceRayThroughThickLens(
      { ox: -20, oy: 5, oz: 0, dx: dFront.dx, dy: dFront.dy, dz: 0 },
      BENCHMARK_BICONVEX_NBK7,
    ).exitRay!;
    const yFront = rayYAtX(frontExit, xImgPar);
    const distFrontPct = ((yFront - yIdeal) / yIdeal) * 100;
    expect(Math.abs(distFrontPct - -5.271)).toBeLessThan(0.1);

    // Rear stop at x = +4: bisect incident slope so exit ray passes through (+4, 0)
    let lo = -0.35;
    let hi = -0.1;
    for (let iter = 0; iter < 40; iter++) {
      const mid = 0.5 * (lo + hi);
      const d = normalizeDir(1, mid, 0);
      const ex = traceRayThroughThickLens(
        { ox: -20, oy: 5, oz: 0, dx: d.dx, dy: d.dy, dz: 0 },
        BENCHMARK_BICONVEX_NBK7,
      ).exitRay!;
      const yAtStop = rayYAtX(ex, 4);
      if (yAtStop > 0) hi = mid;
      else lo = mid;
    }
    const dRear = normalizeDir(1, 0.5 * (lo + hi), 0);
    const rearExit = traceRayThroughThickLens(
      { ox: -20, oy: 5, oz: 0, dx: dRear.dx, dy: dRear.dy, dz: 0 },
      BENCHMARK_BICONVEX_NBK7,
    ).exitRay!;
    const yRear = rayYAtX(rearExit, xImgPar);
    const distRearPct = ((yRear - yIdeal) / yIdeal) * 100;
    expect(Math.abs(distRearPct - 6.148)).toBeLessThan(0.1);
  });

  it('THK-07: oblique astigmatism/field-curvature ordering (x_T < x_S < x_P < x_F2), TIR-free coma & symmetric collimated distortion across all glasses & radii', () => {
    const materials: readonly OpticalMaterialId[] = ['N-BK7', 'N-SF11', 'PMMA'];

    // 1. Oblique field curvature & astigmatism ordering
    for (const mat of materials) {
      const spec = { ...BENCHMARK_BICONVEX_NBK7, materialId: mat };
      const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
      const fc = solveObliqueAstigmatismAndField(spec, 18, WAVELENGTH_D_UM);
      expect(fc).not.toBeNull();
      const xPetzval =
        parax.globalBackFocusXCm -
        (fc!.sagittal.y * fc!.sagittal.y) / (2 * parax.n * parax.effectiveFocalLengthCm);
      expect(fc!.astigmaticDiffCm).toBeGreaterThan(0.2);
      expect(fc!.tangential.x).toBeLessThan(fc!.sagittal.x);
      expect(fc!.sagittal.x).toBeLessThan(xPetzval + 0.05);
      expect(xPetzval).toBeLessThan(parax.globalBackFocusXCm);
    }

    // 2. Coma TIR-free adaptive clear aperture across N-BK7, N-SF11, PMMA
    const comaAngle = (12 * Math.PI) / 180;
    for (const mat of materials) {
      const spec = { ...BENCHMARK_PLANOCONVEX_COMA_NBK7, materialId: mat };
      const n = OPTICAL_MATERIALS[mat].refractiveIndexAt(WAVELENGTH_D_UM);
      const yMax = Math.min(spec.effectiveApertureRadiusCm - 0.15, Number((3.4 / n).toFixed(2)));
      for (const y0 of [-yMax, 0, yMax]) {
        const tr = traceRayThroughThickLens(
          {
            ox: -18,
            oy: y0 - 18 * Math.tan(comaAngle),
            oz: 0,
            dx: Math.cos(comaAngle),
            dy: Math.sin(comaAngle),
            dz: 0,
          },
          spec,
          WAVELENGTH_D_UM,
        );
        expect(tr.tir).toBe(false);
        expect(tr.exitRay).not.toBeNull();
      }
    }

    // 3. Collimated chief-ray distortion across all materials & radii: zero missing rays, exact +/- symmetry, barrel < 0, pincushion > 0
    for (const mat of materials) {
      for (const R of [6.5, 10, 15, 20]) {
        const rEff = Math.min(3.8, 0.82 * R);
        const d = Number((2 * surfaceSagCm(R, rEff) + 0.3).toFixed(3));
        const spec = { R1: R, R2: -R, centerThicknessCm: d, effectiveApertureRadiusCm: rEff, materialId: mat };
        const parax = solveThickLensParaxial(spec, WAVELENGTH_D_UM);
        const stopMag = Math.max(d * 0.5 + 0.85, Math.min(3.6, parax.effectiveFocalLengthCm * 0.35));

        const fPos = solveCollimatedChiefRayDistortion(spec, 16, -stopMag, WAVELENGTH_D_UM);
        const fNeg = solveCollimatedChiefRayDistortion(spec, -16, -stopMag, WAVELENGTH_D_UM);
        expect(fPos).not.toBeNull();
        expect(fNeg).not.toBeNull();
        expect(fPos!.distortionPct).toBeLessThan(-1.0);
        expect(fPos!.yActualCm).toBeCloseTo(-fNeg!.yActualCm, 5);

        const rPos = solveCollimatedChiefRayDistortion(spec, 16, stopMag, WAVELENGTH_D_UM);
        const rNeg = solveCollimatedChiefRayDistortion(spec, -16, stopMag, WAVELENGTH_D_UM);
        expect(rPos).not.toBeNull();
        expect(rNeg).not.toBeNull();
        expect(rPos!.distortionPct).toBeGreaterThan(2.0);
        expect(rPos!.yActualCm).toBeCloseTo(-rNeg!.yActualCm, 5);
      }
    }
  });
});
