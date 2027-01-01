import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
} from '../../domain/optics/presets';
import { isPointBulbOccluderConflict } from './modeAContract';
import type { ModeAAction, ModeAState } from './modeAReducer';

export type ModeADirectorPatch = Extract<ModeAAction, { type: 'APPLY_DIRECTOR_PATCH' }>['patch'];

export interface ModeADirectorPatchHelpers {
  readonly exitSplitState: (state: ModeAState, restoreSnapshot: boolean) => ModeAState;
  readonly applySplitFromLowerU: (state: ModeAState, rawLowerU: number, focalLengthCm: number) => ModeAState;
  readonly disableAutoFocusState: (state: ModeAState) => ModeAState;
  readonly syncAutoFocus: (
    state: ModeAState,
    uCm: number,
    fCm: number,
    lensXCm: number,
    overrides?: {
      collimatedParallel?: boolean;
      occluderMode?: ModeAState['occluderMode'];
      sourceKind?: ModeAState['sourceKind'];
    },
  ) => ModeAState;
  readonly clampModeAOccluderX: (state: ModeAState) => number;
}

/**
 * Pure handler for `APPLY_DIRECTOR_PATCH` (used by `useSceneDirector` automation & URL/preset bridges).
 * Enforces optical-rail bounds for `objectDistanceCm` / `screenDistanceCm`, clamps `occluderXCm`
 * even when explicitly supplied, and guards against the illegal `point-bulb + occluderMode=2` combination.
 */
export function applyModeADirectorPatch(
  state: ModeAState,
  patch: ModeADirectorPatch,
  helpers: ModeADirectorPatchHelpers,
): ModeAState {
  const { exitSplitState, applySplitFromLowerU, disableAutoFocusState, syncAutoFocus, clampModeAOccluderX } = helpers;

  let nextState =
    patch.collimatedParallel === true && state.reversibilitySplitView
      ? exitSplitState(state, true)
      : state;
  const hasFiniteF = typeof patch.focalLengthCm === 'number' && Number.isFinite(patch.focalLengthCm);
  const hasFiniteU = typeof patch.objectDistanceCm === 'number' && Number.isFinite(patch.objectDistanceCm);
  const hasFiniteScreen = typeof patch.screenDistanceCm === 'number' && Number.isFinite(patch.screenDistanceCm);
  const hasFiniteOccX = typeof patch.occluderXCm === 'number' && Number.isFinite(patch.occluderXCm);

  const nextF = hasFiniteF
    ? Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, patch.focalLengthCm!))
    : nextState.focalLengthCm;
  const willStaySplit = nextState.reversibilitySplitView && patch.collimatedParallel !== true;
  const nextCollimated =
    typeof patch.collimatedParallel === 'boolean' ? patch.collimatedParallel : nextState.collimatedParallel;
  const nextSourceKindPreview = typeof patch.sourceKind === 'string' ? patch.sourceKind : nextState.sourceKind;
  const rawNextOccMode =
    typeof patch.occluderMode === 'number' ? patch.occluderMode : nextState.occluderMode;
  const nextOccMode = isPointBulbOccluderConflict(nextSourceKindPreview, nextCollimated, rawNextOccMode)
    ? 0
    : rawNextOccMode;

  const maxRailU = Math.min(MAX_OBJECT_DISTANCE_CM, nextState.lensXCm - BENCH_SAFE_MIN_X_CM);
  const maxRailScreen = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_SAFE_MAX_X_CM - nextState.lensXCm);

  let nextU = nextState.objectDistanceCm;
  if (hasFiniteF) {
    nextState = { ...nextState, focalLengthCm: nextF };
  }
  if (hasFiniteU) {
    const rawOccXForMinU =
      typeof patch.occluderXCm === 'number' && Number.isFinite(patch.occluderXCm)
        ? patch.occluderXCm
        : nextState.occluderXCm;
    const minRailOccX = BENCH_SAFE_MIN_X_CM - nextState.lensXCm + 1.5;
    const occXForMinU = Math.max(minRailOccX, rawOccXForMinU);
    const minSafeU =
      !willStaySplit && !nextCollimated && nextOccMode !== 0 && occXForMinU < -0.05
        ? Math.min(maxRailU, Math.max(MIN_OBJECT_DISTANCE_CM, Number((-occXForMinU + 1.5).toFixed(1))))
        : MIN_OBJECT_DISTANCE_CM;
    const clampedU = Math.max(minSafeU, Math.min(maxRailU, patch.objectDistanceCm!));
    if (willStaySplit) {
      nextState = applySplitFromLowerU(nextState, clampedU, nextF);
      nextU = nextState.objectDistanceCm;
    } else {
      nextU = clampedU;
      nextState = { ...nextState, objectDistanceCm: nextU };
    }
  } else if (hasFiniteF && willStaySplit) {
    nextState = applySplitFromLowerU(nextState, nextState.objectDistanceCm, nextF);
  }

  if (hasFiniteScreen && !willStaySplit) {
    const clampedScreen = Math.max(
      MIN_SCREEN_DISTANCE_CM,
      Math.min(maxRailScreen, patch.screenDistanceCm!),
    );
    nextState = {
      ...disableAutoFocusState(nextState),
      screenDistanceCm: clampedScreen,
      screenRemoved: false,
    };
  } else if (!willStaySplit && (hasFiniteF || hasFiniteU)) {
    if (nextCollimated || (nextOccMode === 2 && nextSourceKindPreview === 'uniform-disk')) {
      nextState = disableAutoFocusState(nextState);
    } else {
      nextState = syncAutoFocus(nextState, nextU, nextF, nextState.lensXCm, {
        collimatedParallel: nextCollimated,
        occluderMode: nextOccMode,
        sourceKind: nextSourceKindPreview,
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
    if (nextOccMode === 2 && nextState.sourceKind === 'uniform-disk') {
      nextState = disableAutoFocusState(nextState);
    }
    const nextOccPreset =
      nextOccMode === 0
        ? null
        : nextOccMode !== state.occluderMode
          ? nextOccMode === 1
            ? 'A'
            : 'B1'
          : nextState.activeOccPreset;
    nextState = {
      ...nextState,
      occluderMode: nextOccMode,
      activeOccPreset: nextOccPreset,
      ...(nextOccMode === 2 ? { candleProbeEnabled: false, candleProbeAutoScan: false } : {}),
    };
  } else if (isPointBulbOccluderConflict(nextState.sourceKind, nextCollimated, nextState.occluderMode)) {
    nextState = {
      ...nextState,
      occluderMode: 0,
      activeOccPreset: null,
    };
  }

  if (hasFiniteOccX) {
    nextState = { ...nextState, occluderXCm: patch.occluderXCm! };
  }
  if (typeof patch.occluderOffsetYCm === 'number' && Number.isFinite(patch.occluderOffsetYCm)) {
    nextState = { ...nextState, occluderOffsetYCm: Math.max(-18, Math.min(18, patch.occluderOffsetYCm)) };
  }
  if (typeof patch.occluderCardSizeCm === 'number' && Number.isFinite(patch.occluderCardSizeCm)) {
    nextState = { ...nextState, occluderCardSizeCm: Math.max(2, Math.min(20, patch.occluderCardSizeCm)) };
  }
  if (typeof patch.showSpatialImage === 'boolean') {
    nextState = { ...nextState, showSpatialImage: patch.showSpatialImage };
  }
  if (typeof patch.showSpatialSilhouette === 'boolean') {
    nextState = { ...nextState, showSpatialSilhouette: patch.showSpatialSilhouette };
  }
  if (typeof patch.showBlindZone === 'boolean') {
    nextState = { ...nextState, showBlindZone: patch.showBlindZone };
  }
  if (typeof patch.oneShapeRayTarget === 'string') {
    nextState = { ...nextState, oneShapeRayTarget: patch.oneShapeRayTarget };
  }
  if (typeof patch.candleProbeEnabled === 'boolean') {
    nextState = { ...nextState, candleProbeEnabled: patch.candleProbeEnabled, candleProbeAutoScan: false };
  }
  if (typeof patch.candleProbeFrac === 'number' && Number.isFinite(patch.candleProbeFrac)) {
    nextState = { ...nextState, candleProbeFrac: Math.max(0, Math.min(1, patch.candleProbeFrac)), candleProbeAutoScan: false };
  }
  if (typeof patch.rayDisplayLevel === 'number') {
    const lvl = patch.rayDisplayLevel;
    if (Number.isFinite(lvl) && Number.isInteger(lvl) && lvl >= 0 && lvl <= 5) {
      if (lvl === 3) {
        nextState = { ...nextState, rayDisplayLevel: 0, showLightCone: true, rayAnimState: 'idle' };
      } else if (lvl === 4) {
        nextState = { ...nextState, rayDisplayLevel: 1, showLightCone: true, rayAnimState: 'idle' };
      } else {
        nextState = { ...nextState, rayDisplayLevel: lvl as 0 | 1 | 2 | 5, rayAnimState: 'idle' };
      }
    }
  }
  if (typeof patch.showLightCone === 'boolean') {
    nextState = { ...nextState, showLightCone: patch.showLightCone };
  }
  if (patch.playRayAnim === true) {
    nextState = {
      ...nextState,
      rayDisplayLevel: nextState.rayDisplayLevel === 0 ? 1 : nextState.rayDisplayLevel,
      rayAnimState: 'playing',
      rayAnimNonce: nextState.rayAnimNonce + 1,
    };
  }
  if (typeof patch.collimatedParallel === 'boolean') {
    if (patch.collimatedParallel) {
      nextState = disableAutoFocusState(nextState);
    }
    nextState = { ...nextState, collimatedParallel: patch.collimatedParallel };
  }

  // Enforce optical-rail occluder clearance whenever an occluder is active,
  // even when occluderXCm was explicitly provided in the director patch.
  if (nextState.occluderMode !== 0) {
    nextState = { ...nextState, occluderXCm: clampModeAOccluderX(nextState) };
  }
  return nextState;
}
