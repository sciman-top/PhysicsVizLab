import { describe, expect, it } from 'vitest';
import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  EYE_GLASSES_TO_H_CM,
  evaluateAxialMyopia,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
} from './humanEyeEngine.ts';

describe('humanEyeEngine — Section 4: Decoupled Reduced Eye & Full ABCD Matrix (EYE-01~08)', () => {
  it('EYE-01~05: emmetropic eye at ∞ / 25 cm / 10 cm / 5 cm, convex virtual image (u_e=+25), and behind-eye virtual object (u_e=-15)', () => {
    // ∞ object with relaxed eye (f = 1.700) focuses sharply on retina
    const infRes = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(infRes.isSharpFocus).toBe(true);
    expect(infRes.retinalBlurRadiusCm).toBeLessThan(1e-5);
    expect(infRes.vitreousImageDistCm).toBeCloseTo(EYE_EMMETROPIA_RETINA_CM, 4);

    // Near point 10 cm with max accommodation f_min = 1.45299 cm focuses sharply
    const nearRes = evaluateHumanEyeABCD({
      objectCoordXCm: 10,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MIN_CM,
    });
    expect(nearRes.isSharpFocus).toBe(true);
    expect(nearRes.retinalBlurRadiusCm).toBeLessThan(1e-4);

    // 5 cm (< near point 10 cm) cannot focus even at max accommodation
    const tooClose = evaluateHumanEyeABCD({
      objectCoordXCm: 15,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MIN_CM,
    });
    expect(tooClose.isSharpFocus).toBe(false);
    expect(tooClose.retinalBlurRadiusCm).toBeGreaterThan(0.01);

    // Virtual image in front of eye (u_e = +25 cm) can be focused by accommodation
    const f25 = 1 / (1 / EYE_F_MAX_CM + 1 / 25);
    const virtInFront = evaluateHumanEyeABCD({
      objectCoordXCm: -5,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: f25,
    });
    expect(virtInFront.uEyeCm).toBe(25);
    expect(virtInFront.isSharpFocus).toBe(true);

    // Virtual object behind eye (x(S') = 30, x_H = 15 -> u_e = -15 < 0) cannot focus on emmetropic retina without diverging lens
    const behindEye = evaluateHumanEyeABCD({
      objectCoordXCm: 30,
      eyePrincipalPlaneXCm: 15,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(behindEye.uEyeCm).toBe(-15);
    expect(behindEye.isSharpFocus).toBe(false);
  });

  it('EYE-06: axial myopia ΔL = 0.10 cm -> u_far = +40.3104 cm, f_g = -38.6804 cm focuses ∞ sharply at v_e = 2.371200 cm', () => {
    const myopia = evaluateAxialMyopia(0.1);
    expect(myopia.retinaDistCm).toBeCloseTo(2.3712, 5);
    expect(Math.abs(myopia.farPointDistanceCm - 40.3104)).toBeLessThan(1e-3);
    expect(Math.abs(myopia.correctionGlassesFocalCm! - -38.6804)).toBeLessThan(1e-3);

    const corrected = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: 0.1,
      glassesFocalLengthCm: myopia.correctionGlassesFocalCm,
    });
    expect(corrected.isSharpFocus).toBe(true);
    expect(corrected.retinalBlurRadiusCm).toBeLessThan(1e-5);
    expect(corrected.vitreousImageDistCm).toBeCloseTo(2.3712, 5);
  });

  it('EYE-07: full ABCD vs vergence three-way verification (x(S\')=30, x_H=15, x_g=13.37, f_g=-16.63) -> M12=0, M11=+0.102225', () => {
    const res = evaluateHumanEyeABCD({
      objectCoordXCm: 30,
      eyePrincipalPlaneXCm: 15,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      glassesFocalLengthCm: -16.63,
    });
    expect(Math.abs(res.systemMatrix[0][1])).toBeLessThan(1e-6);
    expect(res.isSharpFocus).toBe(true);
    expect(Math.abs(res.systemMatrix[0][0] - 0.102225)).toBeLessThan(1e-5);
    expect(Math.abs(res.focusedMagnification! - 0.102225)).toBeLessThan(1e-5);
  });

  it('EYE-08: all 4 vergence poles produce finite results with exact limiting blur radii', () => {
    // 1. L'_2 = 0 (u_e = f_eye = 1.700 bare eye) -> parallel inside vitreous -> R_retina = R_pupil = 0.25000 cm
    const poleL2 = evaluateHumanEyeABCD({
      objectCoordXCm: 18.3,
      eyePrincipalPlaneXCm: 20.0,
      eyeFocalLengthCm: 1.7,
      pupilRadiusCm: 0.25,
    });
    expect(Number.isFinite(poleL2.retinalBlurRadiusCm)).toBe(true);
    expect(poleL2.retinalBlurRadiusCm).toBeCloseTo(0.25, 5);

    // 2. u_e -> 0 (emmetropic eye at x_H = 15, x(S') = 15, R_lens = 4) -> R_retina = 4 * 2.2712 / (1.336 * 15) = 0.453333 cm
    const poleUe0 = evaluateHumanEyeABCD({
      objectCoordXCm: 15,
      eyePrincipalPlaneXCm: 15,
      eyeFocalLengthCm: 1.7,
      mainLensRadiusCm: 4,
    });
    expect(Number.isFinite(poleUe0.retinalBlurRadiusCm)).toBe(true);
    expect(Math.abs(poleUe0.retinalBlurRadiusCm - 0.453333)).toBeLessThan(1e-4);

    // 3. x(S') = x_g (d1 = 0) -> finite
    const poleXg = evaluateHumanEyeABCD({
      objectCoordXCm: 18.37,
      eyePrincipalPlaneXCm: 20.0,
      glassesFocalLengthCm: -20,
    });
    expect(Number.isFinite(poleXg.retinalBlurRadiusCm)).toBe(true);

    // 4. 1 - d_gH * L'_1 = 0 (e.g. f_g = +1.63 with ∞ object, or finite S' imaged onto H) -> finite
    const poleDenom = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20.0,
      glassesFocalLengthCm: 1.63,
    });
    expect(Number.isFinite(poleDenom.retinalBlurRadiusCm)).toBe(true);
  });

  it('EYE-09: axial hyperopia ΔL = -0.10 cm -> positive convex lens f_g > 0 focuses ∞ sharply onto shortened retina', () => {
    const hyper = evaluateAxialRefractionError(-0.1);
    expect(hyper.kind).toBe('hyperopia');
    expect(hyper.retinaDistCm).toBeCloseTo(2.1712, 5);
    expect(hyper.correctionGlassesFocalCm).not.toBeNull();
    expect(hyper.correctionGlassesFocalCm!).toBeGreaterThan(0);
    expect(hyper.correctionDiopters).toBeGreaterThan(0);

    const bare = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: -0.1,
      glassesFocalLengthCm: null,
    });
    expect(bare.isSharpFocus).toBe(false);
    expect(bare.vitreousImageDistCm!).toBeGreaterThan(hyper.retinaDistCm);

    const corrected = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: -0.1,
      glassesFocalLengthCm: hyper.correctionGlassesFocalCm,
    });
    expect(corrected.isSharpFocus).toBe(true);
    expect(corrected.retinalBlurRadiusCm).toBeLessThan(1e-5);
    expect(corrected.vitreousImageDistCm).toBeCloseTo(2.1712, 5);

    // Near-object (25 cm) hyperopia correction using solveExactGlassesFocalCm
    const fNear = solveExactGlassesFocalCm({
      objectDistCm: 25,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: -0.1,
    });
    expect(fNear).not.toBeNull();
    expect(fNear!).toBeGreaterThan(0);
    const nearCorrected = evaluateHumanEyeABCD({
      objectCoordXCm: 20 - 25,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: -0.1,
      glassesFocalLengthCm: fNear,
    });
    expect(nearCorrected.isSharpFocus).toBe(true);
    expect(nearCorrected.retinalBlurRadiusCm).toBeLessThan(1e-5);
  });

  it('EYE-10: direct eye observation through convex lens matches 王耀强 PDF (Fig 6–9 & Section 6)', () => {
    // 1. Eye > 10 cm to the right of real image S' (f=10, u=20 -> v=20, eyeX=36) -> sharp inverted perception
    const farReal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 36,
    });
    expect(farReal.zone).toBe('beyond-near-point-inverted');
    expect(farReal.retinaOrientation).toBe('upright');
    expect(farReal.perceivedOrientation).toBe('inverted');
    expect(farReal.eyeResult.isSharpFocus).toBe(true);
    expect(farReal.perceivedSharpnessPct).toBe(100);

    // 2. Eye right at real image S' (Section 6: eyeX=30, u=15 -> v=30, u_eye=0) -> unresolvable blind spot
    const atReal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 15,
      eyeXCm: 30,
    });
    expect(atReal.zone).toBe('at-real-image-blind');
    expect(atReal.isImageUnresolvable).toBe(true);
    expect(atReal.perceivedOrientation).toBe('none');

    // 3. Fig 8: Eye to the left of real image S' (f=10, u=20, eyeX=10 -> u_eye=-10) -> blurry upright illusion, image in front of retina
    const fig8 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
    });
    expect(fig8.zone).toBe('virtual-object-in-front-of-retina');
    expect(fig8.retinaOrientation).toBe('inverted');
    expect(fig8.perceivedOrientation).toBe('upright');
    expect(fig8.eyeResult.vitreousImageDistCm!).toBeLessThan(fig8.eyeResult.retinaDistCm);

    // 4. Fig 9: Adding -600° myopia glasses (f_g = -16.7 cm) to Fig 8 dramatically sharpens the upright image!
    const fig9 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
      glassesFocalLengthCm: -16.7,
    });
    expect(fig9.perceivedOrientation).toBe('upright');
    expect(fig9.eyeResult.retinalBlurRadiusCm).toBeLessThan(fig8.eyeResult.retinalBlurRadiusCm * 0.5);
    expect(fig9.perceivedSharpnessPct).toBeGreaterThan(fig8.perceivedSharpnessPct);

    // Exact correction glasses solve brings retinal blur to ~0
    expect(fig8.exactCorrectionGlassesFocalCm).not.toBeNull();
    expect(fig8.exactCorrectionGlassesFocalCm!).toBeLessThan(0);
    const fig9Exact = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
      glassesFocalLengthCm: fig8.exactCorrectionGlassesFocalCm,
    });
    expect(fig9Exact.eyeResult.isSharpFocus).toBe(true);
    expect(fig9Exact.perceivedSharpnessPct).toBe(100);

    // 5. Fig 7: u=12 slightly > f=10 (v=60), eye close to lens (eyeX=6) -> much sharper than Fig 8 and upright
    const fig7 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 12,
      eyeXCm: 6,
    });
    expect(fig7.perceivedOrientation).toBe('upright');
    expect(fig7.perceivedSharpnessPct).toBeGreaterThan(fig8.perceivedSharpnessPct);

    // 6. u = f parallel beam into eye -> razor-sharp upright magnified perception
    const atFocal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
    });
    expect(atFocal.zone).toBe('parallel-at-focal-upright');
    expect(atFocal.perceivedOrientation).toBe('upright');
    expect(atFocal.eyeResult.isSharpFocus).toBe(true);
    expect(atFocal.perceivedSharpnessPct).toBe(100);

    // 7. Fig 6: u = 8 < f = 10 virtual image -> sharp upright perception
    const fig6 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 8,
      eyeXCm: 16,
    });
    expect(fig6.zone).toBe('virtual-image-upright');
    expect(fig6.perceivedOrientation).toBe('upright');
    expect(fig6.eyeResult.isSharpFocus).toBe(true);
    expect(fig6.perceivedSharpnessPct).toBe(100);

    // 8. Robustness guards: NaN coordinate rejects cleanly; Pole-2 near H stays bounded without 1e7 blow-up
    expect(() =>
      evaluateHumanEyeABCD({
        objectCoordXCm: Number.NaN,
        eyePrincipalPlaneXCm: 20,
      }),
    ).toThrow(RangeError);

    const pole2NearH = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      glassesFocalLengthCm: 1.63000001,
    });
    expect(Number.isFinite(pole2NearH.retinalBlurRadiusCm)).toBe(true);
    expect(pole2NearH.retinalBlurRadiusCm).toBeLessThan(20);
  });

  it('EYE-11: refraction kind follows the far point for BOTH axial length and eye focal length (refractive myopia at ΔL = 0)', () => {
    // ΔL = 0 but a too-strong crystalline lens (f_eye = 1.50 cm < f_max = 1.70 cm): finite far point in front of H
    const refractive = evaluateAxialRefractionError(0, EYE_GLASSES_TO_H_CM, 1.5);
    expect(refractive.kind).toBe('myopia');
    expect(refractive.farPointDistanceCm).toBeGreaterThan(0);
    expect(refractive.farPointDistanceCm).toBeLessThan(Number.POSITIVE_INFINITY);
    expect(refractive.correctionGlassesFocalCm).toBeLessThan(0);
    // The badge prescription must agree with the exact vergence solver behind the "精准配镜" button (object at ∞)
    const exact = solveExactGlassesFocalCm({
      objectDistCm: Number.POSITIVE_INFINITY,
      eyeFocalLengthCm: 1.5,
      axialElongationCm: 0,
    });
    expect(exact).not.toBeNull();
    expect(refractive.correctionGlassesFocalCm).toBeCloseTo(exact!, 9);

    // Defaults keep the historical behaviour; an elongated eye stays myopic for the relaxed f_eye
    expect(evaluateAxialRefractionError(0).kind).toBe('emmetropia');
    expect(evaluateAxialRefractionError(0.32, EYE_GLASSES_TO_H_CM, EYE_F_MAX_CM).kind).toBe('myopia');
    // Non-finite / non-positive f_eye falls back to the relaxed value instead of poisoning the result
    expect(evaluateAxialRefractionError(0, EYE_GLASSES_TO_H_CM, Number.NaN).kind).toBe('emmetropia');
    expect(evaluateAxialRefractionError(0, EYE_GLASSES_TO_H_CM, 0).kind).toBe('emmetropia');
  });
});
