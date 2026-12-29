import { useMemo, useReducer, useState } from 'react';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
} from '../../domain/optics/humanEyeEngine';
import {
  EYE_VIEW_DEFAULT_EYE_X_CM,
  EYE_VIEW_DEFAULT_F_CM,
  EYE_VIEW_DEFAULT_GLASSES_F_CM,
  EYE_VIEW_DEFAULT_U_CM,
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
  const [eyeViewObjU, setEyeViewObjU] = useState(EYE_VIEW_DEFAULT_U_CM);
  const [eyeViewEyeX, setEyeViewEyeX] = useState(EYE_VIEW_DEFAULT_EYE_X_CM);
  const [eyeViewGlassesEnabled, setEyeViewGlassesEnabled] = useState(false);
  const [eyeViewGlassesFocalCm, setEyeViewGlassesFocalCm] = useState(EYE_VIEW_DEFAULT_GLASSES_F_CM);
  const [eyeViewGlassesX, setEyeViewGlassesX] = useState(
    Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)),
  );

  const eyeRefraction = useMemo(
    () => evaluateAxialRefractionError(eyeAxialElongationCm, EYE_GLASSES_TO_H_CM, EYE_F_MAX_CM),
    [eyeAxialElongationCm],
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

  const eyeViewingResult = useMemo(
    () =>
      evaluateEyeViewingConvexLens({
        lensFocalLengthCm: eyeViewLensF,
        objectDistanceCm: eyeViewObjU,
        eyeXCm: eyeViewEyeX,
        glassesFocalLengthCm: eyeViewGlassesEnabled ? eyeViewGlassesFocalCm : null,
        glassesXCm: eyeViewGlassesEnabled ? eyeViewGlassesX : null,
      }),
    [eyeViewLensF, eyeViewObjU, eyeViewEyeX, eyeViewGlassesEnabled, eyeViewGlassesFocalCm, eyeViewGlassesX],
  );

  const updateEyeViewEyeX = (rawNextX: number) => {
    const minEyeX = eyeViewGlassesEnabled ? 3.1 : 3;
    const clampedX = Number(Math.max(minEyeX, Math.min(50, rawNextX)).toFixed(1));
    setEyeViewEyeX(clampedX);
    setEyeViewGlassesX((prevGX) =>
      !eyeViewGlassesEnabled || prevGX > clampedX - 1.4 || prevGX < 1.7
        ? Number(Math.max(1.7, Math.min(clampedX - 1.4, clampedX - EYE_GLASSES_TO_H_CM)).toFixed(2))
        : prevGX,
    );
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
    setEyeViewLensF,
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
    updateEyeViewEyeX,
  };
}
