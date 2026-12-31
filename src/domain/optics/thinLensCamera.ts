/**
 * Exact Thin-Lens Virtual Conjugate Camera & Secondary-Imaging Defocus Model.
 *
 * First-principles geometrical optics theorem:
 *   All viewing rays leaving a pinhole camera at C = (x_c, y_c, z_c) and passing through
 *   an ideal thin converging lens (center O_L = (x_L, y_L, 0), focal length f > 0, aperture radius R)
 *   refract into a bundle of straight rays on the far side of the lens that strictly intersect at
 *   the optical conjugate point C* = (x*, y*, z*) of C through the lens:
 *     x* = (D * f) / (f - D)   (in local coordinates where camera sits at +D > 0)
 *
 * This single theorem unifies ALL direct-observation regimes (王耀强《眼睛直接观察凸透镜成像时的各种问题》):
 *   1. D < f (camera inside focal length, e.g. reading glasses):
 *      x* > 0 on the camera side -> single upright perspective frustum; ALL objects at any u appear upright.
 *   2. D == f (camera at focal plane):
 *      x* -> infinity -> oblique orthographic frustum; upright magnification without perspective foreshortening.
 *   3. D > f (camera beyond focal length):
 *      x* < 0 on the object side -> splits the object half-space at x = x* into two disjoint optical zones:
 *        - Near zone (x* < x < 0): rays have NOT yet crossed C* -> UPRIGHT image!
 *          Covers u < f (virtual image), u == f (focal plane, sharp upright), and
 *          u > f with D < v (camera left of real image -> upright virtual-object image!).
 *        - Far zone (x < x*): rays HAVE crossed C* -> INVERTED (180° flipped) image!
 *          Covers u > f with D > v (camera right of real image -> inverted real image!).
 *        - Singularity (u == |x*|, i.e. D == v): all aperture rays converge onto one object point -> blind zone.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import {
  evaluateEyeViewingConvexLens,
  type EyeViewingZone,
  type ImageOrientation,
} from './humanEyeEngine.ts';

export type ThinLensViewMode = 'grazing' | 'inside-focal' | 'at-focal' | 'beyond-focal';

export interface ThinLensViewCameraInput {
  /** World-space position of the main observer camera (cm). */
  readonly cameraPos: readonly [number, number, number];
  /** Lens optical center X (cm). */
  readonly lensXCm: number;
  /** Lens optical center Y (cm). */
  readonly lensOffsetYCm: number;
  /** Lens focal length f > 0 (cm). */
  readonly focalLengthCm: number;
  /** Lens clear aperture radius R (cm). */
  readonly lensRadiusCm: number;
  /** Optical axis orientation sign (+1: object at -x, image at +x; -1: mirrored). */
  readonly xSign?: 1 | -1;
  /**
   * Optional object distance u > 0 (cm) on the object side of the lens.
   * When provided and camera is on the image side, drives physical secondary-imaging defocus
   * via `evaluateEyeViewingConvexLens`.
   */
  readonly objectDistanceCm?: number | null;
  /** True when the light source is collimated parallel light (u = +infinity). */
  readonly collimatedParallel?: boolean;
}

export interface FrustumPlaneBounds {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
  /** Distance from virtual camera origin to the reference plane where (left..right, bottom..top) are measured. */
  readonly refDist: number;
}

export interface ThinLensViewCameraSolution {
  /** Whether the lens refraction pass should be active (false only at extreme grazing angles). */
  readonly active: boolean;
  readonly mode: ThinLensViewMode;
  /** +1 if observer camera is on the +X side of the lens in world space, -1 if on the -X side. */
  readonly observerWorldSide: 1 | -1;
  /** True if observer camera is on the image side (viewing toward the object side). */
  readonly isObserverOnImageSide: boolean;
  /** Perpendicular distance D = |cameraX - lensX| (cm). */
  readonly cameraDistCm: number;
  /**
   * Cosine of angle between camera-to-lens vector and optical axis (0 = edge-on grazing, 1 = head-on).
   * Used to smoothly fade refraction glass into edge-on glass rim near grazing angles.
   */
  readonly axialCosine: number;
  /** World-space position of the conjugate virtual camera C* (finite for inside-focal & beyond-focal). */
  readonly conjugatePos: readonly [number, number, number] | null;
  /** World-space signed X coordinate of the crossover plane x_cross (only for beyond-focal). */
  readonly crossoverWorldX: number | null;
  /** Oblique parallel ray direction in world space (unit vector from lens toward far side, for at-focal). */
  readonly parallelDirWorld: readonly [number, number, number] | null;
  /**
   * Near-zone frustum bounds (at `refDist` = distance from C* to the lens plane):
   *   - inside-focal: C* sits on observer side, looks across lens into far half-space.
   *   - beyond-focal: C* sits on far side, looks BACK toward lens (reverse depth: closer to lens wins!).
   */
  readonly nearFrustum: FrustumPlaneBounds | null;
  /**
   * Far-zone frustum bounds (only for beyond-focal):
   *   C* sits on far side, looks AWAY from lens into the half-space beyond x_cross (180° inverted, normal depth).
   */
  readonly farFrustum: FrustumPlaneBounds | null;
  /**
   * Normalized bokeh blur radius in UV units [0, 0.075] derived from Wang Yaoqiang's secondary-imaging
   * retinal defocus model (`humanEyeEngine`). 0 = sharp, 0.075 = completely defocused blind spot.
   */
  readonly defocusBlurUv: number;
  /** Secondary-imaging zone classification matching 王耀强 paper when objectDistanceCm is known on image side. */
  readonly viewingZone: EyeViewingZone | null;
  /** Subjective perceived orientation predicted by secondary imaging. */
  readonly perceivedOrientation: ImageOrientation | null;
}

const FOCAL_EPS_CM = 0.25;
/** Below ~8° off the lens plane (including side-2d & default studio side views), keep the 3D biconvex glass. */
const MIN_AXIAL_COSINE = 0.14;
/** Maximum UV-space bokeh radius corresponding to complete blind-spot defocus at S'. */
const MAX_DEFOCUS_BLUR_UV = 0.075;

/**
 * Maps retinal circle-of-confusion radius (cm, from `humanEyeEngine`) into normalized
 * lens-aperture UV blur radius [0, MAX_DEFOCUS_BLUR_UV].
 */
export function mapRetinalBlurToLensUv(blurRadiusCm: number, isUnresolvable: boolean): number {
  if (isUnresolvable) return MAX_DEFOCUS_BLUR_UV;
  if (!Number.isFinite(blurRadiusCm) || blurRadiusCm <= 0.008) return 0;
  // Physiological sharp threshold ~0.008 cm; strong blur by ~0.18 cm
  const norm = Math.min(1, (blurRadiusCm - 0.008) / 0.172);
  return norm * norm * (3 - 2 * norm) * (MAX_DEFOCUS_BLUR_UV * 0.82);
}

/**
 * Solves the exact thin-lens virtual conjugate camera configuration and secondary-imaging defocus
 * for any 3D observer camera position relative to a thin converging lens.
 */
export function solveThinLensViewCamera(input: ThinLensViewCameraInput): ThinLensViewCameraSolution {
  const {
    cameraPos: [cx, cy, cz],
    lensXCm,
    lensOffsetYCm,
    focalLengthCm,
    lensRadiusCm,
    xSign = 1,
    objectDistanceCm = null,
    collimatedParallel = false,
  } = input;

  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(lensXCm) ||
    !Number.isFinite(lensOffsetYCm) ||
    !Number.isFinite(focalLengthCm) ||
    !Number.isFinite(lensRadiusCm) ||
    focalLengthCm <= 0 ||
    lensRadiusCm <= 0
  ) {
    return {
      active: false,
      mode: 'grazing',
      observerWorldSide: 1,
      isObserverOnImageSide: false,
      cameraDistCm: 0,
      axialCosine: 0,
      conjugatePos: null,
      crossoverWorldX: null,
      parallelDirWorld: null,
      nearFrustum: null,
      farFrustum: null,
      defocusBlurUv: 0,
      viewingZone: null,
      perceivedOrientation: null,
    };
  }

  const f = Math.max(0.5, focalLengthCm);
  const R = Math.max(0.5, lensRadiusCm);
  const dx = cx - lensXCm;
  const dy = cy - lensOffsetYCm;
  const dz = cz;
  const D = Math.abs(dx);
  const totalDist = Math.hypot(dx, dy, dz);
  const axialCosine = totalDist > 1e-6 ? D / totalDist : 0;
  const observerWorldSide: 1 | -1 = dx >= 0 ? 1 : -1;
  const isObserverOnImageSide = dx * xSign > 0;

  if (D < 0.35 || axialCosine < MIN_AXIAL_COSINE) {
    return {
      active: false,
      mode: 'grazing',
      observerWorldSide,
      isObserverOnImageSide,
      cameraDistCm: D,
      axialCosine,
      conjugatePos: null,
      crossoverWorldX: null,
      parallelDirWorld: null,
      nearFrustum: null,
      farFrustum: null,
      defocusBlurUv: 0,
      viewingZone: null,
      perceivedOrientation: null,
    };
  }

  // Secondary-imaging defocus via 王耀强 reduced-eye model when viewing from image side.
  // Use true 3D eye-to-real-image distance for oblique views so an off-axis camera sitting on
  // the x = v plane (e.g. [v, 0, 40]) is not misclassified as the axial blind spot D == v.
  let defocusBlurUv = 0;
  let viewingZone: EyeViewingZone | null = null;
  let perceivedOrientation: ImageOrientation | null = null;
  if (isObserverOnImageSide && !collimatedParallel && objectDistanceCm !== null && objectDistanceCm > 0.1) {
    const axialEval = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: f,
      objectDistanceCm,
      eyeXCm: D,
      glassesFocalLengthCm: null,
      mainLensRadiusCm: R,
    });
    const axialBlurUv = mapRetinalBlurToLensUv(
      axialEval.eyeResult.retinalBlurRadiusCm,
      axialEval.isImageUnresolvable,
    );
    const denom = objectDistanceCm - f;
    const offAxisDist = Math.hypot(dy, dz);
    if (denom > FOCAL_EPS_CM && offAxisDist > 1e-6) {
      const vReal = (objectDistanceCm * f) / denom;
      const dist3DToReal = Math.hypot(D - vReal, dy, dz);
      // True 3D eye-to-real-image distance evaluation (monotone & spike-free on the real side D >= vReal).
      const eval3D = evaluateEyeViewingConvexLens({
        lensFocalLengthCm: f,
        objectDistanceCm,
        eyeXCm: vReal + dist3DToReal,
        glassesFocalLengthCm: null,
        mainLensRadiusCm: R,
      });
      const blur3DUv = mapRetinalBlurToLensUv(
        eval3D.eyeResult.retinalBlurRadiusCm,
        eval3D.isImageUnresolvable,
      );
      let obliqueBlurUv: number;
      if (D >= vReal) {
        obliqueBlurUv = blur3DUv;
      } else {
        // In front of the real image (D < vReal), converging rays act as a virtual object.
        // Smoothly ramp from the 3D-distance clarity at D = vReal into virtual-object defocus
        // as axial depth (vReal - D) grows relative to the off-axis distance, eliminating any
        // non-physical blur spike at the axial blind-spot boundary |D - vReal| = 0.65 cm.
        const virtualRefEval =
          axialEval.zone === 'at-real-image-blind'
            ? evaluateEyeViewingConvexLens({
                lensFocalLengthCm: f,
                objectDistanceCm,
                eyeXCm: Math.max(0.35, vReal - 0.66),
                glassesFocalLengthCm: null,
                mainLensRadiusCm: R,
              })
            : axialEval;
        const virtualBlurUv = mapRetinalBlurToLensUv(
          virtualRefEval.eyeResult.retinalBlurRadiusCm,
          virtualRefEval.isImageUnresolvable,
        );
        const depthInFront = vReal - D;
        const transitionSpan = Math.max(0.65, offAxisDist * 0.35);
        const frac = Math.max(0, Math.min(1, depthInFront / transitionSpan));
        const blend = frac * frac * (3 - 2 * frac);
        obliqueBlurUv = blur3DUv + (virtualBlurUv - blur3DUv) * blend;
      }
      // Smoothly blend from on-axis defocus to oblique 3D/virtual defocus across offAxisDist in [0, 0.5] cm
      // so moving radially across 0.5 cm inside the blind-spot band has zero discontinuity.
      const offFrac = Math.min(1, offAxisDist / 0.5);
      const offBlend = offFrac * offFrac * (3 - 2 * offFrac);
      defocusBlurUv = axialBlurUv + (obliqueBlurUv - axialBlurUv) * offBlend;
      if (offAxisDist > 0.5) {
        if (D >= vReal) {
          viewingZone = eval3D.zone;
          perceivedOrientation = eval3D.perceivedOrientation;
        } else {
          viewingZone = 'virtual-object-in-front-of-retina';
          perceivedOrientation = 'upright';
        }
      } else {
        viewingZone = axialEval.zone;
        perceivedOrientation = axialEval.perceivedOrientation;
      }
    } else {
      viewingZone = axialEval.zone;
      perceivedOrientation = axialEval.perceivedOrientation;
      defocusBlurUv = axialBlurUv;
    }
  }

  // 1. Camera inside focal plane: 0 < D < f - eps
  if (D < f - FOCAL_EPS_CM) {
    const scale = f / (f - D); // > 1
    const conjLocalX = observerWorldSide * (D * scale); // same side as observer, farther from lens
    const conjLocalY = dy * scale;
    const conjLocalZ = dz * scale;
    const refDist = Math.abs(conjLocalX);

    // Virtual camera sits at C* (observerWorldSide), looking toward the opposite side (-observerWorldSide).
    // Local camera basis:
    //   forward = (-observerWorldSide, 0, 0)
    //   up      = (0, 1, 0)
    //   right   = forward × up = (0, 0, -observerWorldSide)
    // Lens center relative to C* in camera basis:
    //   camX = (0 - conjLocalZ) * (-observerWorldSide) = observerWorldSide * conjLocalZ
    //   camY = 0 - conjLocalY = -conjLocalY
    const centerCamX = observerWorldSide * conjLocalZ;
    const centerCamY = -conjLocalY;

    return {
      active: true,
      mode: 'inside-focal',
      observerWorldSide,
      isObserverOnImageSide,
      cameraDistCm: D,
      axialCosine,
      conjugatePos: [lensXCm + conjLocalX, lensOffsetYCm + conjLocalY, conjLocalZ],
      crossoverWorldX: null,
      parallelDirWorld: null,
      nearFrustum: {
        left: centerCamX - R,
        right: centerCamX + R,
        bottom: centerCamY - R,
        top: centerCamY + R,
        refDist,
      },
      farFrustum: null,
      defocusBlurUv,
      viewingZone,
      perceivedOrientation,
    };
  }

  // 2. Camera at focal plane: |D - f| <= eps -> parallel refracted rays
  if (Math.abs(D - f) <= FOCAL_EPS_CM) {
    // Ray from lens center O_L to observer is (observerWorldSide * f, dy, dz);
    // refracted ray continuing into the far half-space is (-observerWorldSide * f, -dy, -dz).
    const px = -observerWorldSide * f;
    const py = -dy;
    const pz = -dz;
    const len = Math.hypot(px, py, pz) || 1;
    return {
      active: true,
      mode: 'at-focal',
      observerWorldSide,
      isObserverOnImageSide,
      cameraDistCm: D,
      axialCosine,
      conjugatePos: null,
      crossoverWorldX: null,
      parallelDirWorld: [px / len, py / len, pz / len],
      nearFrustum: null,
      farFrustum: null,
      defocusBlurUv,
      viewingZone,
      perceivedOrientation,
    };
  }

  // 3. Camera beyond focal plane: D > f + eps
  // Conjugate point C* lies on the FAR (opposite) side of the lens at distance dStar = (D * f) / (D - f) > f.
  const dStar = (D * f) / (D - f);
  const ratio = f / (D - f); // > 0
  const conjLocalX = -observerWorldSide * dStar;
  const conjLocalY = -dy * ratio;
  const conjLocalZ = -dz * ratio;

  // Near-zone camera sits at C* (on far side) looking BACK toward lens (+observerWorldSide):
  //   forward = (+observerWorldSide, 0, 0)
  //   up      = (0, 1, 0)
  //   right   = forward × up = (0, 0, +observerWorldSide)
  // Lens center relative to C* in near-camera basis:
  //   camX = (0 - conjLocalZ) * (+observerWorldSide) = -observerWorldSide * conjLocalZ
  //   camY = 0 - conjLocalY = -conjLocalY
  const nearCenterCamX = -observerWorldSide * conjLocalZ;
  const nearCenterCamY = -conjLocalY;

  // Far-zone camera sits at C* (on far side) looking AWAY from lens (-observerWorldSide), rotated 180°
  // around the optical axis so ray-crossing inversion maps lens point P(y_P, z_P) directly to matching UV:
  //   forward = (-observerWorldSide, 0, 0)
  //   up      = (0, -1, 0)
  //   right   = forward × up = (0, 0, +observerWorldSide)
  // A lens point P(0, y_P, z_P) reflects through C* to Q = 2*C* - P, so (Q - C*) = C* - P:
  //   camX(P) = (conjLocalZ - z_P) * (+observerWorldSide) = observerWorldSide * conjLocalZ - observerWorldSide * z_P
  //   camY(P) = (conjLocalY - y_P) * (-1)                 = y_P - conjLocalY
  // Thus for y_P in [-R, +R] and z_P in [-R, +R]:
  //   bottom = -conjLocalY - R, top = -conjLocalY + R  (v_far = v_lens!)
  //   left   = observerWorldSide * conjLocalZ - R, right = observerWorldSide * conjLocalZ + R (u_far = 1 - u_lens!)
  const farCenterCamX = observerWorldSide * conjLocalZ;
  const farCenterCamY = -conjLocalY;

  return {
    active: true,
    mode: 'beyond-focal',
    observerWorldSide,
    isObserverOnImageSide,
    cameraDistCm: D,
    axialCosine,
    conjugatePos: [lensXCm + conjLocalX, lensOffsetYCm + conjLocalY, conjLocalZ],
    crossoverWorldX: lensXCm + conjLocalX,
    parallelDirWorld: null,
    nearFrustum: {
      left: nearCenterCamX - R,
      right: nearCenterCamX + R,
      bottom: nearCenterCamY - R,
      top: nearCenterCamY + R,
      refDist: dStar,
    },
    farFrustum: {
      left: farCenterCamX - R,
      right: farCenterCamX + R,
      bottom: farCenterCamY - R,
      top: farCenterCamY + R,
      refDist: dStar,
    },
    defocusBlurUv,
    viewingZone,
    perceivedOrientation,
  };
}

/**
 * Reference thin-lens ray trace: given a 3D point A on the far side of the lens and an observer
 * camera C on the near side, computes the exact intersection point P = (lensXCm, yP, zP) on the
 * thin lens plane where the refracted ray from A reaches C.
 * Returns null if A lies on the singular conjugate plane (all rays converge to one point).
 */
export function tracePointThroughThinLensToCamera(params: {
  readonly pointWorld: readonly [number, number, number];
  readonly cameraPos: readonly [number, number, number];
  readonly lensXCm: number;
  readonly lensOffsetYCm: number;
  readonly focalLengthCm: number;
}): { readonly yP: number; readonly zP: number } | null {
  const {
    pointWorld: [ax, ay, az],
    cameraPos: [cx, cy, cz],
    lensXCm,
    lensOffsetYCm,
    focalLengthCm: f,
  } = params;
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(ay) ||
    !Number.isFinite(az) ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(lensXCm) ||
    !Number.isFinite(lensOffsetYCm) ||
    !Number.isFinite(f) ||
    f <= 0
  ) {
    return null;
  }
  const dxC = cx - lensXCm;
  const dxA = ax - lensXCm;
  if (dxC * dxA >= 0 || Math.abs(dxC) < 1e-6 || Math.abs(dxA) < 1e-6) return null;

  const D = Math.abs(dxC);
  const u = Math.abs(dxA);
  // Thin lens equation on transverse coordinate r (relative to lens center):
  //   (r_C - r_P)/D - (r_P - r_A)/u = -r_P / f
  // => r_P * (1/f - 1/D - 1/u) = -r_C/D - r_A/u
  const denom = 1 / f - 1 / D - 1 / u;
  if (Math.abs(denom) < 1e-7) return null;

  const yA = ay - lensOffsetYCm;
  const yC = cy - lensOffsetYCm;
  const yP = (-yC / D - yA / u) / denom;
  const zP = (-cz / D - az / u) / denom;
  return { yP: lensOffsetYCm + yP, zP };
}
