/**
 * Decoupled Reduced-Eye Secondary Imaging Engine (Phase 4A, strictly separate from external thin lens).
 *
 * Uses asymmetric air-to-vitreous optics (n = 1.0, n' = 1.336) with full 2×2 ABCD matrix
 * propagation on reduced ray state vector (y, n·θ)^T, eliminating all 4 vergence poles:
 *   1. x(S') = x_g  (d1 = 0)
 *   2. 1 - d_gH * L'_1 = 0
 *   3. u_e -> 0  (real image falls on eye principal plane H)
 *   4. L'_2 = 0  (parallel beam inside vitreous)
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { DEFAULT_LENS_RADIUS_CM } from './presets.ts';
import { SINGULARITY_EPS_CM } from './thinLens3d.ts';

export const EYE_N_VITREOUS = 1.336;
export const EYE_F_MAX_CM = 1.7; // relaxed emmetropic eye air-side focal length
export const EYE_F_MIN_CM = 1.452991452991453; // near point d_near = 10 cm: 1/(1/1.7 + 1/10)
export const EYE_NEAR_POINT_CM = 10.0;
export const EYE_EMMETROPIA_RETINA_CM = EYE_N_VITREOUS * EYE_F_MAX_CM; // 2.2712 cm
export const EYE_VERTEX_DIST_CM = 1.5; // glasses to cornea
export const EYE_CORNEA_TO_H_CM = 0.13;
export const EYE_GLASSES_TO_H_CM = EYE_VERTEX_DIST_CM + EYE_CORNEA_TO_H_CM; // 1.630 cm
export const EYE_DEFAULT_PUPIL_RADIUS_CM = 0.25;

export type Matrix2x2 = readonly [readonly [number, number], readonly [number, number]];

export function matMul2x2(a: Matrix2x2, b: Matrix2x2): Matrix2x2 {
  return [
    [a[0][0] * b[0][0] + a[0][1] * b[1][0], a[0][0] * b[0][1] + a[0][1] * b[1][1]],
    [a[1][0] * b[0][0] + a[1][1] * b[1][0], a[1][0] * b[0][1] + a[1][1] * b[1][1]],
  ];
}

export function translationMatrix(reducedDistCm: number): Matrix2x2 {
  return [
    [1, reducedDistCm],
    [0, 1],
  ];
}

export function refractionMatrix(powerInvCm: number): Matrix2x2 {
  return [
    [1, 0],
    [-powerInvCm, 1],
  ];
}

export interface AxialMyopiaMetrics {
  readonly axialElongationCm: number;
  readonly retinaDistCm: number;
  /** Positive far-point distance u_far in front of eye principal plane H (Infinity for emmetropia). */
  readonly farPointDistanceCm: number;
  /** Signed far-point coordinate relative to H: x_far = -u_far. */
  readonly farPointCoordRelativeToHCm: number;
  /** Exact glasses focal length f_g (cm, negative diverging lens) at distance d_gH = 1.630 cm. */
  readonly correctionGlassesFocalCm: number | null;
  /** Glasses diopters (100 / f_g). */
  readonly correctionDiopters: number;
}

/**
 * Axial-myopia-only far-point and glasses prescription (v2.3.1 Section 4.3 / EYE-06), relaxed eye f = f_eye,max:
 *   1/u_far + n'/v'_retina = 1/f_eye,max  =>  u_far = 1 / (1/f_eye,max - n'/v'_retina)
 * For an elongated eye (ΔL > 0) v'_retina > n'·f_max, so n'/v'_retina < 1/f_max and u_far > 0
 * (the far point sits at a finite distance in front of H).
 */
export function evaluateAxialMyopia(
  axialElongationCm: number,
  glassesToHCm = EYE_GLASSES_TO_H_CM,
): AxialMyopiaMetrics {
  const safeElong = Number.isFinite(axialElongationCm) ? axialElongationCm : 0;
  const safeDGH = Number.isFinite(glassesToHCm) ? Math.max(0, glassesToHCm) : EYE_GLASSES_TO_H_CM;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + safeElong);
  const invUFar = 1 / EYE_F_MAX_CM - EYE_N_VITREOUS / retinaDistCm;
  if (Math.abs(invUFar) <= 1e-9 || invUFar <= 0) {
    return {
      axialElongationCm: safeElong,
      retinaDistCm,
      farPointDistanceCm: Number.POSITIVE_INFINITY,
      farPointCoordRelativeToHCm: Number.NEGATIVE_INFINITY,
      correctionGlassesFocalCm: null,
      correctionDiopters: 0,
    };
  }
  const farPointDistanceCm = 1 / invUFar;
  // If far point falls between glasses plane and eye principal plane H (u_far <= d_gH),
  // a standard diverging myopia lens cannot correct infinity to this far point (never return positive f_g).
  if (farPointDistanceCm <= safeDGH + 1e-9) {
    return {
      axialElongationCm: safeElong,
      retinaDistCm,
      farPointDistanceCm,
      farPointCoordRelativeToHCm: -farPointDistanceCm,
      correctionGlassesFocalCm: null,
      correctionDiopters: 0,
    };
  }
  // Glasses at d_gH in front of H must image ∞ to the far point (distance u_far - d_gH in front of glasses)
  const fGlasses = -(farPointDistanceCm - safeDGH);
  return {
    axialElongationCm: safeElong,
    retinaDistCm,
    farPointDistanceCm,
    farPointCoordRelativeToHCm: -farPointDistanceCm,
    correctionGlassesFocalCm: fGlasses,
    correctionDiopters: 100 / fGlasses,
  };
}

export type EyeRefractionKind = 'myopia' | 'emmetropia' | 'hyperopia';

export interface AxialRefractionErrorMetrics {
  readonly kind: EyeRefractionKind;
  readonly axialElongationCm: number;
  readonly retinaDistCm: number;
  /** Signed far-point distance u_far (>0 in front for myopia, <0 virtual behind eye for hyperopia, Infinity for emmetropia). */
  readonly farPointDistanceCm: number;
  /** Exact glasses focal length f_g (cm): <0 concave for myopia, >0 convex for hyperopia, null for emmetropia. */
  readonly correctionGlassesFocalCm: number | null;
  /** Glasses diopters (100 / f_g): negative for myopia, positive for hyperopia, 0 for emmetropia. */
  readonly correctionDiopters: number;
}

/**
 * Unified refraction-state solver covering myopia (finite far point, concave lens),
 * emmetropia, and hyperopia (virtual far point behind the eye, convex lens).
 * The refraction kind follows the far point of the relaxed eye, which depends on BOTH the axial
 * length (ΔL) and the eye's own focal length f_eye — a too-strong crystalline lens is refractive
 * myopia even at ΔL = 0, so the badge must not ignore the f_eye slider.
 * Satisfies exact thin-glasses-to-eye vergence transfer across vertex distance d_gH = 1.630 cm:
 *   f_g = -(u_far - d_gH)  (< 0 for myopia, > 0 for hyperopia).
 */
export function evaluateAxialRefractionError(
  axialElongationCm: number,
  glassesToHCm = EYE_GLASSES_TO_H_CM,
  eyeFocalLengthCm = EYE_F_MAX_CM,
): AxialRefractionErrorMetrics {
  const safeElong = Number.isFinite(axialElongationCm) ? axialElongationCm : 0;
  const safeDGH = Number.isFinite(glassesToHCm) ? Math.max(0, glassesToHCm) : EYE_GLASSES_TO_H_CM;
  const safeEyeF =
    Number.isFinite(eyeFocalLengthCm) && eyeFocalLengthCm > 0 ? eyeFocalLengthCm : EYE_F_MAX_CM;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + safeElong);
  const invUFar = 1 / safeEyeF - EYE_N_VITREOUS / retinaDistCm;
  if (Math.abs(invUFar) <= 1e-9) {
    return {
      kind: 'emmetropia',
      axialElongationCm: safeElong,
      retinaDistCm,
      farPointDistanceCm: Number.POSITIVE_INFINITY,
      correctionGlassesFocalCm: null,
      correctionDiopters: 0,
    };
  }
  const farPointDistanceCm = 1 / invUFar;
  // Severe myopia whose far point lies at or behind the spectacle plane cannot be corrected by a diverging lens
  if (invUFar > 0 && farPointDistanceCm <= safeDGH + 1e-9) {
    return {
      kind: 'myopia',
      axialElongationCm: safeElong,
      retinaDistCm,
      farPointDistanceCm,
      correctionGlassesFocalCm: null,
      correctionDiopters: 0,
    };
  }
  const fGlasses = -(farPointDistanceCm - safeDGH);
  const validGlasses = Math.abs(fGlasses) >= 1e-9;
  return {
    kind: invUFar > 0 ? 'myopia' : 'hyperopia',
    axialElongationCm: safeElong,
    retinaDistCm,
    farPointDistanceCm,
    correctionGlassesFocalCm: validGlasses ? fGlasses : null,
    correctionDiopters: validGlasses ? 100 / fGlasses : 0,
  };
}

/**
 * Exact glasses focal length f_g required to focus an object at distance uObjCm
 * (or Infinity) sharply onto the retina for any given axial elongation ΔL and eye focal length fEye.
 * Solves the exact 2×2 ABCD system matrix element M12 = 0 (finite uObj) or M11 = 0 (uObj = ∞):
 *   - For uObj = ∞: f_g = d_gH + 1 / (n'/v'_retina - 1/fEye)
 *   - For finite uObj (> d_gH): let d1 = uObj - d_gH, desired vergence after glasses L'_1 = L2 / (1 + d_gH * L2)
 *     where L2 = n'/v'_retina - 1/fEye is the required vergence entering H, so P_g = L'_1 + 1/d1.
 */
export function solveExactGlassesFocalCm(params: {
  readonly objectDistCm: number; // positive distance in front of H, or +Infinity
  readonly eyeFocalLengthCm: number;
  readonly axialElongationCm: number;
  readonly glassesToHCm?: number;
}): number | null {
  const isPosInf = params.objectDistCm === Number.POSITIVE_INFINITY;
  const dGH = params.glassesToHCm ?? EYE_GLASSES_TO_H_CM;
  if (
    (!isPosInf && (!Number.isFinite(params.objectDistCm) || params.objectDistCm <= 0)) ||
    !Number.isFinite(params.eyeFocalLengthCm) ||
    params.eyeFocalLengthCm <= 1e-6 ||
    !Number.isFinite(params.axialElongationCm) ||
    !Number.isFinite(dGH) ||
    dGH < 0
  ) {
    return null;
  }
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + params.axialElongationCm);
  // Required vergence L2 entering eye principal plane H so that L2 + 1/fEye = n'/v'_retina
  const L2Required = EYE_N_VITREOUS / retinaDistCm - 1 / params.eyeFocalLengthCm;

  // Transfer L2 backward across dGH to just after glasses: L2 = L'_1 / (1 - dGH * L'_1) => L'_1 = L2 / (1 + dGH * L2)
  const denom = 1 + dGH * L2Required;
  if (Math.abs(denom) < 1e-9) return null;
  const L1Prime = L2Required / denom;

  // Incident vergence at glasses plane: L1 = 0 (if +∞) or -1 / (uObj - dGH)
  let L1 = 0;
  if (!isPosInf) {
    const d1 = params.objectDistCm - dGH;
    if (d1 <= 0.5) return null;
    L1 = -1 / d1;
  }

  const P_g = L1Prime - L1;
  if (!Number.isFinite(P_g) || Math.abs(P_g) < 1e-6) return null;
  return 1 / P_g;
}

/**
 * Computes the accommodated crystalline lens focal length f_eye required to focus
 * an object at distance objectDistCm (or +Infinity) onto the retina without glasses,
 * clamped to the physiological accommodation range [minFocalLengthCm, maxFocalLengthCm].
 */
export function solveStandaloneEyeAccommodationCm(params: {
  readonly objectDistCm: number;
  readonly axialElongationCm: number;
  readonly minFocalLengthCm?: number;
  readonly maxFocalLengthCm?: number;
}): { readonly focalLengthCm: number; readonly isWithinAccommodationRange: boolean } {
  const fMin = params.minFocalLengthCm ?? EYE_F_MIN_CM;
  const fMax = params.maxFocalLengthCm ?? EYE_F_MAX_CM;
  const safeElong = Number.isFinite(params.axialElongationCm) ? params.axialElongationCm : 0;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + safeElong);
  const isPosInf = params.objectDistCm === Number.POSITIVE_INFINITY;
  if (!isPosInf && (!Number.isFinite(params.objectDistCm) || params.objectDistCm <= 0)) {
    return { focalLengthCm: fMin, isWithinAccommodationRange: false };
  }
  const invU = isPosInf ? 0 : 1 / params.objectDistCm;
  const invF = invU + EYE_N_VITREOUS / retinaDistCm;
  const idealF = invF > 1e-6 ? 1 / invF : fMax;
  const focalLengthCm = Math.max(fMin, Math.min(fMax, idealF));
  const isWithinAccommodationRange = idealF >= fMin - 1e-4 && idealF <= fMax + 1e-4;
  return { focalLengthCm, isWithinAccommodationRange };
}

export interface HumanEyeInput {
  /** Signed global coordinate of primary image S' (or external object) in cm. */
  readonly objectCoordXCm: number;
  /** Signed global coordinate of eye principal plane H in cm (must be > glassesToHCm). */
  readonly eyePrincipalPlaneXCm: number;
  /** Eye air-side focal length f_eye in [EYE_F_MIN_CM, EYE_F_MAX_CM]. */
  readonly eyeFocalLengthCm?: number;
  /** Axial elongation ΔL (0 = emmetropia, >0 = axial myopia). */
  readonly axialElongationCm?: number;
  /** Optional glasses focal length f_g (cm, null = no glasses). */
  readonly glassesFocalLengthCm?: number | null;
  /** Distance from glasses plane to eye principal plane H (cm, default 1.630). */
  readonly glassesToHCm?: number;
  /** Pupil radius (cm, default 0.25). */
  readonly pupilRadiusCm?: number;
  /** External main convex lens radius (cm). Only pass when observing through a main lens at x = 0; omit for standalone eye. */
  readonly mainLensRadiusCm?: number | null;
}

export interface HumanEyeResult {
  readonly systemMatrix: Matrix2x2;
  /** Distance from eye principal plane H to object/S': u_e = x_H - x(S') (>0 in front, <0 virtual behind H). */
  readonly uEyeCm: number;
  readonly retinaDistCm: number;
  /** Image distance inside vitreous v'_e (cm), null when L'_2 = 0 (parallel inside eye). */
  readonly vitreousImageDistCm: number | null;
  /** Exact lateral magnification m = M11 when sharply focused (|M12| < 1e-4); null when defocused. */
  readonly focusedMagnification: number | null;
  /** True when B = M12 ≈ 0 (sharp retinal focus). */
  readonly isSharpFocus: boolean;
  /** Retinal blur circle radius R_retina (cm), finite and pole-free across all 4 limits. */
  readonly retinalBlurRadiusCm: number;
  /** Reduced-eye conjugate image coordinate x'_e inside vitreous (for decoupled 3D reduced-eye view). */
  readonly vitreousAxialScale: number;
}

/**
 * Full 2×2 ABCD matrix evaluation for the decoupled reduced eye (EYE-01~08).
 * Guarantees zero NaN/Infinity at all 4 vergence poles.
 */
export function evaluateHumanEyeABCD(input: HumanEyeInput): HumanEyeResult {
  const xS = input.objectCoordXCm;
  if (Number.isNaN(xS)) {
    throw new RangeError('objectCoordXCm must not be NaN');
  }
  const xH = input.eyePrincipalPlaneXCm;
  if (!Number.isFinite(xH)) {
    throw new RangeError('eyePrincipalPlaneXCm must be finite');
  }
  const rawDGH = input.glassesToHCm ?? EYE_GLASSES_TO_H_CM;
  if (!Number.isFinite(rawDGH) || rawDGH < 0) {
    throw new RangeError('glassesToHCm must be non-negative and finite');
  }
  const dGH = rawDGH;
  const xG = xH - dGH;
  const rawFEye = input.eyeFocalLengthCm ?? EYE_F_MAX_CM;
  if (!Number.isFinite(rawFEye) || rawFEye <= 1e-6) {
    throw new RangeError('eyeFocalLengthCm must be positive and finite');
  }
  const fEye = rawFEye;
  const axialElongation = Number.isFinite(input.axialElongationCm) ? (input.axialElongationCm ?? 0) : 0;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongation);
  const sRetina = retinaDistCm / EYE_N_VITREOUS;
  const rawPupilR = input.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM;
  if (!Number.isFinite(rawPupilR) || rawPupilR <= 0) {
    throw new RangeError('pupilRadiusCm must be positive and finite');
  }
  const pupilR = Math.max(0.01, rawPupilR);
  let mainLensR: number | null = null;
  if (input.mainLensRadiusCm !== undefined && input.mainLensRadiusCm !== null) {
    if (!Number.isFinite(input.mainLensRadiusCm) || input.mainLensRadiusCm <= 0) {
      throw new RangeError('mainLensRadiusCm must be positive and finite when specified');
    }
    mainLensR = Math.max(0.05, input.mainLensRadiusCm);
  }
  const glassesApertureR = 2.5;
  const fG = input.glassesFocalLengthCm ?? null;

  const isInfinityObject = xS === Number.POSITIVE_INFINITY || xS === Number.NEGATIVE_INFINITY;
  const uEyeCm = isInfinityObject ? Number.POSITIVE_INFINITY : xH - xS; // >0 real object in front of H; <0 virtual object behind H
  const P_e = 1 / fEye;
  const P_g = fG !== null && Number.isFinite(fG) && Math.abs(fG) > 1e-9 ? 1 / fG : 0;

  // Build full 2×2 ABCD system matrix from S' (or ∞) to retina:
  //   M = T(sRetina) · L(P_e) · T(dGH) · L(P_g) · T(d1)
  let M: Matrix2x2;
  if (isInfinityObject) {
    // Incident collimated ray at glasses plane -> retina
    M = matMul2x2(
      translationMatrix(sRetina),
      matMul2x2(refractionMatrix(P_e), matMul2x2(translationMatrix(dGH), refractionMatrix(P_g))),
    );
  } else {
    const d1 = xG - xS;
    M = matMul2x2(
      translationMatrix(sRetina),
      matMul2x2(
        refractionMatrix(P_e),
        matMul2x2(
          translationMatrix(dGH),
          matMul2x2(refractionMatrix(P_g), translationMatrix(d1)),
        ),
      ),
    );
  }

  // Also build matrix from glasses plane (for marginal aperture ray entering eye)
  const M_fromH = matMul2x2(translationMatrix(sRetina), refractionMatrix(P_e));

  // Compute vitreous image distance v'_e consistently via M_toAfterH across all poles
  let vitreousImageDistCm: number | null;
  let L2Prime: number | null = null;
  if (isInfinityObject) {
    const M_toAfterH = matMul2x2(
      refractionMatrix(P_e),
      matMul2x2(translationMatrix(dGH), refractionMatrix(P_g)),
    );
    // Incident parallel ray (y_g = 1, theta_g = 0) -> after H: (yH = M[0][0], nThetaH = M[1][0])
    const yH = M_toAfterH[0][0];
    const nThetaH = M_toAfterH[1][0];
    if (Math.abs(nThetaH) > 1e-12) {
      vitreousImageDistCm = -EYE_N_VITREOUS * (yH / nThetaH);
      if (Math.abs(yH) > 1e-12) {
        L2Prime = -nThetaH / yH;
      }
    } else {
      vitreousImageDistCm = null;
      L2Prime = 0;
    }
  } else {
    // Matrix from S' to just after eye lens H: M_toAfterH = L(P_e) · T(dGH) · L(P_g) · T(d1)
    const d1 = xG - xS;
    const M_toAfterH = matMul2x2(
      refractionMatrix(P_e),
      matMul2x2(
        translationMatrix(dGH),
        matMul2x2(refractionMatrix(P_g), translationMatrix(d1)),
      ),
    );
    // An axial ray from S' has (y0=0, theta0=1) -> at after H: yH = M_toAfterH[0][1], nThetaH = M_toAfterH[1][1]
    const yH = M_toAfterH[0][1];
    const nThetaH = M_toAfterH[1][1];
    if (Math.abs(nThetaH) > 1e-12) {
      // Hits axis at reduced distance s' = -yH / nThetaH -> v'_e = n' * s'
      vitreousImageDistCm = -EYE_N_VITREOUS * (yH / nThetaH);
      if (Math.abs(yH) > 1e-12) {
        L2Prime = -nThetaH / yH;
      }
    } else {
      vitreousImageDistCm = null;
      L2Prime = 0;
    }
  }

  // Determine retinal blur radius without any division by zero or Pole-2 blow-up across all 4 poles!
  let retinalBlurRadiusCm: number;
  if (isInfinityObject) {
    // Parallel ray bounded by pupil at H (|y_H| <= pupilR) and BOTH main-lens and glasses entrance apertures
    const M_gToH = matMul2x2(translationMatrix(dGH), refractionMatrix(P_g));
    const yHPerUnitYG = Math.abs(M_gToH[0][0]);
    const apertureStopR = Math.min(
      mainLensR ?? Number.POSITIVE_INFINITY,
      P_g !== 0 ? glassesApertureR : Number.POSITIVE_INFINITY,
    );
    const yGMax =
      yHPerUnitYG > 1e-9
        ? Math.min(apertureStopR, pupilR / yHPerUnitYG)
        : Number.isFinite(apertureStopR)
          ? apertureStopR
          : pupilR;
    retinalBlurRadiusCm = Math.abs(M[0][0] * yGMax);
  } else if (Math.abs(uEyeCm) < 1e-6 && P_g === 0) {
    // Pole 3: u_e -> 0 (converging beam from main convex lens at x=0 focuses directly at H).
    // Only when observing through a main lens at x = 0 does R_lens / |x(S')| bound the cone;
    // for a standalone eye (mainLensR === null), stay consistent with the general branch
    // (thetaMax = 0, preserving translation invariance independent of global origin x = 0).
    const thetaMax = mainLensR !== null && Math.abs(xS) > 1e-6 ? mainLensR / Math.abs(xS) : 0;
    retinalBlurRadiusCm = Math.abs(M_fromH[0][1] * thetaMax);
  } else {
    // General ABCD marginal ray: find maximum angle theta0 from S' that fits inside pupil at H (|y_H| <= pupilR),
    // optional physical glasses aperture at x_g, and (only when observing through a main lens at x = 0) mainLensR.
    const d1 = xG - xS;
    const M_toH = matMul2x2(
      translationMatrix(dGH),
      matMul2x2(refractionMatrix(P_g), translationMatrix(d1)),
    );
    const yHPerUnitTheta = Math.abs(M_toH[0][1]);
    let thetaMax: number;
    if (yHPerUnitTheta > 1e-9) {
      thetaMax = Math.min(Math.PI / 2, pupilR / yHPerUnitTheta);
      if (P_g !== 0 && Math.abs(d1) > 1e-6) {
        thetaMax = Math.min(thetaMax, glassesApertureR / Math.abs(d1));
      }
      if (mainLensR !== null && Math.abs(xS) > 1e-6) {
        const thetaLens = mainLensR / Math.abs(xS);
        thetaMax = Math.min(thetaMax, thetaLens);
      }
    } else {
      // Pole 2 or Pole 3 (image falls right on H, so yHPerUnitTheta ≈ 0): bounded by glasses/main-lens cone
      const boundViaGlasses = P_g !== 0 && Math.abs(d1) > 1e-6 ? glassesApertureR / Math.abs(d1) : Number.POSITIVE_INFINITY;
      const boundViaLens = mainLensR !== null && Math.abs(xS) > 1e-6 ? mainLensR / Math.abs(xS) : Number.POSITIVE_INFINITY;
      const finiteBound = Math.min(boundViaGlasses, boundViaLens);
      thetaMax = Number.isFinite(finiteBound) ? Math.min(Math.PI / 2, finiteBound) : 0;
    }
    retinalBlurRadiusCm = Math.abs(M[0][1] * thetaMax);
  }

  // Exact focus check: B = M[0][1] ≈ 0 (for finite object) or A = M[0][0] ≈ 0 (for infinity)
  const isSharpFocus = isInfinityObject
    ? Math.abs(M[0][0]) < 1e-4
    : Math.abs(M[0][1]) < 1e-4;
  const focusedMagnification = !isInfinityObject && isSharpFocus ? M[0][0] : null;
  void L2Prime;

  return {
    systemMatrix: M,
    uEyeCm,
    retinaDistCm,
    vitreousImageDistCm,
    focusedMagnification,
    isSharpFocus,
    retinalBlurRadiusCm,
    vitreousAxialScale: EYE_N_VITREOUS,
  };
}

export type EyeViewingZone =
  | 'virtual-object-in-front-of-retina' // 眼在实像左方（虚物 u_e < 0），像成视网膜前，视觉正立
  | 'at-real-image-blind' // 眼恰好在实像 S' 处（u_e ≈ 0），看不见像
  | 'inside-near-point-blur' // 眼在实像右方近点内（0 < u_e < 10 cm），调节极限外模糊/看不见
  | 'beyond-near-point-inverted' // 眼在实像右方明视近点外（u_e >= 10 cm），视觉倒立清晰
  | 'parallel-at-focal-upright' // u = f 出射平行光入眼，视觉正立放大清晰
  | 'virtual-image-upright'; // u < f 观察虚像，视觉正立放大清晰

export type ImageOrientation = 'upright' | 'inverted' | 'none';

export interface EyeViewingLensInput {
  /** Main convex lens focal length f (cm, e.g. 10). */
  readonly lensFocalLengthCm: number;
  /** Object distance u in front of main convex lens (cm, > 0). */
  readonly objectDistanceCm: number;
  /** Eye principal plane H coordinate to the right of main convex lens (cm, > 0). */
  readonly eyeXCm: number;
  /** Whether the eye automatically accommodates within [EYE_F_MIN_CM, EYE_F_MAX_CM]. */
  readonly autoAccommodate?: boolean;
  /** Manual eye focal length (used when autoAccommodate === false). */
  readonly manualEyeFocalLengthCm?: number;
  /** Optional corrective glasses focal length f_g (cm, e.g. -16.67 for -6.00 D (600 度) myopia glasses). */
  readonly glassesFocalLengthCm?: number | null;
  /** Optional independent axial coordinate x_g (cm) for the second lens; defaults to eyeXCm - EYE_GLASSES_TO_H_CM. */
  readonly glassesXCm?: number | null;
  /** Axial elongation ΔL (cm, default 0 = emmetropic eye). */
  readonly axialElongationCm?: number;
  /** Main convex lens clear radius (cm, default 4.0). */
  readonly mainLensRadiusCm?: number;
  /** Pupil radius (cm, default 0.25). */
  readonly pupilRadiusCm?: number;
}

export interface EyeViewingLensResult {
  readonly primaryImageType: 'real' | 'virtual' | 'none';
  /** Signed coordinate of primary image S' relative to main convex lens at x = 0 (cm), null when u = f. */
  readonly primaryImageXCm: number | null;
  /** Primary lateral magnification m1 = -v/u (null when u = f). */
  readonly primaryMagnification: number | null;
  /** Distance from eye H to primary image S': u_e = x_H - x(S') (>0 real object for eye, <0 virtual object). */
  readonly uEyeCm: number;
  /**
   * Effective object distance entering eye principal plane H after optional glasses refraction:
   *   u_eff = (u_e - d1 * d_gH * P_g) / (1 - d1 * P_g)
   * Equals uEyeCm when no glasses are worn, and +Infinity when glasses collimate the beam (1 - d1 * P_g = 0).
   */
  readonly effectiveUEyeCm: number;
  /** Effective accommodated eye focal length f_eye used in ABCD evaluation (cm). */
  readonly effectiveEyeFocalLengthCm: number;
  /** Exact ABCD evaluation result of the eye + optional glasses system. */
  readonly eyeResult: HumanEyeResult;
  /** Exact glasses focal length (cm) needed to focus S' sharply onto retina at current eyeXCm (null if not needed/invalid). */
  readonly exactCorrectionGlassesFocalCm: number | null;
  /** Physical orientation of image S'' on the retina. */
  readonly retinaOrientation: ImageOrientation;
  /** Subjective perceived orientation after brain inversion. */
  readonly perceivedOrientation: ImageOrientation;
  /** Pedagogical zone classification matching 王耀强《眼睛直接观察凸透镜成像时的各种问题》. */
  readonly zone: EyeViewingZone;
  /** Perceived sharpness score 0..100 derived monotonically from retinalBlurRadiusCm. */
  readonly perceivedSharpnessPct: number;
  /** True when the observer cannot resolve an image (e.g. eye at S' or extreme retinal blur). */
  readonly isImageUnresolvable: boolean;
  /**
   * Geometric field-stop half-height visible on the primary image plane S' through the main lens aperture
   * from the eye pupil center (cat's-eye / keyhole vignetting: R_lens * |x_H - v| / x_H), null when u = f.
   */
  readonly visiblePrimaryImageHalfHeightCm: number | null;
  /** Concise Chinese teaching diagnosis for HUD display. */
  readonly diagnosisText: string;
}

/**
 * Solve the optimal eye air-side focal length f_eye in [EYE_F_MIN_CM, EYE_F_MAX_CM]
 * that focuses incident rays from x(S') (or ∞) through optional glasses onto the retina.
 */
function solveAccommodatedEyeFocalCm(params: {
  readonly objectCoordXCm: number;
  readonly eyeXCm: number;
  readonly retinaDistCm: number;
  readonly glassesFocalLengthCm: number | null;
  readonly glassesToHCm: number;
}): number {
  const { objectCoordXCm, eyeXCm, retinaDistCm, glassesFocalLengthCm, glassesToHCm } = params;
  const P_g =
    glassesFocalLengthCm !== null && Number.isFinite(glassesFocalLengthCm) && Math.abs(glassesFocalLengthCm) > 1e-6
      ? 1 / glassesFocalLengthCm
      : 0;
  const targetPowerAfterH = EYE_N_VITREOUS / retinaDistCm;

  let L2: number;
  if (!Number.isFinite(objectCoordXCm)) {
    const denom = 1 - glassesToHCm * P_g;
    if (Math.abs(denom) < 1e-9) return EYE_F_MAX_CM;
    L2 = P_g / denom;
  } else {
    const xG = eyeXCm - glassesToHCm;
    const d1 = xG - objectCoordXCm;
    if (Math.abs(d1) < 1e-6) {
      // Object right at glasses plane: L1 = ∞ -> L2 = -1/d_gH
      L2 = -1 / glassesToHCm;
    } else {
      const L1 = -1 / d1;
      const L1Prime = L1 + P_g;
      const denom = 1 - glassesToHCm * L1Prime;
      if (Math.abs(denom) < 1e-9) return EYE_F_MAX_CM;
      L2 = L1Prime / denom;
    }
  }

  const requiredPe = targetPowerAfterH - L2;
  if (!Number.isFinite(requiredPe) || requiredPe <= 1e-6) {
    return EYE_F_MAX_CM;
  }
  const requiredFe = 1 / requiredPe;
  return Math.max(EYE_F_MIN_CM, Math.min(EYE_F_MAX_CM, requiredFe));
}

/**
 * Solve exact glasses focal length f_g at x_g = eyeXCm - d_gH so that a relaxed eye (f_eye = EYE_F_MAX_CM)
 * focuses primary image S' at objectCoordXCm sharply onto the retina (works for both real u_e > 0 and virtual u_e < 0!).
 */
export function solveExactGlassesForPrimaryImageCm(params: {
  readonly primaryImageXCm: number | null;
  readonly eyeXCm: number;
  readonly eyeFocalLengthCm?: number;
  readonly axialElongationCm?: number;
  readonly glassesToHCm?: number;
}): number | null {
  const dGH = params.glassesToHCm ?? EYE_GLASSES_TO_H_CM;
  const fEye = params.eyeFocalLengthCm ?? EYE_F_MAX_CM;
  const axialElongation = params.axialElongationCm ?? 0;
  if (
    !Number.isFinite(params.eyeXCm) ||
    !Number.isFinite(dGH) ||
    dGH < 0 ||
    !Number.isFinite(fEye) ||
    fEye <= 1e-6 ||
    !Number.isFinite(axialElongation) ||
    (params.primaryImageXCm !== null && Number.isNaN(params.primaryImageXCm))
  ) {
    return null;
  }
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongation);
  const L2Required = EYE_N_VITREOUS / retinaDistCm - 1 / fEye;
  const denom = 1 + dGH * L2Required;
  if (Math.abs(denom) < 1e-9) return null;
  const L1Prime = L2Required / denom;

  let L1 = 0;
  if (params.primaryImageXCm !== null && Number.isFinite(params.primaryImageXCm)) {
    const xG = params.eyeXCm - dGH;
    const d1 = xG - params.primaryImageXCm;
    if (Math.abs(d1) < 0.25) return null;
    L1 = -1 / d1;
  }
  const P_g = L1Prime - L1;
  if (!Number.isFinite(P_g) || Math.abs(P_g) < 1e-5) return null;
  return 1 / P_g;
}

/**
 * Complete secondary-imaging evaluator for an observer looking directly through a convex lens
 * without a screen (王耀强《眼睛直接观察凸透镜成像时的各种问题》).
 */
/** Mode C 3D main convex lens radius (cm), shared by eyeViewingLensRig & EyeViewingPanels. */
export const EYE_VIEWING_MAIN_LENS_RADIUS_CM = 4.4;

/**
 * Resolve glasses plane position `xG` and glasses-to-eye spacing `dGH` consistently
 * between `evaluateEyeViewingConvexLens` and `computeEyeViewingPerceptionMetrics`.
 */
function resolveEyeGlassesSpacing(
  eyeXCm: number,
  rawGlassesX: number | null | undefined,
): { canFitGlasses: boolean; dGH: number; xG: number } {
  const canFitGlasses = eyeXCm > 0.1;
  const dGH =
    rawGlassesX !== null && rawGlassesX !== undefined && Number.isFinite(rawGlassesX)
      ? Math.max(0.05, Math.min(Math.max(0.05, eyeXCm - 0.05), eyeXCm - rawGlassesX))
      : canFitGlasses
        ? Math.min(EYE_GLASSES_TO_H_CM, Math.max(0.05, eyeXCm * 0.5))
        : EYE_GLASSES_TO_H_CM;
  return {
    canFitGlasses,
    dGH,
    xG: eyeXCm - dGH,
  };
}

export function evaluateEyeViewingConvexLens(input: EyeViewingLensInput): EyeViewingLensResult {
  const f = input.lensFocalLengthCm;
  const u = input.objectDistanceCm;
  const eyeX = input.eyeXCm;
  if (!Number.isFinite(f) || f <= 1e-6) {
    throw new RangeError('lensFocalLengthCm must be positive and finite');
  }
  if (!Number.isFinite(u) || u <= 1e-6) {
    throw new RangeError('objectDistanceCm must be positive and finite');
  }
  if (!Number.isFinite(eyeX) || eyeX <= 0) {
    throw new RangeError('eyeXCm must be positive and finite');
  }
  const axialElongation = Number.isFinite(input.axialElongationCm) ? (input.axialElongationCm ?? 0) : 0;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongation);
  const rawGlassesF = input.glassesFocalLengthCm ?? null;
  const rawValidGlassesF =
    rawGlassesF !== null && Number.isFinite(rawGlassesF) && Math.abs(rawGlassesF) > 1e-9
      ? rawGlassesF
      : null;
  const rawGlassesX = input.glassesXCm ?? null;
  // Keep spectacle plane strictly to the right of the main convex lens (x_g > 0) and in front of eye H.
  const { canFitGlasses, dGH } = resolveEyeGlassesSpacing(eyeX, rawGlassesX);
  const glassesF = canFitGlasses ? rawValidGlassesF : null;
  const autoAccommodate = input.autoAccommodate ?? true;
  const rawManualEyeF = input.manualEyeFocalLengthCm ?? EYE_F_MAX_CM;
  const manualEyeF =
    Number.isFinite(rawManualEyeF) && rawManualEyeF > 1e-6 ? rawManualEyeF : EYE_F_MAX_CM;

  // 1. Primary thin-lens image S' (shares SINGULARITY_EPS_CM with thinLens3d.ts)
  const denomPrimary = u - f;
  let primaryImageType: 'real' | 'virtual' | 'none';
  let primaryImageXCm: number | null;
  let primaryMagnification: number | null;
  if (Math.abs(denomPrimary) <= SINGULARITY_EPS_CM) {
    primaryImageType = 'none';
    primaryImageXCm = null;
    primaryMagnification = null;
  } else {
    const v = (u * f) / denomPrimary;
    primaryImageType = v > 0 ? 'real' : 'virtual';
    primaryImageXCm = v;
    primaryMagnification = -v / u;
  }

  const objectCoordForEye = primaryImageXCm === null ? Number.NEGATIVE_INFINITY : primaryImageXCm;
  const uEyeCm = primaryImageXCm === null ? Number.POSITIVE_INFINITY : eyeX - primaryImageXCm;

  // 2. Accommodate eye within human physiological limits [f_min, f_max]
  const effectiveEyeFocalLengthCm = autoAccommodate
    ? solveAccommodatedEyeFocalCm({
        objectCoordXCm: objectCoordForEye,
        eyeXCm: eyeX,
        retinaDistCm,
        glassesFocalLengthCm: glassesF,
        glassesToHCm: dGH,
      })
    : Math.max(EYE_F_MIN_CM, Math.min(EYE_F_MAX_CM, manualEyeF));

  const mainLensR = input.mainLensRadiusCm ?? DEFAULT_LENS_RADIUS_CM;
  // 3. Full pole-free 2x2 ABCD evaluation
  const eyeResult = evaluateHumanEyeABCD({
    objectCoordXCm: objectCoordForEye,
    eyePrincipalPlaneXCm: eyeX,
    eyeFocalLengthCm: effectiveEyeFocalLengthCm,
    axialElongationCm: axialElongation,
    glassesFocalLengthCm: glassesF,
    glassesToHCm: dGH,
    mainLensRadiusCm: mainLensR,
    pupilRadiusCm: input.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM,
  });

  // Exact ABCD chief-ray field-stop half-height visible on primary image plane S' through
  // BOTH the main lens aperture (at x = 0, radius mainLensR) and optional glasses rim (at x_g, radius 2.5 cm).
  // For a chief ray passing through pupil center (eyeX, 0) with angle theta_H just before H:
  //   y_g = -dGH * theta_H
  //   theta_beforeG = (1 - dGH * P_g) * theta_H
  //   y(v) = -(u_e - d1 * dGH * P_g) * theta_H = -m01 * theta_H
  //   y(0) = -(eyeX - x_g * dGH * P_g) * theta_H
  // Bare eye (P_g = 0) reduces identically to R_lens * |u_e| / eyeX.
  const glassesPower = glassesF !== null ? 1 / glassesF : 0;
  const glassesApertureR = 2.5;
  const xG = eyeX - dGH;
  const d1Primary = primaryImageXCm !== null ? xG - primaryImageXCm : null;
  const m01ToH =
    primaryImageXCm !== null && d1Primary !== null
      ? uEyeCm - d1Primary * dGH * glassesPower
      : null;
  const m11ToH =
    primaryImageXCm !== null && d1Primary !== null
      ? 1 - d1Primary * glassesPower
      : 1;

  let visiblePrimaryImageHalfHeightCm: number | null = null;
  if (primaryImageXCm !== null && m01ToH !== null && eyeX > 1e-6) {
    const mainLensTransfer = Math.abs(eyeX - xG * dGH * glassesPower);
    const thetaMainMax =
      mainLensTransfer > 1e-6 ? mainLensR / mainLensTransfer : Number.POSITIVE_INFINITY;
    const thetaGlassesMax =
      glassesPower !== 0 && dGH > 1e-6 ? glassesApertureR / dGH : Number.POSITIVE_INFINITY;
    const thetaMax = Math.min(thetaMainMax, thetaGlassesMax);
    visiblePrimaryImageHalfHeightCm = Number.isFinite(thetaMax)
      ? Math.abs(m01ToH) * thetaMax
      : null;
  }

  // Always solve prescription for the relaxed eye (EYE_F_MAX_CM) so wearing a wrong lens never
  // pollutes the recommended exact correction focal length.
  const exactCorrectionGlassesFocalCm = canFitGlasses
    ? solveExactGlassesForPrimaryImageCm({
        primaryImageXCm,
        eyeXCm: eyeX,
        eyeFocalLengthCm: EYE_F_MAX_CM,
        axialElongationCm: axialElongation,
        glassesToHCm: dGH,
      })
    : null;

  // 4. Sharpness & unresolvability derived monotonically from retinal blur circle radius
  const blurR = eyeResult.retinalBlurRadiusCm;
  const perceivedSharpnessPct = Math.round((1 / (1 + (blurR / 0.032) ** 2)) * 100);
  const noVitreousRealFocus =
    eyeResult.vitreousImageDistCm === null || eyeResult.vitreousImageDistCm <= 0;

  // 5. True effective object distance entering eye H after glasses refraction:
  //    u_eff = M_toH[0][1] / M_toH[1][1] = (u_e - d1 * d_gH * P_g) / (1 - d1 * P_g)
  //    When |1 - d1 * P_g| <= 1e-6, glasses collimate the beam into parallel light (u_eff = +Infinity).
  const P_e = 1 / effectiveEyeFocalLengthCm;
  const vPhys = eyeResult.vitreousImageDistCm;
  let effectiveUEyeCm = Number.POSITIVE_INFINITY;
  let isCollimatedByGlasses = false;
  let yFocusSign: 1 | -1 | 0 = 0;

  if (primaryImageXCm !== null && m01ToH !== null) {
    if (Math.abs(m11ToH) <= 1e-6) {
      effectiveUEyeCm = Number.POSITIVE_INFINITY;
      isCollimatedByGlasses = true;
    } else {
      effectiveUEyeCm = m01ToH / m11ToH;
    }
  } else if (primaryImageType === 'none' && glassesF !== null) {
    // Parallel incident light (u = f) is focused by glasses to x_g + f_g -> effective object distance from eye H is dGH - f_g.
    effectiveUEyeCm = dGH - glassesF;
  }

  if (!noVitreousRealFocus && vPhys !== null && Number.isFinite(vPhys)) {
    const sFocus = vPhys / EYE_N_VITREOUS;
    if (primaryImageType === 'none') {
      // Parallel beam from u = f enters glasses at slope theta0 = -y0 / f < 0.
      // Ray through glasses center (y_g = 0, theta0) arrives at focal plane with y'' = (dGH + sFocus*(1 - P_e*dGH)) * theta0.
      const factor = dGH + sFocus * (1 - P_e * dGH);
      const yNorm = -factor;
      yFocusSign = Math.abs(yNorm) > 1e-9 ? (yNorm > 0 ? 1 : -1) : 0;
    } else if (primaryMagnification !== null) {
      // Ray from S'(v, y_S') through exact ABCD chain to focal plane sFocus has height y'' = A_tot * y_S'.
      const aAtH = 1 - dGH * glassesPower;
      const cAfterH = -P_e * aAtH - glassesPower;
      const aTot = aAtH + sFocus * cAfterH;
      const yNorm = aTot * primaryMagnification;
      yFocusSign = Math.abs(yNorm) > 1e-9 ? (yNorm > 0 ? 1 : -1) : 0;
    }
  }

  const blindToleranceCm = glassesPower === 0 ? 0.65 : 0.12;
  const lensTag = glassesF === null ? '' : glassesF < 0 ? '凹透镜' : '凸透镜';
  const percLabel = (ori: ImageOrientation) => (ori === 'upright' ? '“正立”' : '倒立');
  const bareEyeSideDesc =
    uEyeCm < -0.65
      ? '眼在实像左方'
      : Math.abs(uEyeCm) <= 0.65
        ? '眼在实像处'
        : uEyeCm < EYE_NEAR_POINT_CM
          ? '眼在近点内'
          : '眼在实像后方';

  // 6. Classify pedagogical zone & exact retinal/perceived orientation
  let zone: EyeViewingZone;
  let retinaOrientation: ImageOrientation;
  let perceivedOrientation: ImageOrientation;
  let isImageUnresolvable: boolean;
  let diagnosisText: string;

  const isFocusedOnEyePrincipalPlane =
    (primaryImageType === 'none' &&
      glassesPower !== 0 &&
      Math.abs(1 - dGH * glassesPower) <= 1e-4) ||
    (primaryImageType !== 'none' &&
      !isCollimatedByGlasses &&
      Math.abs(effectiveUEyeCm) <= blindToleranceCm);

  if (isFocusedOnEyePrincipalPlane) {
    zone = 'at-real-image-blind';
    retinaOrientation = 'none';
    perceivedOrientation = 'none';
    isImageUnresolvable = true;
    diagnosisText =
      glassesPower === 0
        ? '眼恰在实像 S′ 处：光斑铺满视网膜，看不见像'
        : '经透镜后像点落眼主面：光斑铺满视网膜，看不见像';
  } else if (primaryImageType === 'none') {
    if (noVitreousRealFocus || yFocusSign === 0) {
      zone = 'parallel-at-focal-upright';
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText = 'u = f 平行光入眼：眼内发散，看不见像';
    } else {
      retinaOrientation = yFocusSign < 0 ? 'inverted' : 'upright';
      perceivedOrientation = retinaOrientation === 'inverted' ? 'upright' : 'inverted';
      isImageUnresolvable = blurR > 0.16;
      if (!isCollimatedByGlasses && effectiveUEyeCm < 0) {
        zone = 'virtual-object-in-front-of-retina';
      } else if (perceivedOrientation === 'inverted') {
        zone =
          !isCollimatedByGlasses &&
          effectiveUEyeCm > 0 &&
          effectiveUEyeCm < EYE_NEAR_POINT_CM &&
          !eyeResult.isSharpFocus &&
          perceivedSharpnessPct < 75
            ? 'inside-near-point-blur'
            : 'beyond-near-point-inverted';
      } else {
        zone = 'parallel-at-focal-upright';
      }
      if (isImageUnresolvable) {
        diagnosisText = 'u = f 平行光入眼：极度离焦，难以分辨';
      } else if (glassesF !== null) {
        diagnosisText =
          perceivedSharpnessPct >= 75
            ? `u = f 经${lensTag}：清晰${percLabel(perceivedOrientation)}像`
            : `u = f 经${lensTag}：偏模糊（${percLabel(perceivedOrientation)}）`;
      } else {
        diagnosisText =
          perceivedSharpnessPct >= 75
            ? 'u = f 平行光入眼：清晰正立放大像'
            : 'u = f 平行光入眼：离焦模糊（正立）';
      }
    }
  } else if (primaryImageType === 'virtual') {
    if (noVitreousRealFocus || yFocusSign === 0) {
      zone = 'virtual-image-upright';
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText = 'u < f 虚像：眼内发散，看不见像';
    } else {
      retinaOrientation = yFocusSign < 0 ? 'inverted' : 'upright';
      perceivedOrientation = retinaOrientation === 'inverted' ? 'upright' : 'inverted';
      isImageUnresolvable = blurR > 0.16;
      if (!isCollimatedByGlasses && effectiveUEyeCm < 0) {
        zone = 'virtual-object-in-front-of-retina';
      } else if (perceivedOrientation === 'inverted') {
        zone =
          !isCollimatedByGlasses &&
          effectiveUEyeCm > 0 &&
          effectiveUEyeCm < EYE_NEAR_POINT_CM &&
          !eyeResult.isSharpFocus &&
          perceivedSharpnessPct < 75
            ? 'inside-near-point-blur'
            : 'beyond-near-point-inverted';
      } else {
        zone = 'virtual-image-upright';
      }
      if (isImageUnresolvable) {
        diagnosisText = 'u < f 虚像：极度离焦，难以分辨';
      } else if (glassesF !== null) {
        diagnosisText =
          perceivedSharpnessPct >= 75
            ? `u < f + ${lensTag}：清晰${percLabel(perceivedOrientation)}像`
            : `u < f + ${lensTag}：偏模糊（${percLabel(perceivedOrientation)}）`;
      } else if (uEyeCm < EYE_NEAR_POINT_CM && !eyeResult.isSharpFocus && perceivedSharpnessPct < 75) {
        diagnosisText = '虚像在近点内：成像偏模糊（正立）';
      } else if (perceivedSharpnessPct >= 75) {
        diagnosisText = 'u < f 虚像：清晰正立放大像';
      } else {
        diagnosisText = 'u < f 虚像：偏模糊（正立）';
      }
    }
  } else if (!isCollimatedByGlasses && effectiveUEyeCm < 0) {
    zone = 'virtual-object-in-front-of-retina';
    if (noVitreousRealFocus || yFocusSign === 0) {
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText =
        glassesF !== null
          ? `经${lensTag}后眼内发散：看不见像`
          : '眼内发散：看不见像';
    } else {
      retinaOrientation = yFocusSign < 0 ? 'inverted' : 'upright';
      perceivedOrientation = retinaOrientation === 'inverted' ? 'upright' : 'inverted';
      isImageUnresolvable = blurR > 0.16;
      if (isImageUnresolvable) {
        if (glassesF !== null && glassesF > 0) {
          diagnosisText = `${bareEyeSideDesc} + ${lensTag}成虚物加剧会聚：极度模糊（${percLabel(perceivedOrientation)}趋势）`;
        } else if (Math.abs(uEyeCm) <= 0.65 && glassesF !== null && glassesF < 0) {
          diagnosisText = '眼在实像处 + 凹透镜：极度模糊（正立趋势）';
        } else {
          diagnosisText = `${bareEyeSideDesc}：极度模糊（${percLabel(perceivedOrientation)}趋势）`;
        }
      } else if (eyeResult.isSharpFocus || perceivedSharpnessPct >= 75) {
        diagnosisText =
          glassesF !== null
            ? `${bareEyeSideDesc} + ${lensTag}：像推回视网膜，清晰${percLabel(perceivedOrientation)}`
            : '眼在实像左方：虚物较远，较清晰“正立”';
      } else {
        diagnosisText =
          glassesF !== null
            ? `${bareEyeSideDesc} + ${lensTag}：经镜后成虚物，像落视网膜前，偏模糊（${percLabel(perceivedOrientation)}）`
            : '眼在实像左方：像在视网膜前，模糊（“正立”错觉）';
      }
    }
  } else if (
    !isCollimatedByGlasses &&
    effectiveUEyeCm > 0 &&
    effectiveUEyeCm < EYE_NEAR_POINT_CM &&
    !eyeResult.isSharpFocus &&
    perceivedSharpnessPct < 75
  ) {
    zone = 'inside-near-point-blur';
    if (noVitreousRealFocus || yFocusSign === 0) {
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText =
        glassesF !== null
          ? `经${lensTag}后眼内发散：看不见像`
          : '眼在近点内：眼内发散，看不见像';
    } else {
      retinaOrientation = yFocusSign < 0 ? 'inverted' : 'upright';
      perceivedOrientation = retinaOrientation === 'inverted' ? 'upright' : 'inverted';
      isImageUnresolvable = blurR > 0.16;
      if (isImageUnresolvable) {
        diagnosisText =
          glassesF !== null
            ? `${bareEyeSideDesc} + ${lensTag}落入近点内：极度离焦，难以分辨（${percLabel(perceivedOrientation)}趋势）`
            : '眼紧靠实像近点内：极度模糊（倒立趋势）';
      } else if (glassesF !== null) {
        diagnosisText = `${bareEyeSideDesc} + ${lensTag}：经镜后在近点内，像落视网膜后，偏模糊（${percLabel(perceivedOrientation)}）`;
      } else {
        diagnosisText = '眼在实像近点内：像在视网膜后，模糊（倒立）';
      }
    }
  } else {
    if (noVitreousRealFocus || yFocusSign === 0) {
      zone = 'beyond-near-point-inverted';
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText =
        glassesF !== null
          ? `经${lensTag}后眼内发散：看不见像`
          : '眼在近点外：眼内发散，看不见像';
    } else {
      retinaOrientation = yFocusSign < 0 ? 'inverted' : 'upright';
      perceivedOrientation = retinaOrientation === 'inverted' ? 'upright' : 'inverted';
      isImageUnresolvable = blurR > 0.16;
      // When the eye sits left of the real image S' (uEyeCm < 0) and diverging glasses push the
      // converging beam cleanly to infinity / beyond the near point (Fig. 9), the image stays upright
      // and continuous across the collimation pole (L2 = 0), so classify under the upright virtual-object regime.
      const isConcaveCorrectedLeftOfReal =
        uEyeCm < 0 && glassesF !== null && glassesF < 0 && perceivedOrientation === 'upright';
      zone = isConcaveCorrectedLeftOfReal
        ? 'virtual-object-in-front-of-retina'
        : 'beyond-near-point-inverted';
      const eyeSideDesc =
        glassesF !== null ? `${bareEyeSideDesc} + ${lensTag}` : '眼在实像近点外';
      if (isImageUnresolvable) {
        diagnosisText = `${eyeSideDesc}：极度模糊，难以分辨`;
      } else if (isCollimatedByGlasses) {
        diagnosisText =
          eyeResult.isSharpFocus || perceivedSharpnessPct >= 75
            ? `${eyeSideDesc}（平行光入眼）：清晰${percLabel(perceivedOrientation)}像`
            : `${eyeSideDesc}（平行光入眼）：偏模糊（${percLabel(perceivedOrientation)}）`;
      } else if (eyeResult.isSharpFocus || perceivedSharpnessPct >= 75) {
        diagnosisText =
          glassesF !== null
            ? isConcaveCorrectedLeftOfReal
              ? `${eyeSideDesc}：像推回视网膜，清晰${percLabel(perceivedOrientation)}`
              : `${eyeSideDesc}：清晰${percLabel(perceivedOrientation)}像`
            : '眼在实像近点外：像在视网膜处，清晰倒立';
      } else {
        diagnosisText = `${eyeSideDesc}：偏模糊（${percLabel(perceivedOrientation)}）`;
      }
    }
  }

  return {
    primaryImageType,
    primaryImageXCm,
    primaryMagnification,
    uEyeCm,
    effectiveUEyeCm,
    effectiveEyeFocalLengthCm,
    eyeResult,
    exactCorrectionGlassesFocalCm,
    retinaOrientation,
    perceivedOrientation,
    zone,
    perceivedSharpnessPct,
    isImageUnresolvable,
    visiblePrimaryImageHalfHeightCm,
    diagnosisText,
  };
}

export interface EyeViewingPerceptionMetricsInput {
  readonly result: EyeViewingLensResult;
  readonly lensFocalLengthCm: number;
  readonly eyeXCm: number;
  readonly glassesEnabled: boolean;
  readonly glassesFocalCm: number;
  readonly glassesXCm?: number;
  readonly objectHalfHeightCm?: number;
  readonly mainLensRadiusCm?: number;
  readonly nakedEyeRefDistCm?: number;
}

export interface EyeViewingPerceptionMetrics {
  /** Paraxial angular magnification M_theta = theta_eye / theta_25 relative to naked-eye 25 cm reference. */
  readonly angularMagnification: number;
  /** Main-lens circular field-stop angular radius normalized to the same theta_25 reference. */
  readonly apertureAngularMag: number;
}

/**
 * Pure paraxial angular magnification & main-lens field-stop aperture metrics for Mode C's
 * perception comparison card (single source of truth; keeps paraxial optics out of React UI).
 */
export function computeEyeViewingPerceptionMetrics(
  input: EyeViewingPerceptionMetricsInput,
): EyeViewingPerceptionMetrics {
  const {
    result,
    lensFocalLengthCm,
    eyeXCm,
    glassesEnabled,
    glassesFocalCm,
    glassesXCm,
    objectHalfHeightCm = 0.9,
    mainLensRadiusCm = DEFAULT_LENS_RADIUS_CM,
    nakedEyeRefDistCm = 25,
  } = input;

  const fSafe = Math.max(0.5, lensFocalLengthCm);
  const thetaRef = objectHalfHeightCm / Math.max(1, nakedEyeRefDistCm);
  const { canFitGlasses, dGH, xG } = resolveEyeGlassesSpacing(eyeXCm, glassesXCm);
  const useG = glassesEnabled && canFitGlasses && Math.abs(glassesFocalCm) > 1e-3;
  const P_g = useG ? 1 / glassesFocalCm : 0;

  let mChiefAfterG: number;
  if (result.primaryImageType === 'none' || result.primaryImageXCm === null) {
    const mOut = -objectHalfHeightCm / fSafe;
    const denomG = 1 - dGH * P_g;
    if (!useG || Math.abs(denomG) < 0.05) {
      mChiefAfterG = mOut;
    } else {
      const yG = (-dGH * mOut) / denomG;
      mChiefAfterG = mOut - yG * P_g;
    }
  } else {
    const v = result.primaryImageXCm;
    const yS = objectHalfHeightCm * (result.primaryMagnification ?? -1);
    const d1 = xG - v;
    if (!useG) {
      const dxEye = eyeXCm - v;
      mChiefAfterG = Math.abs(dxEye) > 0.05 ? -yS / dxEye : 0;
    } else if (Math.abs(d1) < 0.05) {
      mChiefAfterG = -yS / dGH;
    } else {
      const denom = 1 + dGH / d1 - dGH * P_g;
      if (Math.abs(denom) < 0.05) {
        const dxEye = eyeXCm - v;
        mChiefAfterG = Math.abs(dxEye) > 0.05 ? -yS / dxEye : 0;
      } else {
        const yG = ((dGH / d1) * yS) / denom;
        const mBeforeG = (yG - yS) / d1;
        mChiefAfterG = mBeforeG - yG * P_g;
      }
    }
  }

  const angularMagnification = Math.abs(mChiefAfterG) / thetaRef;
  let apertureAngularMag = mainLensRadiusCm / Math.max(1, eyeXCm) / thetaRef;
  if (
    result.visiblePrimaryImageHalfHeightCm !== null &&
    result.primaryMagnification !== null &&
    Math.abs(result.primaryMagnification) > 1e-4 &&
    angularMagnification > 1e-4
  ) {
    apertureAngularMag =
      (result.visiblePrimaryImageHalfHeightCm /
        (objectHalfHeightCm * Math.abs(result.primaryMagnification))) *
      angularMagnification;
  }

  return {
    angularMagnification,
    apertureAngularMag,
  };
}

export interface EyeViewingLensPreset {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly lensFocalLengthCm: number;
  readonly objectDistanceCm: number;
  readonly eyeXCm: number;
  readonly glassesEnabled: boolean;
  readonly glassesFocalCm: number;
  readonly description: string;
}

/**
 * Curated presets directly reproducing the verified experiments in
 * 王耀强《眼睛直接观察凸透镜成像时的各种问题》（第二节、图 7–9 & 第六节）,
 * ordered monotonically from far behind S' toward the main lens, then critical & focal-interior cases.
 */
export const EYE_VIEWING_LENS_PRESETS: readonly EyeViewingLensPreset[] = [
  {
    id: 'far-real-inverted',
    label: '眼在实像后方（清晰倒立）',
    shortLabel: '像后看实像（清晰倒立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 20,
    eyeXCm: 36,
    glassesEnabled: false,
    glassesFocalCm: -16.7,
    description: 'f=10, u=20 → 实像在 20 cm；眼在 36 cm（像后 16 cm ≥ 近点），视网膜成正立像，视觉清晰倒立',
  },
  {
    id: 'inside-near-point-blur',
    label: '眼在实像后方近点内（模糊倒立）',
    shortLabel: '像后近点内（模糊倒立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 20,
    eyeXCm: 25,
    glassesEnabled: false,
    glassesFocalCm: 4.0,
    description: 'f=10, u=20 → 实像在 20 cm；眼在 25 cm（像后 5 cm < 10 cm 近点），晶状体调节达极限，像落视网膜后，视觉模糊倒立（可戴凸透镜看清）',
  },
  {
    id: 'at-real-blind',
    label: '眼在实像处（看不见像）',
    shortLabel: '眼在实像处（看不见）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 20,
    eyeXCm: 20,
    glassesEnabled: false,
    glassesFocalCm: -16.7,
    description: 'f=10, u=20 → 实像在 20 cm；眼睛移到实像处（u_眼=0），光线在晶状体处交汇后直接发散铺满视网膜，看不见像',
  },
  {
    id: 'fig8-blurry-upright',
    label: '眼在实像前方（模糊正立）',
    shortLabel: '像前看实像（模糊正立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 20,
    eyeXCm: 10,
    glassesEnabled: false,
    glassesFocalCm: -11.6,
    description: '图 8：f=10, u=20，眼在透镜后 10 cm（实像前方）：穿过瞳孔中心的主光线向下偏折射向视网膜下半部，经大脑反译后仍感“正立”，但会聚光在视网膜前成像而模糊（可戴近视凹透镜变清晰）',
  },
  {
    id: 'fig9-concave-clear-upright',
    label: '眼在实像前方戴近视镜（清晰正立）',
    shortLabel: '像前戴凹镜（清晰正立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 20,
    eyeXCm: 10,
    glassesEnabled: true,
    glassesFocalCm: -11.6,
    description: '图 9：与图 8 相同物距与眼位（f=10, u=20, 眼位 10 cm），戴上适当近视凹透镜将像推回视网膜，看到清晰的“正立”像',
  },
  {
    id: 'fig7-near-f-clear',
    label: '贴镜看远实像（较清正立）',
    shortLabel: '贴镜看远实像（较清正立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 12,
    eyeXCm: 6,
    glassesEnabled: false,
    glassesFocalCm: -16.7,
    description: '图 7：u=12 cm 稍大于 f，实像远在 60 cm 处；眼贴近透镜，入射光近似平行使像逼近视网膜，较清晰正立',
  },
  {
    id: 'u-eq-f-parallel',
    label: '物在焦点处（平行光清晰正立）',
    shortLabel: '物在焦点（平行光正立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 10,
    eyeXCm: 20,
    glassesEnabled: false,
    glassesFocalCm: -16.7,
    description: '物在焦点 u=f 处出射平行光入眼：在视网膜上成清晰倒立像 → 视觉为清晰正立放大像',
  },
  {
    id: 'eye-within-f-real',
    label: '眼在焦内看实像（恒正立 · 如老花镜）',
    shortLabel: '眼在焦内看实像（恒正立）',
    lensFocalLengthCm: 10,
    objectDistanceCm: 30,
    eyeXCm: 6,
    glassesEnabled: false,
    glassesFocalCm: -16.7,
    description: '第六节.2（老花镜例证）：f=10, u=30 成缩小实像（v=15 cm）；眼睛在透镜后一倍焦距内（6 cm < f），无论物距多少，看到的所有像都是正立的',
  },
];
