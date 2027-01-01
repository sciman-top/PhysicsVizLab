import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import { BENCH_SAFE_MIN_X_CM } from '../../domain/optics/presets';
import type { ModeADerived, ModeAState } from './modeAReducer';

/**
 * Post-reducer invariant normalizer for Mode A (single enforcement gate).
 *
 * Every action returned by `modeAReducerCore` passes through this pure, idempotent
 * function so that auto-focus flags, occlusion presets, and screen synchronization
 * can never drift out of sync with `resolveOpticalCapabilities` even when new
 * actions or source/occluder combinations are added in the future.
 */
export function normalizeModeAState(
  state: ModeAState,
  selectDerived: (s: ModeAState) => ModeADerived,
): ModeAState {
  let next = state;

  // 1. Keep activeOccPreset strictly aligned with occluderMode (no stale preset across 0/1/2 transitions).
  if (
    next.occluderMode === 0 &&
    (next.activeOccPreset !== null || next.autoFocusShadow || next.preB3SourceKey !== null)
  ) {
    next = {
      ...next,
      activeOccPreset: null,
      autoFocusShadow: false,
      preB3SourceKey: null,
    };
  } else if (next.occluderMode === 1 && next.activeOccPreset !== null && next.activeOccPreset !== 'A') {
    next = {
      ...next,
      activeOccPreset: 'A',
    };
  } else if (next.occluderMode === 2 && next.activeOccPreset === 'A') {
    next = {
      ...next,
      activeOccPreset: 'B1',
    };
  }

  // 1a. Point-bulb is mutually exclusive with occluders (safety invariant gate).
  if (!next.collimatedParallel && next.sourceKind === 'point-bulb' && next.occluderMode !== 0) {
    next = {
      ...next,
      occluderMode: 0,
      activeOccPreset: null,
      autoFocusShadow: false,
      preB3SourceKey: null,
    };
  }

  // 1b. Candle probe is only valid for non-parallel candle without a left-side 1-shape silhouette occluder.
  if (
    (next.candleProbeEnabled || next.candleProbeAutoScan) &&
    (next.collimatedParallel ||
      next.sourceKind !== 'candle' ||
      (next.occluderMode === 2 && next.occluderXCm < -0.05 && next.oneShapeRayTarget !== 'source'))
  ) {
    next = {
      ...next,
      candleProbeEnabled: false,
      candleProbeAutoScan: false,
    };
  }

  // 2. Mutual exclusion guard between source auto-focus and shadow auto-focus.
  if (next.autoFocusScreen && next.autoFocusShadow) {
    next = {
      ...next,
      autoFocusScreen: false,
    };
  }

  // 2b. Non-parallel 1-shape silhouette rays only support up to 3 rays; downgrade stale 5-ray snapshots.
  if (next.occluderMode === 2 && !next.collimatedParallel && next.rayDisplayLevel === 5) {
    next = {
      ...next,
      rayDisplayLevel: 2,
    };
  }

  // 3. Enforce capability gates from single-source-of-truth derived state.
  const derived = selectDerived(next);
  let nextAutoFocusScreen = next.autoFocusScreen;
  let nextAutoFocusShadow = next.autoFocusShadow;
  let nextAutoFocusPausedByLensDrag = next.autoFocusPausedByLensDrag;
  let nextScreenDist = next.screenDistanceCm;
  let nextScreenOffsetY = next.screenOffsetYCm;

  if (nextAutoFocusScreen && !derived.canAutoFocusScreen) {
    nextAutoFocusScreen = false;
  }
  if (nextAutoFocusPausedByLensDrag && !derived.canAutoFocusScreen) {
    nextAutoFocusPausedByLensDrag = false;
  }
  if (nextAutoFocusShadow && !derived.canAutoFocusShadow) {
    nextAutoFocusShadow = false;
  }

  if (!next.reversibilitySplitView) {
    if (nextAutoFocusShadow && derived.canAutoFocusShadow) {
      nextScreenDist = derived.effectiveScreenDistanceCm;
      nextScreenOffsetY = derived.effectiveScreenOffsetYCm;
    } else if (nextAutoFocusScreen && derived.canAutoFocusScreen) {
      nextScreenDist = derived.effectiveScreenDistanceCm;
      nextScreenOffsetY = derived.effectiveScreenOffsetYCm;
    }
  }

  let nextOccX = next.occluderXCm;
  if (!next.reversibilitySplitView && next.occluderMode !== 0) {
    if (next.occluderMode === 2) {
      nextOccX = Number(
        clampOccluderXCm({
          occluderMode: next.occluderMode,
          occluderXCm: next.occluderXCm,
          objectDistanceCm: next.objectDistanceCm,
          screenDistanceCm: nextScreenDist,
          screenRemoved: next.screenRemoved,
          collimatedParallel: next.collimatedParallel,
          lensXCm: next.lensXCm,
        }).toFixed(1),
      );
    } else {
      const minRailLocalX = BENCH_SAFE_MIN_X_CM - next.lensXCm;
      const minLeftOccX = next.collimatedParallel
        ? minRailLocalX
        : Math.max(minRailLocalX, -next.objectDistanceCm + 1.5);
      let clampedCardX = next.occluderXCm;
      if (minLeftOccX <= 0 && clampedCardX < minLeftOccX) {
        clampedCardX = minLeftOccX;
      }
      if (!next.screenRemoved && clampedCardX > nextScreenDist - 1.5) {
        clampedCardX = Math.max(0, nextScreenDist - 1.5);
      }
      nextOccX = Number(clampedCardX.toFixed(1));
    }
  }

  if (
    nextAutoFocusScreen !== next.autoFocusScreen ||
    nextAutoFocusShadow !== next.autoFocusShadow ||
    nextAutoFocusPausedByLensDrag !== next.autoFocusPausedByLensDrag ||
    nextScreenDist !== next.screenDistanceCm ||
    nextScreenOffsetY !== next.screenOffsetYCm ||
    nextOccX !== next.occluderXCm
  ) {
    next = {
      ...next,
      autoFocusScreen: nextAutoFocusScreen,
      autoFocusShadow: nextAutoFocusShadow,
      autoFocusPausedByLensDrag: nextAutoFocusPausedByLensDrag,
      screenDistanceCm: nextScreenDist,
      screenOffsetYCm: nextScreenOffsetY,
      occluderXCm: nextOccX,
    };
  }

  return next;
}
