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
        eyeObjectAtInfinity || !eyeAutoAccommodate ? eyeFocalLengthCm : EYE_F_MAX_CM,
      ),
    [eyeAxialElongationCm, eyeObjectAtInfinity, eyeAutoAccommodate, eyeFocalLengthCm],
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

  /**
   * Slide the main convex lens horizontally to `rawNextLensX` while keeping the object,
   * optional glasses, and eyeball anchored at their current world positions on the rail.
   */
  const updateEyeViewLensX = (rawNextLensX: number) => {
    const objWorldX = eyeViewLensX - eyeViewObjU;
    const eyeWorldX = eyeViewLensX + eyeViewEyeX;
    const glassesWorldX = eyeViewLensX + eyeViewGlassesX;
    const mainHalfThick = Math.min(2.1, 0.14 + (4.4 * 4.4) / Math.max(4.5, 2 * Math.max(3, eyeViewLensF)));
    const minGlassesGap = Math.max(1.7, mainHalfThick + 0.72 + 0.15);
    const minLensX = Math.max(-24, objWorldX + 4, eyeWorldX - 50);
    const maxLensX = Math.min(
      24,
      objWorldX + 35,
      eyeViewGlassesEnabled ? glassesWorldX - minGlassesGap : eyeWorldX - 3,
      eyeWorldX - (eyeViewGlassesEnabled ? 3.1 : 3),
    );
    if (maxLensX < minLensX) return;
    const nextLensX = Number(Math.max(minLensX, Math.min(maxLensX, rawNextLensX)).toFixed(1));
    const nextObjU = Number(Math.max(4, Math.min(35, nextLensX - objWorldX)).toFixed(1));
    const nextEyeX = Number(Math.max(eyeViewGlassesEnabled ? 3.1 : 3, Math.min(50, eyeWorldX - nextLensX)).toFixed(1));
    const nextGlassesX = Number(
      Math.max(minGlassesGap, Math.min(nextEyeX - 1.4, glassesWorldX - nextLensX)).toFixed(2),
    );
    setEyeViewLensX(nextLensX);
    setEyeViewObjU(nextObjU);
    setEyeViewEyeX(nextEyeX);
    if (eyeViewGlassesEnabled) {
      setEyeViewGlassesX(nextGlassesX);
    }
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
    updateEyeViewEyeX,
    updateEyeViewLensX,
  };
}
