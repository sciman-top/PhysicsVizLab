import {
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  solveStandaloneEyeAccommodationCm,
} from '../../domain/optics/humanEyeEngine';
import type { SingleEyePresetMode } from './SingleEyePanels';

export interface SingleEyeState {
  readonly presetMode: SingleEyePresetMode;
  readonly focalLengthCm: number;
  readonly axialElongationCm: number;
  readonly glassesEnabled: boolean;
  readonly glassesFocalCm: number;
  readonly objectAtInfinity: boolean;
  readonly objectDistCm: number;
  readonly showLabels: boolean;
  readonly autoAccommodate: boolean;
}

export const INITIAL_SINGLE_EYE_STATE: SingleEyeState = {
  presetMode: 'emmetropia',
  focalLengthCm: EYE_F_MAX_CM,
  axialElongationCm: 0,
  glassesEnabled: false,
  glassesFocalCm: -12.1,
  objectAtInfinity: true,
  objectDistCm: 25,
  showLabels: true,
  autoAccommodate: true,
};

export type SingleEyeAction =
  | { readonly type: 'APPLY_PRESET'; readonly preset: SingleEyePresetMode }
  | { readonly type: 'SET_OBJECT_TARGET'; readonly objectAtInfinity: boolean; readonly objectDistCm?: number }
  | { readonly type: 'SET_AXIAL_ELONGATION'; readonly axialElongationCm: number }
  | { readonly type: 'SET_FOCAL_LENGTH'; readonly focalLengthCm: number }
  | { readonly type: 'SET_GLASSES'; readonly enabled?: boolean; readonly focalCm?: number }
  | { readonly type: 'TOGGLE_LABELS' }
  | { readonly type: 'SET_SHOW_LABELS'; readonly showLabels: boolean }
  | { readonly type: 'TOGGLE_AUTO_ACCOMMODATE' }
  | { readonly type: 'RESET' };

function maybeAutoAccommodate(state: SingleEyeState): SingleEyeState {
  if (!state.autoAccommodate || state.presetMode === 'myopia' || state.presetMode === 'hyperopia') {
    return state;
  }
  const minF = state.presetMode === 'presbyopia' ? 1.64 : EYE_F_MIN_CM;
  const solved = solveStandaloneEyeAccommodationCm({
    objectDistCm: state.objectAtInfinity ? Number.POSITIVE_INFINITY : state.objectDistCm,
    axialElongationCm: state.axialElongationCm,
    minFocalLengthCm: minF,
  });
  return {
    ...state,
    focalLengthCm: Number(solved.focalLengthCm.toFixed(2)),
  };
}

/**
 * Atomic state machine for the standalone "眼睛与眼镜" lab.
 * Guarantees preset switches, object-distance transitions, and auto-accommodation
 * never overwrite each other via stale React closures.
 */
export function singleEyeReducer(state: SingleEyeState, action: SingleEyeAction): SingleEyeState {
  switch (action.type) {
    case 'APPLY_PRESET': {
      const mode = action.preset;
      if (mode === 'emmetropia') {
        return {
          ...state,
          presetMode: mode,
          glassesEnabled: false,
          axialElongationCm: 0,
          focalLengthCm: EYE_F_MAX_CM,
          objectAtInfinity: true,
          autoAccommodate: true,
        };
      }
      if (mode === 'myopia') {
        return {
          ...state,
          presetMode: mode,
          glassesEnabled: false,
          axialElongationCm: 0.32,
          focalLengthCm: EYE_F_MAX_CM,
          objectAtInfinity: true,
          autoAccommodate: false,
        };
      }
      if (mode === 'hyperopia') {
        return {
          ...state,
          presetMode: mode,
          glassesEnabled: false,
          axialElongationCm: -0.26,
          focalLengthCm: EYE_F_MAX_CM,
          objectAtInfinity: false,
          objectDistCm: 25,
          autoAccommodate: false,
        };
      }
      return {
        ...state,
        presetMode: 'presbyopia',
        glassesEnabled: false,
        axialElongationCm: 0,
        focalLengthCm: 1.68,
        objectAtInfinity: false,
        objectDistCm: 18,
        autoAccommodate: false,
      };
    }

    case 'SET_OBJECT_TARGET': {
      const next: SingleEyeState = {
        ...state,
        objectAtInfinity: action.objectAtInfinity,
        objectDistCm:
          action.objectDistCm !== undefined && Number.isFinite(action.objectDistCm)
            ? Math.max(10, Math.min(104, action.objectDistCm))
            : state.objectDistCm,
        // Presbyopia (aging ciliary muscle) can still relax to f_max = 1.70 cm when viewing far objects (∞),
        // so viewing infinity stays sharp on the emmetropic retina without needing concave glasses.
        focalLengthCm:
          state.presetMode === 'presbyopia' && action.objectAtInfinity
            ? EYE_F_MAX_CM
            : state.focalLengthCm,
      };
      return maybeAutoAccommodate(next);
    }

    case 'SET_AXIAL_ELONGATION': {
      const clampedAxial = Number.isFinite(action.axialElongationCm)
        ? Math.max(-0.4, Math.min(0.45, action.axialElongationCm))
        : state.axialElongationCm;
      return {
        ...state,
        axialElongationCm: clampedAxial,
        autoAccommodate:
          state.presetMode === 'emmetropia' && Math.abs(clampedAxial) > 1e-4
            ? false
            : state.autoAccommodate,
      };
    }

    case 'SET_FOCAL_LENGTH': {
      const clampedF = Number.isFinite(action.focalLengthCm)
        ? Math.max(EYE_F_MIN_CM, Math.min(EYE_F_MAX_CM, action.focalLengthCm))
        : state.focalLengthCm;
      return {
        ...state,
        autoAccommodate: false,
        focalLengthCm: clampedF,
      };
    }

    case 'SET_GLASSES': {
      const nextFocal =
        action.focalCm !== undefined && Number.isFinite(action.focalCm) && Math.abs(action.focalCm) >= 1
          ? Math.max(-200, Math.min(200, action.focalCm))
          : state.glassesFocalCm;
      return {
        ...state,
        glassesEnabled: action.enabled ?? state.glassesEnabled,
        glassesFocalCm: nextFocal,
      };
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

    case 'TOGGLE_AUTO_ACCOMMODATE': {
      if (state.presetMode === 'myopia' || state.presetMode === 'hyperopia') {
        return state;
      }
      const next: SingleEyeState = {
        ...state,
        autoAccommodate: !state.autoAccommodate,
      };
      return next.autoAccommodate ? maybeAutoAccommodate(next) : next;
    }

    case 'RESET':
      return INITIAL_SINGLE_EYE_STATE;
  }
}
