import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import { isPointBulbOccluderConflict } from './modeAContract';
import { applyModeADirectorPatch } from './applyModeADirectorPatch';
import { selectModeADerived, type ModeADerived } from './modeADerived';
import {
  handleSnapScreenToRealImage,
  handleSnapScreenToShadow,
} from './modeAFocusHandlers';
import {
  applySplitFromLowerU,
  applySplitFromUpperU,
  enterReversibilitySplit,
  exitSplitState,
} from './modeAReversibility';
export { selectModeADerived, type ModeADerived };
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
  DEFAULT_OCCLUDER_CARD_SIZE_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_OCCLUDER_CARD_SIZE_CM,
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
  occluderCardSizeCm: number;
  activeOccPreset: OcclusionPresetId | null;
  oneShapeRayTarget: 'silhouette' | 'source';
  autoFocusScreen: boolean;
  autoFocusShadow: boolean;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  showBlindZone: boolean;
  showUmbraZone: boolean;
  showAxisAndFocal: boolean;
  candleBaseYCm: number;
  waxHeightCm: number;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
}

export interface ModeASplitViewSnapshot {
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  sourceKind: SourceKind;
  fLedAlign: FLedAlignmentMode;
  candleAlign: FLedAlignmentMode;
  sourceOffsetYCm: number;
  screenMaterial: ScreenMaterialKind;
  showSpatialImage: boolean;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  showAxisAndFocal: boolean;
  candleBaseYCm: number;
  waxHeightCm: number;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  lowerReverseRays: boolean;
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
  oneShapeRayTarget: 'silhouette' | 'source';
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
  preB3SourceKey: ModeASourceKey | null;
  reversibilityGhostXCm: number | null;
  reversibilitySplitView: boolean;
  lowerReverseRays: boolean;
  preSplitSnapshot: ModeAPreSplitSnapshot | null;
  lastSplitSnapshot: ModeASplitViewSnapshot | null;
}

export interface ModeAInitialInput {
  focalLengthCm: number;
  lensXCm?: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  sourceKind: SourceKind;
  collimatedParallel?: boolean;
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
    showAxisAndFocal: init.sourceKind !== 'f-led',
    sourceKind: init.sourceKind,
    sourceDiameterCm: 12,
    sourceOffsetYCm: 0,
    collimatedParallel: init.collimatedParallel ?? false,
    screenMaterial: init.screenMaterial,
    screenRemoved: init.screenRemoved,
    focusLimitNoticeState: null,
    showSpatialImage: true,
    showSpatialSilhouette: false,
    oneShapeRayTarget: 'silhouette',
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
    preB3SourceKey: null,
    reversibilityGhostXCm: null,
    reversibilitySplitView: false,
    lowerReverseRays: false,
    preSplitSnapshot: null,
    lastSplitSnapshot: null,
  };
}

function clampModeAOccluderX(s: ModeAState, objectDistanceCm = s.objectDistanceCm, screenRemoved = s.screenRemoved, screenDistanceCm = s.screenDistanceCm, collimatedParallel = s.collimatedParallel, lensXCm = s.lensXCm): number {
  return clampOccluderXCm({ occluderMode: s.occluderMode, occluderXCm: s.occluderXCm, objectDistanceCm, screenDistanceCm, screenRemoved, collimatedParallel, lensXCm });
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
  | { type: 'TOGGLE_ONE_SHAPE_RAY_TARGET' }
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
    showAxisAndFocal: s.showAxisAndFocal,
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
    showAxisAndFocal: snap.showAxisAndFocal,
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
      if (!Number.isFinite(action.objectDistanceCm)) return state;
      const maxU = Math.max(MIN_OBJECT_DISTANCE_CM, state.lensXCm - BENCH_SAFE_MIN_X_CM);
      const nextU = Number(
        Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(maxU, action.objectDistanceCm)).toFixed(2),
      );
      const nextOccX = moved.occluderMode !== 0 ? clampModeAOccluderX(moved, nextU) : moved.occluderXCm;
      return syncAutoFocus({ ...moved, objectDistanceCm: nextU, occluderXCm: nextOccX }, nextU, state.focalLengthCm);
    }

    case 'SET_SCREEN_DISTANCE': {
      if (state.reversibilitySplitView) {
        return applySplitFromUpperU(state, action.screenDistanceCm);
      }
      if (!Number.isFinite(action.screenDistanceCm)) return state;
      const maxScreenDist = Math.max(MIN_SCREEN_DISTANCE_CM, BENCH_SAFE_MAX_X_CM - state.lensXCm);
      const nextScreenDist = Number(
        Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxScreenDist, action.screenDistanceCm)).toFixed(2),
      );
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
            clampedLensX + nextV > BENCH_MAX_X_CM;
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
        state.collimatedParallel ? BENCH_SAFE_MIN_X_CM : BENCH_SAFE_MIN_X_CM + MIN_OBJECT_DISTANCE_CM,
        state.collimatedParallel ? BENCH_SAFE_MIN_X_CM : sourceAbsX + MIN_OBJECT_DISTANCE_CM,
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
      const nextU = state.collimatedParallel
        ? state.objectDistanceCm
        : Number(Math.max(MIN_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX).toFixed(1));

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
      if (nextKey === 'point-bulb' && isPointBulbOccluderConflict('point-bulb', false, state.occluderMode)) {
        return state;
      }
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
      if (state.occluderMode === 2 && nextKey !== 'parallel') {
        const nextActivePreset =
          state.activeOccPreset === 'B3' ? (state.occluderXCm <= 0 ? 'B1' : 'B2') : state.activeOccPreset;
        nextState = {
          ...nextState,
          showLightCone: nextKey === 'uniform-disk',
          rayDisplayLevel:
            nextKey === 'uniform-disk' && nextState.rayDisplayLevel === 0 ? 1 : nextState.rayDisplayLevel,
          screenRemoved:
            nextKey === 'f-led' || nextKey === 'candle' ? false : nextState.screenRemoved,
          candleProbeEnabled: false,
          candleProbeAutoScan: false,
          activeOccPreset: nextActivePreset,
        };
      }
      if (state.occluderMode === 1 && nextKey === 'uniform-disk') {
        nextState = {
          ...nextState,
          showLightCone: true,
        };
      }
      if (
        state.occluderMode !== 0 &&
        (nextKey === 'f-led' || nextKey === 'candle') &&
        nextState.screenRemoved
      ) {
        nextState = { ...nextState, screenRemoved: false };
      }
      if (state.occluderMode !== 0 && !(state.occluderMode === 1 && Math.abs(state.occluderXCm) <= 0.05)) {
        nextState = {
          ...nextState,
          occluderXCm: Number(
            clampOccluderXCm({
              occluderMode: state.occluderMode,
              occluderXCm: state.occluderXCm,
              objectDistanceCm: nextState.objectDistanceCm,
              screenDistanceCm: nextState.screenDistanceCm,
              screenRemoved: nextState.screenRemoved,
              collimatedParallel: nextKey === 'parallel',
              lensXCm: nextState.lensXCm,
            }).toFixed(1),
          ),
        };
      }
      if (nextKey !== 'parallel' && nextState.preB3SourceKey !== null) {
        nextState = { ...nextState, preB3SourceKey: null };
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
        if (targetKey === 'B3' && nextState.preB3SourceKey && nextState.collimatedParallel) {
          const restoreKey = nextState.preB3SourceKey;
          const restoreSnap = nextState.sourceSnapshots[restoreKey] ?? getDefaultSnapshotForSource(restoreKey);
          return applySourceSnapshotToState(
            {
              ...nextState,
              occluderMode: 0,
              occluderOffsetYCm: 0,
              activeOccPreset: null,
              preB3SourceKey: null,
            },
            restoreKey,
            restoreSnap,
          );
        }
        return {
          ...nextState,
          occluderMode: 0,
          occluderOffsetYCm: 0,
          activeOccPreset: null,
          preB3SourceKey: targetKey === 'B3' ? null : nextState.preB3SourceKey,
        };
      }

      const p = OCCLUSION_PRESETS[id];
      if (
        !nextState.reversibilitySplitView &&
        isPointBulbOccluderConflict(
          nextState.sourceKind,
          nextState.collimatedParallel,
          p.occluderKind === 'half-lens-top' ? 1 : 2,
        )
      ) {
        return nextState;
      }

      if (nextState.reversibilitySplitView) {
        const restoreSnapshot = !((id === 'A' || id === 'A2' || id === 'B1' || id === 'B2') && nextState.preSplitSnapshot?.sourceKind === 'point-bulb');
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
          preB3SourceKey: !nextState.collimatedParallel ? curKey : nextState.preB3SourceKey,
          candleProbeAutoScan: false,
          candleProbeEnabled: false,
          collimatedParallel: true,
          sourceKind: p.sourceKind,
          sourceDiameterCm: p.sourceDiameterCm,
        };
      }

      const nextOccMode: GpuOccluderMode = p.occluderKind === 'half-lens-top' ? 1 : 2;
      const rawOccX = saved ? saved.occluderXCm : p.occluderXCm;
      if (nextOccMode === 2) {
        nextState = disableAutoFocusState(nextState);
      }
      const isLampSource =
        !nextState.collimatedParallel &&
        (nextState.sourceKind === 'f-led' || nextState.sourceKind === 'candle');
      const isBacklightSource =
        !nextState.collimatedParallel && nextState.sourceKind === 'uniform-disk';
      const nextScreenRemoved = isLampSource && !saved ? false : nextState.screenRemoved;
      const clampedOccX = Number(
        clampOccluderXCm({
          occluderMode: nextOccMode,
          occluderXCm: rawOccX,
          objectDistanceCm: nextState.objectDistanceCm,
          screenDistanceCm: nextState.screenDistanceCm,
          screenRemoved: nextScreenRemoved,
          collimatedParallel: id === 'B3' ? true : nextState.collimatedParallel,
          lensXCm: nextState.lensXCm,
        }).toFixed(1),
      );
      return {
        ...nextState,
        occluderMode: nextOccMode,
        occluderXCm: clampedOccX,
        occluderOffsetYCm: saved ? saved.occluderOffsetYCm : 0,
        screenRemoved: nextScreenRemoved,
        showLightCone:
          isBacklightSource && (nextOccMode === 1 || nextOccMode === 2)
            ? true
            : nextState.showLightCone,
        rayDisplayLevel:
          nextOccMode === 2 && !nextState.collimatedParallel && nextState.rayDisplayLevel === 5
            ? 2
            : isBacklightSource && nextOccMode === 1
              ? 0
              : isBacklightSource && nextOccMode === 2 && nextState.rayDisplayLevel === 0
                ? 1
                : nextState.rayDisplayLevel,
        showBlindZone: id === 'A' || id === 'A2' ? true : nextState.showBlindZone,
        candleProbeEnabled: nextOccMode === 2 ? false : nextState.candleProbeEnabled,
        candleProbeAutoScan: nextOccMode === 2 ? false : nextState.candleProbeAutoScan,
        activeOccPreset: targetKey,
        preB3SourceKey: id === 'B3' ? nextState.preB3SourceKey : null,
        reversibilityGhostXCm: null,
      };
    }

    case 'CLEAR_OCCLUSION':
      if (state.activeOccPreset === 'B3' && state.preB3SourceKey && state.collimatedParallel) {
        const restoreKey = state.preB3SourceKey;
        const restoreSnap = state.sourceSnapshots[restoreKey] ?? getDefaultSnapshotForSource(restoreKey);
        return applySourceSnapshotToState(
          {
            ...state,
            occluderMode: 0,
            occluderOffsetYCm: 0,
            activeOccPreset: null,
            autoFocusShadow: false,
            preB3SourceKey: null,
          },
          restoreKey,
          restoreSnap,
        );
      }
      return {
        ...state,
        occluderMode: 0,
        occluderOffsetYCm: 0,
        activeOccPreset: null,
        autoFocusShadow: false,
        preB3SourceKey: null,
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

    case 'SET_RAY_LEVEL': {
      return {
        ...state,
        rayAnimState: 'idle',
        rayDisplayLevel: action.level,
      };
    }

    case 'TOGGLE_LIGHT_CONE':
      return { ...state, showLightCone: !state.showLightCone };

    case 'TOGGLE_SPATIAL_IMAGE':
      return { ...state, showSpatialImage: !state.showSpatialImage };

    case 'TOGGLE_SPATIAL_SILHOUETTE':
      return { ...state, showSpatialSilhouette: !state.showSpatialSilhouette };

    case 'TOGGLE_ONE_SHAPE_RAY_TARGET':
      return {
        ...state,
        oneShapeRayTarget: state.oneShapeRayTarget === 'silhouette' ? 'source' : 'silhouette',
      };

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
      const nextOccX =
        !state.reversibilitySplitView && state.occluderMode === 2
          ? Number(
              clampModeAOccluderX(
                { ...state, lensXCm: safeLensX },
                state.objectDistanceCm,
                false,
                safeV,
              ).toFixed(1),
            )
          : !state.reversibilitySplitView && state.occluderMode === 1 && state.occluderXCm > safeV - 1.5
            ? Number(Math.max(0, safeV - 1.5).toFixed(1))
            : state.occluderXCm;
      return {
        ...state,
        lensXCm: safeLensX,
        screenDistanceCm: safeV,
        occluderXCm: nextOccX,
        screenMaterial: action.material,
        screenRemoved: false,
      };
    }

    case 'REMOVE_SCREEN':
      return {
        ...disableAutoFocusState(state),
        screenRemoved: true,
      };

    case 'SNAP_SCREEN_TO_REAL_IMAGE':
      return handleSnapScreenToRealImage(state, action.overrideU, {
        selectDerived: selectModeADerived,
        disableAutoFocusState,
        syncAutoFocusShadow,
        applySplitFromLowerU,
        exitSplitState,
        clampModeAOccluderX,
      });

    case 'SNAP_SCREEN_TO_SHADOW':
      return handleSnapScreenToShadow(state, {
        selectDerived: selectModeADerived,
        disableAutoFocusState,
        syncAutoFocusShadow,
        applySplitFromLowerU,
        exitSplitState,
        clampModeAOccluderX,
      });

    case 'TOGGLE_AUTO_FOCUS': {
      const derived = selectModeADerived(state);
      if (!derived.canAutoFocusScreen) return state;
      if (derived.activeAutoFocus) {
        return disableAutoFocusState(state);
      }
      const nextScreenDist =
        derived.paraxial.imageDistanceCm !== null
          ? Number(derived.paraxial.imageDistanceCm.toFixed(2))
          : state.screenDistanceCm;
      const nextOccX =
        state.occluderMode === 2
          ? Number(
              clampModeAOccluderX(
                state,
                state.objectDistanceCm,
                state.screenRemoved,
                nextScreenDist,
              ).toFixed(1),
            )
          : state.occluderMode === 1 && !state.screenRemoved && state.occluderXCm > nextScreenDist - 1.5
            ? Number(Math.max(0, nextScreenDist - 1.5).toFixed(1))
            : state.occluderXCm;
      return {
        ...state,
        screenDistanceCm: nextScreenDist,
        occluderXCm: nextOccX,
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

    case 'ENTER_REVERSIBILITY_SPLIT':
      return enterReversibilitySplit(state, disableAutoFocusState);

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

    case 'APPLY_DIRECTOR_PATCH':
      return applyModeADirectorPatch(state, action.patch, {
        exitSplitState,
        applySplitFromLowerU,
        disableAutoFocusState,
        syncAutoFocus,
        clampModeAOccluderX,
      });

    case 'RESET_ALL': {
      const curKey: ModeASourceKey = state.collimatedParallel ? 'parallel' : state.sourceKind;
      const defSnap = getDefaultSnapshotForSource(curKey);
      const cleared: ModeAState = {
        ...state,
        occSnapshots: {},
        sourceSnapshots: { [curKey]: defSnap },
        preB3SourceKey: null,
        occluderMode: 0,
        occluderXCm: -15,
        occluderOffsetYCm: 0,
        occluderCardSizeCm: DEFAULT_OCCLUDER_CARD_SIZE_CM,
        activeOccPreset: null,
        reversibilitySplitView: false,
        reversibilityGhostXCm: null,
        lowerReverseRays: false,
        preSplitSnapshot: null,
        lastSplitSnapshot: null,
        oneShapeRayTarget: 'silhouette',
        focusLimitNoticeState: null,
      };
      return applySourceSnapshotToState(cleared, curKey, defSnap);
    }
  }
}
