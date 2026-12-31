import { analyticCoCDiameterCm } from '../../domain/optics/apertureIntegration';
import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import {
  resolveOpticalCapabilities,
  solveSilhouetteConjugate,
} from '../../domain/optics/opticalCapabilities';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  CANDLE_CENTER_AXIS_BASE_Y_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  F_LED_CENTER_Y_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_OCCLUDER_CARD_SIZE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_OCCLUDER_CARD_SIZE_CM,
  MIN_SCREEN_DISTANCE_CM,
  OCCLUSION_PRESETS,
  type OcclusionPresetId,
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import type { FLedAlignmentMode } from '../../render/ConvexLensCanvas';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import {
  computeSplitMinRealU,
  getDefaultSnapshotForSource,
  type ModeASourceKey,
  type ModeASourceSnapshot,
} from './modeASnapshots';
import { normalizeModeAState } from './normalizeModeAState';

export type RayAnimState = 'idle' | 'playing' | 'done' | 'hidden-after-drag';

export interface ModeAPreSplitSnapshot {
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  sourceKind: SourceKind;
  fLedAlign: FLedAlignmentMode;
  candleAlign: FLedAlignmentMode;
  sourceDiameterCm: number;
  sourceOffsetYCm: number;
  collimatedParallel: boolean;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  showSpatialImage: boolean;
  showSpatialSilhouette: boolean;
  occluderMode: GpuOccluderMode;
  occluderXCm: number;
  occluderOffsetYCm: number;
  activeOccPreset: OcclusionPresetId | null;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  showBlindZone: boolean;
  showUmbraZone: boolean;
  candleBaseYCm: number;
  waxHeightCm: number;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
}

export interface ModeAState {
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  fLedAlign: FLedAlignmentMode;
  candleAlign: FLedAlignmentMode;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  showBlindZone: boolean;
  showUmbraZone: boolean;
  showAxisAndFocal: boolean;
  sourceKind: SourceKind;
  sourceDiameterCm: number;
  sourceOffsetYCm: number;
  collimatedParallel: boolean;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  focusLimitNoticeState: { key: string; text: string } | null;
  showSpatialImage: boolean;
  showSpatialSilhouette: boolean;
  autoFocusScreen: boolean;
  autoFocusShadow: boolean;
  rayAnimState: RayAnimState;
  rayAnimNonce: number;
  occluderMode: GpuOccluderMode;
  occluderXCm: number;
  occluderOffsetYCm: number;
  occluderCardSizeCm: number;
  activeOccPreset: OcclusionPresetId | null;
  occSnapshots: Partial<Record<OcclusionPresetId, { occluderXCm: number; occluderOffsetYCm: number }>>;
  candleBaseYCm: number;
  waxHeightCm: number;
  candleProbeEnabled: boolean;
  candleProbeFrac: number;
  candleProbeAutoScan: boolean;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  sourceSnapshots: Partial<Record<ModeASourceKey, ModeASourceSnapshot>>;
  reversibilityGhostXCm: number | null;
  reversibilitySplitView: boolean;
  lowerReverseRays: boolean;
  preSplitSnapshot: ModeAPreSplitSnapshot | null;
}

export interface ModeAInitialInput {
  focalLengthCm: number;
  lensXCm?: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  sourceKind: SourceKind;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  candleProbeEnabled: boolean;
  candleProbeFrac: number;
}

export function createInitialModeAState(init: ModeAInitialInput): ModeAState {
  return {
    focalLengthCm: Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, init.focalLengthCm)),
    lensXCm: init.lensXCm ?? 0,
    objectDistanceCm: init.objectDistanceCm,
    screenDistanceCm: init.screenDistanceCm,
    fLedAlign: 'center-axis',
    candleAlign: 'center-axis',
    rayDisplayLevel: init.rayDisplayLevel,
    showLightCone: init.showLightCone,
    showBlindZone: true,
    showUmbraZone: true,
    showAxisAndFocal: true,
    sourceKind: init.sourceKind,
    sourceDiameterCm: 12,
    sourceOffsetYCm: 0,
    collimatedParallel: false,
    screenMaterial: init.screenMaterial,
    screenRemoved: init.screenRemoved,
    focusLimitNoticeState: null,
    showSpatialImage: true,
    showSpatialSilhouette: false,
    autoFocusScreen: false,
    autoFocusShadow: false,
    rayAnimState: 'idle',
    rayAnimNonce: 0,
    occluderMode: 0,
    occluderXCm: -15,
    occluderOffsetYCm: 0,
    occluderCardSizeCm: DEFAULT_OCCLUDER_CARD_SIZE_CM,
    activeOccPreset: null,
    occSnapshots: {},
    candleBaseYCm: CANDLE_CENTER_AXIS_BASE_Y_CM,
    waxHeightCm: CANDLE_DEFAULT_WAX_HEIGHT_CM,
    candleProbeEnabled: init.candleProbeEnabled,
    candleProbeFrac: init.candleProbeFrac,
    candleProbeAutoScan: false,
    lensOffsetYCm: 0,
    screenOffsetYCm: 0,
    sourceSnapshots: {},
    reversibilityGhostXCm: null,
    reversibilitySplitView: false,
    lowerReverseRays: false,
    preSplitSnapshot: null,
  };
}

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
  splitMinRealU: number;
  swappedObjectDistCm: number;
  swappedScreenDistCm: number;
}

function clampModeAOccluderX(s: ModeAState, objectDistanceCm = s.objectDistanceCm, screenRemoved = s.screenRemoved, screenDistanceCm = s.screenDistanceCm, collimatedParallel = s.collimatedParallel, lensXCm = s.lensXCm): number {
  return clampOccluderXCm({ occluderMode: s.occluderMode, occluderXCm: s.occluderXCm, objectDistanceCm, screenDistanceCm, screenRemoved, collimatedParallel, lensXCm });
}

export function selectModeADerived(s: ModeAState): ModeADerived {
  const currentSourceKey: ModeASourceKey = s.collimatedParallel ? 'parallel' : s.sourceKind;
  const effectiveOccXCm = clampModeAOccluderX(s);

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
        ? s.candleBaseYCm + s.waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5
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
  const swappedObjectDistCm = Number(
    Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, s.screenDistanceCm)).toFixed(1),
  );
  const swappedScreenDistCm = Number(
    Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(MAX_SCREEN_DISTANCE_CM, s.objectDistanceCm)).toFixed(1),
  );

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
    splitMinRealU,
    swappedObjectDistCm,
    swappedScreenDistCm,
  };
}

export type ModeAAction =
  | { type: 'SET_FOCAL_LENGTH'; focalLengthCm: number }
  | { type: 'SET_OBJECT_DISTANCE'; objectDistanceCm: number; fromSplitUpper?: boolean }
  | { type: 'SET_SCREEN_DISTANCE'; screenDistanceCm: number }
  | { type: 'SET_SOURCE_OFFSET_Y'; offsetYCm: number }
  | { type: 'SET_CANDLE_BASE_Y'; baseYCm: number }
  | { type: 'SET_WAX_HEIGHT'; waxHeightCm: number }
  | { type: 'SET_SCREEN_OFFSET_Y'; offsetYCm: number }
  | { type: 'DRAG_LENS_POSITION'; nextLensX: number; nextLensY: number }
  | { type: 'SWITCH_SOURCE'; nextKey: ModeASourceKey }
  | { type: 'TOGGLE_OCCLUSION_PRESET'; presetId: OcclusionPresetId }
  | { type: 'CLEAR_OCCLUSION' }
  | { type: 'SET_OCCLUDER_X'; xCm: number }
  | { type: 'SET_OCCLUDER_OFFSET_Y'; offsetYCm: number }
  | { type: 'SET_OCCLUDER_CARD_SIZE'; sizeCm: number }
  | { type: 'TOGGLE_BLIND_ZONE' }
  | { type: 'TOGGLE_UMBRA_ZONE' }
  | { type: 'TOGGLE_AXIS_AND_FOCAL' }
  | { type: 'SET_RAY_LEVEL'; level: RayDisplayLevel }
  | { type: 'TOGGLE_LIGHT_CONE' }
  | { type: 'TOGGLE_SPATIAL_IMAGE' }
  | { type: 'TOGGLE_SPATIAL_SILHOUETTE' }
  | { type: 'PLAY_RAY_ANIM' }
  | { type: 'COMPLETE_RAY_ANIM' }
  | { type: 'SELECT_SCREEN_MATERIAL'; material: ScreenMaterialKind }
  | { type: 'REMOVE_SCREEN' }
  | { type: 'SNAP_SCREEN_TO_REAL_IMAGE'; overrideU?: number }
  | { type: 'SNAP_SCREEN_TO_SHADOW' }
  | { type: 'TOGGLE_AUTO_FOCUS' }
  | { type: 'TOGGLE_AUTO_FOCUS_SHADOW' }
  | { type: 'DISABLE_AUTO_FOCUS' }
  | { type: 'ALIGN_ALL_CENTERS' }
  | { type: 'PLACE_SOURCE_ABOVE_AXIS' }
  | { type: 'ENTER_REVERSIBILITY_SPLIT' }
  | { type: 'EXIT_REVERSIBILITY_SPLIT'; restoreSnapshot?: boolean }
  | { type: 'TOGGLE_LOWER_REVERSE_RAYS' }
  | { type: 'SET_CANDLE_PROBE_ENABLED'; enabled: boolean }
  | { type: 'SET_CANDLE_PROBE_FRAC'; frac: number; stopAutoScan?: boolean }
  | { type: 'TOGGLE_CANDLE_PROBE_AUTO_SCAN' }
  | { type: 'CLEAR_GHOST' }
  | {
      type: 'APPLY_DIRECTOR_PATCH';
      patch: {
        focalLengthCm?: number;
        objectDistanceCm?: number;
        screenDistanceCm?: number;
        sourceKind?: SourceKind;
        screenMaterial?: ScreenMaterialKind;
        occluderMode?: GpuOccluderMode;
        occluderXCm?: number;
        rayDisplayLevel?: RayDisplayLevel;
        collimatedParallel?: boolean;
      };
    }
  | { type: 'RESET_ALL' };

function captureSourceSnapshot(s: ModeAState): ModeASourceSnapshot {
  return {
    focalLengthCm: s.focalLengthCm,
    lensXCm: s.lensXCm,
    objectDistanceCm: s.objectDistanceCm,
    screenDistanceCm: s.screenDistanceCm,
    fLedAlign: s.fLedAlign,
    candleAlign: s.candleAlign,
    sourceDiameterCm: s.sourceDiameterCm,
    sourceOffsetYCm: s.sourceOffsetYCm,
    screenMaterial: s.screenMaterial,
    screenRemoved: s.screenRemoved,
    showSpatialImage: s.showSpatialImage,
    showSpatialSilhouette: s.showSpatialSilhouette,
    rayDisplayLevel: s.rayDisplayLevel,
    showLightCone: s.showLightCone,
    showBlindZone: s.showBlindZone,
    showUmbraZone: s.showUmbraZone,
    candleBaseYCm: s.candleBaseYCm,
    waxHeightCm: s.waxHeightCm,
    lensOffsetYCm: s.lensOffsetYCm,
    screenOffsetYCm: s.screenOffsetYCm,
    autoFocusScreen: s.autoFocusScreen,
    autoFocusShadow: s.autoFocusShadow,
    candleProbeEnabled: s.candleProbeEnabled,
    candleProbeFrac: s.candleProbeFrac,
    candleProbeAutoScan: s.candleProbeAutoScan,
  };
}

function applySourceSnapshotToState(
  s: ModeAState,
  key: ModeASourceKey,
  snap: ModeASourceSnapshot,
): ModeAState {
  return {
    ...s,
    rayAnimState: 'idle',
    collimatedParallel: key === 'parallel',
    sourceKind: key === 'parallel' ? 'uniform-disk' : key,
    focalLengthCm: snap.focalLengthCm,
    lensXCm: snap.lensXCm,
    objectDistanceCm: snap.objectDistanceCm,
    screenDistanceCm: snap.screenDistanceCm,
    fLedAlign: snap.fLedAlign,
    candleAlign: snap.candleAlign,
    sourceDiameterCm: snap.sourceDiameterCm,
    sourceOffsetYCm: snap.sourceOffsetYCm,
    screenMaterial: snap.screenMaterial,
    screenRemoved: snap.screenRemoved,
    showSpatialImage: snap.showSpatialImage,
    showSpatialSilhouette: snap.showSpatialSilhouette,
    rayDisplayLevel: snap.rayDisplayLevel,
    showLightCone: snap.showLightCone,
    showBlindZone: snap.showBlindZone,
    showUmbraZone: snap.showUmbraZone,
    candleBaseYCm: snap.candleBaseYCm,
    waxHeightCm: snap.waxHeightCm,
    lensOffsetYCm: snap.lensOffsetYCm,
    screenOffsetYCm: snap.screenOffsetYCm,
    autoFocusScreen: snap.autoFocusScreen,
    autoFocusShadow: snap.autoFocusShadow,
    candleProbeEnabled: snap.candleProbeEnabled,
    candleProbeFrac: snap.candleProbeFrac,
    candleProbeAutoScan: snap.candleProbeAutoScan,
  };
}

function hideRayAnimOnMove(s: ModeAState): RayAnimState {
  if (s.reversibilitySplitView) {
    return s.rayAnimState === 'playing' || s.rayAnimState === 'hidden-after-drag' ? 'idle' : s.rayAnimState;
  }
  return s.rayAnimState === 'playing' || s.rayAnimState === 'done' ? 'hidden-after-drag' : s.rayAnimState;
}

function disableAutoFocusState(s: ModeAState): ModeAState {
  const derived = selectModeADerived(s);
  return {
    ...s,
    screenOffsetYCm:
      derived.activeAutoFocus || derived.activeAutoFocusShadow
        ? derived.effectiveScreenOffsetYCm
        : s.screenOffsetYCm,
    autoFocusScreen: false,
    autoFocusShadow: false,
  };
}

function syncAutoFocusShadow(s: ModeAState): ModeAState {
  if (!s.autoFocusShadow) return s;
  const derived = selectModeADerived(s);
  if (!derived.canAutoFocusShadow) {
    return disableAutoFocusState(s);
  }
  return {
    ...s,
    screenDistanceCm: derived.effectiveScreenDistanceCm,
    screenOffsetYCm: derived.effectiveScreenOffsetYCm,
  };
}

function syncAutoFocus(
  s: ModeAState,
  nextU: number,
  nextF: number,
  nextLensX = s.lensXCm,
  overrides?: { collimatedParallel?: boolean; occluderMode?: GpuOccluderMode; sourceKind?: SourceKind },
): ModeAState {
  if (!s.autoFocusScreen) return s;
  const effCollimated = overrides?.collimatedParallel ?? s.collimatedParallel;
  const effOccMode = overrides?.occluderMode ?? s.occluderMode;
  const effSourceKind = overrides?.sourceKind ?? s.sourceKind;
  if (
    effCollimated ||
    s.screenRemoved ||
    s.reversibilitySplitView ||
    (effOccMode === 2 && effSourceKind === 'uniform-disk')
  ) {
    return disableAutoFocusState(s);
  }
  const nextSol = solveThinLensParaxial(nextF, nextU, s.lensOffsetYCm);
  const maxReach = BENCH_SAFE_MAX_X_CM - nextLensX;
  if (
    nextSol.imageType !== 'real' ||
    nextSol.imageDistanceCm === null ||
    nextSol.imageDistanceCm < MIN_SCREEN_DISTANCE_CM ||
    nextSol.imageDistanceCm > maxReach
  ) {
    return disableAutoFocusState(s);
  }
  const nextScreenDist = Number(nextSol.imageDistanceCm.toFixed(2));
  const nextOccX =
    s.occluderMode !== 0
      ? clampModeAOccluderX(s, nextU, s.screenRemoved, nextScreenDist, effCollimated, nextLensX)
      : s.occluderXCm;
  return { ...s, screenDistanceCm: nextScreenDist, occluderXCm: nextOccX };
}

function applySplitFromLowerU(s: ModeAState, rawU: number, fOverride = s.focalLengthCm): ModeAState {
  const minU = computeSplitMinRealU(fOverride);
  const maxU = Math.min(MAX_OBJECT_DISTANCE_CM, Math.abs(BENCH_MIN_X_CM) + s.lensXCm);
  const maxV = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - s.lensXCm);
  const minUForMaxV = maxV > fOverride + 0.1 ? (maxV * fOverride) / (maxV - fOverride) : minU;
  const effectiveMinU = Math.min(maxU, Math.max(minU, minUForMaxV));
  const u = Number(Math.max(effectiveMinU, Math.min(maxU, rawU)).toFixed(1));
  const vRaw = (u * fOverride) / Math.max(0.1, u - fOverride);
  const v = Number(Math.max(minU, Math.min(maxV, vRaw)).toFixed(1));
  return {
    ...s,
    focalLengthCm: fOverride,
    objectDistanceCm: u,
    screenDistanceCm: v,
    reversibilityGhostXCm: v,
  };
}

function applySplitFromUpperU(s: ModeAState, rawUpperU: number, fOverride = s.focalLengthCm): ModeAState {
  const minU = computeSplitMinRealU(fOverride);
  const maxLowerU = Math.min(MAX_OBJECT_DISTANCE_CM, Math.abs(BENCH_MIN_X_CM) + s.lensXCm);
  const maxLowerV = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - s.lensXCm);
  const minUpperUForLowerU = maxLowerU > fOverride + 0.1 ? (maxLowerU * fOverride) / (maxLowerU - fOverride) : minU;
  const effectiveMinUpperU = Math.min(maxLowerV, Math.max(minU, minUpperUForLowerU));
  const uUpper = Number(Math.max(effectiveMinUpperU, Math.min(maxLowerV, rawUpperU)).toFixed(1));
  const vUpper = Number(
    Math.max(minU, Math.min(maxLowerU, (uUpper * fOverride) / Math.max(0.1, uUpper - fOverride))).toFixed(1),
  );
  return {
    ...s,
    focalLengthCm: fOverride,
    objectDistanceCm: vUpper,
    screenDistanceCm: uUpper,
    reversibilityGhostXCm: uUpper,
  };
}

function exitSplitState(s: ModeAState, restoreSnapshot = true): ModeAState {
  const snap = s.preSplitSnapshot;
  const base: ModeAState = {
    ...s,
    reversibilitySplitView: false,
    lowerReverseRays: false,
    reversibilityGhostXCm: null,
    preSplitSnapshot: null,
  };
  if (restoreSnapshot && snap) {
    return {
      ...base,
      ...snap,
    };
  }
  return base;
}

export function modeAReducer(state: ModeAState, action: ModeAAction): ModeAState {
  return normalizeModeAState(modeAReducerCore(state, action), selectModeADerived);
}

function modeAReducerCore(state: ModeAState, action: ModeAAction): ModeAState {
  switch (action.type) {
    case 'SET_FOCAL_LENGTH': {
      const nextF = Number(Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, action.focalLengthCm)).toFixed(1));
      const moved: ModeAState = { ...state, focalLengthCm: nextF, rayAnimState: hideRayAnimOnMove(state) };
      if (state.reversibilitySplitView) {
        return applySplitFromLowerU(moved, state.objectDistanceCm, nextF);
      }
      return syncAutoFocusShadow(syncAutoFocus(moved, state.objectDistanceCm, nextF));
    }

    case 'SET_OBJECT_DISTANCE': {
      const moved: ModeAState = { ...state, rayAnimState: hideRayAnimOnMove(state) };
      if (state.reversibilitySplitView) {
        return action.fromSplitUpper
          ? applySplitFromUpperU(moved, action.objectDistanceCm)
          : applySplitFromLowerU(moved, action.objectDistanceCm);
      }
      const nextU = Number(action.objectDistanceCm.toFixed(2));
      const nextOccX = moved.occluderMode !== 0 ? clampModeAOccluderX(moved, nextU) : moved.occluderXCm;
      return syncAutoFocus({ ...moved, objectDistanceCm: nextU, occluderXCm: nextOccX }, nextU, state.focalLengthCm);
    }

    case 'SET_SCREEN_DISTANCE': {
      if (state.reversibilitySplitView) {
        return applySplitFromUpperU(state, action.screenDistanceCm);
      }
      const nextScreenDist = Number(action.screenDistanceCm.toFixed(2));
      const base = disableAutoFocusState(state);
      const nextOccX =
        base.occluderMode !== 0
          ? clampModeAOccluderX(base, base.objectDistanceCm, base.screenRemoved, nextScreenDist)
          : base.occluderXCm;
      return { ...base, screenDistanceCm: nextScreenDist, occluderXCm: nextOccX };
    }

    case 'SET_SOURCE_OFFSET_Y':
      return {
        ...state,
        sourceOffsetYCm: action.offsetYCm,
        rayAnimState: hideRayAnimOnMove(state),
      };

    case 'SET_CANDLE_BASE_Y':
      return {
        ...state,
        candleBaseYCm: action.baseYCm,
        rayAnimState: hideRayAnimOnMove(state),
      };

    case 'SET_WAX_HEIGHT':
      return { ...state, waxHeightCm: action.waxHeightCm };

    case 'SET_SCREEN_OFFSET_Y':
      return {
        ...disableAutoFocusState(state),
        screenOffsetYCm: action.offsetYCm,
      };

    case 'DRAG_LENS_POSITION': {
      const { nextLensX, nextLensY } = action;
      const sourceAbsX = state.lensXCm - state.objectDistanceCm;
      const screenAbsX = state.lensXCm + state.screenDistanceCm;

      if (state.reversibilitySplitView) {
        const f = state.focalLengthCm;
        const minU = computeSplitMinRealU(f);
        const minLensX = Math.max(-20, sourceAbsX + minU);
        const maxLensX = Math.min(20, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
        let clampedLensX = Number(Math.max(minLensX, Math.min(maxLensX, nextLensX)).toFixed(1));
        let nextU = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
        let nextV = Number(
          Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (nextU * f) / Math.max(0.1, nextU - f))).toFixed(1),
        );
        for (let iter = 0; iter < 3; iter += 1) {
          const outOfRail =
            clampedLensX - nextU < BENCH_MIN_X_CM ||
            clampedLensX + nextV > BENCH_MAX_X_CM ||
            -clampedLensX - nextU < BENCH_MIN_X_CM ||
            -clampedLensX + nextV > BENCH_MAX_X_CM;
          if (!outOfRail) break;
          const maxSafeOffset = Math.max(
            0,
            Math.min(20, Math.abs(BENCH_MIN_X_CM) - nextU, BENCH_MAX_X_CM - nextV),
          );
          const nextClamped = Number(Math.max(-maxSafeOffset, Math.min(maxSafeOffset, clampedLensX)).toFixed(1));
          if (nextClamped === clampedLensX) break;
          clampedLensX = nextClamped;
          nextU = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
          nextV = Number(
            Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (nextU * f) / Math.max(0.1, nextU - f))).toFixed(1),
          );
        }
        return {
          ...state,
          lensXCm: clampedLensX,
          objectDistanceCm: nextU,
          screenDistanceCm: nextV,
          reversibilityGhostXCm: nextV,
          lensOffsetYCm: nextLensY,
        };
      }

      const occAbsX = state.lensXCm + state.occluderXCm;
      const hasLeftOcc = state.occluderMode !== 0 && state.occluderXCm < -0.05;
      const hasRightOcc = state.occluderMode !== 0 && state.occluderXCm > 0.05;

      const rawMinLensX = Math.max(
        BENCH_SAFE_MIN_X_CM + MIN_OBJECT_DISTANCE_CM,
        sourceAbsX + MIN_OBJECT_DISTANCE_CM,
        hasLeftOcc ? occAbsX + 1.5 : Number.NEGATIVE_INFINITY,
      );
      const rawMaxLensX = state.screenRemoved
        ? Math.min(BENCH_SAFE_MAX_X_CM, hasRightOcc ? occAbsX - 1.5 : Number.POSITIVE_INFINITY)
        : Math.min(
            BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM,
            screenAbsX - MIN_SCREEN_DISTANCE_CM,
            hasRightOcc ? occAbsX - 1.5 : Number.POSITIVE_INFINITY,
          );
      const clampedLensX = Number(
        (rawMinLensX > rawMaxLensX ? state.lensXCm : Math.max(rawMinLensX, Math.min(rawMaxLensX, nextLensX))).toFixed(1),
      );
      const nextU = Number(Math.max(MIN_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX).toFixed(1));

      let nextState: ModeAState = {
        ...state,
        lensXCm: clampedLensX,
        objectDistanceCm: nextU,
        lensOffsetYCm: nextLensY,
      };

      if (!state.screenRemoved) {
        const maxVForLens = BENCH_SAFE_MAX_X_CM - clampedLensX;
        const nextV = Number(
          Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxVForLens, screenAbsX - clampedLensX)).toFixed(1),
        );
        if (state.autoFocusScreen) {
          const synced = syncAutoFocus(nextState, nextU, state.focalLengthCm, clampedLensX);
          nextState = synced.autoFocusScreen ? synced : { ...synced, screenDistanceCm: nextV };
        } else {
          nextState = { ...nextState, screenDistanceCm: nextV };
        }
      }
      nextState = { ...nextState, rayAnimState: hideRayAnimOnMove(nextState) };

      if (state.occluderMode !== 0) {
        const nextOccX =
          state.occluderMode === 1 && Math.abs(state.occluderXCm) <= 0.05
            ? 0
            : Number(
                clampOccluderXCm({
                  occluderMode: state.occluderMode,
                  occluderXCm: Number((occAbsX - clampedLensX).toFixed(1)),
                  objectDistanceCm: nextU,
                  screenDistanceCm: nextState.screenDistanceCm,
                  screenRemoved: state.screenRemoved,
                  collimatedParallel: state.collimatedParallel,
                  lensXCm: clampedLensX,
                }).toFixed(1),
              );
        nextState = { ...nextState, occluderXCm: nextOccX };
      }
      if (state.occluderMode === 1 && Math.abs(state.occluderXCm) > 0.05 && nextLensY !== state.lensOffsetYCm) {
        nextState = {
          ...nextState,
          occluderOffsetYCm: Number((state.occluderOffsetYCm + (state.lensOffsetYCm - nextLensY)).toFixed(2)),
        };
      }
      return syncAutoFocusShadow(nextState);
    }

    case 'SWITCH_SOURCE': {
      const { nextKey } = action;
      const curKey: ModeASourceKey = state.collimatedParallel ? 'parallel' : state.sourceKind;
      if (nextKey === 'point-bulb' && state.occluderMode === 2) return state;
      if (nextKey === curKey) return state;

      if (state.reversibilitySplitView) {
        if (nextKey === 'parallel') {
          const exited = exitSplitState(state, true);
          return modeAReducer(exited, { type: 'SWITCH_SOURCE', nextKey });
        }
        return {
          ...state,
          sourceKind: nextKey,
          collimatedParallel: false,
          sourceOffsetYCm: nextKey === 'point-bulb' ? state.lensOffsetYCm : 0,
        };
      }

      if (state.occluderMode === 2 && nextKey !== 'parallel') {
        const nextActivePreset =
          state.activeOccPreset === 'B3' ? (state.occluderXCm <= 0 ? 'B1' : 'B2') : state.activeOccPreset;
        const clampedOccX = Number(
          clampOccluderXCm({
            occluderMode: 2,
            occluderXCm: state.occluderXCm,
            objectDistanceCm: state.objectDistanceCm,
            screenDistanceCm: state.screenDistanceCm,
            screenRemoved: state.screenRemoved,
            collimatedParallel: false,
            lensXCm: state.lensXCm,
          }).toFixed(1),
        );
        return {
          ...state,
          sourceKind: nextKey,
          collimatedParallel: false,
          showLightCone: nextKey === 'uniform-disk' ? state.showLightCone : false,
          sourceOffsetYCm: 0,
          occluderXCm: clampedOccX,
          candleProbeEnabled: false,
          candleProbeAutoScan: false,
          activeOccPreset: nextActivePreset,
          rayAnimState: 'idle',
        };
      }

      const nextSnapshots = {
        ...state.sourceSnapshots,
        [curKey]: captureSourceSnapshot(state),
      };
      const targetSnap = nextSnapshots[nextKey] ?? getDefaultSnapshotForSource(nextKey);
      let nextState = applySourceSnapshotToState(
        { ...state, sourceSnapshots: nextSnapshots },
        nextKey,
        targetSnap,
      );
      if (state.occluderMode !== 0 && !(state.occluderMode === 1 && Math.abs(state.occluderXCm) <= 0.05)) {
        nextState = {
          ...nextState,
          occluderXCm: Number(
            clampOccluderXCm({
              occluderMode: state.occluderMode,
              occluderXCm: state.occluderXCm,
              objectDistanceCm: targetSnap.objectDistanceCm,
              screenDistanceCm: targetSnap.screenDistanceCm,
              screenRemoved: targetSnap.screenRemoved,
              collimatedParallel: nextKey === 'parallel',
              lensXCm: targetSnap.lensXCm,
            }).toFixed(1),
          ),
        };
      }
      return nextState;
    }

    case 'TOGGLE_OCCLUSION_PRESET': {
      const id = action.presetId;
      const targetKey: OcclusionPresetId = id === 'A2' ? 'A' : id;
      let nextState: ModeAState = { ...state, rayAnimState: 'idle' };

      if (state.activeOccPreset && state.occluderMode !== 0) {
        nextState = {
          ...nextState,
          occSnapshots: {
            ...nextState.occSnapshots,
            [state.activeOccPreset]: {
              occluderXCm: state.occluderXCm,
              occluderOffsetYCm: state.occluderOffsetYCm,
            },
          },
        };
      }

      if (state.activeOccPreset === targetKey && state.occluderMode !== 0) {
        return {
          ...nextState,
          occluderMode: 0,
          occluderOffsetYCm: 0,
          activeOccPreset: null,
        };
      }

      const p = OCCLUSION_PRESETS[id];
      if ((id === 'B1' || id === 'B2') && !nextState.reversibilitySplitView && !nextState.collimatedParallel && nextState.sourceKind === 'point-bulb') {
        return nextState;
      }

      if (nextState.reversibilitySplitView) {
        const restoreSnapshot = !((id === 'B1' || id === 'B2') && nextState.preSplitSnapshot?.sourceKind === 'point-bulb');
        nextState = exitSplitState(nextState, restoreSnapshot);
      }
      const saved = nextState.occSnapshots[targetKey];

      if (id === 'B3') {
        const curKey: ModeASourceKey = nextState.collimatedParallel ? 'parallel' : nextState.sourceKind;
        nextState = {
          ...nextState,
          sourceSnapshots: {
            ...nextState.sourceSnapshots,
            [curKey]: captureSourceSnapshot(nextState),
          },
          candleProbeAutoScan: false,
          candleProbeEnabled: false,
          collimatedParallel: true,
          sourceKind: p.sourceKind,
          sourceDiameterCm: p.sourceDiameterCm,
        };
      }

      const nextOccMode: GpuOccluderMode = p.occluderKind === 'half-lens-top' ? 1 : 2;
      const rawOccX = saved ? saved.occluderXCm : p.occluderXCm;
      const clampedOccX = Number(
        clampOccluderXCm({
          occluderMode: nextOccMode,
          occluderXCm: rawOccX,
          objectDistanceCm: nextState.objectDistanceCm,
          screenDistanceCm: nextState.screenDistanceCm,
          screenRemoved: nextState.screenRemoved,
          collimatedParallel: id === 'B3' ? true : nextState.collimatedParallel,
          lensXCm: nextState.lensXCm,
        }).toFixed(1),
      );
      if (nextOccMode === 2) {
        nextState = disableAutoFocusState(nextState);
      }
      return {
        ...nextState,
        occluderMode: nextOccMode,
        occluderXCm: clampedOccX,
        occluderOffsetYCm: saved ? saved.occluderOffsetYCm : 0,
        rayDisplayLevel:
          nextOccMode === 2 && !nextState.collimatedParallel && nextState.rayDisplayLevel === 5
            ? 2
            : nextState.rayDisplayLevel,
        showBlindZone: id === 'A' || id === 'A2' ? true : nextState.showBlindZone,
        candleProbeEnabled: nextOccMode === 2 ? false : nextState.candleProbeEnabled,
        candleProbeAutoScan: nextOccMode === 2 ? false : nextState.candleProbeAutoScan,
        activeOccPreset: targetKey,
        reversibilityGhostXCm: null,
      };
    }

    case 'CLEAR_OCCLUSION':
      return {
        ...state,
        occluderMode: 0,
        occluderOffsetYCm: 0,
        activeOccPreset: null,
        autoFocusShadow: false,
      };

    case 'SET_OCCLUDER_X':
      return syncAutoFocusShadow({ ...state, occluderXCm: action.xCm });

    case 'SET_OCCLUDER_OFFSET_Y':
      return syncAutoFocusShadow({ ...state, occluderOffsetYCm: action.offsetYCm });

    case 'SET_OCCLUDER_CARD_SIZE': {
      const nextSize = Number(
        Math.max(MIN_OCCLUDER_CARD_SIZE_CM, Math.min(MAX_OCCLUDER_CARD_SIZE_CM, action.sizeCm)).toFixed(1),
      );
      if (nextSize === state.occluderCardSizeCm) return state;
      return {
        ...state,
        occluderOffsetYCm: Number(
          (state.occluderOffsetYCm + (state.occluderCardSizeCm - nextSize) * 0.5).toFixed(2),
        ),
        occluderCardSizeCm: nextSize,
      };
    }

    case 'TOGGLE_BLIND_ZONE':
      return { ...state, showBlindZone: !state.showBlindZone };

    case 'TOGGLE_UMBRA_ZONE':
      return { ...state, showUmbraZone: !state.showUmbraZone };

    case 'TOGGLE_AXIS_AND_FOCAL':
      return { ...state, showAxisAndFocal: !state.showAxisAndFocal };

    case 'SET_RAY_LEVEL':
      return { ...state, rayAnimState: 'idle', rayDisplayLevel: action.level };

    case 'TOGGLE_LIGHT_CONE':
      return { ...state, showLightCone: !state.showLightCone };

    case 'TOGGLE_SPATIAL_IMAGE':
      return { ...state, showSpatialImage: !state.showSpatialImage };

    case 'TOGGLE_SPATIAL_SILHOUETTE':
      return { ...state, showSpatialSilhouette: !state.showSpatialSilhouette };

    case 'PLAY_RAY_ANIM': {
      const derived = selectModeADerived(state);
      if (!derived.canPlayRayAnim) return state;
      return {
        ...state,
        rayDisplayLevel: state.rayDisplayLevel === 0 ? 1 : state.rayDisplayLevel,
        rayAnimState: 'playing',
        rayAnimNonce: state.rayAnimNonce + 1,
      };
    }

    case 'COMPLETE_RAY_ANIM':
      return state.rayAnimState === 'playing' ? { ...state, rayAnimState: 'done' } : state;

    case 'SELECT_SCREEN_MATERIAL': {
      const maxLensWithScreen = BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM;
      const safeLensX = Number(Math.min(maxLensWithScreen, state.lensXCm).toFixed(1));
      const maxSafeV = BENCH_SAFE_MAX_X_CM - safeLensX;
      const safeV = Number(
        Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxSafeV, state.screenDistanceCm)).toFixed(1),
      );
      return {
        ...state,
        lensXCm: safeLensX,
        screenDistanceCm: safeV,
        screenMaterial: action.material,
        screenRemoved: false,
      };
    }

    case 'REMOVE_SCREEN':
      return {
        ...disableAutoFocusState(state),
        screenRemoved: true,
      };

    case 'SNAP_SCREEN_TO_REAL_IMAGE': {
      const baseState = disableAutoFocusState(state);
      const maxLensWithScreen = BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM;
      const safeLensX =
        baseState.screenRemoved && baseState.lensXCm > maxLensWithScreen
          ? Number(maxLensWithScreen.toFixed(1))
          : baseState.lensXCm;
      let nextState: ModeAState = { ...baseState, lensXCm: safeLensX, screenRemoved: false };
      let effectiveU = Math.max(
        MIN_OBJECT_DISTANCE_CM,
        Math.min(safeLensX - BENCH_SAFE_MIN_X_CM, state.objectDistanceCm),
      );
      if (effectiveU !== state.objectDistanceCm) {
        nextState = { ...nextState, objectDistanceCm: Number(effectiveU.toFixed(2)) };
      }
      if (action.overrideU !== undefined && Number.isFinite(action.overrideU)) {
        const derived = selectModeADerived(state);
        const minAllowed = state.reversibilitySplitView
          ? computeSplitMinRealU(state.focalLengthCm)
          : state.occluderMode !== 0 && derived.effectiveOccXCm < -0.05 && !state.collimatedParallel
            ? Math.max(MIN_OBJECT_DISTANCE_CM, -derived.effectiveOccXCm + 1.5)
            : MIN_OBJECT_DISTANCE_CM;
        const maxAllowed = !state.reversibilitySplitView
          ? Math.max(minAllowed, safeLensX - BENCH_SAFE_MIN_X_CM)
          : MAX_OBJECT_DISTANCE_CM;
        effectiveU = Number(Math.max(minAllowed, Math.min(maxAllowed, action.overrideU)).toFixed(2));
        nextState = { ...nextState, objectDistanceCm: effectiveU };
      }

      const activeParaxial = solveThinLensParaxial(
        nextState.focalLengthCm,
        effectiveU,
        nextState.lensOffsetYCm,
        nextState.lensXCm,
      );
      const nextOccXForKey = clampModeAOccluderX(nextState, effectiveU, false);
      const nextKey = `mode-a|${nextState.focalLengthCm}|${effectiveU}|${nextState.lensXCm}|false|${nextState.collimatedParallel}|${nextState.occluderMode}|${nextOccXForKey}`;

      if (activeParaxial.imageType === 'real' && activeParaxial.imageDistanceCm !== null) {
        if (nextState.reversibilitySplitView) {
          nextState = { ...applySplitFromLowerU(nextState, effectiveU), focusLimitNoticeState: null };
        } else {
          const maxAllowedDist = BENCH_SAFE_MAX_X_CM - nextState.lensXCm;
          const vTheory = activeParaxial.imageDistanceCm;
          const exactV = Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vTheory));
          let notice: { key: string; text: string } | null = null;
          if (vTheory < MIN_SCREEN_DISTANCE_CM - 1e-4) {
            notice = { key: nextKey, text: `实像小于光屏最近行程（v = ${vTheory.toFixed(2)} cm）` };
          } else if (vTheory > maxAllowedDist + 1e-4) {
            notice = { key: nextKey, text: `实像超出光屏最远行程（v = ${vTheory.toFixed(1)} cm）` };
          }
          nextState = {
            ...nextState,
            screenDistanceCm: Number(exactV.toFixed(2)),
            focusLimitNoticeState: notice,
          };
        }
        if (activeParaxial.signedMagnification !== null) {
          const srcCenterY =
            nextState.sourceKind === 'candle'
              ? nextState.candleBaseYCm + nextState.waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5
              : nextState.sourceKind === 'f-led'
                ? (nextState.fLedAlign === 'center-axis' ? 0 : F_LED_CENTER_Y_CM) + nextState.sourceOffsetYCm
                : nextState.sourceOffsetYCm;
          const imgCenterY = nextState.lensOffsetYCm + activeParaxial.signedMagnification * (srcCenterY - nextState.lensOffsetYCm);
          nextState = {
            ...nextState,
            screenOffsetYCm: Number(Math.max(-0.7, Math.min(3.5, imgCenterY)).toFixed(2)),
          };
        }
      }
      return nextState;
    }

    case 'SNAP_SCREEN_TO_SHADOW': {
      let nextState = state.reversibilitySplitView ? exitSplitState(state, true) : state;
      const maxLensWithScreen = BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM;
      const safeLensX =
        nextState.screenRemoved && nextState.lensXCm > maxLensWithScreen
          ? Number(maxLensWithScreen.toFixed(1))
          : nextState.lensXCm;
      nextState = { ...nextState, lensXCm: safeLensX, screenRemoved: false };
      const maxAllowedDist = BENCH_SAFE_MAX_X_CM - nextState.lensXCm;
      if (nextState.collimatedParallel) {
        return disableAutoFocusState({
          ...nextState,
          screenDistanceCm: Number(
            Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, 2 * nextState.focalLengthCm)).toFixed(2),
          ),
          screenOffsetYCm: Number(Math.max(-0.7, Math.min(3.5, nextState.lensOffsetYCm)).toFixed(2)),
        });
      }
      const derived = selectModeADerived(nextState);
      const conj = solveSilhouetteConjugate({
        sourceKind: nextState.sourceKind,
        collimatedParallel: nextState.collimatedParallel,
        focalLengthCm: nextState.focalLengthCm,
        objectDistanceCm: nextState.objectDistanceCm,
        lensXCm: nextState.lensXCm,
        lensOffsetYCm: nextState.lensOffsetYCm,
        occluderMode: nextState.occluderMode,
        occluderXCm: derived.effectiveOccXCm,
        occluderOffsetYCm: nextState.occluderOffsetYCm,
        occluderCardSizeCm: nextState.occluderCardSizeCm,
      });
      if (conj !== null && conj.kind === 'real') {
        const vOcc = conj.vOccCm;
        const shadowKey = `mode-a|${nextState.focalLengthCm}|${nextState.objectDistanceCm}|${nextState.lensXCm}|false|${nextState.collimatedParallel}|${nextState.occluderMode}|${derived.effectiveOccXCm}`;
        let shadowNotice: { key: string; text: string } | null = null;
        if (vOcc < MIN_SCREEN_DISTANCE_CM - 1e-4) {
          shadowNotice = { key: shadowKey, text: `剪影实像面小于光屏最近行程（v = ${vOcc.toFixed(2)} cm）` };
        } else if (vOcc > maxAllowedDist + 1e-4) {
          shadowNotice = { key: shadowKey, text: `剪影实像面超出光屏最远行程（v = ${vOcc.toFixed(1)} cm）` };
        }
        return disableAutoFocusState({
          ...nextState,
          screenDistanceCm: Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vOcc)).toFixed(2)),
          screenOffsetYCm: conj.screenCenterYCm,
          focusLimitNoticeState: shadowNotice,
        });
      }
      return nextState;
    }

    case 'TOGGLE_AUTO_FOCUS': {
      const derived = selectModeADerived(state);
      if (!derived.canAutoFocusScreen) return state;
      if (derived.activeAutoFocus) {
        return disableAutoFocusState(state);
      }
      return {
        ...state,
        screenDistanceCm:
          derived.paraxial.imageDistanceCm !== null
            ? Number(derived.paraxial.imageDistanceCm.toFixed(2))
            : state.screenDistanceCm,
        autoFocusScreen: true,
        autoFocusShadow: false,
      };
    }

    case 'TOGGLE_AUTO_FOCUS_SHADOW': {
      const derived = selectModeADerived(state);
      if (!derived.canAutoFocusShadow) return state;
      if (derived.activeAutoFocusShadow) {
        return disableAutoFocusState(state);
      }
      return syncAutoFocusShadow({
        ...state,
        autoFocusScreen: false,
        autoFocusShadow: true,
      });
    }

    case 'DISABLE_AUTO_FOCUS':
      return disableAutoFocusState(state);

    case 'ALIGN_ALL_CENTERS': {
      const next: ModeAState = {
        ...state,
        sourceOffsetYCm: 0,
        lensOffsetYCm: 0,
        screenOffsetYCm: 0,
        occluderOffsetYCm:
          state.occluderMode === 1 ? Number((-state.occluderCardSizeCm * 0.5).toFixed(2)) : 0,
      };
      if (state.sourceKind === 'f-led') {
        return { ...next, fLedAlign: 'center-axis' };
      }
      if (state.sourceKind === 'candle') {
        return {
          ...next,
          candleAlign: 'center-axis',
          candleBaseYCm: Number(-(state.waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5).toFixed(2)),
        };
      }
      return next;
    }

    case 'PLACE_SOURCE_ABOVE_AXIS': {
      if (state.sourceKind === 'candle') {
        return {
          ...state,
          sourceOffsetYCm: 0,
          candleAlign: 'above-axis',
          candleBaseYCm: Number((-state.waxHeightCm).toFixed(2)),
        };
      }
      return { ...state, sourceOffsetYCm: 0, fLedAlign: 'above-axis' };
    }

    case 'ENTER_REVERSIBILITY_SPLIT': {
      if (state.reversibilitySplitView) return state;
      const preSnap: ModeAPreSplitSnapshot = {
        focalLengthCm: state.focalLengthCm,
        lensXCm: state.lensXCm,
        objectDistanceCm: state.objectDistanceCm,
        screenDistanceCm: state.screenDistanceCm,
        sourceKind: state.sourceKind,
        fLedAlign: state.fLedAlign,
        candleAlign: state.candleAlign,
        sourceDiameterCm: state.sourceDiameterCm,
        sourceOffsetYCm: state.sourceOffsetYCm,
        collimatedParallel: state.collimatedParallel,
        screenMaterial: state.screenMaterial,
        screenRemoved: state.screenRemoved,
        showSpatialImage: state.showSpatialImage,
        showSpatialSilhouette: state.showSpatialSilhouette,
        occluderMode: state.occluderMode,
        occluderXCm: state.occluderXCm,
        occluderOffsetYCm: state.occluderOffsetYCm,
        activeOccPreset: state.activeOccPreset,
        rayDisplayLevel: state.rayDisplayLevel,
        showLightCone: state.showLightCone,
        showBlindZone: state.showBlindZone,
        showUmbraZone: state.showUmbraZone,
        candleBaseYCm: state.candleBaseYCm,
        waxHeightCm: state.waxHeightCm,
        lensOffsetYCm: state.lensOffsetYCm,
        screenOffsetYCm: state.screenOffsetYCm,
      };
      const base = disableAutoFocusState({
        ...state,
        preSplitSnapshot: preSnap,
        reversibilitySplitView: true,
        lowerReverseRays: false,
        focalLengthCm: 10,
        lensXCm: 0,
        sourceKind: 'candle',
        fLedAlign: 'center-axis',
        candleAlign: 'center-axis',
        sourceDiameterCm: 12,
        sourceOffsetYCm: 0,
        collimatedParallel: false,
        screenMaterial: 'black-matte',
        screenRemoved: false,
        showSpatialImage: true,
        showSpatialSilhouette: false,
        occluderMode: 0,
        occluderXCm: -15,
        occluderOffsetYCm: 0,
        activeOccPreset: null,
        rayDisplayLevel: 1,
        showLightCone: false,
        showBlindZone: true,
        showUmbraZone: true,
        candleBaseYCm: CANDLE_CENTER_AXIS_BASE_Y_CM,
        waxHeightCm: CANDLE_DEFAULT_WAX_HEIGHT_CM,
        lensOffsetYCm: 0,
        screenOffsetYCm: 0,
        rayAnimState: 'idle',
      });
      return applySplitFromLowerU(base, 25, 10);
    }

    case 'EXIT_REVERSIBILITY_SPLIT':
      return exitSplitState(state, action.restoreSnapshot ?? true);

    case 'TOGGLE_LOWER_REVERSE_RAYS': {
      const next = !state.lowerReverseRays;
      return {
        ...state,
        lowerReverseRays: next,
        rayDisplayLevel: next && state.rayDisplayLevel === 0 ? 1 : state.rayDisplayLevel,
      };
    }

    case 'SET_CANDLE_PROBE_ENABLED':
      return {
        ...state,
        candleProbeEnabled: action.enabled,
        candleProbeAutoScan: action.enabled ? state.candleProbeAutoScan : false,
        rayDisplayLevel: action.enabled && state.rayDisplayLevel === 0 ? 2 : state.rayDisplayLevel,
        rayAnimState: action.enabled ? 'idle' : state.rayAnimState,
      };

    case 'SET_CANDLE_PROBE_FRAC':
      return {
        ...state,
        candleProbeFrac: action.frac,
        candleProbeAutoScan: action.stopAutoScan ? false : state.candleProbeAutoScan,
      };

    case 'TOGGLE_CANDLE_PROBE_AUTO_SCAN':
      return { ...state, candleProbeAutoScan: !state.candleProbeAutoScan };

    case 'CLEAR_GHOST':
      return { ...state, reversibilityGhostXCm: null };

    case 'APPLY_DIRECTOR_PATCH': {
      const { patch } = action;
      let nextState =
        patch.collimatedParallel === true && state.reversibilitySplitView
          ? exitSplitState(state, true)
          : state;
      const nextF =
        typeof patch.focalLengthCm === 'number'
          ? Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, patch.focalLengthCm))
          : nextState.focalLengthCm;
      const willStaySplit = nextState.reversibilitySplitView && patch.collimatedParallel !== true;
      const nextCollimated =
        typeof patch.collimatedParallel === 'boolean' ? patch.collimatedParallel : nextState.collimatedParallel;
      const nextOccMode =
        typeof patch.occluderMode === 'number' ? patch.occluderMode : nextState.occluderMode;

      let nextU = nextState.objectDistanceCm;
      if (typeof patch.focalLengthCm === 'number') {
        nextState = { ...nextState, focalLengthCm: nextF };
      }
      if (typeof patch.objectDistanceCm === 'number') {
        if (willStaySplit) {
          nextState = applySplitFromLowerU(nextState, patch.objectDistanceCm, nextF);
          nextU = nextState.objectDistanceCm;
        } else {
          nextU = patch.objectDistanceCm;
          nextState = { ...nextState, objectDistanceCm: nextU };
        }
      } else if (typeof patch.focalLengthCm === 'number' && willStaySplit) {
        nextState = applySplitFromLowerU(nextState, nextState.objectDistanceCm, nextF);
      }

      if (typeof patch.screenDistanceCm === 'number' && !willStaySplit) {
        nextState = {
          ...disableAutoFocusState(nextState),
          screenDistanceCm: patch.screenDistanceCm,
          screenRemoved: false,
        };
      } else if (
        !willStaySplit &&
        (typeof patch.focalLengthCm === 'number' || typeof patch.objectDistanceCm === 'number')
      ) {
        const nextSourceKind = typeof patch.sourceKind === 'string' ? patch.sourceKind : nextState.sourceKind;
        if (nextCollimated || (nextOccMode === 2 && nextSourceKind === 'uniform-disk')) {
          nextState = disableAutoFocusState(nextState);
        } else {
          nextState = syncAutoFocus(nextState, nextU, nextF, nextState.lensXCm, {
            collimatedParallel: nextCollimated,
            occluderMode: nextOccMode,
            sourceKind: nextSourceKind,
          });
        }
      }

      if (typeof patch.sourceKind === 'string') {
        nextState = { ...nextState, sourceKind: patch.sourceKind };
      }
      if (typeof patch.screenMaterial === 'string') {
        nextState = { ...nextState, screenMaterial: patch.screenMaterial, screenRemoved: false };
      }
      if (typeof patch.occluderMode === 'number') {
        if (patch.occluderMode === 2 && nextState.sourceKind === 'uniform-disk') {
          nextState = disableAutoFocusState(nextState);
        }
        nextState = {
          ...nextState,
          occluderMode: patch.occluderMode,
          activeOccPreset: patch.occluderMode === 0 ? null : nextState.activeOccPreset,
        };
      }
      if (typeof patch.occluderXCm === 'number') {
        nextState = { ...nextState, occluderXCm: patch.occluderXCm };
      } else if (nextState.occluderMode !== 0) {
        nextState = { ...nextState, occluderXCm: clampModeAOccluderX(nextState) };
      }
      if (typeof patch.rayDisplayLevel === 'number') {
        const lvl = patch.rayDisplayLevel;
        if (lvl === 3) {
          nextState = { ...nextState, rayDisplayLevel: 0, showLightCone: true };
        } else if (lvl === 4) {
          nextState = { ...nextState, rayDisplayLevel: 1, showLightCone: true };
        } else {
          nextState = { ...nextState, rayDisplayLevel: lvl, showLightCone: false };
        }
      }
      if (typeof patch.collimatedParallel === 'boolean') {
        if (patch.collimatedParallel) {
          nextState = disableAutoFocusState(nextState);
        }
        nextState = { ...nextState, collimatedParallel: patch.collimatedParallel };
      }
      return nextState;
    }

    case 'RESET_ALL': {
      const curKey: ModeASourceKey = state.collimatedParallel ? 'parallel' : state.sourceKind;
      const defSnap = getDefaultSnapshotForSource(curKey);
      const cleared: ModeAState = {
        ...state,
        occSnapshots: {},
        sourceSnapshots: { [curKey]: defSnap },
        occluderMode: 0,
        occluderXCm: -15,
        occluderOffsetYCm: 0,
        occluderCardSizeCm: DEFAULT_OCCLUDER_CARD_SIZE_CM,
        activeOccPreset: null,
        reversibilitySplitView: false,
        reversibilityGhostXCm: null,
        lowerReverseRays: false,
        preSplitSnapshot: null,
        focusLimitNoticeState: null,
      };
      return applySourceSnapshotToState(cleared, curKey, defSnap);
    }
  }
}
