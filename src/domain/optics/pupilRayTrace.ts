/**
 * First-Principles Backward Pupil-Integrated Thin-Lens Ray Tracer (Pure Domain Module).
 *
 * Unifies direct-eye observation through a convex lens across ALL 5 light sources
 * (F-LED, candle flame, point bulb, uniform backlight disk, collimated parallel beam),
 * ALL occluders (none, square card, "1"-shaped screen at left/lens/right), and optional
 * secondary corrective lenses (Mode C glasses):
 *   - Exact 3D physiological accommodation with 10 cm near point (eliminates oblique-view false blur).
 *   - Exact finite-pupil ray integration (r_p = 0.25 cm): naturally produces
 *       * sharp inverted real image beyond near point (c_x > v, dist3D >= 10 cm),
 *       * smooth near-point defocus inside 10 cm,
 *       * bright full-aperture flood glow at real-image blind spot (c_x == v, zero backface blackout!),
 *       * upright defocused/clear virtual-object view left of S' (Wang Yaoqiang Figs. 7–8),
 *       * sharp upright restoration with diverging myopia glasses (Wang Yaoqiang Fig. 9),
 *       * sharp upright magnified view at u = f and u < f (Fig. 6),
 *       * independent per-depth defocus for multi-depth scenes (e.g. backlight + 1-shape screen),
 *       * true focal point / Maxwellian full-lens glare for collimated parallel light.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies; zero Math.random().
 */

import {
  evaluateSourceRadiance,
  generateFibonacciDiskSamples,
  isPointOccludedWithLensFrame,
  type ApertureOccluder,
  type ApertureSource,
  type DiskSample2D,
} from './apertureIntegration.ts';
import {
  EYE_DEFAULT_GLASSES_RADIUS_CM,
  EYE_DEFAULT_PUPIL_RADIUS_CM,
  EYE_NEAR_POINT_CM,
  evaluateEyeViewingConvexLens,
} from './humanEyeEngine.ts';
import { hasLeftOpticalOccluder } from './opticalCapabilities.ts';
import {
  CANDLE_FLAME_HEIGHT_CM,
  CANDLE_FLAME_MAX_RADIUS_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  POINT_BULB_CORE_RADIUS_CM,
  type SourceKind,
} from './presets.ts';
import { SINGULARITY_EPS_CM } from './thinLens3d.ts';

export const PUPIL_GLASSES_RADIUS_CM = EYE_DEFAULT_GLASSES_RADIUS_CM;
export const COLLIMATED_HALF_ANGLE_RAD = 0.03;
const MIN_AXIAL_COSINE = 0.14;

export interface LensViewAccommodationInput {
  /** Observer camera 3D world position (cm). */
  readonly cameraPos: readonly [number, number, number];
  /** Lens optical center X in world space (cm). */
  readonly lensXCm: number;
  /** Lens optical center Y in world space (cm). */
  readonly lensOffsetYCm: number;
  /** Main convex lens focal length f > 0 (cm). */
  readonly focalLengthCm: number;
  /** Main convex lens clear aperture radius R > 0 (cm). */
  readonly lensRadiusCm?: number;
  /** +1 standard (object at -x, image at +x); -1 mirrored split view. */
  readonly xSign?: 1 | -1;
  /** Source kind (used to choose natural eye focus target when backlit occluder is present). */
  readonly sourceKind?: SourceKind;
  /** Object distance u > 0 (cm) on the object side. */
  readonly objectDistanceCm: number;
  /** True for collimated parallel backlight (u = +Infinity). */
  readonly collimatedParallel?: boolean;
  /** Occluder mode: 0 = none, 1 = square card, 2 = "1"-shaped screen. */
  readonly occluderMode?: 0 | 1 | 2;
  /** Optical-local signed X of occluder (cm): <= 0 on object side, > 0 on image side. */
  readonly occluderXCm?: number;
  /** When true and a left-side occluder is present, eye accommodates to the occluder conjugate plane v_occ. */
  readonly preferOccluderFocus?: boolean;
  /** Optional corrective second lens (Mode C glasses). */
  readonly glassesEnabled?: boolean;
  /** Optical-local positive X of glasses plane (cm, between main lens and eye). */
  readonly glassesXCm?: number;
  /** Glasses focal length f_g (cm): < 0 concave, > 0 convex. */
  readonly glassesFocalCm?: number;
}

export interface LensViewAccommodationSolution {
  /** True when the observer sits on the image side above the grazing-angle cutoff. */
  readonly active: boolean;
  /** Observer position transformed into canonical optical-local frame (object at -x, image at +x). */
  readonly localCameraPos: readonly [number, number, number];
  /** Axial cosine D / |C - O_L|. */
  readonly axialCosine: number;
  /** Inverse axial focus distance 1 / D_foc (cm^-1): 0 = relaxed eye (focus at infinity). */
  readonly invAxialFocusDist: number;
  /** Effective glasses power P_g = 1 / f_g (cm^-1), 0 when inactive or not between lens and eye. */
  readonly activeGlassesPowerInvCm: number;
  /** Effective optical-local glasses X (cm) when activeGlassesPowerInvCm !== 0. */
  readonly activeGlassesXCm: number;
  /** Effective eye accommodation distance in 3D (cm), +Infinity when relaxed. */
  readonly eyeFocusDist3DCm: number;
  /** Signed primary target image coordinate in optical-local X (cm), null when collimated / u = f. */
  readonly primaryTargetImageXCm: number | null;
}

/**
 * Solves exact 3D eye accommodation for an observer looking through the convex lens from the image side.
 * Uses true 3D eye-to-image distance for the 10 cm physiological near point so oblique angles never
 * trigger false near-point blur.
 */
/**
 * Compute physiological inverse axial focus distance (cm^-1) for a target at
 * positive axial distance `axialDistCm` ahead of the eye, accounting for 3D
 * off-axis viewing distance and bounding grazing near-plane views (`axialDistCm -> 0+`)
 * so oblique cameras crossing `x = v` never explode optical power or black out the lens.
 */
function computeClampedInvAxialFocus(
  axialDistCm: number,
  dy: number,
  lz: number,
): { invAxialFocusDist: number; eyeFocusDist3DCm: number } {
  if (!Number.isFinite(axialDistCm) || axialDistCm <= 1e-4) {
    return { invAxialFocusDist: 0, eyeFocusDist3DCm: Number.POSITIVE_INFINITY };
  }
  const dist3D = Math.hypot(axialDistCm, dy, lz);
  // Allow oblique 3D views (e.g. dx = 6.8 cm, dist3D = 11.3 cm >= 10 cm) to achieve exact zero-spread
  // focus, while capping inverse axial focus at 0.5 cm^-1 and smoothly rolling off to 0 across
  // 0 < axialDistCm < 1.0 cm so grazing the real-image plane never throws pupil rays off the lens.
  const MAX_SAFE_AXIAL_INV_FOCUS = 0.5;
  const crossPlaneGate = axialDistCm >= 1.0 ? 1 : axialDistCm / 1.0;
  if (dist3D >= EYE_NEAR_POINT_CM) {
    return {
      invAxialFocusDist: Math.min(MAX_SAFE_AXIAL_INV_FOCUS, 1 / axialDistCm) * crossPlaneGate,
      eyeFocusDist3DCm: dist3D,
    };
  }
  const axialNear = EYE_NEAR_POINT_CM * (axialDistCm / Math.max(1e-4, dist3D));
  return {
    invAxialFocusDist: Math.min(MAX_SAFE_AXIAL_INV_FOCUS, 1 / Math.max(1e-3, axialNear)) * crossPlaneGate,
    eyeFocusDist3DCm: EYE_NEAR_POINT_CM,
  };
}

export function solveEyeAccommodationForLensView(
  input: LensViewAccommodationInput,
): LensViewAccommodationSolution {
  const {
    cameraPos: [wx, wy, wz],
    lensXCm,
    lensOffsetYCm,
    focalLengthCm,
    xSign = 1,
    sourceKind = 'candle',
    objectDistanceCm,
    collimatedParallel = false,
    occluderMode = 0,
    occluderXCm = 0,
    preferOccluderFocus = false,
    glassesEnabled = false,
    glassesXCm = 0,
    glassesFocalCm = -16.7,
  } = input;

  const f = Math.max(0.5, Number.isFinite(focalLengthCm) ? focalLengthCm : 10);
  const lx = (wx - lensXCm) * xSign;
  const ly = wy;
  const lz = wz * xSign;
  const dy = ly - lensOffsetYCm;
  const totalDist = Math.hypot(lx, dy, lz);
  const axialCosine = totalDist > 1e-6 ? lx / totalDist : 0;

  // Only activate analytic through-lens refraction when observer is strictly on the image side (lx > 0)
  // and above the grazing angle threshold. From the object side (lx <= 0), keep physical transparent glass.
  if (lx < 0.35 || axialCosine < MIN_AXIAL_COSINE) {
    return {
      active: false,
      localCameraPos: [lx, ly, lz],
      axialCosine,
      invAxialFocusDist: 0,
      activeGlassesPowerInvCm: 0,
      activeGlassesXCm: 0,
      eyeFocusDist3DCm: Number.POSITIVE_INFINITY,
      primaryTargetImageXCm: null,
    };
  }

  // Active second lens (glasses) only affects rays when strictly between main lens (x = 0) and eye (x = lx)
  const validGlasses =
    glassesEnabled &&
    Number.isFinite(glassesFocalCm) &&
    Math.abs(glassesFocalCm) > 0.25 &&
    Number.isFinite(glassesXCm) &&
    glassesXCm > 0.25 &&
    glassesXCm < lx - 0.15;
  const activeGlassesPowerInvCm = validGlasses ? 1 / glassesFocalCm : 0;
  const activeGlassesXCm = validGlasses ? glassesXCm : 0;

  // Choose natural target conjugate depth:
  //   - Collimated parallel beam focuses at x = +f
  //   - Wide uniform backlight + left-side occluder (1-shape / baffle): eye naturally focuses on the occluder silhouette
  //   - Otherwise: eye focuses on the light source conjugate image
  let targetU: number | null;
  let primaryTargetImageXCm: number | null;
  if (collimatedParallel) {
    targetU = null;
    primaryTargetImageXCm = f;
  } else {
    const leftOcc = hasLeftOpticalOccluder({
      sourceKind,
      collimatedParallel: false,
      objectDistanceCm,
      occluderMode,
      occluderXCm,
    });
    const focusOnOccluder = leftOcc && (sourceKind === 'uniform-disk' || preferOccluderFocus);
    targetU = focusOnOccluder ? -occluderXCm : objectDistanceCm;
    const denom = targetU - f;
    primaryTargetImageXCm = Math.abs(denom) <= SINGULARITY_EPS_CM ? null : (targetU * f) / denom;
  }

  let invAxialFocusDist = 0;
  let eyeFocusDist3DCm = Number.POSITIVE_INFINITY;

  if (validGlasses && (targetU !== null || input.collimatedParallel)) {
    let uEff: number;
    if (targetU !== null) {
      const eyeEval = evaluateEyeViewingConvexLens({
        lensFocalLengthCm: f,
        objectDistanceCm: targetU,
        eyeXCm: lx,
        glassesFocalLengthCm: glassesFocalCm,
        glassesXCm: activeGlassesXCm,
      });
      uEff = eyeEval.effectiveUEyeCm;
    } else {
      // Collimated parallel light focuses at xS = f; refract through glasses at xG to obtain effective object distance uEff before eye H at lx.
      const xS = f;
      const dGH = lx - activeGlassesXCm;
      const d1 = activeGlassesXCm - xS;
      const uG = d1;
      const denomG = uG - glassesFocalCm;
      if (Math.abs(denomG) <= 1e-5) {
        uEff = Number.POSITIVE_INFINITY;
      } else {
        const vG = (uG * glassesFocalCm) / denomG;
        uEff = dGH - vG;
      }
    }
    const clamped = computeClampedInvAxialFocus(uEff, dy, lz);
    invAxialFocusDist = clamped.invAxialFocusDist;
    eyeFocusDist3DCm = clamped.eyeFocusDist3DCm;
  } else if (primaryTargetImageXCm !== null) {
    const dxToTarget = lx - primaryTargetImageXCm;
    const clamped = computeClampedInvAxialFocus(dxToTarget, dy, lz);
    invAxialFocusDist = clamped.invAxialFocusDist;
    eyeFocusDist3DCm = clamped.eyeFocusDist3DCm;
  }

  return {
    active: true,
    localCameraPos: [lx, ly, lz],
    axialCosine,
    invAxialFocusDist,
    activeGlassesPowerInvCm,
    activeGlassesXCm,
    eyeFocusDist3DCm,
    primaryTargetImageXCm,
  };
}

export interface PupilRayTraceParams extends LensViewAccommodationInput {
  /** Lens-disk sample coordinate Y in optical-local cm (relative to world Y). */
  readonly etaCm: number;
  /** Lens-disk sample coordinate Z in optical-local cm. */
  readonly zetaCm: number;
  /** Pupil radius in cm (defaults to EYE_DEFAULT_PUPIL_RADIUS_CM = 0.25 cm). */
  readonly pupilRadiusCm?: number;
  /** Number of Fibonacci pupil taps (defaults to 32). */
  readonly sampleCount?: number;
  /** Source offset Y (cm) for point-bulb / uniform-disk / f-led. */
  readonly sourceOffsetYCm?: number;
  /** Uniform-disk radius (cm). */
  readonly sourceRadiusCm?: number;
  /** Uniform scaling applied to F-LED (1.0 in Mode A, ~0.5714 in Mode C). */
  readonly sourceScale?: number;
  /** Candle flame bottom Y (cm). */
  readonly candleBottomYCm?: number;
  /** Candle flame height (cm). */
  readonly candleFlameHeightCm?: number;
  /** Candle flame max radius (cm). */
  readonly candleMaxRadiusCm?: number;
  /** Occluder vertical offset Y (cm). */
  readonly occluderOffsetYCm?: number;
  /** Square card occluder size (cm). */
  readonly occluderCardSizeCm?: number;
}

export interface PupilRayPixelResult {
  /** Mean radiance in [0, 1] across pupil samples (1 = full unobstructed source hit). */
  readonly radiance: number;
  /** Fraction of pupil rays that passed through the main lens clear aperture. */
  readonly lensPassFraction: number;
  /** Fraction of pupil rays blocked by an occluder (among rays passing the main lens). */
  readonly occluderBlockFraction: number;
  /** Mean object-plane Y hit by unobstructed source-hitting rays (null if none hit source). */
  readonly meanSourceHitYCm: number | null;
  /** Standard deviation of object-plane Y across all rays passing main lens (0 = sharp focus on source). */
  readonly sourcePlaneSpreadYCm: number;
  /** Standard deviation of occluder-plane Y across rays passing main lens (0 = sharp focus on occluder). */
  readonly occluderPlaneSpreadYCm: number | null;
}

const CACHED_32_SAMPLES: readonly DiskSample2D[] = generateFibonacciDiskSamples(32);

function buildDomainOccluder(
  mode: 0 | 1 | 2,
  occluderXCm: number,
  occluderOffsetYCm: number,
  occluderCardSizeCm: number,
): ApertureOccluder {
  if (mode === 1) {
    return {
      kind: 'half-lens-top',
      xCm: occluderXCm,
      cutEdgeYCm: occluderOffsetYCm,
      cardSizeCm: occluderCardSizeCm,
    };
  }
  if (mode === 2) {
    return {
      kind: 'one-shape',
      xCm: occluderXCm,
      centerYCm: occluderOffsetYCm,
      centerZCm: 0,
    };
  }
  return { kind: 'none' };
}

function buildDomainSource(params: PupilRayTraceParams): ApertureSource {
  const kind = params.sourceKind ?? 'candle';
  if (kind === 'uniform-disk') {
    return {
      kind: 'disk',
      centerYCm: params.sourceOffsetYCm ?? 0,
      centerZCm: 0,
      radiusCm: params.sourceRadiusCm ?? 6.0,
    };
  }
  if (kind === 'point-bulb') {
    return {
      kind: 'disk',
      centerYCm: params.sourceOffsetYCm ?? 0,
      centerZCm: 0,
      radiusCm: POINT_BULB_CORE_RADIUS_CM,
    };
  }
  if (kind === 'f-led') {
    const scale = Math.max(1e-4, params.sourceScale ?? 1.0);
    return {
      kind: 'f-led',
      offsetYCm: (params.sourceOffsetYCm ?? 0) / scale,
    };
  }
  return {
    kind: 'candle',
    flameBottomYCm: params.candleBottomYCm ?? -CANDLE_FLAME_HEIGHT_CM * 0.5,
    flameHeightCm: params.candleFlameHeightCm ?? CANDLE_FLAME_HEIGHT_CM,
    halfWidthCm: params.candleMaxRadiusCm ?? CANDLE_FLAME_MAX_RADIUS_CM,
  };
}

/**
 * Deterministic CPU reference implementation matching `analyticLensAperturePass.ts` GLSL 1:1.
 * Evaluates a single pixel (etaCm, zetaCm) on the lens aperture disk via backward pupil ray integration.
 */
export function evaluatePupilAperturePixel(params: PupilRayTraceParams): PupilRayPixelResult {
  const acc = solveEyeAccommodationForLensView(params);
  if (!acc.active) {
    return {
      radiance: 0,
      lensPassFraction: 0,
      occluderBlockFraction: 0,
      meanSourceHitYCm: null,
      sourcePlaneSpreadYCm: 0,
      occluderPlaneSpreadYCm: null,
    };
  }

  const [cx, cy, cz] = acc.localCameraPos;
  const f = Math.max(0.5, Number.isFinite(params.focalLengthCm) ? params.focalLengthCm : 10);
  const R = params.lensRadiusCm ?? DEFAULT_LENS_RADIUS_CM;
  const R2 = R * R;
  const yL = params.lensOffsetYCm;
  const u = Math.max(0.1, Number.isFinite(params.objectDistanceCm) ? params.objectDistanceCm : 25);
  const rPupil = params.pupilRadiusCm ?? EYE_DEFAULT_PUPIL_RADIUS_CM;
  const occMode = params.occluderMode ?? 0;
  const occX = params.occluderXCm ?? 0;
  const occOffsetY = params.occluderOffsetYCm ?? 0;
  const occCardSize = params.occluderCardSizeCm ?? DEFAULT_OCCLUDER_CARD_SIZE_CM;
  const sourceScale = params.sourceScale ?? 1.0;

  const samples =
    params.sampleCount === undefined || params.sampleCount === 32
      ? CACHED_32_SAMPLES
      : generateFibonacciDiskSamples(params.sampleCount);
  const n = samples.length;

  const domainSource = buildDomainSource(params);
  const domainOcc = buildDomainOccluder(occMode, occX, occOffsetY, occCardSize);

  const mY0 = (cy - params.etaCm) / cx;
  const mZ0 = (cz - params.zetaCm) / cx;
  const invFoc = acc.invAxialFocusDist;
  const Pg = acc.activeGlassesPowerInvCm;
  const xG = acc.activeGlassesXCm;
  const dGH = cx - xG;

  let radianceSum = 0;
  let lensPassCount = 0;
  let occBlockCount = 0;
  let srcHitCount = 0;
  let srcHitYSum = 0;
  const srcPlaneYs: number[] = [];
  const occPlaneYs: number[] = [];

  for (let i = 0; i < n; i++) {
    const tap = samples[i]!;
    const dyp = tap.u * rPupil;
    const dzp = tap.v * rPupil;

    const myAfterGlasses = mY0 + dyp * invFoc;
    const mzAfterGlasses = mZ0 + dzp * invFoc;
    let myRight = myAfterGlasses;
    let mzRight = mzAfterGlasses;
    let etaK: number;
    let zetaK: number;

    if (Pg !== 0) {
      const yG = cy + dyp - dGH * myRight;
      const zG = cz + dzp - dGH * mzRight;
      const dyG = yG - yL;
      if (dyG * dyG + zG * zG <= PUPIL_GLASSES_RADIUS_CM * PUPIL_GLASSES_RADIUS_CM) {
        myRight = myRight + dyG * Pg;
        mzRight = mzRight + zG * Pg;
      }
      etaK = yG - xG * myRight;
      zetaK = zG - xG * mzRight;
    } else {
      etaK = params.etaCm + dyp * (1 - cx * invFoc);
      zetaK = params.zetaCm + dzp * (1 - cx * invFoc);
    }

    // 1. Main convex lens circular aperture clip
    const dyL = etaK - yL;
    if (dyL * dyL + zetaK * zetaK > R2) {
      continue;
    }
    lensPassCount += 1;

    // 2. Right-side occluder (0 < occX < cx)
    let blocked = false;
    if (occMode !== 0 && occX > 0.01 && occX < cx - 0.01) {
      const useEyeSideSegment = Pg !== 0 && occX > xG;
      const yOcc = useEyeSideSegment
        ? cy + dyp - (cx - occX) * myAfterGlasses
        : etaK + occX * myRight;
      const zOcc = useEyeSideSegment
        ? cz + dzp - (cx - occX) * mzAfterGlasses
        : zetaK + occX * mzRight;
      occPlaneYs.push(yOcc);
      if (isPointOccludedWithLensFrame(domainOcc, yOcc, zOcc, yL)) {
        blocked = true;
      }
    }

    // 3. Lens-plane occluder (|occX| <= 0.01)
    if (!blocked && occMode !== 0 && Math.abs(occX) <= 0.01) {
      occPlaneYs.push(etaK);
      if (isPointOccludedWithLensFrame(domainOcc, etaK, zetaK, yL)) {
        blocked = true;
      }
    }

    // 4. Thin-lens backward refraction
    const myLeft = myRight + dyL / f;
    const mzLeft = mzRight + zetaK / f;

    // 5. Left-side occluder (-u <= occX < -0.01, or any occX < -0.01 for collimated)
    if (
      !blocked &&
      occMode !== 0 &&
      occX < -0.01 &&
      (params.collimatedParallel || occX >= -u - 0.01)
    ) {
      const yOcc = etaK + occX * myLeft;
      const zOcc = zetaK + occX * mzLeft;
      occPlaneYs.push(yOcc);
      if (isPointOccludedWithLensFrame(domainOcc, yOcc, zOcc, yL)) {
        blocked = true;
      }
    }

    if (blocked) {
      occBlockCount += 1;
      continue;
    }

    // 6. Evaluate source
    if (params.collimatedParallel) {
      const ang2 = myLeft * myLeft + mzLeft * mzLeft;
      srcPlaneYs.push(myLeft);
      if (ang2 <= COLLIMATED_HALF_ANGLE_RAD * COLLIMATED_HALF_ANGLE_RAD) {
        const rad = 1 - Math.sqrt(ang2) / COLLIMATED_HALF_ANGLE_RAD;
        radianceSum += Math.max(0.35, rad);
        srcHitCount += 1;
        srcHitYSum += myLeft;
      }
    } else {
      const yObj = etaK - u * myLeft;
      const zObj = zetaK - u * mzLeft;
      srcPlaneYs.push(yObj);
      const evalY = params.sourceKind === 'f-led' ? yObj / Math.max(1e-4, sourceScale) : yObj;
      const evalZ = params.sourceKind === 'f-led' ? zObj / Math.max(1e-4, sourceScale) : zObj;
      const rad = evaluateSourceRadiance(domainSource, evalY, evalZ);
      if (rad > 0) {
        radianceSum += rad;
        srcHitCount += 1;
        srcHitYSum += yObj;
      }
    }
  }

  const calcStd = (vals: readonly number[]): number => {
    if (vals.length < 2) return 0;
    let sum = 0;
    for (const v of vals) sum += v;
    const mean = sum / vals.length;
    let varSum = 0;
    for (const v of vals) {
      const d = v - mean;
      varSum += d * d;
    }
    return Math.sqrt(varSum / vals.length);
  };

  return {
    radiance: radianceSum / n,
    lensPassFraction: lensPassCount / n,
    occluderBlockFraction: lensPassCount > 0 ? occBlockCount / lensPassCount : 0,
    meanSourceHitYCm: srcHitCount > 0 ? srcHitYSum / srcHitCount : null,
    sourcePlaneSpreadYCm: calcStd(srcPlaneYs),
    occluderPlaneSpreadYCm: occPlaneYs.length > 0 ? calcStd(occPlaneYs) : null,
  };
}

/**
 * Multi-point 3D bounding-box overlap test against the circular lens aperture on plane `x = lensXCm`.
 * Returns true if the center OR any corner of the 3D planar box `(worldX, yMin..yMax, zMin..zMax)`
 * projects strictly inside the lens disk from `cameraPos` (eliminating single-point pop-in / double-image).
 */
export function isPlanarBoxOverlappingLensAperture(params: {
  readonly cameraPos: readonly [number, number, number];
  readonly worldXCm: number;
  readonly yMinCm: number;
  readonly yMaxCm: number;
  readonly zMinCm: number;
  readonly zMaxCm: number;
  readonly lensXCm: number;
  readonly lensOffsetYCm: number;
  readonly lensRadiusCm: number;
}): boolean {
  const {
    cameraPos: [cx, cy, cz],
    worldXCm,
    yMinCm,
    yMaxCm,
    zMinCm,
    zMaxCm,
    lensXCm,
    lensOffsetYCm,
    lensRadiusCm,
  } = params;
  const dx = worldXCm - cx;
  if (Math.abs(dx) < 1e-4) return false;
  const t = (lensXCm - cx) / dx;
  if (t <= 0) return false;

  // Project box bounds onto the lens plane x = lensXCm:
  //   hitY(y) = cy + t * (y - cy), hitZ(z) = cz + t * (z - cz)
  const yA = cy + t * (yMinCm - cy);
  const yB = cy + t * (yMaxCm - cy);
  const zA = cz + t * (zMinCm - cz);
  const zB = cz + t * (zMaxCm - cz);
  const projYMin = Math.min(yA, yB);
  const projYMax = Math.max(yA, yB);
  const projZMin = Math.min(zA, zB);
  const projZMax = Math.max(zA, zB);

  // Closest point on projected rectangle to lens disk center (lensOffsetYCm, 0)
  const clampedY = Math.max(projYMin, Math.min(projYMax, lensOffsetYCm));
  const clampedZ = Math.max(projZMin, Math.min(projZMax, 0));
  return Math.hypot(clampedY - lensOffsetYCm, clampedZ) <= lensRadiusCm * 0.98;
}
