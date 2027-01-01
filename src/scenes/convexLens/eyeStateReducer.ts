import {
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  EYE_SHARPNESS_REF_BLUR_RADIUS_CM,
  computeRetinalSharpnessPct,
  solveStandaloneEyeAccommodationCm,
} from '../../domain/optics/humanEyeEngine';
import type { SingleEyePresetMode } from './SingleEyePanels';

export interface SingleEyePresetSpec {
  readonly minFocalLengthCm: number;
  readonly maxFocalLengthCm: number;
  readonly defaultAxialElongationCm: number;
  readonly defaultObjectAtInfinity: boolean;
  readonly defaultObjectDistCm: number;
}

/**
 * Real-world physiological accommodation & biometry specs (Gullstrand-Emsley reduced eye, n' = 1.336, f_max = 1.70 cm, AL_0 ≈ 24.0 mm):
 * - emmetropia: young adult / textbook standard (~20yo, 10 D amplitude, near point 10 cm -> f_min = 1.453 cm)
 * - myopia: common-high axial myopia (ΔL = +0.28 cm, AL ≈ 26.8 mm, ~-722°, 10 D amplitude -> f_min = 1.453 cm, viewing ∞)
 * - hyperopia: common-high axial hyperopia (ΔL = -0.26 cm, AL ≈ 21.4 mm, ~+677°, ~40yo adult ~5.3 D amplitude -> f_min = 1.56 cm, viewing 25 cm)
 * - presbyopia: ~68yo typical high presbyopia (ΔL = 0, AL = 24.0 mm, ~0.35 D residual amplitude -> f_min = 1.69 cm, viewing 25 cm, ~+393° reading add)
 */
export const SINGLE_EYE_PRESET_SPECS: Record<SingleEyePresetMode, SingleEyePresetSpec> = {
  emmetropia: {
    minFocalLengthCm: EYE_F_MIN_CM,
    maxFocalLengthCm: EYE_F_MAX_CM,
    defaultAxialElongationCm: 0,
    defaultObjectAtInfinity: true,
    defaultObjectDistCm: 25,
  },
  myopia: {
    minFocalLengthCm: EYE_F_MIN_CM,
    maxFocalLengthCm: EYE_F_MAX_CM,
    defaultAxialElongationCm: 0.28,
    defaultObjectAtInfinity: true,
    defaultObjectDistCm: 25,
  },
  hyperopia: {
    minFocalLengthCm: 1.56,
    maxFocalLengthCm: EYE_F_MAX_CM,
    defaultAxialElongationCm: -0.26,
    defaultObjectAtInfinity: false,
    defaultObjectDistCm: 25,
  },
  presbyopia: {
    minFocalLengthCm: 1.69,
    maxFocalLengthCm: EYE_F_MAX_CM,
    defaultAxialElongationCm: 0,
    defaultObjectAtInfinity: false,
    defaultObjectDistCm: 25,
  },
};

export interface SingleEyeState {
  readonly presetMode: SingleEyePresetMode;
  readonly focalLengthCm: number;
  readonly axialElongationCm: number;
  readonly glassesEnabled: boolean;
  readonly glassesFocalCm: number;
  readonly objectAtInfinity: boolean;
  readonly objectDistCm: number;
  readonly showLabels: boolean;
  readonly accommodationLimitHit: 'none' | 'min' | 'max';
}

export const SINGLE_EYE_SHARPNESS_REF_BLUR_CM = EYE_SHARPNESS_REF_BLUR_RADIUS_CM;

/**
 * Re-exported canonical retinal sharpness percentage shared across single-eye, eye-viewing, and Mode B eye views.
 */
export const computeSingleEyeSharpnessPct = computeRetinalSharpnessPct;

/**
 * Always-on physiological auto-accommodation for all 4 eye presets.
 * Recomputes crystalline lens focal length within the preset's physiological [fMin, fMax]
 * given the current object distance, axial elongation, and optional corrective glasses.
 */
export function solveSingleEyeAutoState(state: SingleEyeState): SingleEyeState {
  const spec = SINGLE_EYE_PRESET_SPECS[state.presetMode];
  const solved = solveStandaloneEyeAccommodationCm({
    objectDistCm: state.objectAtInfinity ? Number.POSITIVE_INFINITY : state.objectDistCm,
    axialElongationCm: state.axialElongationCm,
    glassesFocalLengthCm: state.glassesEnabled ? state.glassesFocalCm : null,
    minFocalLengthCm: spec.minFocalLengthCm,
    maxFocalLengthCm: spec.maxFocalLengthCm,
  });
  return {
    ...state,
    focalLengthCm: Number(solved.focalLengthCm.toFixed(5)),
    accommodationLimitHit: solved.limitHit,
  };
}

export const INITIAL_SINGLE_EYE_STATE: SingleEyeState = solveSingleEyeAutoState({
  presetMode: 'emmetropia',
  focalLengthCm: EYE_F_MAX_CM,
  axialElongationCm: 0,
  glassesEnabled: false,
  glassesFocalCm: -100,
  objectAtInfinity: true,
  objectDistCm: 25,
  showLabels: true,
  accommodationLimitHit: 'none',
});

export type SingleEyeAction =
  | { readonly type: 'APPLY_PRESET'; readonly preset: SingleEyePresetMode }
  | { readonly type: 'SET_OBJECT_TARGET'; readonly objectAtInfinity: boolean; readonly objectDistCm?: number }
  | { readonly type: 'SET_AXIAL_ELONGATION'; readonly axialElongationCm: number }
  | { readonly type: 'SET_GLASSES'; readonly enabled?: boolean; readonly focalCm?: number }
  | { readonly type: 'TOGGLE_LABELS' }
  | { readonly type: 'SET_SHOW_LABELS'; readonly showLabels: boolean }
  | { readonly type: 'RESET' };

/**
 * Atomic state machine for the standalone "眼睛与眼镜" lab.
 * Crystalline lens accommodation is always automatic across all eye types
 * (emmetropia, myopia, hyperopia, presbyopia) within each eye's real physiological range.
 */
export function singleEyeReducer(state: SingleEyeState, action: SingleEyeAction): SingleEyeState {
  switch (action.type) {
    case 'APPLY_PRESET': {
      const mode = action.preset;
      const spec = SINGLE_EYE_PRESET_SPECS[mode];
      return solveSingleEyeAutoState({
        ...state,
        presetMode: mode,
        glassesEnabled: false,
        axialElongationCm: spec.defaultAxialElongationCm,
        objectAtInfinity: spec.defaultObjectAtInfinity,
        objectDistCm: spec.defaultObjectDistCm,
      });
    }

    case 'SET_OBJECT_TARGET': {
      return solveSingleEyeAutoState({
        ...state,
        objectAtInfinity: action.objectAtInfinity,
        objectDistCm:
          action.objectDistCm !== undefined && Number.isFinite(action.objectDistCm)
            ? Math.max(10, Math.min(104, action.objectDistCm))
            : state.objectDistCm,
      });
    }

    case 'SET_AXIAL_ELONGATION': {
      const clampedAxial = Number.isFinite(action.axialElongationCm)
        ? Math.max(-0.42, Math.min(0.42, action.axialElongationCm))
        : state.axialElongationCm;
      return solveSingleEyeAutoState({
        ...state,
        axialElongationCm: clampedAxial,
      });
    }

    case 'SET_GLASSES': {
      const nextFocal =
        action.focalCm !== undefined && Number.isFinite(action.focalCm) && Math.abs(action.focalCm) >= 1
          ? Math.max(-400, Math.min(400, action.focalCm))
          : state.glassesFocalCm;
      return solveSingleEyeAutoState({
        ...state,
        glassesEnabled: action.enabled ?? state.glassesEnabled,
        glassesFocalCm: nextFocal,
      });
    }

    case 'TOGGLE_LABELS':
      return {
        ...state,
        showLabels: !state.showLabels,
      };

    case 'SET_SHOW_LABELS':
      return {
        ...state,
        showLabels: action.showLabels,
      };

    case 'RESET':
      return INITIAL_SINGLE_EYE_STATE;
  }
}
