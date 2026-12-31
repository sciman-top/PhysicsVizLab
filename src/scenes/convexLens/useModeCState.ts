import { useMemo, useReducer, useState } from 'react';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
  type EyeViewingLensPreset,
} from '../../domain/optics/humanEyeEngine';
import {
  EYE_VIEWING_MIN_GLASSES_TO_EYE_CM,
  computeEyeViewingMinEyeXCm,
  computeEyeViewingMinGlassesGapCm,
} from '../../domain/optics/presets';
import {
  EYE_VIEW_DEFAULT_EYE_X_CM,
  EYE_VIEW_DEFAULT_F_CM,
  EYE_VIEW_DEFAULT_GLASSES_F_CM,
  EYE_VIEW_DEFAULT_U_CM,
  EYE_VIEW_MAX_U_CM,
  EYE_VIEW_MIN_U_CM,
} from './constants';
import { INITIAL_SINGLE_EYE_STATE, singleEyeReducer } from './eyeStateReducer';

export function useModeCState(initialEyeSubMode: 'single-eye' | 'view-lens') {
  const [eyeSubMode, setEyeSubMode] = useState<'single-eye' | 'view-lens'>(initialEyeSubMode);
  const [singleEyeState, dispatchSingleEye] = useReducer(singleEyeReducer, INITIAL_SINGLE_EYE_STATE);
  const {
    presetMode: eyePresetMode,
    focalLengthCm: eyeFocalLengthCm,
    axialElongationCm: eyeAxialElongationCm,
    glassesEnabled: eyeGlassesEnabled,
    glassesFocalCm: eyeGlassesFocalCm,
    objectAtInfinity: eyeObjectAtInfinity,
    objectDistCm: eyeObjectDistCm,
    showLabels: eyeShowLabels,
    autoAccommodate: eyeAutoAccommodate,
  } = singleEyeState;

  const [eyeViewSourceKind, setEyeViewSourceKind] = useState<'f-led' | 'candle'>('f-led');
  const [eyeViewLensF, setEyeViewLensF] = useState(EYE_VIEW_DEFAULT_F_CM);
  const [eyeViewLensX, setEyeViewLensX] = useState(0);
  const [eyeViewObjU, setEyeViewObjU] = useState(EYE_VIEW_DEFAULT_U_CM);
  const [eyeViewEyeX, setEyeViewEyeX] = useState(EYE_VIEW_DEFAULT_EYE_X_CM);
  const [eyeViewGlassesEnabled, setEyeViewGlassesEnabled] = useState(false);
  const [eyeViewGlassesFocalCm, setEyeViewGlassesFocalCm] = useState(EYE_VIEW_DEFAULT_GLASSES_F_CM);
  const [eyeViewGlassesX, setEyeViewGlassesX] = useState(
    Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)),
  );

  const eyeRefraction = useMemo(
    () =>
      evaluateAxialRefractionError(
        eyeAxialElongationCm,
        EYE_GLASSES_TO_H_CM,
        eyePresetMode === 'presbyopia'
          ? EYE_F_MAX_CM
          : eyeObjectAtInfinity || !eyeAutoAccommodate
            ? eyeFocalLengthCm
            : EYE_F_MAX_CM,
      ),
    [eyePresetMode, eyeAxialElongationCm, eyeObjectAtInfinity, eyeAutoAccommodate, eyeFocalLengthCm],
  );

  const exactGlassesFocalCm = useMemo(
    () =>
      solveExactGlassesFocalCm({
        objectDistCm: eyeObjectAtInfinity ? Number.POSITIVE_INFINITY : eyeObjectDistCm,
        eyeFocalLengthCm,
        axialElongationCm: eyeAxialElongationCm,
      }),
    [eyeObjectAtInfinity, eyeObjectDistCm, eyeFocalLengthCm, eyeAxialElongationCm],
  );

  const eyeResult = useMemo(
    () =>
      evaluateHumanEyeABCD({
        objectCoordXCm: eyeObjectAtInfinity ? Number.NEGATIVE_INFINITY : 20 - eyeObjectDistCm,
        eyePrincipalPlaneXCm: 20,
        eyeFocalLengthCm,
        axialElongationCm: eyeAxialElongationCm,
        glassesFocalLengthCm: eyeGlassesEnabled ? eyeGlassesFocalCm : null,
      }),
    [eyeObjectAtInfinity, eyeObjectDistCm, eyeFocalLengthCm, eyeAxialElongationCm, eyeGlassesEnabled, eyeGlassesFocalCm],
  );

  const minGlassesGapCm = useMemo(
    () => computeEyeViewingMinGlassesGapCm(eyeViewLensF, EYE_VIEWING_MAIN_LENS_RADIUS_CM),
    [eyeViewLensF],
  );

  const eyeViewingResult = useMemo(
    () =>
      evaluateEyeViewingConvexLens({
        lensFocalLengthCm: eyeViewLensF,
        objectDistanceCm: eyeViewObjU,
        eyeXCm: eyeViewEyeX,
        glassesFocalLengthCm: eyeViewGlassesEnabled ? eyeViewGlassesFocalCm : null,
        glassesXCm: eyeViewGlassesEnabled ? eyeViewGlassesX : null,
        mainLensRadiusCm: EYE_VIEWING_MAIN_LENS_RADIUS_CM,
      }),
    [eyeViewLensF, eyeViewObjU, eyeViewEyeX, eyeViewGlassesEnabled, eyeViewGlassesFocalCm, eyeViewGlassesX],
  );

  const updateEyeViewLensF = (nextF: number) => {
    setEyeViewLensF(nextF);
    if (!eyeViewGlassesEnabled) return;
    const nextMinGap = computeEyeViewingMinGlassesGapCm(nextF, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    const nextMinEyeX = computeEyeViewingMinEyeXCm(nextF, true, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    const safeEyeX = Number(Math.max(nextMinEyeX, Math.min(50, eyeViewEyeX)).toFixed(1));
    if (safeEyeX !== eyeViewEyeX) {
      setEyeViewEyeX(safeEyeX);
    }
    setEyeViewGlassesX((prevGX) =>
      Number(Math.max(nextMinGap, Math.min(safeEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, prevGX)).toFixed(2)),
    );
  };

  const updateEyeViewEyeX = (rawNextX: number) => {
    const minEyeX = computeEyeViewingMinEyeXCm(eyeViewLensF, eyeViewGlassesEnabled, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    const clampedX = Number(Math.max(minEyeX, Math.min(50, rawNextX)).toFixed(1));
    setEyeViewEyeX(clampedX);
    setEyeViewGlassesX((prevGX) =>
      !eyeViewGlassesEnabled ||
      prevGX > clampedX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM ||
      prevGX < minGlassesGapCm
        ? Number(
            Math.max(
              minGlassesGapCm,
              Math.min(clampedX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, clampedX - EYE_GLASSES_TO_H_CM),
            ).toFixed(2),
          )
        : prevGX,
    );
  };

  /**
   * Slide the main convex lens horizontally to `rawNextLensX` while keeping the object,
   * optional glasses, and eyeball anchored at their current world positions on the rail.
   */
  const updateEyeViewLensX = (rawNextLensX: number) => {
    const objWorldX = eyeViewLensX - eyeViewObjU;
    const eyeWorldX = eyeViewLensX + eyeViewEyeX;
    const glassesWorldX = eyeViewLensX + eyeViewGlassesX;
    const minGlassesGap = minGlassesGapCm;
    const minEyeX = computeEyeViewingMinEyeXCm(eyeViewLensF, eyeViewGlassesEnabled, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    const minLensX = Math.max(-24, objWorldX + EYE_VIEW_MIN_U_CM, eyeWorldX - 50);
    const maxLensX = Math.min(
      24,
      objWorldX + EYE_VIEW_MAX_U_CM,
      eyeViewGlassesEnabled ? glassesWorldX - minGlassesGap : eyeWorldX - 3,
      eyeWorldX - minEyeX,
    );
    if (maxLensX < minLensX) return;
    const nextLensX = Number(Math.max(minLensX, Math.min(maxLensX, rawNextLensX)).toFixed(1));
    const nextObjU = Number(
      Math.max(EYE_VIEW_MIN_U_CM, Math.min(EYE_VIEW_MAX_U_CM, nextLensX - objWorldX)).toFixed(1),
    );
    const nextEyeX = Number(Math.max(minEyeX, Math.min(50, eyeWorldX - nextLensX)).toFixed(1));
    const nextGlassesX = Number(
      Math.max(
        minGlassesGap,
        Math.min(nextEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, glassesWorldX - nextLensX),
      ).toFixed(2),
    );
    setEyeViewLensX(nextLensX);
    setEyeViewObjU(nextObjU);
    setEyeViewEyeX(nextEyeX);
    if (eyeViewGlassesEnabled) {
      setEyeViewGlassesX(nextGlassesX);
    }
  };

  const setEyeViewGlassesEnabledSafe = (enabled: boolean) => {
    if (enabled && !eyeViewGlassesEnabled) {
      const minEyeX = computeEyeViewingMinEyeXCm(eyeViewLensF, true, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
      const safeEyeX = Number(Math.max(minEyeX, Math.min(50, eyeViewEyeX)).toFixed(1));
      if (safeEyeX !== eyeViewEyeX) setEyeViewEyeX(safeEyeX);
      setEyeViewGlassesX(
        Number(
          Math.max(
            minGlassesGapCm,
            Math.min(safeEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, safeEyeX - EYE_GLASSES_TO_H_CM),
          ).toFixed(2),
        ),
      );
    }
    setEyeViewGlassesEnabled(enabled);
  };

  const applyEyeViewingPreset = (preset: EyeViewingLensPreset) => {
    const presetMinGap = computeEyeViewingMinGlassesGapCm(preset.lensFocalLengthCm, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    const presetMinEyeX = computeEyeViewingMinEyeXCm(
      preset.lensFocalLengthCm,
      preset.glassesEnabled,
      EYE_VIEWING_MAIN_LENS_RADIUS_CM,
    );
    const safeEyeX = Number(Math.max(presetMinEyeX, Math.min(50, preset.eyeXCm)).toFixed(1));
    setEyeViewLensX(0);
    setEyeViewLensF(preset.lensFocalLengthCm);
    setEyeViewObjU(preset.objectDistanceCm);
    setEyeViewEyeX(safeEyeX);
    setEyeViewGlassesFocalCm(preset.glassesFocalCm);
    setEyeViewGlassesX(
      Number(
        Math.max(
          presetMinGap,
          Math.min(safeEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, safeEyeX - EYE_GLASSES_TO_H_CM),
        ).toFixed(2),
      ),
    );
    setEyeViewGlassesEnabled(preset.glassesEnabled);
  };

  const resetEyeViewing = () => {
    const defaultMinGap = computeEyeViewingMinGlassesGapCm(EYE_VIEW_DEFAULT_F_CM, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
    setEyeViewSourceKind('f-led');
    setEyeViewLensF(EYE_VIEW_DEFAULT_F_CM);
    setEyeViewLensX(0);
    setEyeViewObjU(EYE_VIEW_DEFAULT_U_CM);
    setEyeViewEyeX(EYE_VIEW_DEFAULT_EYE_X_CM);
    setEyeViewGlassesEnabled(false);
    setEyeViewGlassesFocalCm(EYE_VIEW_DEFAULT_GLASSES_F_CM);
    setEyeViewGlassesX(Number(Math.max(defaultMinGap, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)));
    dispatchSingleEye({ type: 'SET_SHOW_LABELS', showLabels: true });
  };

  return {
    eyeSubMode,
    setEyeSubMode,
    dispatchSingleEye,
    eyePresetMode,
    eyeFocalLengthCm,
    eyeAxialElongationCm,
    eyeGlassesEnabled,
    eyeGlassesFocalCm,
    eyeObjectAtInfinity,
    eyeObjectDistCm,
    eyeShowLabels,
    eyeAutoAccommodate,
    eyeViewSourceKind,
    setEyeViewSourceKind,
    eyeViewLensF,
    setEyeViewLensF: updateEyeViewLensF,
    eyeViewLensX,
    setEyeViewLensX,
    eyeViewObjU,
    setEyeViewObjU,
    eyeViewEyeX,
    setEyeViewEyeX,
    eyeViewGlassesEnabled,
    setEyeViewGlassesEnabled,
    eyeViewGlassesFocalCm,
    setEyeViewGlassesFocalCm,
    eyeViewGlassesX,
    setEyeViewGlassesX,
    eyeRefraction,
    exactGlassesFocalCm,
    eyeResult,
    eyeViewingResult,
    minGlassesGapCm,
    updateEyeViewEyeX,
    updateEyeViewLensX,
    setEyeViewGlassesEnabledSafe,
    applyEyeViewingPreset,
    resetEyeViewing,
  };
}
