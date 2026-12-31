import { describe, expect, it } from 'vitest';
import { DEFAULT_LENS_RADIUS_CM } from './presets.ts';
import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  EYE_VIEWING_LENS_PRESETS,
  computeEyeViewingPerceptionMetrics,
  evaluateAxialMyopia,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
  solveExactGlassesForPrimaryImageCm,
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

  it('EYE-12: symplectic chief-ray orientation at u_e = 0 with myopia glasses, standalone translation invariance, and Mode C FOV stop', () => {
    // 1. Eye right at real image S' (u=15, f=10 -> v=30, eyeX=30 -> u_e=0) wearing myopia glasses (-16.7 cm):
    //    Diverging glasses weaken convergence so effective virtual object stays behind H (M_toH[0][1] < 0),
    //    vitreous focus falls IN FRONT of retina -> inverted retinal image / upright perceived tendency!
    const atRealWithMyopia = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 15,
      eyeXCm: 30,
      glassesFocalLengthCm: -16.7,
    });
    expect(atRealWithMyopia.zone).toBe('virtual-object-in-front-of-retina');
    expect(atRealWithMyopia.retinaOrientation).toBe('inverted');
    expect(atRealWithMyopia.perceivedOrientation).toBe('upright');
    expect(atRealWithMyopia.eyeResult.vitreousImageDistCm!).toBeLessThan(atRealWithMyopia.eyeResult.retinaDistCm);

    // 2. Standalone eye without mainLensRadiusCm is strictly translation-invariant
    const base = evaluateHumanEyeABCD({
      objectCoordXCm: 10,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    const shifted = evaluateHumanEyeABCD({
      objectCoordXCm: 500,
      eyePrincipalPlaneXCm: 510,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(shifted.retinalBlurRadiusCm).toBeCloseTo(base.retinalBlurRadiusCm, 10);

    // 3. Mode C cat's-eye field stop shrinks to 0 as bare eye approaches real image S',
    //    while wearing glasses shifts the blind plane via ABCD refraction.
    const atRealBare = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 15,
      eyeXCm: 30,
      mainLensRadiusCm: 4,
    });
    expect(atRealBare.visiblePrimaryImageHalfHeightCm).toBeCloseTo(0, 8);
    expect(atRealWithMyopia.visiblePrimaryImageHalfHeightCm!).toBeCloseTo(
      (Math.abs(0 - -EYE_GLASSES_TO_H_CM * EYE_GLASSES_TO_H_CM * (-1 / 16.7)) * DEFAULT_LENS_RADIUS_CM) /
        Math.abs(30 - (30 - EYE_GLASSES_TO_H_CM) * EYE_GLASSES_TO_H_CM * (-1 / 16.7)),
      6,
    );
    const far = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 40,
      mainLensRadiusCm: 4,
    });
    expect(far.visiblePrimaryImageHalfHeightCm).toBeCloseTo(4 * (20 / 40), 8);
  });

  it('EYE-13: H-3/H-4/H-5 regression — extreme myopia never prescribes convex glasses, entry guards, SINGULARITY_EPS_CM & unresolvability', () => {
    // [H-3] Far point <= d_gH: severe myopia must return null/0 rather than positive convex f_g
    const extremeRefraction = evaluateAxialRefractionError(2.0, EYE_GLASSES_TO_H_CM, 1.0);
    expect(extremeRefraction.kind).toBe('myopia');
    expect(extremeRefraction.farPointDistanceCm).toBeLessThanOrEqual(EYE_GLASSES_TO_H_CM);
    expect(extremeRefraction.correctionGlassesFocalCm).toBeNull();
    expect(extremeRefraction.correctionDiopters).toBe(0);

    const extremeMyopia = evaluateAxialMyopia(2.0, 5.0);
    expect(extremeMyopia.farPointDistanceCm).toBeLessThan(5.0);
    expect(extremeMyopia.correctionGlassesFocalCm).toBeNull();
    expect(extremeMyopia.correctionDiopters).toBe(0);

    // [H-4] Entry guards on solveExactGlassesFocalCm, solveExactGlassesForPrimaryImageCm, evaluateHumanEyeABCD, evaluateEyeViewingConvexLens
    expect(
      solveExactGlassesFocalCm({
        objectDistCm: Number.NEGATIVE_INFINITY,
        eyeFocalLengthCm: EYE_F_MAX_CM,
        axialElongationCm: 0.1,
      }),
    ).toBeNull();
    expect(
      solveExactGlassesFocalCm({
        objectDistCm: -10,
        eyeFocalLengthCm: EYE_F_MAX_CM,
        axialElongationCm: 0.1,
      }),
    ).toBeNull();
    expect(
      solveExactGlassesForPrimaryImageCm({
        primaryImageXCm: Number.NaN,
        eyeXCm: 20,
      }),
    ).toBeNull();
    expect(
      solveExactGlassesForPrimaryImageCm({
        primaryImageXCm: 10,
        eyeXCm: Number.NaN,
      }),
    ).toBeNull();
    expect(() =>
      evaluateHumanEyeABCD({
        objectCoordXCm: 10,
        eyePrincipalPlaneXCm: 20,
        pupilRadiusCm: -0.1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateEyeViewingConvexLens({
        lensFocalLengthCm: 0,
        objectDistanceCm: 20,
        eyeXCm: 36,
      }),
    ).toThrow(RangeError);
    expect(() =>
      evaluateEyeViewingConvexLens({
        lensFocalLengthCm: 10,
        objectDistanceCm: 20,
        eyeXCm: Number.NaN,
      }),
    ).toThrow(RangeError);

    // [H-5] SINGULARITY_EPS_CM alignment: u = f + 5e-5 is real (not 'none'), while u = f + 5e-8 is 'none'
    const nearReal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10 + 5e-5,
      eyeXCm: 20,
    });
    expect(nearReal.primaryImageType).toBe('real');
    const exactFocal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10 + 5e-8,
      eyeXCm: 20,
    });
    expect(exactFocal.primaryImageType).toBe('none');

    // [H-5] Unresolvability propagates to 'none' / 'virtual' / 'virtual-object-in-front-of-retina' / 'beyond-near-point-inverted'
    const blurredParallel = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
      glassesFocalLengthCm: -0.5,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(blurredParallel.zone).toBe('parallel-at-focal-upright');
    expect(blurredParallel.isImageUnresolvable).toBe(true);

    const divergingParallel = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
      glassesFocalLengthCm: 1.0,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(divergingParallel.zone).toBe('parallel-at-focal-upright');
    expect(divergingParallel.eyeResult.vitreousImageDistCm!).toBeLessThan(0);
    expect(divergingParallel.isImageUnresolvable).toBe(true);
    expect(divergingParallel.perceivedOrientation).toBe('none');

    // Strong concave lens (f_g = -0.5 cm) pulls S' at d1 = 14.37 cm to a virtual intermediate image
    // at u_eff ≈ 2.11 cm in front of H (strictly inside the 10 cm near point) -> inside-near-point-blur & unresolvable
    const blurredStrongConcave = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 36,
      glassesFocalLengthCm: -0.5,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(blurredStrongConcave.effectiveUEyeCm).toBeCloseTo(2.113, 2);
    expect(blurredStrongConcave.zone).toBe('inside-near-point-blur');
    expect(blurredStrongConcave.isImageUnresolvable).toBe(true);

    // Genuine beyond-near-point unresolvable blur (u_e = u_eff = 16 cm >= 10 cm, severe axial elongation)
    const blurredBeyondNear = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 36,
      axialElongationCm: 1.5,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MIN_CM,
    });
    expect(blurredBeyondNear.zone).toBe('beyond-near-point-inverted');
    expect(blurredBeyondNear.isImageUnresolvable).toBe(true);

    const divergingVirtual = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 8,
      eyeXCm: 16,
      glassesFocalLengthCm: 1.0,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(divergingVirtual.zone).toBe('virtual-image-upright');
    expect(divergingVirtual.eyeResult.vitreousImageDistCm!).toBeLessThan(0);
    expect(divergingVirtual.isImageUnresolvable).toBe(true);
    expect(divergingVirtual.perceivedOrientation).toBe('none');

    const divergingLeftOfReal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
      glassesFocalLengthCm: 0.8,
      autoAccommodate: false,
      manualEyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(divergingLeftOfReal.eyeResult.vitreousImageDistCm!).toBeLessThan(0);
    expect(divergingLeftOfReal.isImageUnresolvable).toBe(true);
    expect(divergingLeftOfReal.retinaOrientation).toBe('none');
    expect(divergingLeftOfReal.perceivedOrientation).toBe('none');

    // [H-5] Pole-2 blind zone when wearing glasses that image S' directly onto H
    const pole2Blind = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 18,
      glassesFocalLengthCm: (3.63 * EYE_GLASSES_TO_H_CM) / 2,
    });
    expect(pole2Blind.zone).toBe('at-real-image-blind');
    expect(pole2Blind.isImageUnresolvable).toBe(true);
    expect(pole2Blind.perceivedOrientation).toBe('none');
  });

  it('EYE-14: EYE_VIEWING_LENS_PRESETS covers all 8 ordered physical regimes including near-point blur and Fig 9 concave correction', () => {
    expect(EYE_VIEWING_LENS_PRESETS.map((p) => p.id)).toEqual([
      'far-real-inverted',
      'inside-near-point-blur',
      'at-real-blind',
      'fig8-blurry-upright',
      'fig9-concave-clear-upright',
      'fig7-near-f-clear',
      'u-eq-f-parallel',
      'eye-within-f-real',
    ]);

    const evalPreset = (id: string) => {
      const p = EYE_VIEWING_LENS_PRESETS.find((x) => x.id === id);
      if (!p) throw new Error(`Missing preset ${id}`);
      return evaluateEyeViewingConvexLens({
        lensFocalLengthCm: p.lensFocalLengthCm,
        objectDistanceCm: p.objectDistanceCm,
        eyeXCm: p.eyeXCm,
        glassesFocalLengthCm: p.glassesEnabled ? p.glassesFocalCm : null,
      });
    };

    const farReal = evalPreset('far-real-inverted');
    expect(farReal.zone).toBe('beyond-near-point-inverted');
    expect(farReal.perceivedOrientation).toBe('inverted');
    expect(farReal.perceivedSharpnessPct).toBe(100);

    const nearBlur = evalPreset('inside-near-point-blur');
    expect(nearBlur.zone).toBe('inside-near-point-blur');
    expect(nearBlur.perceivedOrientation).toBe('inverted');
    expect(nearBlur.isImageUnresolvable).toBe(false);
    expect(nearBlur.eyeResult.vitreousImageDistCm!).toBeGreaterThan(nearBlur.eyeResult.retinaDistCm);
    expect(nearBlur.perceivedSharpnessPct).toBeLessThan(60);

    const blind = evalPreset('at-real-blind');
    expect(blind.zone).toBe('at-real-image-blind');
    expect(blind.isImageUnresolvable).toBe(true);

    const fig8 = evalPreset('fig8-blurry-upright');
    expect(fig8.zone).toBe('virtual-object-in-front-of-retina');
    expect(fig8.perceivedOrientation).toBe('upright');

    const fig9 = evalPreset('fig9-concave-clear-upright');
    expect(fig9.zone).toBe('virtual-object-in-front-of-retina');
    expect(fig9.perceivedOrientation).toBe('upright');
    expect(fig9.perceivedSharpnessPct).toBeGreaterThanOrEqual(98);
    expect(fig9.perceivedSharpnessPct).toBeGreaterThan(fig8.perceivedSharpnessPct);

    const fig7 = evalPreset('fig7-near-f-clear');
    expect(fig7.perceivedOrientation).toBe('upright');
    expect(fig7.perceivedSharpnessPct).toBeGreaterThan(fig8.perceivedSharpnessPct);

    const atFocal = evalPreset('u-eq-f-parallel');
    expect(atFocal.zone).toBe('parallel-at-focal-upright');
    expect(atFocal.perceivedOrientation).toBe('upright');
    expect(atFocal.perceivedSharpnessPct).toBe(100);

    const withinF = evalPreset('eye-within-f-real');
    expect(withinF.zone).toBe('virtual-object-in-front-of-retina');
    expect(withinF.perceivedOrientation).toBe('upright');

    // Preset inside-near-point-blur with its recommended convex glasses enabled must achieve clear focus
    const nearBlurPreset = EYE_VIEWING_LENS_PRESETS.find((x) => x.id === 'inside-near-point-blur')!;
    const nearBlurFixed = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: nearBlurPreset.lensFocalLengthCm,
      objectDistanceCm: nearBlurPreset.objectDistanceCm,
      eyeXCm: nearBlurPreset.eyeXCm,
      glassesFocalLengthCm: nearBlurPreset.glassesFocalCm,
    });
    expect(nearBlurFixed.perceivedSharpnessPct).toBeGreaterThanOrEqual(95);

    // Standalone eye near u_e -> 0 boundary must keep retinalBlurRadiusCm physically bounded
    const ultraNear = evaluateHumanEyeABCD({
      objectCoordXCm: 14.99999,
      eyePrincipalPlaneXCm: 15,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      axialElongationCm: 0,
      glassesFocalLengthCm: null,
      mainLensRadiusCm: null,
    });
    expect(ultraNear.retinalBlurRadiusCm).toBeLessThan(10);
  });

  it('EYE-15: exact ABCD orientation and diagnosis consistency hold across u < f, u = f, u > f and movable concave/convex lenses', () => {
    const us = [6, 8, 10, 12, 15, 20, 30];
    const eyeXs = [6, 15, 20, 25, 36, 44];
    const glassesFs: Array<number | null> = [null, -25, -11.6, -5, 5, 10, 20];
    const f = 10;

    // Spot-check movable convex lens flipping u <= f into real intermediate image -> upright on retina, inverted perception
    const u6ConvexFlip = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 6,
      eyeXCm: 20,
      glassesFocalLengthCm: 5,
      glassesXCm: 2,
    });
    expect(u6ConvexFlip.retinaOrientation).toBe('upright');
    expect(u6ConvexFlip.perceivedOrientation).toBe('inverted');

    const u10ConvexFlip = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 44,
      glassesFocalLengthCm: 10,
      glassesXCm: 15,
    });
    expect(u10ConvexFlip.retinaOrientation).toBe('upright');
    expect(u10ConvexFlip.perceivedOrientation).toBe('inverted');

    for (const u of us) {
      for (const eyeX of eyeXs) {
        for (const gF of glassesFs) {
          const xGs =
            gF === null
              ? [null]
              : [2, Math.max(2, eyeX * 0.4), Math.max(2, eyeX - EYE_GLASSES_TO_H_CM)].filter(
                  (x, i, a) => x < eyeX - 1.3 && a.indexOf(x) === i,
                );
          for (const xG of xGs) {
            const useG = gF !== null && xG !== null;
            const dGH = useG ? Math.max(0.05, eyeX - xG) : EYE_GLASSES_TO_H_CM;
            const res = evaluateEyeViewingConvexLens({
              lensFocalLengthCm: f,
              objectDistanceCm: u,
              eyeXCm: eyeX,
              glassesFocalLengthCm: useG ? gF : null,
              glassesXCm: useG ? xG : null,
            });
            const vPhys = res.eyeResult.vitreousImageDistCm;
            if (res.zone !== 'at-real-image-blind' && vPhys !== null && vPhys > 0 && res.retinaOrientation !== 'none') {
              const P_e = 1 / res.effectiveEyeFocalLengthCm;
              const P_g = useG ? 1 / gF : 0;
              const sFocus = vPhys / EYE_N_VITREOUS;
              const yNorm =
                res.primaryImageXCm === null
                  ? -(dGH + sFocus * (1 - P_e * dGH))
                  : ((1 - dGH * P_g) + sFocus * (-P_e * (1 - dGH * P_g) - P_g)) * (res.primaryMagnification ?? -1);
              if (Math.abs(yNorm) > 1e-5) {
                expect(res.retinaOrientation).toBe(yNorm > 0 ? 'upright' : 'inverted');
                expect(res.perceivedOrientation).toBe(yNorm > 0 ? 'inverted' : 'upright');
              }
            }
            if (res.diagnosisText.includes('近点外（≥10 cm）')) {
              expect(res.uEyeCm).toBeGreaterThanOrEqual(10 - 1e-6);
            }
            if (res.isImageUnresolvable) {
              expect(res.diagnosisText).toMatch(/看不见|难以分辨|极度模糊/);
            }
          }
        }
      }
    }
  });

  it('EYE-16: exact glasses effective object distance u_eff = M01/(1 - d1*Pg), parallel-ray glasses stop (2.5 cm), and ABCD glasses FOV', () => {
    // 1. Eye left of real image with strong concave lens (1 - d1*Pg < 0 -> real object inside near point)
    const strongConcave3 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
      glassesFocalLengthCm: -3,
    });
    expect(strongConcave3.effectiveUEyeCm).toBeCloseTo(5.673, 2);
    expect(strongConcave3.zone).toBe('inside-near-point-blur');

    const strongConcave2 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10,
      glassesFocalLengthCm: -2,
    });
    expect(strongConcave2.effectiveUEyeCm).toBeCloseTo(4.045, 2);
    expect(strongConcave2.zone).toBe('inside-near-point-blur');

    // 2. Eye behind real image with strong convex lens (1 - d1*Pg < 0 -> virtual object behind eye)
    const strongConvex36 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 36,
      glassesFocalLengthCm: 10,
    });
    expect(strongConvex36.effectiveUEyeCm).toBeCloseTo(-31.25, 2);
    expect(strongConvex36.zone).toBe('virtual-object-in-front-of-retina');
    expect(strongConvex36.diagnosisText).toContain('眼在实像后方');

    const strongConvex35 = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 35,
      glassesFocalLengthCm: 10,
    });
    expect(strongConvex35.effectiveUEyeCm).toBeCloseTo(-38.04, 2);
    expect(strongConvex35.zone).toBe('virtual-object-in-front-of-retina');

    // 3. Eye inside near point wearing reading glasses (+10 cm) -> u_eff = 11.63 cm >= 10 cm
    const readingGlasses = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 26.63,
      glassesFocalLengthCm: 10,
    });
    expect(readingGlasses.effectiveUEyeCm).toBeCloseTo(11.63, 2);
    expect(readingGlasses.zone).toBe('beyond-near-point-inverted');

    // 4. Exact collimation boundary (d1 = f_g = 10 cm -> 1 - d1*Pg = 0 -> u_eff = +Infinity, zero NaN)
    const collimatedExit = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 31.63,
      glassesFocalLengthCm: 10,
    });
    expect(collimatedExit.effectiveUEyeCm).toBe(Number.POSITIVE_INFINITY);
    expect(collimatedExit.zone).toBe('beyond-near-point-inverted');
    expect(collimatedExit.perceivedSharpnessPct).toBe(100);
    expect(collimatedExit.diagnosisText).toContain('平行光入眼');

    // 5. Parallel ray entering glasses (u = f) respects EYE_DEFAULT_GLASSES_RADIUS_CM (1.75 cm) even when mainLensRadiusCm = 4 cm
    const parallelAtPole = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      glassesFocalLengthCm: EYE_GLASSES_TO_H_CM, // focuses collimated beam right onto H (M_gToH[0][0] = 0)
      glassesToHCm: EYE_GLASSES_TO_H_CM,
      mainLensRadiusCm: 4.0,
    });
    const parallelNoMain = evaluateHumanEyeABCD({
      objectCoordXCm: Number.NEGATIVE_INFINITY,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
      glassesFocalLengthCm: EYE_GLASSES_TO_H_CM,
      glassesToHCm: EYE_GLASSES_TO_H_CM,
    });
    // Both must be bounded by glassesApertureR = 1.75 cm (not 4.0 cm)
    expect(parallelAtPole.retinalBlurRadiusCm).toBeCloseTo(parallelNoMain.retinalBlurRadiusCm, 10);
    const expectedRetinaBlur = Math.abs(parallelAtPole.systemMatrix[0][0]) * 1.75;
    expect(parallelAtPole.retinalBlurRadiusCm).toBeCloseTo(expectedRetinaBlur, 10);

    // 6. Glasses rim (1.75 cm) caps visiblePrimaryImageHalfHeightCm when tighter than main-lens stop
    const glassesFovLimited = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 40,
      mainLensRadiusCm: 4.0,
      glassesFocalLengthCm: 10,
      glassesXCm: 10, // d_gH = 30 cm -> glasses rim angular stop 1.75/30 = 0.0583 rad
    });
    const d1 = 10 - 20;
    const m01 = (40 - 20) - d1 * 30 * 0.1;
    const thetaMain = 4.0 / Math.abs(40 - 10 * 30 * 0.1);
    const thetaGlasses = 1.75 / 30;
    expect(thetaGlasses).toBeLessThan(thetaMain);
    expect(glassesFovLimited.visiblePrimaryImageHalfHeightCm!).toBeCloseTo(Math.abs(m01) * thetaGlasses, 6);

    // 7. Regression: exactCorrectionGlassesFocalCm always reflects relaxed-eye prescription,
    //    unpolluted by whatever wrong glasses the user is currently wearing.
    const bare = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 35,
      glassesFocalLengthCm: null,
    });
    const wrongGlasses = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 35,
      glassesFocalLengthCm: -8,
    });
    expect(wrongGlasses.exactCorrectionGlassesFocalCm).toBeCloseTo(
      bare.exactCorrectionGlassesFocalCm!,
      6,
    );

    // 8. Regression: collimated u = f beam focused onto eye principal plane H reports blind zone, not divergence
    const parallelFocusedOnH = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
      glassesFocalLengthCm: EYE_GLASSES_TO_H_CM,
    });
    expect(parallelFocusedOnH.zone).toBe('at-real-image-blind');
    expect(parallelFocusedOnH.isImageUnresolvable).toBe(true);
    expect(parallelFocusedOnH.diagnosisText).toContain('落眼主面');

    // 9. Regression: standalone eye at Pole-3 (u_e = 0, no mainLensRadiusCm) preserves translation invariance
    const standaloneAt20 = evaluateHumanEyeABCD({
      objectCoordXCm: 20,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    const standaloneAt500 = evaluateHumanEyeABCD({
      objectCoordXCm: 500,
      eyePrincipalPlaneXCm: 500,
      eyeFocalLengthCm: EYE_F_MAX_CM,
    });
    expect(Number.isFinite(standaloneAt20.retinalBlurRadiusCm)).toBe(true);
    expect(standaloneAt20.retinalBlurRadiusCm).toBeCloseTo(standaloneAt500.retinalBlurRadiusCm, 10);
  });

  it('EYE-17: solveStandaloneEyeAccommodationCm models normal near/far ciliary-crystalline accommodation and presbyopia limit', async () => {
    const { solveStandaloneEyeAccommodationCm } = await import('./humanEyeEngine');

    // Far object (u = ∞): relaxed emmetropic eye -> f_max = 1.70 cm
    const far = solveStandaloneEyeAccommodationCm({ objectDistCm: Number.POSITIVE_INFINITY, axialElongationCm: 0 });
    expect(far.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 4);
    expect(far.isWithinAccommodationRange).toBe(true);

    // Distinct vision near object (u = 25 cm): thickened crystalline lens -> f ≈ 1.5918 cm
    const near25 = solveStandaloneEyeAccommodationCm({ objectDistCm: 25, axialElongationCm: 0 });
    expect(near25.focalLengthCm).toBeCloseTo(1.5918, 3);
    expect(near25.isWithinAccommodationRange).toBe(true);
    const res25 = evaluateHumanEyeABCD({
      objectCoordXCm: 20 - 25,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: near25.focalLengthCm,
      axialElongationCm: 0,
    });
    expect(res25.isSharpFocus).toBe(true);

    // Near point (u = 10 cm): max contraction -> f_min ≈ 1.4530 cm
    const near10 = solveStandaloneEyeAccommodationCm({ objectDistCm: 10, axialElongationCm: 0 });
    expect(near10.focalLengthCm).toBeCloseTo(EYE_F_MIN_CM, 4);
    expect(near10.isWithinAccommodationRange).toBe(true);

    // Presbyopia (f_min = 1.64 cm) at u = 18 cm: hits hardening limit, cannot focus sharply
    const presby = solveStandaloneEyeAccommodationCm({
      objectDistCm: 18,
      axialElongationCm: 0,
      minFocalLengthCm: 1.64,
    });
    expect(presby.focalLengthCm).toBeCloseTo(1.64, 4);
    expect(presby.isWithinAccommodationRange).toBe(false);

    // [H8] Non-positive or non-finite (other than +Infinity) objectDistCm must NOT silently relax to f_max
    for (const badDist of [0, -5, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const res = solveStandaloneEyeAccommodationCm({ objectDistCm: badDist, axialElongationCm: 0 });
      expect(res.focalLengthCm).toBeCloseTo(EYE_F_MIN_CM, 6);
      expect(res.isWithinAccommodationRange).toBe(false);
    }
  });

  it('EYE-18: [H7/L3] consistent zone under strong convex glasses for u <= f and null prescription when eyeX <= 0.1', () => {
    // [H7] u = f with strong convex glasses converging behind eye H -> virtual object (effectiveUEyeCm < 0)
    const parallelStrongConvexVirtualObj = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
      glassesFocalLengthCm: 5,
    });
    expect(parallelStrongConvexVirtualObj.effectiveUEyeCm).toBeLessThan(0);
    expect(parallelStrongConvexVirtualObj.zone).toBe('virtual-object-in-front-of-retina');

    // [H7] u = f with strong convex second lens placed far in front of eye H -> real inverted intermediate image
    const parallelStrongConvexInverted = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 35,
      glassesXCm: 10,
      glassesFocalLengthCm: 8,
    });
    expect(parallelStrongConvexInverted.perceivedOrientation).toBe('inverted');
    expect(parallelStrongConvexInverted.zone).toBe('beyond-near-point-inverted');

    // [H7] u < f (virtual primary image at v = -40 cm) with strong convex lens forming virtual object behind eye H
    const virtualStrongConvex = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 8,
      eyeXCm: 20,
      glassesFocalLengthCm: 8,
    });
    expect(virtualStrongConvex.effectiveUEyeCm).toBeLessThan(0);
    expect(virtualStrongConvex.zone).toBe('virtual-object-in-front-of-retina');

    // [H7] u < f with strong convex second lens far in front of eye H -> inverted image
    const virtualStrongConvexInverted = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 8,
      eyeXCm: 45,
      glassesXCm: 10,
      glassesFocalLengthCm: 10,
    });
    expect(virtualStrongConvexInverted.perceivedOrientation).toBe('inverted');
    expect(virtualStrongConvexInverted.zone).toBe('beyond-near-point-inverted');

    // [L3] eyeX <= 0.1 cm cannot fit glasses strictly to the right of main lens -> exactCorrectionGlassesFocalCm is null
    const tooCloseEye = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 0.08,
    });
    expect(tooCloseEye.exactCorrectionGlassesFocalCm).toBeNull();
  });

  it('EYE-19: computeEyeViewingPerceptionMetrics computes exact 25 cm angular magnification & main-lens aperture stop', () => {
    // f = 10, u = 20 -> v = 20, m = -1; eye at 45 cm (25 cm behind S') -> angular magnification == 1.00x
    const resFar = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 45,
    });
    const mFar = computeEyeViewingPerceptionMetrics({
      result: resFar,
      lensFocalLengthCm: 10,
      eyeXCm: 45,
      glassesEnabled: false,
      glassesFocalCm: -16.7,
    });
    expect(mFar.angularMagnification).toBeCloseTo(1.0, 4);
    expect(mFar.apertureAngularMag).toBeGreaterThan(1.0);

    // u = f = 10 (parallel exit beam) -> classic magnifying glass M_theta = 25 / f = 2.5x
    const resFocal = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 20,
    });
    const mFocal = computeEyeViewingPerceptionMetrics({
      result: resFocal,
      lensFocalLengthCm: 10,
      eyeXCm: 20,
      glassesEnabled: false,
      glassesFocalCm: -16.7,
    });
    expect(mFocal.angularMagnification).toBeCloseTo(2.5, 4);
  });

  it('EYE-20: computeEyeViewingPerceptionMetrics matches evaluateEyeViewingConvexLens glasses gate near main lens (eyeX < 1.68)', () => {
    const closeEye = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 1.2,
      glassesFocalLengthCm: -16.7,
    });
    const metrics = computeEyeViewingPerceptionMetrics({
      result: closeEye,
      lensFocalLengthCm: 10,
      eyeXCm: 1.2,
      glassesEnabled: true,
      glassesFocalCm: -16.7,
    });
    expect(Number.isFinite(metrics.angularMagnification)).toBe(true);
    expect(Number.isFinite(metrics.apertureAngularMag)).toBe(true);
    expect(metrics.apertureAngularMag).toBeGreaterThan(0);
  });
});
