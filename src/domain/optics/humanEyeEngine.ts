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
  // Glasses at d_gH in front of H must image ∞ to the far point (distance u_far - d_gH in front of glasses)
  const fGlasses = -(farPointDistanceCm - safeDGH);
  if (Math.abs(fGlasses) < 1e-9) {
    return {
      axialElongationCm: safeElong,
      retinaDistCm,
      farPointDistanceCm,
      farPointCoordRelativeToHCm: -farPointDistanceCm,
      correctionGlassesFocalCm: null,
      correctionDiopters: 0,
    };
  }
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
  readonly objectDistCm: number; // positive distance in front of H, or Infinity
  readonly eyeFocalLengthCm: number;
  readonly axialElongationCm: number;
  readonly glassesToHCm?: number;
}): number | null {
  if (
    Number.isNaN(params.objectDistCm) ||
    !Number.isFinite(params.eyeFocalLengthCm) ||
    params.eyeFocalLengthCm <= 1e-6 ||
    !Number.isFinite(params.axialElongationCm)
  ) {
    return null;
  }
  const dGH = params.glassesToHCm ?? EYE_GLASSES_TO_H_CM;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + params.axialElongationCm);
  // Required vergence L2 entering eye principal plane H so that L2 + 1/fEye = n'/v'_retina
  const L2Required = EYE_N_VITREOUS / retinaDistCm - 1 / params.eyeFocalLengthCm;

  // Transfer L2 backward across dGH to just after glasses: L2 = L'_1 / (1 - dGH * L'_1) => L'_1 = L2 / (1 + dGH * L2)
  const denom = 1 + dGH * L2Required;
  if (Math.abs(denom) < 1e-9) return null;
  const L1Prime = L2Required / denom;

  // Incident vergence at glasses plane: L1 = 0 (if ∞) or -1 / (uObj - dGH)
  let L1 = 0;
  if (Number.isFinite(params.objectDistCm)) {
    const d1 = params.objectDistCm - dGH;
    if (d1 <= 0.5) return null;
    L1 = -1 / d1;
  }

  const P_g = L1Prime - L1;
  if (Math.abs(P_g) < 1e-6) return null;
  return 1 / P_g;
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
  /** External main convex lens radius (cm, for dual-aperture cone constraint when observing S'). */
  readonly mainLensRadiusCm?: number;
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
  const dGH = input.glassesToHCm ?? EYE_GLASSES_TO_H_CM;
  const xG = xH - dGH;
  const rawFEye = input.eyeFocalLengthCm ?? EYE_F_MAX_CM;
  if (!Number.isFinite(rawFEye) || rawFEye <= 1e-6) {
    throw new RangeError('eyeFocalLengthCm must be positive and finite');
  }
  const fEye = rawFEye;
  const axialElongation = Number.isFinite(input.axialElongationCm) ? (input.axialElongationCm ?? 0) : 0;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongation);
  const sRetina = retinaDistCm / EYE_N_VITREOUS;
  const pupilR = Math.max(0.01, input.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM);
  const mainLensR = Math.max(0.05, input.mainLensRadiusCm ?? 4.0);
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
    // Parallel ray bounded by BOTH pupil at H (|y_H| <= pupilR) and main lens aperture (|y_g| <= mainLensR)
    const M_gToH = matMul2x2(translationMatrix(dGH), refractionMatrix(P_g));
    const yHPerUnitYG = Math.abs(M_gToH[0][0]);
    const yGMax = yHPerUnitYG > 1e-9 ? Math.min(mainLensR, pupilR / yHPerUnitYG) : mainLensR;
    retinalBlurRadiusCm = Math.abs(M[0][0] * yGMax);
  } else if (Math.abs(uEyeCm) < 1e-6 && P_g === 0) {
    // Pole 3: u_e -> 0 (converging beam from main convex lens at x=0 focuses directly at H)
    // Ray enters H at y = 0 with maximum angle theta_max = R_lens / |x(S')|
    const thetaMax = Math.abs(xS) > 1e-6 ? mainLensR / Math.abs(xS) : 0;
    retinalBlurRadiusCm = Math.abs(M_fromH[0][1] * thetaMax);
  } else {
    // General ABCD marginal ray: find maximum angle theta0 from S' that fits inside BOTH
    // pupil at H (|y_H| <= pupilR) and main lens aperture (for both real xS > 0 and virtual xS < 0!)
    const d1 = xG - xS;
    const M_toH = matMul2x2(
      translationMatrix(dGH),
      matMul2x2(refractionMatrix(P_g), translationMatrix(d1)),
    );
    const yHPerUnitTheta = Math.abs(M_toH[0][1]);
    let thetaMax: number;
    if (yHPerUnitTheta > 1e-9) {
      thetaMax = pupilR / yHPerUnitTheta;
      if (Math.abs(xS) > 1e-6) {
        const thetaLens = mainLensR / Math.abs(xS);
        thetaMax = Math.min(thetaMax, thetaLens);
      }
    } else {
      // Pole 2 or Pole 3 (image falls right on H, so yHPerUnitTheta ≈ 0): bounded by main lens cone
      thetaMax = Math.abs(xS) > 1e-6 ? mainLensR / Math.abs(xS) : 0;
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
  /** Optional corrective glasses focal length f_g (cm, e.g. -16.67 for -600D myopia glasses). */
  readonly glassesFocalLengthCm?: number | null;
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
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + (params.axialElongationCm ?? 0));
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
  if (Math.abs(P_g) < 1e-5) return null;
  return 1 / P_g;
}

/**
 * Complete secondary-imaging evaluator for an observer looking directly through a convex lens
 * without a screen (王耀强《眼睛直接观察凸透镜成像时的各种问题》).
 */
export function evaluateEyeViewingConvexLens(input: EyeViewingLensInput): EyeViewingLensResult {
  const f = input.lensFocalLengthCm;
  const u = input.objectDistanceCm;
  const eyeX = input.eyeXCm;
  const axialElongation = input.axialElongationCm ?? 0;
  const retinaDistCm = Math.max(1.5, EYE_EMMETROPIA_RETINA_CM + axialElongation);
  const glassesF = input.glassesFocalLengthCm ?? null;
  const autoAccommodate = input.autoAccommodate ?? true;

  // 1. Primary thin-lens image S'
  const denomPrimary = u - f;
  let primaryImageType: 'real' | 'virtual' | 'none';
  let primaryImageXCm: number | null;
  let primaryMagnification: number | null;
  if (Math.abs(denomPrimary) < 1e-4) {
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
        glassesToHCm: EYE_GLASSES_TO_H_CM,
      })
    : Math.max(EYE_F_MIN_CM, Math.min(EYE_F_MAX_CM, input.manualEyeFocalLengthCm ?? EYE_F_MAX_CM));

  // 3. Full pole-free 2x2 ABCD evaluation
  const eyeResult = evaluateHumanEyeABCD({
    objectCoordXCm: objectCoordForEye,
    eyePrincipalPlaneXCm: eyeX,
    eyeFocalLengthCm: effectiveEyeFocalLengthCm,
    axialElongationCm: axialElongation,
    glassesFocalLengthCm: glassesF,
    mainLensRadiusCm: input.mainLensRadiusCm ?? 4.0,
    pupilRadiusCm: input.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM,
  });

  const exactCorrectionGlassesFocalCm = solveExactGlassesForPrimaryImageCm({
    primaryImageXCm,
    eyeXCm: eyeX,
    eyeFocalLengthCm: effectiveEyeFocalLengthCm,
    axialElongationCm: axialElongation,
  });

  // 4. Sharpness & unresolvability derived monotonically from retinal blur circle radius
  const blurR = eyeResult.retinalBlurRadiusCm;
  const perceivedSharpnessPct = Math.round((1 / (1 + (blurR / 0.032) ** 2)) * 100);

  // 5. Classify pedagogical zone & exact retinal/perceived orientation
  let zone: EyeViewingZone;
  let retinaOrientation: ImageOrientation;
  let perceivedOrientation: ImageOrientation;
  let isImageUnresolvable = false;
  let diagnosisText: string;

  if (primaryImageType === 'none') {
    zone = 'parallel-at-focal-upright';
    retinaOrientation = 'inverted';
    perceivedOrientation = 'upright';
    diagnosisText =
      perceivedSharpnessPct >= 75
        ? 'u = f 平行光入眼：视网膜成清晰倒立像 → 视觉为清晰正立放大像'
        : 'u = f 平行光入眼：受屈光/眼镜影响离焦，视觉偏模糊正立';
  } else if (primaryImageType === 'virtual') {
    zone = 'virtual-image-upright';
    retinaOrientation = 'inverted';
    perceivedOrientation = 'upright';
    if (uEyeCm < EYE_NEAR_POINT_CM && !eyeResult.isSharpFocus) {
      diagnosisText = '虚像在人眼近点内：视网膜成像偏模糊（正立）';
    } else {
      diagnosisText = '观察 u < f 虚像：视网膜成清晰倒立像 → 视觉为清晰正立放大像';
    }
  } else if (Math.abs(uEyeCm) <= 0.65 && glassesF === null) {
    zone = 'at-real-image-blind';
    retinaOrientation = 'none';
    perceivedOrientation = 'none';
    isImageUnresolvable = true;
    diagnosisText = '眼睛恰在实像 S′ 处（u_眼 ≈ 0）：光斑铺满视网膜，完全看不见像！';
  } else if (uEyeCm < 0) {
    zone = 'virtual-object-in-front-of-retina';
    // Converging rays toward real inverted S' behind the eye form an inverted real image S'' on/before retina -> upright visual illusion!
    retinaOrientation = 'inverted';
    perceivedOrientation = 'upright';
    if (eyeResult.isSharpFocus || perceivedSharpnessPct >= 80) {
      diagnosisText =
        glassesF !== null && glassesF < 0
          ? '眼在实像左方 + 戴近视凹透镜：像推回视网膜，看到清晰的“正立”像！'
          : '眼在实像左方（虚物较远）：像逼近视网膜，看到较清晰的“正立”像';
    } else if (blurR > 0.16) {
      isImageUnresolvable = true;
      diagnosisText = '眼紧靠实像左方：像远在视网膜前，极度模糊几乎看不见（正立趋势）';
    } else {
      diagnosisText = '眼在实像左方（虚物 u_眼 < 0）：像成在视网膜前，视觉模糊但呈“正立”错觉';
    }
  } else if (uEyeCm < EYE_NEAR_POINT_CM && !eyeResult.isSharpFocus) {
    zone = 'inside-near-point-blur';
    const noVitreousRealFocus =
      eyeResult.vitreousImageDistCm === null || eyeResult.vitreousImageDistCm <= 0;
    if (noVitreousRealFocus) {
      retinaOrientation = 'none';
      perceivedOrientation = 'none';
      isImageUnresolvable = true;
      diagnosisText = '眼在实像右方一倍眼焦距内：光线在眼内发散（无法在眼后成实像），看不见像';
    } else {
      retinaOrientation = 'upright';
      perceivedOrientation = 'inverted';
      isImageUnresolvable = blurR > 0.16;
      diagnosisText = '眼在实像右方 10 cm 近点内：晶状体调节已达极限，像落视网膜后，视觉模糊（倒立）';
    }
  } else {
    zone = 'beyond-near-point-inverted';
    retinaOrientation = 'upright';
    perceivedOrientation = 'inverted';
    diagnosisText =
      perceivedSharpnessPct >= 75
        ? '眼在实像右方近点外（≥10 cm）：视网膜成正立像 → 视觉为清晰倒立实像'
        : '眼在实像右方近点外：当前眼镜/屈光使像偏离视网膜（倒立偏模糊）';
  }

  return {
    primaryImageType,
    primaryImageXCm,
    primaryMagnification,
    uEyeCm,
    effectiveEyeFocalLengthCm,
    eyeResult,
    exactCorrectionGlassesFocalCm,
    retinaOrientation,
    perceivedOrientation,
    zone,
    perceivedSharpnessPct,
    isImageUnresolvable,
    diagnosisText,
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
 * 王耀强《眼睛直接观察凸透镜成像时的各种问题》（图 6–9 & 第六节）.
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
    description: 'f=10, u=20 → 实像在 20 cm；眼在 36 cm（像后 16 cm），视网膜成正立像，视觉清晰倒立',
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
    glassesFocalCm: -16.7,
    description: 'f=10, u=20，眼在透镜后 10 cm（实像前方）：会聚光在视网膜前成像，视觉模糊但呈“正立”（可戴近视凹透镜变清晰）',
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
    description: 'u=12 cm 稍大于 f，实像远在 60 cm 处；眼贴近透镜，入射光近似平行使像逼近视网膜，较清晰正立',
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
