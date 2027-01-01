import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_CENTER_AXIS_BASE_Y_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
} from '../../domain/optics/presets';
import type {
  ModeAPreSplitSnapshot,
  ModeASplitViewSnapshot,
  ModeAState,
} from './modeAReducer';
import { computeSplitMinRealU } from './modeASnapshots';

export function applySplitFromLowerU(
  s: ModeAState,
  rawU: number,
  fOverride = s.focalLengthCm,
): ModeAState {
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

export function applySplitFromUpperU(
  s: ModeAState,
  rawUpperU: number,
  fOverride = s.focalLengthCm,
): ModeAState {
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

export function exitSplitState(s: ModeAState, restoreSnapshot = true): ModeAState {
  const snap = s.preSplitSnapshot;
  const savedSplit: ModeASplitViewSnapshot = {
    focalLengthCm: s.focalLengthCm,
    lensXCm: s.lensXCm,
    objectDistanceCm: s.objectDistanceCm,
    screenDistanceCm: s.screenDistanceCm,
    sourceKind: s.sourceKind,
    fLedAlign: s.fLedAlign,
    candleAlign: s.candleAlign,
    sourceOffsetYCm: s.sourceOffsetYCm,
    screenMaterial: s.screenMaterial,
    showSpatialImage: s.showSpatialImage,
    rayDisplayLevel: s.rayDisplayLevel,
    showLightCone: s.showLightCone,
    showAxisAndFocal: s.showAxisAndFocal,
    candleBaseYCm: s.candleBaseYCm,
    waxHeightCm: s.waxHeightCm,
    lensOffsetYCm: s.lensOffsetYCm,
    screenOffsetYCm: s.screenOffsetYCm,
    lowerReverseRays: s.lowerReverseRays,
    splitUpperLensXCm: s.splitUpperLensXCm,
    splitUpperObjectDistanceCm: s.splitUpperObjectDistanceCm,
    splitUpperScreenDistanceCm: s.splitUpperScreenDistanceCm,
  };
  const base: ModeAState = {
    ...s,
    reversibilitySplitView: false,
    lowerReverseRays: false,
    reversibilityGhostXCm: null,
    splitUpperLensXCm: null,
    splitUpperObjectDistanceCm: null,
    splitUpperScreenDistanceCm: null,
    preSplitSnapshot: null,
    lastSplitSnapshot: s.reversibilitySplitView ? savedSplit : s.lastSplitSnapshot,
  };
  if (restoreSnapshot && snap) {
    return {
      ...base,
      ...snap,
    };
  }
  return base;
}

export function enterReversibilitySplit(
  state: ModeAState,
  disableAutoFocusState: (s: ModeAState) => ModeAState,
): ModeAState {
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
    occluderCardSizeCm: state.occluderCardSizeCm,
    activeOccPreset: state.activeOccPreset,
    oneShapeRayTarget: state.oneShapeRayTarget,
    autoFocusScreen: state.autoFocusScreen,
    autoFocusShadow: state.autoFocusShadow,
    rayDisplayLevel: state.rayDisplayLevel,
    showLightCone: state.showLightCone,
    showBlindZone: state.showBlindZone,
    showUmbraZone: state.showUmbraZone,
    showAxisAndFocal: state.showAxisAndFocal,
    candleBaseYCm: state.candleBaseYCm,
    waxHeightCm: state.waxHeightCm,
    lensOffsetYCm: state.lensOffsetYCm,
    screenOffsetYCm: state.screenOffsetYCm,
  };
  const lastSplit = state.lastSplitSnapshot;
  const base = disableAutoFocusState({
    ...state,
    preSplitSnapshot: preSnap,
    reversibilitySplitView: true,
    lowerReverseRays: lastSplit ? lastSplit.lowerReverseRays : false,
    focalLengthCm: lastSplit ? lastSplit.focalLengthCm : 10,
    lensXCm: lastSplit ? lastSplit.lensXCm : 0,
    sourceKind: lastSplit ? lastSplit.sourceKind : 'candle',
    fLedAlign: lastSplit ? lastSplit.fLedAlign : 'center-axis',
    candleAlign: lastSplit ? lastSplit.candleAlign : 'center-axis',
    sourceDiameterCm: 12,
    sourceOffsetYCm: lastSplit ? lastSplit.sourceOffsetYCm : 0,
    collimatedParallel: false,
    screenMaterial: lastSplit ? lastSplit.screenMaterial : 'black-matte',
    screenRemoved: false,
    showSpatialImage: lastSplit ? lastSplit.showSpatialImage : true,
    showSpatialSilhouette: false,
    occluderMode: 0,
    occluderXCm: -15,
    occluderOffsetYCm: 0,
    activeOccPreset: null,
    rayDisplayLevel: lastSplit ? lastSplit.rayDisplayLevel : 1,
    showLightCone: lastSplit ? lastSplit.showLightCone : false,
    showAxisAndFocal: lastSplit ? lastSplit.showAxisAndFocal : true,
    showBlindZone: true,
    showUmbraZone: true,
    candleBaseYCm: lastSplit ? lastSplit.candleBaseYCm : CANDLE_CENTER_AXIS_BASE_Y_CM,
    waxHeightCm: lastSplit ? lastSplit.waxHeightCm : CANDLE_DEFAULT_WAX_HEIGHT_CM,
    lensOffsetYCm: lastSplit ? lastSplit.lensOffsetYCm : 0,
    screenOffsetYCm: lastSplit ? lastSplit.screenOffsetYCm : 0,
    splitUpperLensXCm: lastSplit ? lastSplit.splitUpperLensXCm : null,
    splitUpperObjectDistanceCm: lastSplit ? lastSplit.splitUpperObjectDistanceCm : null,
    splitUpperScreenDistanceCm: lastSplit ? lastSplit.splitUpperScreenDistanceCm : null,
    rayAnimState: 'idle',
  });
  return lastSplit
    ? applySplitFromLowerU(base, lastSplit.objectDistanceCm, lastSplit.focalLengthCm)
    : applySplitFromLowerU(base, 30, 10);
}
