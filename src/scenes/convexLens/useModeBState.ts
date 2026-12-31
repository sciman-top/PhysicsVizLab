import { useMemo, useState } from 'react';
import { analyticCoCDiameterCm } from '../../domain/optics/apertureIntegration';
import { EYE_DEFAULT_PUPIL_RADIUS_CM, EYE_F_MAX_CM, EYE_N_VITREOUS } from '../../domain/optics/humanEyeEngine';
import type { LocusShape2D } from '../../domain/optics/locus2d';
import {
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  MAX_OBJECT_DISTANCE_CM,
  SPHERE_RADIUS_CM,
} from '../../domain/optics/presets';
import {
  classifySphereConjugateState,
  evaluateModeBObjectImaging,
  getModeBMinObjectDistanceCm,
  getSpherePresetAvailability,
  solveThinLensParaxial,
} from '../../domain/optics/thinLens3d';
import type { ModeBObjectKind } from '../../render/optics/modeB3dImage';
import type { ModeBViewMode } from './ModeBPanel';

export interface ModeBInitialOptions {
  initialView: ModeBViewMode;
  initialObject: ModeBObjectKind;
  initialFocalLengthCm: number;
  initialObjectDistanceCm: number;
  initialRetinaEnabled: boolean;
}

export function useModeBState(init: ModeBInitialOptions) {
  const [focalLengthCm, setFocalLengthCm] = useState(init.initialFocalLengthCm);
  const [lensXCm, setLensXCm] = useState(0);
  const [lensOffsetYCm, setLensOffsetYCm] = useState(0);
  const [modeBObject, setModeBObject] = useState<ModeBObjectKind>(init.initialObject);
  const [objectDistanceCm, setObjectDistanceCm] = useState(() => {
    const minU = getModeBMinObjectDistanceCm(init.initialObject, init.initialFocalLengthCm);
    return Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, init.initialObjectDistanceCm));
  });
  const [modeBViewMode, setModeBViewMode] = useState<ModeBViewMode>(init.initialView);
  const [modeBRetinaEnabled, setModeBRetinaEnabled] = useState(init.initialRetinaEnabled);
  const [modeBRetinaDistCm, setModeBRetinaDistCm] = useState(() => {
    if (init.initialFocalLengthCm <= 2.2) {
      const minU = getModeBMinObjectDistanceCm(init.initialObject, init.initialFocalLengthCm);
      const safeU = Math.max(minU, init.initialObjectDistanceCm);
      const vEye =
        (EYE_N_VITREOUS * safeU * init.initialFocalLengthCm) /
        Math.max(0.1, safeU - init.initialFocalLengthCm);
      return Number(Math.max(1.8, Math.min(4.2, vEye)).toFixed(2));
    }
    return 2.44;
  });
  const [modeB2DPlaying, setModeB2DPlaying] = useState(true);
  const [modeB2DPointT, setModeB2DPointT] = useState(0.12);
  const [modeB2DShowFullLocus, setModeB2DShowFullLocus] = useState(true);
  const [modeB2DResetNonce, setModeB2DResetNonce] = useState(0);

  const modeB2DShape: LocusShape2D =
    modeBObject === 'sphere' ? 'circle' : modeBObject === 'cone' ? 'triangle' : 'square';

  const paraxial = useMemo(
    () => solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm, lensXCm),
    [focalLengthCm, objectDistanceCm, lensOffsetYCm, lensXCm],
  );

  const modeBNPrime = modeBViewMode === '3d' && focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
  const modeBMinU = getModeBMinObjectDistanceCm(modeBObject, focalLengthCm);

  const modeBImaging = useMemo(
    () => evaluateModeBObjectImaging(modeBObject, focalLengthCm, objectDistanceCm, modeBNPrime),
    [modeBObject, focalLengthCm, objectDistanceCm, modeBNPrime],
  );

  const sphereState = useMemo(
    () => classifySphereConjugateState(focalLengthCm, objectDistanceCm, SPHERE_RADIUS_CM, undefined, modeBNPrime),
    [focalLengthCm, objectDistanceCm, modeBNPrime],
  );

  const sphereAvail = useMemo(
    () => getSpherePresetAvailability(focalLengthCm, SPHERE_RADIUS_CM),
    [focalLengthCm],
  );

  const modeBRetinaMetrics = useMemo(() => {
    const isEyeScale = focalLengthCm <= 2.2;
    const nPrime = isEyeScale ? EYE_N_VITREOUS : 1;
    if (paraxial.imageType !== 'real' || paraxial.imageDistanceCm === null) {
      return {
        cocCm: null,
        imageDistCm: null,
        sharpnessPct: 0,
        blurFactor: 0.14,
        imageHeightCm: null,
        focusLabel: '虚像 · 视网膜无实像',
        focusColor: '#fda4af',
      };
    }
    const vTargetCm = paraxial.imageDistanceCm * nPrime;
    const pupilR = isEyeScale ? EYE_DEFAULT_PUPIL_RADIUS_CM : DEFAULT_LENS_RADIUS_CM * 0.35;
    const coc = analyticCoCDiameterCm(pupilR, modeBRetinaDistCm, vTargetCm);
    const refBlur = isEyeScale ? 0.04 : 0.45;
    const normDefocus = coc / refBlur;
    const sharp = Math.round((1 / (1 + normDefocus ** 2)) * 100);
    const blurFactor = Math.min(0.16, 0.16 * (1 - 1 / (1 + normDefocus * 0.42)));
    const imageHeightCm = modeBImaging.maxRealImageHeightCm;
    const diff = vTargetCm - modeBRetinaDistCm;
    const tol = isEyeScale ? 0.08 : 0.45;
    const focusLabel =
      modeBImaging.regime === 'straddling-focus'
        ? '物体横跨焦面 · 像已分裂'
        : Math.abs(diff) <= tol
          ? '成像于视网膜上（清晰）'
          : diff > 0
            ? '像落视网膜后（散焦）'
            : '像落视网膜前（散焦）';
    const focusColor =
      modeBImaging.regime === 'straddling-focus'
        ? '#fda4af'
        : Math.abs(diff) <= tol
          ? '#4ade80'
          : '#fbbf24';
    return {
      cocCm: coc,
      imageDistCm: vTargetCm,
      sharpnessPct: sharp,
      blurFactor,
      imageHeightCm,
      focusLabel,
      focusColor,
    };
  }, [focalLengthCm, modeBImaging, modeBRetinaDistCm, paraxial]);

  const handleDragLensPosition = (nextLensX: number, nextLensY: number) => {
    const sourceAbsX = lensXCm - objectDistanceCm;
    const minU = getModeBMinObjectDistanceCm(modeBObject, focalLengthCm);
    const minLensX = Math.max(BENCH_MIN_X_CM + 12, sourceAbsX + minU);
    const maxLensX = Math.min(BENCH_MAX_X_CM - 12, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
    const clampedLensX = Number(
      Math.max(Math.min(minLensX, maxLensX), Math.min(Math.max(minLensX, maxLensX), nextLensX)).toFixed(1),
    );
    setLensXCm(clampedLensX);
    setObjectDistanceCm(
      Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1)),
    );
    setLensOffsetYCm(nextLensY);
  };

  const changeFocalLength = (nextF: number) => {
    setFocalLengthCm(nextF);
    if (nextF > 2.2 && modeBRetinaEnabled) {
      setModeBRetinaEnabled(false);
    }
    const nextMinU = getModeBMinObjectDistanceCm(modeBObject, nextF);
    if (objectDistanceCm < nextMinU) {
      setObjectDistanceCm(nextMinU);
    }
  };

  const changeObject = (nextKind: ModeBObjectKind) => {
    setModeBObject(nextKind);
    const nextMinU = getModeBMinObjectDistanceCm(nextKind, focalLengthCm);
    if (objectDistanceCm < nextMinU) {
      setObjectDistanceCm(nextMinU);
    }
  };

  const change2DShape = (shape: LocusShape2D) => {
    const nextObj: ModeBObjectKind =
      shape === 'circle' ? 'sphere' : shape === 'triangle' ? 'cone' : 'cube';
    changeObject(nextObj);
    setModeB2DPointT(0);
    setModeB2DPlaying(true);
  };

  const toggleRetina = (onCameraSide2D: () => void) => {
    if (modeBViewMode === '2d') return;
    const next = !modeBRetinaEnabled;
    setModeBRetinaEnabled(next);
    if (next) {
      const fEye = EYE_F_MAX_CM;
      const eyeMinU = getModeBMinObjectDistanceCm(modeBObject, fEye);
      const uEye = Math.max(12, eyeMinU, objectDistanceCm);
      setFocalLengthCm(fEye);
      setObjectDistanceCm(uEye);
      const rawV = (EYE_N_VITREOUS * uEye * fEye) / Math.max(0.2, uEye - fEye);
      setModeBRetinaDistCm(Number(Math.max(1.8, Math.min(4.2, rawV)).toFixed(2)));
      onCameraSide2D();
    } else if (focalLengthCm <= 2.2) {
      setFocalLengthCm(10);
      onCameraSide2D();
    }
  };

  const resetModeB = () => {
    setFocalLengthCm(10);
    setLensXCm(0);
    setObjectDistanceCm(25);
    setLensOffsetYCm(0);
    setModeBObject('sphere');
    setModeBRetinaEnabled(false);
    setModeB2DPointT(0.12);
    setModeB2DPlaying(true);
    setModeB2DShowFullLocus(true);
    setModeB2DResetNonce((n) => n + 1);
  };

  return {
    focalLengthCm,
    setFocalLengthCm: changeFocalLength,
    lensXCm,
    lensOffsetYCm,
    objectDistanceCm,
    setObjectDistanceCm,
    modeBObject,
    modeB2DShape,
    modeBViewMode,
    setModeBViewMode,
    modeBRetinaEnabled,
    setModeBRetinaEnabled,
    modeBRetinaDistCm,
    setModeBRetinaDistCm,
    modeB2DPlaying,
    setModeB2DPlaying,
    modeB2DPointT,
    setModeB2DPointT,
    modeB2DShowFullLocus,
    setModeB2DShowFullLocus,
    modeB2DResetNonce,
    setModeB2DResetNonce,
    paraxial,
    modeBNPrime,
    modeBMinU,
    modeBImaging,
    sphereState,
    sphereAvail,
    modeBRetinaMetrics,
    handleDragLensPosition,
    changeObject,
    change2DShape,
    toggleRetina,
    resetModeB,
  };
}
