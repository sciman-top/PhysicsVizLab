/**
 * Pure geometric-optics calculations and visual-frame constants for Mode C
 * ("眼观实像" — direct eye observation through a convex lens + optional glasses).
 *
 * Extracted from `eyeViewingLensRig.ts` so pure mathematical invariants remain
 * decoupled from Three.js scene-graph construction.
 */

import {
  EYE_EMMETROPIA_RETINA_CM,
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
} from '../../domain/optics/humanEyeEngine';

/** Fixed centered F-LED half-height (total height 1.8 cm, spanning y in [-0.9, +0.9] cm). */
export const OBJ_HALF_HEIGHT_CM = 0.9;
export const F_LED_HALF_HEIGHT_CM = 1.575;
export const LENS_RADIUS_CM = EYE_VIEWING_MAIN_LENS_RADIUS_CM;
export const RAIL_Y_CM = -7.6;
export const EYE_VIS_LEN = 6.2; // Visual eyeball length (scene units)
export const EYE_VIS_R = 3.1; // Visual eyeball radius (scene units)
/** Inner spherical retina wall apex relative to eyeX: EYE_VIS_R + (EYE_VIS_R - 0.08) - 0.06 = 6.06. */
export const EYE_RETINA_VIS_X = EYE_VIS_LEN - 0.14;
/** Uniform scale applied to the anatomical cutaway eyeball, whose base model is 5.2 × real cm. */
export const EYEBALL_SCALE = EYE_VIS_LEN / (EYE_EMMETROPIA_RETINA_CM * 5.2);
/** Pupil capture semi-aperture = inner radius of the scaled cutaway iris (RingGeometry(1.18, 2.95) in humanEyeRig):
 *  ≈ 0.62 scene units, i.e. the 0.25 cm pupil radius. Rays outside it hit the opaque iris and must not enter. */
export const EYE_PUPIL_VIS_R = 1.18 * EYEBALL_SCALE;
/** Outer radius of the scaled iris ring plus a small rim tolerance (unentered rays stop here or on the sclera). */
export const EYE_IRIS_BLOCK_R = 2.95 * EYEBALL_SCALE + 0.03;

interface EyeVisualFocusResult {
  /** Signed axial coordinate of secondary image S'' relative to eyeX (scene units). */
  readonly focusVisX: number;
  /** Signed vertical coordinate of secondary image S'' tip (ray intersection point, scene units). */
  readonly focusVisY: number;
  /** Exact half-height of secondary image S'' so its tip coincides with (focusVisX, focusVisY). */
  readonly secondaryHalfHeight: number;
  /** Exact orientation sign (+1 upright, -1 inverted) of secondary image S''. */
  readonly secondarySign: 1 | -1;
  /** True when a real secondary focus exists inside the visible stage bounds. */
  readonly showSecondaryReal: boolean;
  /** True when a virtual secondary focus exists inside the visible stage bounds. */
  readonly showSecondaryVirtual: boolean;
}

/**
 * Pure geometric mapping from physical reduced-eye state (`humanEyeEngine`) into the
 * 3D visual eyeball frame (`EYE_RETINA_VIS_X`), enforcing two optical invariants:
 *   1. Converging-lens law: whenever the incident beam entering the pupil at `eyeX` is
 *      converging (`L2 > 0`, virtual object behind pupil), the eye lens MUST increase
 *      convergence (`0 < focusVisX < 1 / L2` and `focusVisX < EYE_RETINA_VIS_X`), never
 *      diverge it past the virtual object S'.
 *   2. Exact ray-image coincidence: `secondaryHalfHeight === |focusVisY|` with zero
 *      clamping mismatch, so all refracted rays / dashed extensions intersect strictly on
 *      the tip of secondary image S''.
 */
export function computeEyeVisualFocus(params: {
  readonly isBlindAtReal: boolean;
  readonly retinaDistCm: number;
  readonly vitreousImageDistCm: number | null;
  readonly effectiveEyeFocalLengthCm: number;
  readonly primaryImageXCm: number | null;
  readonly eyeXCm: number;
  readonly glassesPowerInvCm: number;
  readonly mChiefAfterG: number;
  readonly glassesToHCm?: number;
}): EyeVisualFocusResult {
  const {
    isBlindAtReal,
    retinaDistCm,
    vitreousImageDistCm,
    effectiveEyeFocalLengthCm,
    primaryImageXCm,
    eyeXCm,
    glassesPowerInvCm: P_g,
    mChiefAfterG,
    glassesToHCm: dGH = EYE_GLASSES_TO_H_CM,
  } = params;

  const retinaPhys = Math.max(1.5, retinaDistCm);
  const axialScale = EYE_RETINA_VIS_X / retinaPhys;
  const hasRealFocus =
    !isBlindAtReal && vitreousImageDistCm !== null && Number.isFinite(vitreousImageDistCm) && vitreousImageDistCm > 1e-4;
  const hasVirtualFocus =
    !isBlindAtReal && vitreousImageDistCm !== null && Number.isFinite(vitreousImageDistCm) && vitreousImageDistCm < -1e-4;

  // Incident vergence L2 entering the eye principal plane H at x = eyeX (L2 > 0 => converging beam).
  let L2: number;
  if (primaryImageXCm === null) {
    const denom = 1 - dGH * P_g;
    L2 = Math.abs(denom) > 1e-6 ? P_g / denom : 0;
  } else {
    const xG = eyeXCm - dGH;
    const d1 = xG - primaryImageXCm;
    if (Math.abs(d1) < 1e-4) {
      L2 = -1 / dGH;
    } else {
      const L1 = -1 / d1;
      const L1Prime = L1 + P_g;
      const denom = 1 - dGH * L1Prime;
      L2 = Math.abs(denom) > 1e-6 ? L1Prime / denom : 0;
    }
  }

  let focusVisX = Number.POSITIVE_INFINITY;
  if (hasRealFocus || hasVirtualFocus) {
    const rawFocusVisX = vitreousImageDistCm! * axialScale;
    if (hasRealFocus && L2 > 1e-6) {
      // Visual thin-lens equivalent focal length of the magnified eyeball: matches rawFocusVisX
      // continuously at L2 -> 0+ while strictly guaranteeing 0 < focusVisX < 1 / L2 for all L2 > 0.
      const fVis = EYE_RETINA_VIS_X * (effectiveEyeFocalLengthCm / EYE_F_MAX_CM);
      const dIn = 1 / L2;
      const convergingVisX = (fVis * dIn) / (fVis + dIn);
      focusVisX = Math.min(rawFocusVisX, convergingVisX);
    } else {
      focusVisX = rawFocusVisX;
    }
  }

  const mChiefInside = mChiefAfterG / EYE_N_VITREOUS;
  const focusVisY = hasRealFocus || hasVirtualFocus ? mChiefInside * focusVisX : 0;
  const secondaryHalfHeight = Math.abs(focusVisY);
  const secondarySign: 1 | -1 = focusVisY >= 0 ? 1 : -1;
  const showSecondaryReal = hasRealFocus && focusVisX >= 1e-2 && focusVisX <= 28 && secondaryHalfHeight <= 10.5;
  const showSecondaryVirtual =
    hasVirtualFocus && focusVisX >= -28 && focusVisX < -0.15 && secondaryHalfHeight <= 10.5;

  return {
    focusVisX,
    focusVisY,
    secondaryHalfHeight,
    secondarySign,
    showSecondaryReal,
    showSecondaryVirtual,
  };
}

/**
 * Computes the chief ray slope entering the eye pupil center (eyeX, 0) after optional glasses refraction,
 * smoothly degrading near Pole 2 (|denom| < 0.05 or |vitreousImageDistCm| < 1e-2) so yGChief / mChiefAfterG
 * never produce numerical spikes when glasses image S' onto the eye principal plane H.
 */
export function computeChiefRaySlopeAfterGlasses(params: {
  readonly objectTipYCm: number;
  readonly lensFocalLengthCm: number;
  readonly primaryImageXCm: number | null;
  readonly primaryMagnification: number | null;
  readonly eyeXCm: number;
  readonly glassesPowerInvCm: number;
  readonly vitreousImageDistCm: number | null;
  readonly glassesToHCm?: number;
}): number {
  const {
    objectTipYCm: y0,
    lensFocalLengthCm: f,
    primaryImageXCm,
    primaryMagnification,
    eyeXCm: eyeX,
    glassesPowerInvCm: P_g,
    vitreousImageDistCm: vEyePhys,
    glassesToHCm: dGH = EYE_GLASSES_TO_H_CM,
  } = params;
  const nearZeroImageDist =
    vEyePhys !== null && Number.isFinite(vEyePhys) && Math.abs(vEyePhys) < 1e-2;
  const xG = eyeX - dGH;

  if (primaryImageXCm === null) {
    const mOut = -y0 / Math.max(0.1, f);
    const denomG = 1 - dGH * P_g;
    if (nearZeroImageDist || Math.abs(denomG) < 0.05) {
      return mOut;
    }
    const yGChief = (-dGH * mOut) / denomG;
    return mOut - yGChief * P_g;
  }

  const v = primaryImageXCm;
  const yS = y0 * (primaryMagnification ?? -1);
  const d1 = xG - v;
  if (Math.abs(d1) < 0.05) {
    // S' lies right on the glasses plane -> chief ray travels straight from (xG, yS) to (eyeX, 0)
    return Math.abs(dGH) > 1e-6 ? -yS / dGH : 0;
  }
  const denom = 1 + dGH / d1 - dGH * P_g;
  if (nearZeroImageDist || Math.abs(denom) < 0.05) {
    // Smooth fallback near Pole 2 (glasses image S' onto pupil plane H): avoid 1/denom numerical spike
    const dxEye = eyeX - v;
    return Math.abs(dxEye) > 0.05 ? -yS / dxEye : 0;
  }
  const yGChief = ((dGH / d1) * yS) / denom;
  const mBeforeG = (yGChief - yS) / d1;
  return mBeforeG - yGChief * P_g;
}
