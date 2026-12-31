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

  // 1. When occlusion is off, no occlusion preset or shadow auto-focus may linger.
  if (next.occluderMode === 0 && (next.activeOccPreset !== null || next.autoFocusShadow)) {
    next = {
      ...next,
      activeOccPreset: null,
      autoFocusShadow: false,
    };
  }

  // 2. Mutual exclusion guard between source auto-focus and shadow auto-focus.
  if (next.autoFocusScreen && next.autoFocusShadow) {
    next = {
      ...next,
      autoFocusScreen: false,
    };
  }

  // 3. Enforce capability gates from single-source-of-truth derived state.
  const derived = selectDerived(next);
  let nextAutoFocusScreen = next.autoFocusScreen;
  let nextAutoFocusShadow = next.autoFocusShadow;
  let nextScreenDist = next.screenDistanceCm;
  let nextScreenOffsetY = next.screenOffsetYCm;

  if (nextAutoFocusScreen && !derived.canAutoFocusScreen) {
    nextAutoFocusScreen = false;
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

  if (
    nextAutoFocusScreen !== next.autoFocusScreen ||
    nextAutoFocusShadow !== next.autoFocusShadow ||
    nextScreenDist !== next.screenDistanceCm ||
    nextScreenOffsetY !== next.screenOffsetYCm
  ) {
    next = {
      ...next,
      autoFocusScreen: nextAutoFocusScreen,
      autoFocusShadow: nextAutoFocusShadow,
      screenDistanceCm: nextScreenDist,
      screenOffsetYCm: nextScreenOffsetY,
    };
  }

  return next;
}
