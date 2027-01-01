import { useMemo, useReducer, useState } from 'react';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_MAX_ABS_FOCAL_CM,
  EYE_GLASSES_MIN_ABS_FOCAL_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
  solveStandaloneEyeAccommodationCm,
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
import {
  INITIAL_SINGLE_EYE_STATE,
  SINGLE_EYE_PRESET_SPECS,
  singleEyeReducer,
  solveSingleEyeAutoState,
  type SingleEyeState,
} from './eyeStateReducer';

export interface ModeCInitialUrlParams {
  readonly focalLengthCm?: number;
  readonly objectDistanceCm?: number;
  readonly objectAtInfinity?: boolean;
}

function buildInitialSingleEyeState(initialParams?: ModeCInitialUrlParams): SingleEyeState {
  if (!initialParams) return INITIAL_SINGLE_EYE_STATE;
  const hasU = typeof initialParams.objectDistanceCm === 'number' && Number.isFinite(initialParams.objectDistanceCm);
  const hasInf = typeof initialParams.objectAtInfinity === 'boolean';
  if (!hasU && !hasInf) return INITIAL_SINGLE_EYE_STATE;
  const nextInf = hasInf ? initialParams.objectAtInfinity! : hasU ? false : INITIAL_SINGLE_EYE_STATE.objectAtInfinity;
  const nextU = hasU
    ? Number(Math.max(10, Math.min(104, initialParams.objectDistanceCm!)).toFixed(1))
    : INITIAL_SINGLE_EYE_STATE.objectDistCm;
  return solveSingleEyeAutoState({
    ...INITIAL_SINGLE_EYE_STATE,
    objectAtInfinity: nextInf,
    objectDistCm: nextU,
  });
}

export function useModeCState(
  initialEyeSubMode: 'single-eye' | 'view-lens',
  initialParams?: ModeCInitialUrlParams,
) {
  const [eyeSubMode, setEyeSubMode] = useState<'single-eye' | 'view-lens'>(initialEyeSubMode);
  const [singleEyeState, dispatchSingleEye] = useReducer(
    singleEyeReducer,
    initialEyeSubMode === 'single-eye' ? initialParams : undefined,
    buildInitialSingleEyeState,
  );
  const {
    presetMode: eyePresetMode,
    focalLengthCm: eyeFocalLengthCm,
    axialElongationCm: eyeAxialElongationCm,
    glassesEnabled: eyeGlassesEnabled,
    glassesFocalCm: eyeGlassesFocalCm,
    objectAtInfinity: eyeObjectAtInfinity,
    objectDistCm: eyeObjectDistCm,
    showLabels: eyeShowLabels,
    accommodationLimitHit: eyeAccommodationLimitHit,
  } = singleEyeState;

  const [eyeViewSourceKind, setEyeViewSourceKind] = useState<'f-led' | 'candle'>('f-led');
  const [eyeViewLensF, setEyeViewLensF] = useState(() =>
    initialEyeSubMode === 'view-lens' &&
    typeof initialParams?.focalLengthCm === 'number' &&
    Number.isFinite(initialParams.focalLengthCm)
      ? Number(Math.max(5, Math.min(18, initialParams.focalLengthCm)).toFixed(1))
      : EYE_VIEW_DEFAULT_F_CM,
  );
  const [eyeViewLensX, setEyeViewLensX] = useState(0);
  const [eyeViewObjU, setEyeViewObjU] = useState(() =>
    initialEyeSubMode === 'view-lens' &&
    typeof initialParams?.objectDistanceCm === 'number' &&
    Number.isFinite(initialParams.objectDistanceCm)
      ? Number(Math.max(EYE_VIEW_MIN_U_CM, Math.min(EYE_VIEW_MAX_U_CM, initialParams.objectDistanceCm)).toFixed(1))
      : EYE_VIEW_DEFAULT_U_CM,
  );
  const [eyeViewEyeX, setEyeViewEyeX] = useState(EYE_VIEW_DEFAULT_EYE_X_CM);
  const [eyeViewGlassesEnabled, setEyeViewGlassesEnabled] = useState(false);
  const [eyeViewGlassesFocalCm, setEyeViewGlassesFocalCm] = useState(EYE_VIEW_DEFAULT_GLASSES_F_CM);
  const [eyeViewGlassesX, setEyeViewGlassesX] = useState(
    Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)),
  );
  const [eyeViewShowLabels, setEyeViewShowLabels] = useState(true);

  // True relaxed-eye far-point refraction error (never polluted by near accommodation or hyperopic compensation).
  const eyeRefraction = useMemo(
    () => evaluateAxialRefractionError(eyeAxialElongationCm, EYE_GLASSES_TO_H_CM, EYE_F_MAX_CM),
    [eyeAxialElongationCm],
  );

  // Clinical prescription for "精准配镜":
  // - Presbyopia: no glasses needed when viewing within accommodation range (e.g. far ∞);
  //   when viewing near beyond f_min, prescribe the exact reading convex lens.
  // - Axial myopia / hyperopia: prefer the relaxed-eye full distance Rx whenever it keeps
  //   the current object distance within accommodation range (so one pair works for both far & 25 cm);
  //   if an extreme near target (e.g. 10~18 cm for 40yo hyperopia) still exceeds f_min under distance Rx,
  //   fall back to the exact near-vision Rx for the current object distance.
  // - Emmetropia (ΔL = 0) viewing closer than near point: prescribe exact near aid.
  const exactGlassesFocalCm = useMemo(() => {
    const spec = SINGLE_EYE_PRESET_SPECS[eyePresetMode];
    const objDist = eyeObjectAtInfinity ? Number.POSITIVE_INFINITY : eyeObjectDistCm;
    const bareAccom = solveStandaloneEyeAccommodationCm({
      objectDistCm: objDist,
      axialElongationCm: eyeAxialElongationCm,
      minFocalLengthCm: spec.minFocalLengthCm,
      maxFocalLengthCm: spec.maxFocalLengthCm,
    });
    if (eyePresetMode === 'presbyopia') {
      if (eyeObjectAtInfinity || bareAccom.isWithinAccommodationRange) return null;
      return solveExactGlassesFocalCm({
        objectDistCm: eyeObjectDistCm,
        eyeFocalLengthCm: spec.minFocalLengthCm,
        axialElongationCm: eyeAxialElongationCm,
      });
    }
    if (eyeRefraction.correctionGlassesFocalCm !== null) {
      const distRx = eyeRefraction.correctionGlassesFocalCm;
      const underDistRx = solveStandaloneEyeAccommodationCm({
        objectDistCm: objDist,
        axialElongationCm: eyeAxialElongationCm,
        glassesFocalLengthCm: distRx,
        minFocalLengthCm: spec.minFocalLengthCm,
        maxFocalLengthCm: spec.maxFocalLengthCm,
      });
      if (underDistRx.isWithinAccommodationRange) {
        return distRx;
      }
      return (
        solveExactGlassesFocalCm({
          objectDistCm: objDist,
          eyeFocalLengthCm: underDistRx.focalLengthCm,
          axialElongationCm: eyeAxialElongationCm,
        }) ?? distRx
      );
    }
    if (!bareAccom.isWithinAccommodationRange) {
      return solveExactGlassesFocalCm({
        objectDistCm: objDist,
        eyeFocalLengthCm: bareAccom.focalLengthCm,
        axialElongationCm: eyeAxialElongationCm,
      });
    }
    return null;
  }, [eyePresetMode, eyeObjectAtInfinity, eyeObjectDistCm, eyeAxialElongationCm, eyeRefraction]);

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

  const setEyeViewGlassesEnabledSafe = (
    enabled: boolean,
    recomputeMode?: 'convex' | 'concave' | 'auto',
  ) => {
    if (enabled) {
      let safeEyeX = eyeViewEyeX;
      let safeGlassesX = eyeViewGlassesX;
      if (!eyeViewGlassesEnabled) {
        const minEyeX = computeEyeViewingMinEyeXCm(eyeViewLensF, true, EYE_VIEWING_MAIN_LENS_RADIUS_CM);
        safeEyeX = Number(Math.max(minEyeX, Math.min(50, eyeViewEyeX)).toFixed(1));
        safeGlassesX = Number(
          Math.max(
            minGlassesGapCm,
            Math.min(safeEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, safeEyeX - EYE_GLASSES_TO_H_CM),
          ).toFixed(2),
        );
        if (safeEyeX !== eyeViewEyeX) {
          setEyeViewEyeX(safeEyeX);
        }
        setEyeViewGlassesX(safeGlassesX);
      }
      if (recomputeMode) {
        if (recomputeMode === 'convex') {
          // Start at a low initial power (+100°) so students clearly see defocus before tuning or clicking 精准配镜
          setEyeViewGlassesFocalCm(100.0);
        } else if (recomputeMode === 'concave') {
          setEyeViewGlassesFocalCm(-100.0);
        } else {
          const recomputed = evaluateEyeViewingConvexLens({
            lensFocalLengthCm: eyeViewLensF,
            objectDistanceCm: eyeViewObjU,
            eyeXCm: safeEyeX,
            glassesFocalLengthCm: eyeViewGlassesFocalCm,
            glassesXCm: safeGlassesX,
            mainLensRadiusCm: EYE_VIEWING_MAIN_LENS_RADIUS_CM,
          });
          const fOpt = recomputed.exactCorrectionGlassesFocalCm;
          if (fOpt !== null) {
            setEyeViewGlassesFocalCm(
              fOpt < 0
                ? Number(Math.max(-EYE_GLASSES_MAX_ABS_FOCAL_CM, Math.min(-EYE_GLASSES_MIN_ABS_FOCAL_CM, fOpt)).toFixed(2))
                : Number(Math.max(EYE_GLASSES_MIN_ABS_FOCAL_CM, Math.min(EYE_GLASSES_MAX_ABS_FOCAL_CM, fOpt)).toFixed(2)),
            );
          }
        }
      }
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
    setEyeViewShowLabels(true);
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
    eyeAccommodationLimitHit,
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
    eyeViewShowLabels,
    setEyeViewShowLabels,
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
