import { analyticCoCDiameterCm } from '../../domain/optics/apertureIntegration';
import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import { resolveOpticalCapabilities } from '../../domain/optics/opticalCapabilities';
import {
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  F_LED_CENTER_Y_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
} from '../../domain/optics/presets';
import type { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import {
  resolveModeAInteractionContract,
  type ModeAInteractionContract,
} from './modeAContract';
import type { ModeAState } from './modeAReducer';
import { computeSplitMinRealU, type ModeASourceKey } from './modeASnapshots';

export interface ModeADerived {
  paraxial: ReturnType<typeof solveThinLensParaxial>;
  currentSourceKey: ModeASourceKey;
  effectiveOccXCm: number;
  focusContextKey: string;
  focusLimitNotice: string | null;
  canSnapRealImage: boolean;
  canReversibilitySplit: boolean;
  isCollimatedInfiniteU: boolean;
  maxScreenReachCm: number;
  canAutoFocusScreen: boolean;
  activeAutoFocus: boolean;
  canAutoFocusShadow: boolean;
  activeAutoFocusShadow: boolean;
  effectiveScreenDistanceCm: number;
  effectiveScreenOffsetYCm: number;
  cocDiameterCm: number | null;
  sharpnessPct: number;
  canPlayRayAnim: boolean;
  effectiveShowSpatialImage: boolean;
  canSnapShadow: boolean;
  spatialSilhouetteKind: 'real' | 'virtual' | null;
  canShowSpatialSilhouette: boolean;
  contract: ModeAInteractionContract;
  splitMinRealU: number;
  swappedObjectDistCm: number;
  swappedScreenDistCm: number;
}

export function selectModeADerived(s: ModeAState): ModeADerived {
  const currentSourceKey: ModeASourceKey = s.collimatedParallel ? 'parallel' : s.sourceKind;
  const effectiveOccXCm = clampOccluderXCm({
    occluderMode: s.occluderMode,
    occluderXCm: s.occluderXCm,
    objectDistanceCm: s.objectDistanceCm,
    screenDistanceCm: s.screenDistanceCm,
    screenRemoved: s.screenRemoved,
    collimatedParallel: s.collimatedParallel,
    lensXCm: s.lensXCm,
  });

  const caps = resolveOpticalCapabilities({
    sourceKind: s.sourceKind,
    collimatedParallel: s.collimatedParallel,
    focalLengthCm: s.focalLengthCm,
    objectDistanceCm: s.objectDistanceCm,
    lensXCm: s.lensXCm,
    lensOffsetYCm: s.lensOffsetYCm,
    occluderMode: s.occluderMode,
    occluderXCm: effectiveOccXCm,
    occluderOffsetYCm: s.occluderOffsetYCm,
    occluderCardSizeCm: s.occluderCardSizeCm,
    screenDistanceCm: s.screenDistanceCm,
    screenRemoved: s.screenRemoved,
    reversibilitySplitView: s.reversibilitySplitView,
    showSpatialImage: s.showSpatialImage,
    showSpatialSilhouette: s.showSpatialSilhouette,
  });
  const {
    paraxial,
    maxScreenReachCm,
    canSnapRealImage,
    canAutoFocusScreen,
    canSnapShadow,
    canAutoFocusShadow,
    spatialSilhouetteKind,
    canShowSpatialSilhouette,
  } = caps;

  const focusContextKey = `mode-a|${s.focalLengthCm}|${s.objectDistanceCm}|${s.lensXCm}|${s.screenRemoved}|${s.collimatedParallel}|${s.occluderMode}|${effectiveOccXCm}`;
  const focusLimitNotice = s.focusLimitNoticeState?.key === focusContextKey ? s.focusLimitNoticeState.text : null;

  const canReversibilitySplit = s.reversibilitySplitView || (!s.collimatedParallel && s.occluderMode !== 2);
  const isCollimatedInfiniteU = s.collimatedParallel;
  const activeAutoFocus = s.autoFocusScreen && canAutoFocusScreen;

  const shadowConjugate =
    caps.silhouetteConjugate !== null && canAutoFocusShadow
      ? {
          vOcc: Number(caps.silhouetteConjugate.vOccCm.toFixed(2)),
          centerY: caps.silhouetteConjugate.screenCenterYCm,
        }
      : null;
  const activeAutoFocusShadow = s.autoFocusShadow && canAutoFocusShadow;

  const effectiveScreenDistanceCm =
    activeAutoFocusShadow && shadowConjugate !== null
      ? shadowConjugate.vOcc
      : activeAutoFocus && paraxial.imageDistanceCm !== null
        ? Number(paraxial.imageDistanceCm.toFixed(2))
        : s.screenDistanceCm;

  const cocDiameterCm =
    paraxial.imageType === 'real' && paraxial.imageDistanceCm !== null
      ? analyticCoCDiameterCm(DEFAULT_LENS_RADIUS_CM, effectiveScreenDistanceCm, paraxial.imageDistanceCm)
      : null;
  const sharpnessPct =
    cocDiameterCm !== null ? Math.round((1 / (1 + (cocDiameterCm / 0.85) ** 2)) * 100) : 0;

  let effectiveScreenOffsetYCm = s.screenOffsetYCm;
  if (activeAutoFocusShadow && shadowConjugate !== null) {
    effectiveScreenOffsetYCm = shadowConjugate.centerY;
  } else if (activeAutoFocus && paraxial.signedMagnification !== null) {
    const srcCenterY =
      s.sourceKind === 'candle'
        ? s.candleBaseYCm + Math.max(0.8, s.waxHeightCm) + CANDLE_FLAME_HEIGHT_CM * 0.5
        : s.sourceKind === 'f-led'
          ? (s.fLedAlign === 'center-axis' ? 0 : F_LED_CENTER_Y_CM) + s.sourceOffsetYCm
          : s.sourceOffsetYCm;
    const imgCenterY = s.lensOffsetYCm + paraxial.signedMagnification * (srcCenterY - s.lensOffsetYCm);
    effectiveScreenOffsetYCm = Number(Math.max(-0.7, Math.min(3.5, imgCenterY)).toFixed(2));
  }

  const canPlayRayAnim =
    !s.collimatedParallel &&
    (s.sourceKind === 'point-bulb' || s.sourceKind === 'f-led' || s.sourceKind === 'candle');
  const effectiveShowSpatialImage =
    s.showSpatialImage &&
    s.rayAnimState !== 'playing' &&
    s.rayAnimState !== 'hidden-after-drag';

  const splitMinRealU = computeSplitMinRealU(s.focalLengthCm);
  const swappedObjectDistCm =
    s.splitUpperObjectDistanceCm !== null
      ? Number(s.splitUpperObjectDistanceCm.toFixed(1))
      : Number(Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, s.screenDistanceCm)).toFixed(1));
  const swappedScreenDistCm =
    s.splitUpperScreenDistanceCm !== null
      ? Number(s.splitUpperScreenDistanceCm.toFixed(1))
      : Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(MAX_SCREEN_DISTANCE_CM, s.objectDistanceCm)).toFixed(1));

  const contract = resolveModeAInteractionContract({
    sourceKind: s.sourceKind,
    collimatedParallel: s.collimatedParallel,
    occluderMode: s.occluderMode,
    occluderXCm: effectiveOccXCm,
    objectDistanceCm: s.objectDistanceCm,
    screenDistanceCm: effectiveScreenDistanceCm,
    screenRemoved: s.screenRemoved,
    reversibilitySplitView: s.reversibilitySplitView,
    rayDisplayLevel: s.rayDisplayLevel,
    rayAnimState: s.rayAnimState,
    showLightCone: s.showLightCone,
    oneShapeRayTarget: s.oneShapeRayTarget,
    imageType: paraxial.imageType,
    imageDistanceCm: paraxial.imageDistanceCm,
  });

  return {
    paraxial,
    currentSourceKey,
    effectiveOccXCm,
    focusContextKey,
    focusLimitNotice,
    canSnapRealImage,
    canReversibilitySplit,
    isCollimatedInfiniteU,
    maxScreenReachCm,
    canAutoFocusScreen,
    activeAutoFocus,
    canAutoFocusShadow,
    activeAutoFocusShadow,
    effectiveScreenDistanceCm,
    effectiveScreenOffsetYCm,
    cocDiameterCm,
    sharpnessPct,
    canPlayRayAnim,
    effectiveShowSpatialImage,
    canSnapShadow,
    spatialSilhouetteKind,
    canShowSpatialSilhouette,
    contract,
    splitMinRealU,
    swappedObjectDistCm,
    swappedScreenDistCm,
  };
}
