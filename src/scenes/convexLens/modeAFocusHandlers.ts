import { solveSilhouetteConjugate } from '../../domain/optics/opticalCapabilities';
import {
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  CANDLE_FLAME_HEIGHT_CM,
  F_LED_CENTER_Y_CM,
  MAX_OBJECT_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
} from '../../domain/optics/presets';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import type { ModeADerived, ModeAState } from './modeAReducer';
import { computeSplitMinRealU } from './modeASnapshots';

export interface ModeAFocusHelpers {
  readonly selectDerived: (s: ModeAState) => ModeADerived;
  readonly disableAutoFocusState: (s: ModeAState) => ModeAState;
  readonly syncAutoFocusShadow: (s: ModeAState) => ModeAState;
  readonly applySplitFromLowerU: (s: ModeAState, rawU: number, fOverride?: number) => ModeAState;
  readonly exitSplitState: (s: ModeAState, restoreSnapshot?: boolean) => ModeAState;
  readonly clampModeAOccluderX: (
    s: ModeAState,
    objectDistanceCm?: number,
    screenRemoved?: boolean,
    screenDistanceCm?: number,
  ) => number;
}

export function handleSnapScreenToRealImage(
  state: ModeAState,
  overrideU: number | undefined,
  h: ModeAFocusHelpers,
): ModeAState {
  const baseState = h.disableAutoFocusState(state);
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
  if (overrideU !== undefined && Number.isFinite(overrideU)) {
    const derived = h.selectDerived(state);
    const minAllowed = state.reversibilitySplitView
      ? computeSplitMinRealU(state.focalLengthCm)
      : state.occluderMode !== 0 && derived.effectiveOccXCm < -0.05 && !state.collimatedParallel
        ? Math.max(MIN_OBJECT_DISTANCE_CM, -derived.effectiveOccXCm + 1.5)
        : MIN_OBJECT_DISTANCE_CM;
    const maxAllowed = !state.reversibilitySplitView
      ? Math.max(minAllowed, safeLensX - BENCH_SAFE_MIN_X_CM)
      : MAX_OBJECT_DISTANCE_CM;
    effectiveU = Number(Math.max(minAllowed, Math.min(maxAllowed, overrideU)).toFixed(2));
    nextState = { ...nextState, objectDistanceCm: effectiveU };
  }

  const activeParaxial = solveThinLensParaxial(
    nextState.focalLengthCm,
    effectiveU,
    nextState.lensOffsetYCm,
    nextState.lensXCm,
  );

  const isOneShapeLamp =
    nextState.occluderMode === 2 &&
    !nextState.collimatedParallel &&
    (nextState.sourceKind === 'f-led' || nextState.sourceKind === 'candle');
  if (isOneShapeLamp) {
    nextState = { ...nextState, oneShapeRayTarget: 'source' };
  }
  if (activeParaxial.imageType === 'real' && activeParaxial.imageDistanceCm !== null) {
    if (nextState.reversibilitySplitView) {
      nextState = { ...h.applySplitFromLowerU(nextState, effectiveU), focusLimitNoticeState: null };
    } else {
      const maxAllowedDist = BENCH_SAFE_MAX_X_CM - nextState.lensXCm;
      const vTheory = activeParaxial.imageDistanceCm;
      const exactV = Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vTheory)).toFixed(2));
      const clampedOccX =
        nextState.occluderMode !== 0
          ? Number(h.clampModeAOccluderX(nextState, effectiveU, false, exactV).toFixed(1))
          : nextState.occluderXCm;
      const nextKey = `mode-a|${nextState.focalLengthCm}|${effectiveU}|${nextState.lensXCm}|false|${nextState.collimatedParallel}|${nextState.occluderMode}|${clampedOccX}`;
      let notice: { key: string; text: string } | null = null;
      if (vTheory < MIN_SCREEN_DISTANCE_CM - 1e-4) {
        notice = { key: nextKey, text: `实像小于光屏最近行程（v = ${vTheory.toFixed(2)} cm）` };
      } else if (vTheory > maxAllowedDist + 1e-4) {
        notice = { key: nextKey, text: `实像超出光屏最远行程（v = ${vTheory.toFixed(1)} cm）` };
      }
      nextState = {
        ...nextState,
        screenDistanceCm: exactV,
        occluderXCm: clampedOccX,
        focusLimitNoticeState: notice,
      };
    }
    if (activeParaxial.signedMagnification !== null) {
      const srcCenterY =
        nextState.sourceKind === 'candle'
          ? nextState.candleBaseYCm + Math.max(0.8, nextState.waxHeightCm) + CANDLE_FLAME_HEIGHT_CM * 0.5
          : nextState.sourceKind === 'f-led'
            ? (nextState.fLedAlign === 'center-axis' ? 0 : F_LED_CENTER_Y_CM) + nextState.sourceOffsetYCm
            : nextState.sourceOffsetYCm;
      const imgCenterY = nextState.lensOffsetYCm + activeParaxial.signedMagnification * (srcCenterY - nextState.lensOffsetYCm);
      nextState = {
        ...nextState,
        screenOffsetYCm: Number(Math.max(-0.7, Math.min(3.5, imgCenterY)).toFixed(2)),
      };
    }
  } else if (nextState.occluderMode !== 0) {
    nextState = {
      ...nextState,
      occluderXCm: Number(h.clampModeAOccluderX(nextState, effectiveU, false, nextState.screenDistanceCm).toFixed(1)),
    };
  }
  return nextState;
}

export function handleSnapScreenToShadow(
  state: ModeAState,
  h: ModeAFocusHelpers,
): ModeAState {
  let nextState = state.reversibilitySplitView ? h.exitSplitState(state, true) : state;
  const maxLensWithScreen = BENCH_SAFE_MAX_X_CM - MIN_SCREEN_DISTANCE_CM;
  const safeLensX =
    nextState.screenRemoved && nextState.lensXCm > maxLensWithScreen
      ? Number(maxLensWithScreen.toFixed(1))
      : nextState.lensXCm;
  nextState = { ...nextState, lensXCm: safeLensX, screenRemoved: false };
  const maxAllowedDist = BENCH_SAFE_MAX_X_CM - nextState.lensXCm;
  if (nextState.collimatedParallel) {
    return h.disableAutoFocusState({
      ...nextState,
      screenDistanceCm: Number(
        Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, 2 * nextState.focalLengthCm)).toFixed(2),
      ),
      screenOffsetYCm: Number(Math.max(-0.7, Math.min(3.5, nextState.lensOffsetYCm)).toFixed(2)),
    });
  }
  const derived = h.selectDerived(nextState);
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
    const isOneShapeLamp =
      nextState.occluderMode === 2 &&
      !nextState.collimatedParallel &&
      (nextState.sourceKind === 'f-led' || nextState.sourceKind === 'candle');
    const shadowKey = `mode-a|${nextState.focalLengthCm}|${nextState.objectDistanceCm}|${nextState.lensXCm}|false|${nextState.collimatedParallel}|${nextState.occluderMode}|${derived.effectiveOccXCm}`;
    let shadowNotice: { key: string; text: string } | null = null;
    if (vOcc < MIN_SCREEN_DISTANCE_CM - 1e-4) {
      shadowNotice = { key: shadowKey, text: `剪影实像面小于光屏最近行程（v = ${vOcc.toFixed(2)} cm）` };
    } else if (vOcc > maxAllowedDist + 1e-4) {
      shadowNotice = { key: shadowKey, text: `剪影实像面超出光屏最远行程（v = ${vOcc.toFixed(1)} cm）` };
    }
    const snappedScreenDist = Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vOcc)).toFixed(2));
    const clampedOccX =
      nextState.occluderMode !== 0
        ? Number(h.clampModeAOccluderX(nextState, nextState.objectDistanceCm, false, snappedScreenDist).toFixed(1))
        : nextState.occluderXCm;
    return h.disableAutoFocusState({
      ...nextState,
      oneShapeRayTarget: isOneShapeLamp ? 'silhouette' : nextState.oneShapeRayTarget,
      screenDistanceCm: snappedScreenDist,
      occluderXCm: clampedOccX,
      screenOffsetYCm: conj.screenCenterYCm,
      focusLimitNoticeState: shadowNotice,
    });
  }
  return nextState;
}
