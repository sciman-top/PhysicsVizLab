/**
 * Single source of truth for Mode A optical-bench capability predicates, occluder
 * silhouette conjugation (real & virtual), and through-lens eye accommodation focus target.
 *
 * Consumed by:
 *   - `src/scenes/convexLens/modeAReducer.ts` (`selectModeADerived`)
 *   - `src/render/ConvexLensCanvas.tsx` (lens-view accommodation sync)
 *   - `src/render/optics/spatialSilhouetteBuilder.ts` (3D real & virtual aerial silhouettes)
 *   - `src/domain/optics/pupilRayTrace.ts` (through-lens eye accommodation target)
 *
 * Eliminates cross-layer `if/else` drift across reducer, renderer, silhouette builder, and shader.
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import {
  BENCH_SAFE_MAX_X_CM,
  MIN_SCREEN_DISTANCE_CM,
  SPATIAL_IMAGE_MAX_DIST_CM,
  type SourceKind,
} from './presets.ts';
import { solveThinLensParaxial } from './thinLens3d.ts';

export const SILHOUETTE_FOCAL_SINGULARITY_EPS_CM = 0.15;
export const ATTACHED_BAFFLE_EPS_CM = 0.05;
export const LEFT_OCCLUDER_MIN_OFFSET_CM = 0.15;
export const SILHOUETTE_FOCUS_MATCH_TOL_CM = 1.25;

export interface LeftOpticalOccluderCheckInput {
  readonly sourceKind: SourceKind;
  readonly collimatedParallel: boolean;
  readonly objectDistanceCm: number;
  readonly occluderMode: 0 | 1 | 2;
  /** Effective optical-local signed X of the occluder (cm): < 0 on object side. */
  readonly occluderXCm: number;
}

/**
 * True iff a left-side optical occluder forms a physically localized conjugate silhouette plane.
 * Point sources cast sharp geometric shadows at every plane rather than a conjugate silhouette image,
 * collimated parallel beams follow M = 1 - x_s/f independent of u_occ, and a lens-attached baffle
 * sits at x = 0 (aperture stop, not an object plane).
 */
export function hasLeftOpticalOccluder(input: LeftOpticalOccluderCheckInput): boolean {
  const { sourceKind, collimatedParallel, objectDistanceCm, occluderMode, occluderXCm } = input;
  if (occluderMode === 0) return false;
  if (collimatedParallel) return false;
  if (sourceKind === 'point-bulb') return false;
  return occluderXCm < -LEFT_OCCLUDER_MIN_OFFSET_CM && occluderXCm > -objectDistanceCm;
}

export interface SilhouetteConjugateInput extends LeftOpticalOccluderCheckInput {
  readonly focalLengthCm: number;
  readonly lensXCm: number;
  readonly lensOffsetYCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm: number;
}

export interface SilhouetteConjugateSolution {
  readonly kind: 'real' | 'virtual';
  readonly uOccCm: number;
  /** Signed optical-local image coordinate (cm): > 0 real (right of lens), < 0 virtual (left of lens). */
  readonly vOccCm: number;
  /** Signed lateral magnification m = -v_occ / u_occ (< 0 inverted real, > 0 upright virtual). */
  readonly mOcc: number;
  /** True when |v_occ| is within SPATIAL_IMAGE_MAX_DIST_CM for 3D aerial silhouette rendering. */
  readonly withinSpatialRange: boolean;
  /** True when real silhouette falls within physical screen rail travel [MIN_SCREEN_DISTANCE_CM, maxScreenReachCm]. */
  readonly withinScreenReach: boolean;
  /** Optimal clamped screen center Y (cm) aligned to the real silhouette center. */
  readonly screenCenterYCm: number;
}

export function solveSilhouetteConjugate(
  input: SilhouetteConjugateInput,
): SilhouetteConjugateSolution | null {
  if (!Number.isFinite(input.focalLengthCm) || input.focalLengthCm <= 0) return null;
  if (!hasLeftOpticalOccluder(input)) return null;
  const uOccCm = -input.occluderXCm;
  const denom = uOccCm - input.focalLengthCm;
  if (Math.abs(denom) <= SILHOUETTE_FOCAL_SINGULARITY_EPS_CM) return null;
  const vOccCm = (uOccCm * input.focalLengthCm) / denom;
  if (!Number.isFinite(vOccCm)) return null;

  const kind: 'real' | 'virtual' = denom > 0 ? 'real' : 'virtual';
  const mOcc = -vOccCm / uOccCm;
  const withinSpatialRange = Math.abs(vOccCm) <= SPATIAL_IMAGE_MAX_DIST_CM;
  const maxScreenReachCm = BENCH_SAFE_MAX_X_CM - input.lensXCm;
  const withinScreenReach =
    kind === 'real' && vOccCm >= MIN_SCREEN_DISTANCE_CM && vOccCm <= maxScreenReachCm;

  const relOccY =
    input.occluderMode === 1
      ? input.occluderOffsetYCm + input.occluderCardSizeCm * 0.5
      : input.occluderOffsetYCm - input.lensOffsetYCm;
  const screenCenterYCm = Number(
    Math.max(-0.7, Math.min(3.5, input.lensOffsetYCm + mOcc * relOccY)).toFixed(2),
  );

  return {
    kind,
    uOccCm,
    vOccCm,
    mOcc,
    withinSpatialRange,
    withinScreenReach,
    screenCenterYCm,
  };
}

export interface OpticalCapabilitiesInput extends SilhouetteConjugateInput {
  readonly screenDistanceCm: number;
  readonly screenRemoved: boolean;
  readonly reversibilitySplitView?: boolean;
  readonly showSpatialImage?: boolean;
  readonly showSpatialSilhouette?: boolean;
}

export type PreferredLensViewFocusTarget = 'source' | 'occluder';

export interface OpticalCapabilities {
  readonly paraxial: ReturnType<typeof solveThinLensParaxial>;
  readonly maxScreenReachCm: number;
  readonly hasLeftOpticalOccluder: boolean;
  readonly silhouetteConjugate: SilhouetteConjugateSolution | null;
  readonly spatialSilhouetteKind: 'real' | 'virtual' | null;
  readonly canShowSpatialSilhouette: boolean;
  readonly canSnapRealImage: boolean;
  readonly canAutoFocusScreen: boolean;
  readonly canSnapShadow: boolean;
  readonly canAutoFocusShadow: boolean;
  readonly preferredLensViewFocusTarget: PreferredLensViewFocusTarget;
}

/**
 * Resolves all Mode A optical capabilities and the through-lens eye accommodation target
 * from a single canonical specification so reducer, UI, 3D silhouettes, and GLSL shaders never drift.
 */
export function resolveOpticalCapabilities(input: OpticalCapabilitiesInput): OpticalCapabilities {
  const {
    sourceKind,
    collimatedParallel,
    focalLengthCm,
    objectDistanceCm,
    lensXCm,
    lensOffsetYCm,
    occluderMode,
    occluderXCm,
    screenDistanceCm,
    screenRemoved,
    reversibilitySplitView = false,
    showSpatialImage = true,
    showSpatialSilhouette = false,
  } = input;

  const paraxial = solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm, lensXCm);
  const maxScreenReachCm = BENCH_SAFE_MAX_X_CM - lensXCm;
  const leftOccluder = hasLeftOpticalOccluder(input);
  const silhouetteConjugate = solveSilhouetteConjugate(input);

  // Allow auto-focusing / snapping the real source image even when a 1-shape screen is present with F-LED / candle,
  // so teachers can directly contrast "对焦实像" vs "对焦剪影". Uniform-disk backlight has no localized
  // real-image feature behind a 1-shape screen, so keep real-image focus disabled for uniform-disk + 1-shape.
  const sourceHasFeatureWithOneScreen = !(occluderMode === 2 && sourceKind === 'uniform-disk');
  const canSnapRealImage =
    paraxial.imageType === 'real' &&
    paraxial.imageDistanceCm !== null &&
    !collimatedParallel &&
    !reversibilitySplitView &&
    sourceHasFeatureWithOneScreen;

  const canAutoFocusScreen =
    !collimatedParallel &&
    !screenRemoved &&
    !reversibilitySplitView &&
    sourceHasFeatureWithOneScreen &&
    paraxial.imageType === 'real' &&
    paraxial.imageDistanceCm !== null &&
    paraxial.imageDistanceCm >= MIN_SCREEN_DISTANCE_CM &&
    paraxial.imageDistanceCm <= maxScreenReachCm;

  const canSnapShadow =
    occluderMode !== 0 &&
    !(occluderMode === 1 && Math.abs(occluderXCm) <= ATTACHED_BAFFLE_EPS_CM) &&
    (collimatedParallel ||
      (silhouetteConjugate !== null && silhouetteConjugate.kind === 'real'));

  const canAutoFocusShadow =
    !screenRemoved &&
    !reversibilitySplitView &&
    silhouetteConjugate !== null &&
    silhouetteConjugate.withinScreenReach;

  const spatialSilhouetteKind =
    silhouetteConjugate !== null && silhouetteConjugate.withinSpatialRange
      ? silhouetteConjugate.kind
      : null;

  // Keep the toggle enabled whenever a valid left-side occluder exists so crossing x = -f does not flicker UI
  const canShowSpatialSilhouette = leftOccluder;

  let preferredLensViewFocusTarget: PreferredLensViewFocusTarget = 'source';
  if (leftOccluder) {
    if (sourceKind === 'uniform-disk') {
      preferredLensViewFocusTarget = 'occluder';
    } else if (silhouetteConjugate !== null) {
      if (silhouetteConjugate.kind === 'real' && !screenRemoved) {
        const errOcc = Math.abs(screenDistanceCm - silhouetteConjugate.vOccCm);
        const errSrc =
          paraxial.imageType === 'real' && paraxial.imageDistanceCm !== null
            ? Math.abs(screenDistanceCm - paraxial.imageDistanceCm)
            : Number.POSITIVE_INFINITY;
        if (errOcc <= SILHOUETTE_FOCUS_MATCH_TOL_CM && errOcc < errSrc) {
          preferredLensViewFocusTarget = 'occluder';
        }
      } else if (
        silhouetteConjugate.kind === 'virtual' &&
        showSpatialSilhouette &&
        !showSpatialImage
      ) {
        preferredLensViewFocusTarget = 'occluder';
      }
    }
  }

  return {
    paraxial,
    maxScreenReachCm,
    hasLeftOpticalOccluder: leftOccluder,
    silhouetteConjugate,
    spatialSilhouetteKind,
    canShowSpatialSilhouette,
    canSnapRealImage,
    canAutoFocusScreen,
    canSnapShadow,
    canAutoFocusShadow,
    preferredLensViewFocusTarget,
  };
}
