import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  BENCH_MAX_X_CM,
  CANDLE_ABOVE_AXIS_BASE_Y_CM,
  CANDLE_CENTER_AXIS_BASE_Y_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  MAX_FOCAL_LENGTH_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_FOCAL_LENGTH_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
  OCCLUSION_PRESETS,
  SPHERE_MIN_U_CM,
  SPHERE_RADIUS_CM,
  parseConvexLensUrlParams,
  snapBenchFocalLengthCm,
  type OcclusionPresetId,
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../domain/optics/presets';
import { analyticCoCDiameterCm } from '../domain/optics/apertureIntegration';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateAxialRefractionError,
  evaluateEyeViewingConvexLens,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
} from '../domain/optics/humanEyeEngine';
import {
  classifySphereConjugateState,
  getSpherePresetAvailability,
  solveThinLensParaxial,
} from '../domain/optics/thinLens3d';
import {
  ConvexLensCanvas,
  type ConvexLensCameraPreset,
  type FLedAlignmentMode,
} from '../render/ConvexLensCanvas';
import type { ModeBObjectKind, NezhaPoseId } from '../render/optics/modeB3dImage';
import type { GpuOccluderMode } from '../render/optics/screenApertureShader';
import {
  computeThickLensTelemetry,
  type AberrationPresetId,
} from '../render/optics/thickLensRig';
import type { OpticalMaterialId } from '../domain/optics/snellThickLens';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { readMergedUrlParams } from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Formula, Frac, Op, Unit, Var } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import {
  BAR_DIVIDER_STYLE,
  EYE_VIEW_DEFAULT_EYE_X_CM,
  EYE_VIEW_DEFAULT_F_CM,
  EYE_VIEW_DEFAULT_GLASSES_F_CM,
  EYE_VIEW_DEFAULT_U_CM,
  MODE_B_TYPICAL_FOCAL_LENGTHS_CM,
  RAY_LEVEL_LABELS,
  SPHERE_SHORT_LABELS,
  TYPICAL_FOCAL_LENGTHS_CM,
} from './convexLens/constants';
import {
  EyeViewingControlBarSlice,
  EyeViewingPerceptionCard,
} from './convexLens/EyeViewingPanels';
import {
  ModeAControlBarGroups,
  ModeAOccluderPill,
  type ModeADropupId,
} from './convexLens/ModeAPanel';
import {
  ModeBControlBarGroups,
  type ModeBDropupId,
} from './convexLens/ModeBPanel';
import { RegimeStatusBadge } from './convexLens/RegimeStatusBadge';
import { SingleEyeControlBarSlice } from './convexLens/SingleEyePanels';
import { ThickLensControlBarGroups } from './convexLens/ThickLensPanel';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

type BottomMenuId =
  | 'focal'
  | 'ray'
  | 'eye-preset'
  | Exclude<ModeADropupId, null>
  | Exclude<ModeBDropupId, null>
  | null;

const RAY_SHORT_LABELS: Record<RayDisplayLevel, string> = {
  0: '关闭',
  1: '两条',
  2: '三条',
  3: '光锥',
  4: '光线+光锥',
};

const SOURCE_KINDS = ['f-led', 'candle', 'uniform-disk'] as const;
const SCREEN_MATERIALS = ['black-matte', 'white-matte', 'frosted-glass'] as const;
const RAY_LEVELS = [0, 1, 2, 3, 4] as const;

export function ConvexLensLesson() {
  const initialUrl = useMemo(() => parseConvexLensUrlParams(readMergedUrlParams()), []);
  const watermark = useWatermark();

  const [labMode, setLabMode] = useState<'mode-a' | 'mode-b' | 'mode-c' | 'mode-d'>('mode-a');
  const [fLedAlign, setFLedAlign] = useState<FLedAlignmentMode>('center-axis');
  const [candleAlign, setCandleAlign] = useState<FLedAlignmentMode>('above-axis');
  const [modeBObject, setModeBObject] = useState<ModeBObjectKind>('sphere');
  const [modeBNezhaPose, setModeBNezhaPose] = useState<NezhaPoseId>(() => {
    const raw = readMergedUrlParams().get('nezhaPose');
    return raw === 'thrust' || raw === 'crane' || raw === 'flourish' || raw === 'stance' ? raw : 'stance';
  });
  const [modeBNezhaPlaying, setModeBNezhaPlaying] = useState<boolean>(() => {
    const p = readMergedUrlParams();
    const rawPlay = p.get('nezhaPlay');
    if (rawPlay === '1' || rawPlay === 'true') return true;
    if (rawPlay === '0' || rawPlay === 'false') return false;
    return p.get('nezhaPose') === 'flourish';
  });
  const [modeBSectionCut, setModeBSectionCut] = useState(false);
  const [modeBRetinaEnabled, setModeBRetinaEnabled] = useState(false);
  const [modeBRetinaDistCm, setModeBRetinaDistCm] = useState(2.44);

  // Phase 4B: Thick-lens & 6-aberration lab state
  const [aberrationPreset, setAberrationPreset] = useState<AberrationPresetId>('spherical');
  const [thickLensMaterial, setThickLensMaterial] = useState<OpticalMaterialId>('N-BK7');
  const [thickLensRadiusCm, setThickLensRadiusCm] = useState(10);
  const [thickLensStopSide, setThickLensStopSide] = useState<'front' | 'rear'>('front');

  // Phase 4A: Decoupled Reduced-Eye & Myopia/Hyperopia Correction + Eye Viewing Convex Lens state
  const [eyeSubMode, setEyeSubMode] = useState<'single-eye' | 'view-lens'>('single-eye');
  const [eyeFocalLengthCm, setEyeFocalLengthCm] = useState(EYE_F_MAX_CM);
  const [eyeAxialElongationCm, setEyeAxialElongationCm] = useState(0.1);
  const [eyeGlassesEnabled, setEyeGlassesEnabled] = useState(false);
  const [eyeGlassesFocalCm, setEyeGlassesFocalCm] = useState(-12.2);
  const [eyeObjectAtInfinity, setEyeObjectAtInfinity] = useState(true);
  const [eyeObjectDistCm, setEyeObjectDistCm] = useState(25);
  const [eyeShowLabels, setEyeShowLabels] = useState(true);
  // Secondary-imaging state (王耀强《眼睛直接观察凸透镜成像时的各种问题》: default f=10, u=20, eye near right edge at 44 cm)
  const [eyeViewSourceKind, setEyeViewSourceKind] = useState<'f-led' | 'candle'>('f-led');
  const [eyeViewLensF, setEyeViewLensF] = useState(EYE_VIEW_DEFAULT_F_CM);
  const [eyeViewObjU, setEyeViewObjU] = useState(EYE_VIEW_DEFAULT_U_CM);
  const [eyeViewEyeX, setEyeViewEyeX] = useState(EYE_VIEW_DEFAULT_EYE_X_CM);
  const [eyeViewGlassesEnabled, setEyeViewGlassesEnabled] = useState(false);
  const [eyeViewGlassesFocalCm, setEyeViewGlassesFocalCm] = useState(EYE_VIEW_DEFAULT_GLASSES_F_CM);

  // Clamp initial URL focalLengthCm into Mode A's legal slider domain [5, 20] so sliders & split-view never deadlock
  const [focalLengthCm, setFocalLengthCm] = useState(() =>
    Math.max(5, Math.min(20, initialUrl.focalLengthCm)),
  );
  const [lensXCm, setLensXCm] = useState(0);
  const [objectDistanceCm, setObjectDistanceCm] = useState(initialUrl.objectDistanceCm);
  const [uDraft, setUDraft] = useState<string | null>(null);
  const [screenDistanceCm, setScreenDistanceCm] = useState(initialUrl.screenDistanceCm);
  const [rayDisplayLevel, setRayDisplayLevel] = useState<RayDisplayLevel>(initialUrl.rayDisplayLevel);
  const [showBlindZone, setShowBlindZone] = useState(true);
  const [sourceKind, setSourceKind] = useState<SourceKind>(initialUrl.sourceKind);
  const [sourceDiameterCm, setSourceDiameterCm] = useState(12);
  const [sourceOffsetYCm, setSourceOffsetYCm] = useState(0);
  const [collimatedParallel, setCollimatedParallel] = useState(false);
  const [screenMaterial, setScreenMaterial] = useState<ScreenMaterialKind>(initialUrl.screenMaterial);
  const [screenRemoved, setScreenRemoved] = useState(true);
  const [showSpatialImage, setShowSpatialImage] = useState(true);
  const [screenLoupeEnabled, setScreenLoupeEnabled] = useState(false);
  const [loupeCenterNorm, setLoupeCenterNorm] = useState<{ x: number; y: number }>({ x: 0.72, y: 0.46 });
  const stageOverlayRef = useRef<HTMLDivElement | null>(null);
  const loupeDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const [occluderMode, setOccluderMode] = useState<GpuOccluderMode>(0);
  const [occluderXCm, setOccluderXCm] = useState(-15);
  const [occluderOffsetYCm, setOccluderOffsetYCm] = useState(0);
  const [activeOccPreset, setActiveOccPreset] = useState<OcclusionPresetId | null>(null);

  const [candleBaseYCm, setCandleBaseYCm] = useState(CANDLE_ABOVE_AXIS_BASE_Y_CM);
  const [lensOffsetYCm, setLensOffsetYCm] = useState(0);
  const [screenOffsetYCm, setScreenOffsetYCm] = useState(0);

  // Reversibility split-view, imperative zero-rerender camera sync & ghost marker
  const [reversibilityGhostXCm, setReversibilityGhostXCm] = useState<number | null>(null);
  const [reversibilitySplitView, setReversibilitySplitView] = useState(false);
  const upperPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number]) => void) | null
  >(null);
  const lowerPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number]) => void) | null
  >(null);

  // Dropup menus (unified single-open state so popups never overlap; close on Escape or outside click)
  const [bottomMenu, setBottomMenu] = useState<BottomMenuId>(null);
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  const toggleBottomMenu = (id: Exclude<BottomMenuId, null>) =>
    setBottomMenu((cur) => (cur === id ? null : id));

  useEffect(() => {
    if (bottomMenu === null) return;
    const onDocPointerDown = (ev: PointerEvent) => {
      if (bottomBarRef.current && !bottomBarRef.current.contains(ev.target as Node)) {
        setBottomMenu(null);
      }
    };
    const onDocKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setBottomMenu(null);
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [bottomMenu]);

  // No floating right-side drawer: overlays anchor directly against the 22px right stage margin
  const overlayRightOffsetPx = 22;
  const [showNotes, setShowNotes] = useState(false);
  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');
  const [renderStatus, setRenderStatus] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{
    id: number;
    preset: ConvexLensCameraPreset;
  } | null>(null);
  const camSeqRef = useRef(0);

  const issueCamera = (preset: ConvexLensCameraPreset) => {
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, preset });
  };

  const paraxial = useMemo(
    () => solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm),
    [focalLengthCm, objectDistanceCm, lensOffsetYCm],
  );

  const modeBNPrime = labMode === 'mode-b' && focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;

  const sphereState = useMemo(
    () => classifySphereConjugateState(focalLengthCm, objectDistanceCm, SPHERE_RADIUS_CM, undefined, modeBNPrime),
    [focalLengthCm, objectDistanceCm, modeBNPrime],
  );

  const sphereAvail = useMemo(
    () => getSpherePresetAvailability(focalLengthCm, SPHERE_RADIUS_CM),
    [focalLengthCm],
  );

  const eyeRefraction = useMemo(
    () => evaluateAxialRefractionError(eyeAxialElongationCm, EYE_GLASSES_TO_H_CM, eyeFocalLengthCm),
    [eyeAxialElongationCm, eyeFocalLengthCm],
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
      }),
    [eyeViewLensF, eyeViewObjU, eyeViewEyeX, eyeViewGlassesEnabled, eyeViewGlassesFocalCm],
  );

  const thickLensTelemetry = useMemo(
    () =>
      computeThickLensTelemetry({
        aberrationPreset,
        materialId: thickLensMaterial,
        curvatureRadiusCm: thickLensRadiusCm,
        stopSide: thickLensStopSide,
      }),
    [aberrationPreset, thickLensMaterial, thickLensRadiusCm, thickLensStopSide],
  );

  const cocDiameterCm = useMemo(() => {
    if (paraxial.imageType !== 'real' || paraxial.imageDistanceCm === null) return null;
    return analyticCoCDiameterCm(DEFAULT_LENS_RADIUS_CM, screenDistanceCm, paraxial.imageDistanceCm);
  }, [paraxial, screenDistanceCm]);

  const sharpnessPct = useMemo(() => {
    if (cocDiameterCm === null) return 0;
    return Math.round((1 / (1 + (cocDiameterCm / 0.85) ** 2)) * 100);
  }, [cocDiameterCm]);

  // Mode B Retina Window sharpness, exact vitreous image distance v' = n' * v, and exact per-object image height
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
    const pupilR = isEyeScale ? 0.28 : DEFAULT_LENS_RADIUS_CM * 0.35;
    const coc = analyticCoCDiameterCm(pupilR, modeBRetinaDistCm, vTargetCm);
    const refBlur = isEyeScale ? 0.04 : 0.45;
    const normDefocus = coc / refBlur;
    const sharp = Math.round((1 / (1 + normDefocus ** 2)) * 100);
    // Monotonic circular CoC bokeh blur radius in UV [0..0.16] matching sharpnessPct smoothly for rear-row legibility
    const blurFactor = Math.min(0.16, 0.16 * (1 - 1 / (1 + normDefocus * 0.42)));
    let imageHeightCm: number | null = null;
    if (paraxial.signedMagnification !== null) {
      const mAbs = Math.abs(paraxial.signedMagnification);
      if (modeBObject === 'sphere') {
        const du = objectDistanceCm - focalLengthCm;
        imageHeightCm =
          du > SPHERE_RADIUS_CM + 0.15
            ? (2 * focalLengthCm * SPHERE_RADIUS_CM) / Math.sqrt(du * du - SPHERE_RADIUS_CM * SPHERE_RADIUS_CM)
            : mAbs * (2 * SPHERE_RADIUS_CM);
      } else if (modeBObject === 'cube') {
        imageHeightCm = mAbs * 5.6;
      } else if (modeBObject === 'nezha') {
        imageHeightCm = mAbs * 6.4;
      } else {
        imageHeightCm = mAbs * 6.0;
      }
    }
    const diff = vTargetCm - modeBRetinaDistCm;
    const tol = isEyeScale ? 0.08 : 0.45;
    const focusLabel =
      Math.abs(diff) <= tol
        ? '成像于视网膜上（清晰）'
        : diff > 0
          ? '像落视网膜后（散焦）'
          : '像落视网膜前（散焦）';
    const focusColor = Math.abs(diff) <= tol ? '#4ade80' : '#fbbf24';
    return {
      cocCm: coc,
      imageDistCm: vTargetCm,
      sharpnessPct: sharp,
      blurFactor,
      imageHeightCm,
      focusLabel,
      focusColor,
    };
  }, [focalLengthCm, modeBObject, modeBRetinaDistCm, objectDistanceCm, paraxial]);

  const exitReversibilitySplit = () => {
    setReversibilitySplitView(false);
    setReversibilityGhostXCm(null);
    upperPoseApplierRef.current = null;
    lowerPoseApplierRef.current = null;
  };

  const toggleOcclusionPreset = (id: OcclusionPresetId) => {
    if (activeOccPreset === id && occluderMode !== 0) {
      setOccluderMode(0);
      setOccluderOffsetYCm(0);
      setActiveOccPreset(null);
      return;
    }
    if (reversibilitySplitView) {
      exitReversibilitySplit();
    }
    const p = OCCLUSION_PRESETS[id];
    setFocalLengthCm(p.focalLengthCm);
    setLensXCm(0);
    setSourceOffsetYCm(0);
    // Source policy per preset: B3 is defined by its external collimated backlight and B1/B2 by their
    // wide uniform backlight, so those three force the source state; A/A2 are source-agnostic occluder
    // demos and keep whatever source the teacher already chose (only a parallel beam is left untouched).
    if (id === 'B3') {
      setCollimatedParallel(true);
      setSourceKind(p.sourceKind);
      setSourceDiameterCm(p.sourceDiameterCm);
    } else if (id === 'B1' || id === 'B2') {
      setCollimatedParallel(false);
      setSourceKind(p.sourceKind);
      setSourceDiameterCm(p.sourceDiameterCm);
    }
    // A/A2 keep the current source kind and diameter entirely.
    setObjectDistanceCm(p.objectDistanceCm);
    setScreenDistanceCm(p.screenDistanceCm);
    setOccluderMode(p.occluderKind === 'half-lens-top' ? 1 : 2);
    setOccluderXCm(p.occluderXCm);
    setOccluderOffsetYCm(0);
    // The occlusion presets are defined by what the screen shows: restore it if the teacher removed it.
    setScreenRemoved(false);
    if (id === 'A2') setShowBlindZone(true);
    setActiveOccPreset(id);
    setReversibilityGhostXCm(null);
  };

  const alignAllCenters = () => {
    setSourceOffsetYCm(0);
    setLensOffsetYCm(0);
    setScreenOffsetYCm(0);
    setOccluderOffsetYCm(0);
    if (sourceKind === 'f-led') {
      setFLedAlign('center-axis');
    } else if (sourceKind === 'candle') {
      setCandleAlign('center-axis');
      setCandleBaseYCm(CANDLE_CENTER_AXIS_BASE_Y_CM);
    }
  };

  const handleDragLensPosition = (nextLensX: number, nextLensY: number) => {
    const sourceAbsX = lensXCm - objectDistanceCm;
    const screenAbsX = lensXCm + screenDistanceCm;
    if (labMode === 'mode-a' && reversibilitySplitView) {
      const f = focalLengthCm;
      const minU = Number(Math.max(f + 0.8, (f * MAX_OBJECT_DISTANCE_CM) / Math.max(2, MAX_OBJECT_DISTANCE_CM - f)).toFixed(1));
      const minLensX = Math.max(-20, sourceAbsX + minU);
      const maxLensX = Math.min(20, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
      let clampedLensX = Number(Math.max(minLensX, Math.min(maxLensX, nextLensX)).toFixed(1));
      let nextU = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
      let nextV = Number(
        Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (nextU * f) / Math.max(0.1, nextU - f))).toFixed(1),
      );
      // Guarantee BOTH lower pane (lensX + nextV <= BENCH_MAX_X_CM) and mirrored upper pane stay inside the rail
      if (clampedLensX + nextV > BENCH_MAX_X_CM || -clampedLensX - nextU < -50 || -clampedLensX + nextV > BENCH_MAX_X_CM) {
        const maxSafeOffset = Math.max(0, Math.min(20, BENCH_MAX_X_CM - Math.max(nextU, nextV)));
        clampedLensX = Number(Math.max(-maxSafeOffset, Math.min(maxSafeOffset, clampedLensX)).toFixed(1));
        nextU = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
        nextV = Number(
          Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (nextU * f) / Math.max(0.1, nextU - f))).toFixed(1),
        );
      }
      setLensXCm(clampedLensX);
      setObjectDistanceCm(nextU);
      setScreenDistanceCm(nextV);
      setReversibilityGhostXCm(nextV);
      setLensOffsetYCm(nextLensY);
      return;
    }
    const minLensX = Math.max(-20, sourceAbsX + MIN_OBJECT_DISTANCE_CM, screenAbsX - MAX_SCREEN_DISTANCE_CM);
    const maxLensX = Math.min(20, sourceAbsX + MAX_OBJECT_DISTANCE_CM, screenAbsX - MIN_SCREEN_DISTANCE_CM);
    const clampedLensX = Number(Math.max(minLensX, Math.min(maxLensX, nextLensX)).toFixed(1));
    setLensXCm(clampedLensX);
    setObjectDistanceCm(Number((clampedLensX - sourceAbsX).toFixed(1)));
    setScreenDistanceCm(Number((screenAbsX - clampedLensX).toFixed(1)));
    setLensOffsetYCm(nextLensY);
  };

  const effectiveOccXCm =
    occluderMode === 2
      ? Math.max(
          collimatedParallel ? -48 : -objectDistanceCm + 1.5,
          Math.min(screenDistanceCm - 1.5, occluderXCm),
        )
      : occluderXCm;

  const canSnapRealImage = paraxial.imageType === 'real' && paraxial.imageDistanceCm !== null && !collimatedParallel;
  const canSnapShadow =
    occluderMode === 2 &&
    (collimatedParallel || (effectiveOccXCm < -focalLengthCm - 0.1 && effectiveOccXCm > -objectDistanceCm));

  const snapScreenToRealImage = () => {
    setScreenRemoved(true);
    if (paraxial.imageType === 'real' && paraxial.imageDistanceCm !== null) {
      const maxAllowedDist = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - lensXCm);
      const exactV = Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, paraxial.imageDistanceCm));
      setScreenDistanceCm(Number(exactV.toFixed(2)));
      // Also vertically center the screen on the real image so off-axis lenses/sources align dead-center!
      if (paraxial.signedMagnification !== null) {
        const srcCenterY =
          sourceKind === 'candle'
            ? candleBaseYCm + CANDLE_DEFAULT_WAX_HEIGHT_CM + CANDLE_FLAME_HEIGHT_CM * 0.5
            : sourceKind === 'f-led'
              ? (fLedAlign === 'center-axis' ? 0 : 1.775) + sourceOffsetYCm
              : sourceOffsetYCm;
        const imgCenterY = lensOffsetYCm + paraxial.signedMagnification * (srcCenterY - lensOffsetYCm);
        setScreenOffsetYCm(Number(Math.max(-3.5, Math.min(3.5, imgCenterY)).toFixed(2)));
      }
    }
  };

  const snapScreenToShadow = () => {
    setScreenRemoved(true);
    const maxAllowedDist = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - lensXCm);
    if (collimatedParallel) {
      setScreenDistanceCm(
        Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, 2 * focalLengthCm)).toFixed(2)),
      );
      setScreenOffsetYCm(Number(Math.max(-3.5, Math.min(3.5, lensOffsetYCm)).toFixed(2)));
      return;
    }
    if (occluderMode === 2 && effectiveOccXCm < -focalLengthCm - 0.1) {
      const uOcc = Math.abs(effectiveOccXCm);
      const vOcc = (uOcc * focalLengthCm) / (uOcc - focalLengthCm);
      const mOcc = -vOcc / uOcc;
      setScreenDistanceCm(
        Number(Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vOcc)).toFixed(2)),
      );
      const shadowCenterY = lensOffsetYCm + mOcc * (occluderOffsetYCm - lensOffsetYCm);
      setScreenOffsetYCm(Number(Math.max(-3.5, Math.min(3.5, shadowCenterY)).toFixed(2)));
    }
  };

  // Minimum object distance in dual reversibility split-view so u > f ALWAYS produces a real image
  // AND its conjugate v = u*f/(u-f) stays cleanly within the bench range (<= MAX_OBJECT_DISTANCE_CM)!
  const splitMinRealU = useMemo(() => {
    const f = focalLengthCm;
    const minForBench = (f * MAX_OBJECT_DISTANCE_CM) / Math.max(2, MAX_OBJECT_DISTANCE_CM - f);
    return Number(Math.max(f + 0.8, minForBench).toFixed(1));
  }, [focalLengthCm]);

  const applySplitConjugateFromLowerU = (rawU: number, fOverride?: number) => {
    const f = fOverride ?? focalLengthCm;
    const minU = Number(Math.max(f + 0.8, (f * MAX_OBJECT_DISTANCE_CM) / Math.max(2, MAX_OBJECT_DISTANCE_CM - f)).toFixed(1));
    const uClamped = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, rawU)).toFixed(1));
    const vConj = Number(
      Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (uClamped * f) / Math.max(0.1, uClamped - f))).toFixed(1),
    );
    setObjectDistanceCm(uClamped);
    setScreenDistanceCm(vConj);
    setReversibilityGhostXCm(vConj);
  };

  const applySplitConjugateFromUpperU = (rawUPrime: number) => {
    const f = focalLengthCm;
    const uPrimeClamped = Number(Math.max(splitMinRealU, Math.min(MAX_OBJECT_DISTANCE_CM, rawUPrime)).toFixed(1));
    const vPrimeConj = Number(
      Math.max(splitMinRealU, Math.min(MAX_OBJECT_DISTANCE_CM, (uPrimeClamped * f) / Math.max(0.1, uPrimeClamped - f))).toFixed(1),
    );
    setScreenDistanceCm(uPrimeClamped);
    setObjectDistanceCm(vPrimeConj);
    setReversibilityGhostXCm(uPrimeClamped);
  };

  const toggleReversibilitySplit = () => {
    if (reversibilitySplitView) {
      exitReversibilitySplit();
      return;
    }
    // Enforce u > f real-image range, centered lens, non-collimated source, & auto-snap screen to exact conjugate v
    setLensXCm(0);
    setCollimatedParallel(false);
    setScreenRemoved(true);
    const safeF = Math.max(5, Math.min(20, focalLengthCm));
    if (safeF !== focalLengthCm) setFocalLengthCm(safeF);
    applySplitConjugateFromLowerU(Math.max(splitMinRealU, objectDistanceCm), safeF);
    setReversibilitySplitView(true);
  };

  // Linked swapped distances for the upper split-view pane (u' = screenDist, screenDist' = u)
  const swappedObjectDistCm = Number(
    Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, screenDistanceCm)).toFixed(1),
  );
  const swappedScreenDistCm = Number(
    Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(MAX_SCREEN_DISTANCE_CM, objectDistanceCm)).toFixed(1),
  );

  const getDefaultCameraPreset = (): ConvexLensCameraPreset => {
    if (labMode === 'mode-c') {
      return eyeSubMode === 'view-lens' ? 'eye-view-lens' : 'eye-lab';
    }
    if (labMode === 'mode-d') {
      return 'thick-lens';
    }
    return 'studio';
  };

  const resetAll = () => {
    setScreenLoupeEnabled(false);
    setLoupeCenterNorm({ x: 0.72, y: 0.46 });
    setBottomMenu(null);
    setUDraft(null);

    if (labMode === 'mode-c') {
      if (eyeSubMode === 'view-lens') {
        setEyeViewSourceKind('f-led');
        setEyeViewLensF(EYE_VIEW_DEFAULT_F_CM);
        setEyeViewObjU(EYE_VIEW_DEFAULT_U_CM);
        setEyeViewEyeX(EYE_VIEW_DEFAULT_EYE_X_CM);
        setEyeViewGlassesEnabled(false);
        setEyeViewGlassesFocalCm(EYE_VIEW_DEFAULT_GLASSES_F_CM);
        setEyeShowLabels(true);
      } else {
        setEyeFocalLengthCm(EYE_F_MAX_CM);
        setEyeAxialElongationCm(0.1);
        setEyeGlassesEnabled(false);
        setEyeGlassesFocalCm(-12.2);
        setEyeObjectAtInfinity(true);
        setEyeObjectDistCm(25);
        setEyeShowLabels(true);
      }
      issueCamera(getDefaultCameraPreset());
      return;
    }

    if (labMode === 'mode-d') {
      setAberrationPreset('spherical');
      setThickLensMaterial('N-BK7');
      setThickLensRadiusCm(10);
      setThickLensStopSide('front');
      issueCamera('thick-lens');
      return;
    }

    if (labMode === 'mode-b') {
      setFocalLengthCm(10);
      setLensXCm(0);
      setObjectDistanceCm(25);
      setLensOffsetYCm(0);
      setModeBObject('sphere');
      setModeBNezhaPose('stance');
      setModeBNezhaPlaying(false);
      setModeBSectionCut(false);
      setModeBRetinaEnabled(false);
      setModeBRetinaDistCm(2.44);
      issueCamera('studio');
      return;
    }

    setFocalLengthCm(10);
    setLensXCm(0);
    setObjectDistanceCm(25);
    setScreenDistanceCm(16.7);
    setSourceKind('f-led');
    setFLedAlign('center-axis');
    setCandleAlign('above-axis');
    setSourceDiameterCm(12);
    setSourceOffsetYCm(0);
    setCollimatedParallel(false);
    setScreenMaterial('black-matte');
    setScreenRemoved(true);
    setShowSpatialImage(true);
    setOccluderMode(0);
    setOccluderXCm(-15);
    setOccluderOffsetYCm(0);
    setActiveOccPreset(null);
    setRayDisplayLevel(4);
    setShowBlindZone(true);
    setCandleBaseYCm(CANDLE_ABOVE_AXIS_BASE_Y_CM);
    setLensOffsetYCm(0);
    setScreenOffsetYCm(0);
    exitReversibilitySplit();
    issueCamera('studio');
  };

  useLessonShortcuts({
    disabled: showNotes,
    onReset: resetAll,
  });

  useStageMetrics('convex-lens', {
    focalLengthCm,
    objectDistanceCm,
    screenDistanceCm,
    imageDistanceCm: paraxial.imageDistanceCm ?? Number.POSITIVE_INFINITY,
    sharpnessPct,
    regime: paraxial.regime,
    sourceKind,
    screenMaterial,
  });

  useSceneDirector('convex-lens', {
    getState: () => ({
      focalLengthCm,
      objectDistanceCm,
      screenDistanceCm,
      sourceKind,
      screenMaterial,
      occluderMode,
      occluderXCm,
      rayDisplayLevel,
      collimatedParallel,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        focalLengthCm: presetNumber(MIN_FOCAL_LENGTH_CM, MAX_FOCAL_LENGTH_CM),
        objectDistanceCm: presetNumber(MIN_OBJECT_DISTANCE_CM, MAX_OBJECT_DISTANCE_CM),
        screenDistanceCm: presetNumber(MIN_SCREEN_DISTANCE_CM, MAX_SCREEN_DISTANCE_CM),
        sourceKind: presetEnum(SOURCE_KINDS),
        screenMaterial: presetEnum(SCREEN_MATERIALS),
        occluderMode: presetEnum([0, 1, 2]),
        occluderXCm: presetNumber(-50, 50),
        rayDisplayLevel: presetEnum(RAY_LEVELS),
        collimatedParallel: presetBoolean,
      });
      const nextF =
        typeof patch.focalLengthCm === 'number'
          ? labMode === 'mode-a'
            ? Math.max(5, Math.min(20, patch.focalLengthCm))
            : patch.focalLengthCm
          : focalLengthCm;
      if (typeof patch.focalLengthCm === 'number') setFocalLengthCm(nextF);
      if (typeof patch.objectDistanceCm === 'number') {
        if (labMode === 'mode-a' && reversibilitySplitView) {
          applySplitConjugateFromLowerU(patch.objectDistanceCm, nextF);
        } else {
          setObjectDistanceCm(patch.objectDistanceCm);
        }
      }
      if (typeof patch.screenDistanceCm === 'number' && !(labMode === 'mode-a' && reversibilitySplitView)) {
        setScreenDistanceCm(patch.screenDistanceCm);
      }
      if (typeof patch.sourceKind === 'string') setSourceKind(patch.sourceKind as SourceKind);
      if (typeof patch.screenMaterial === 'string') setScreenMaterial(patch.screenMaterial as ScreenMaterialKind);
      if (typeof patch.occluderMode === 'number') setOccluderMode(patch.occluderMode as GpuOccluderMode);
      if (typeof patch.occluderXCm === 'number') setOccluderXCm(patch.occluderXCm);
      if (typeof patch.rayDisplayLevel === 'number') setRayDisplayLevel(patch.rayDisplayLevel as RayDisplayLevel);
      if (typeof patch.collimatedParallel === 'boolean') {
        if (patch.collimatedParallel && reversibilitySplitView) exitReversibilitySplit();
        setCollimatedParallel(patch.collimatedParallel);
      }
    },
    reset: resetAll,
    setNormalizedProgress: (progress) => {
      const clamped = Math.max(0, Math.min(1, progress));
      const nextU = MIN_OBJECT_DISTANCE_CM + clamped * (MAX_OBJECT_DISTANCE_CM - MIN_OBJECT_DISTANCE_CM);
      setObjectDistanceCm(Number(nextU.toFixed(1)));
    },
    getReadyStatus: () => ({
      ready: renderStatus.ready,
      error: renderStatus.error,
    }),
  });

  type LabTabId = 'mode-a' | 'mode-b' | 'eye-view' | 'eye-single' | 'mode-d';

  const activeLabTab: LabTabId =
    labMode === 'mode-c'
      ? eyeSubMode === 'view-lens'
        ? 'eye-view'
        : 'eye-single'
      : labMode;

  const switchLabTab = (next: LabTabId) => {
    setBottomMenu(null);
    // The reversibility ghost pointer belongs to the split view; never carry it into another tab.
    if (next !== activeLabTab) setReversibilityGhostXCm(null);
    setUDraft(null);
    if (next === 'mode-a') {
      setLabMode('mode-a');
      setModeBRetinaEnabled(false);
      // Reset out-of-range focal length (e.g. f = 1.7 cm from Mode B eye experience) back to standard 10 cm!
      if (focalLengthCm < BENCH_FOCAL_MIN_CM || focalLengthCm > BENCH_FOCAL_MAX_CM) {
        const nextF = 10;
        setFocalLengthCm(nextF);
        const uEff = Math.max(15, objectDistanceCm);
        setObjectDistanceCm(uEff);
        const vEff = Number(Math.min(MAX_SCREEN_DISTANCE_CM, (uEff * nextF) / Math.max(0.5, uEff - nextF)).toFixed(1));
        setScreenDistanceCm(vEff);
      } else {
        // A 0.1-stepped Mode B value (e.g. 7.3) must land on the 0.5 cm grid, otherwise `u = 2f`
        // becomes unreachable on the 0.5-stepped object slider.
        const snappedF = snapBenchFocalLengthCm(focalLengthCm);
        if (Math.abs(snappedF - focalLengthCm) > 1e-9) setFocalLengthCm(snappedF);
      }
      issueCamera('studio');
      return;
    }
    exitReversibilitySplit();
    if (next !== 'mode-b') {
      setModeBRetinaEnabled(false);
    }
    if (next === 'mode-b') {
      setLabMode('mode-b');
      setLensXCm(0);
      setLensOffsetYCm(0);
      if (objectDistanceCm < SPHERE_MIN_U_CM) setObjectDistanceCm(SPHERE_MIN_U_CM);
      issueCamera('studio');
    } else if (next === 'eye-view') {
      setLabMode('mode-c');
      setEyeSubMode('view-lens');
      issueCamera('eye-view-lens');
    } else if (next === 'eye-single') {
      setLabMode('mode-c');
      setEyeSubMode('single-eye');
      issueCamera('eye-lab');
    } else {
      setLabMode('mode-d');
      issueCamera('thick-lens');
    }
  };

  return (
    <div className="lesson-shell" style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 8 }}>
      {/* Top scenario navigation bar */}
      <nav
        aria-label="凸透镜成像教学模式"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '6px 14px',
          borderRadius: 12,
          border: '1px solid rgba(148, 163, 184, 0.2)',
          background: 'rgba(11, 21, 36, 0.94)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8 }}>
          {(
            [
              ['mode-a', '凸透镜成像', '#38bdf8', 'rgba(56,189,248,0.24)'],
              ['mode-b', '立体物的像', '#a78bfa', 'rgba(167,139,250,0.24)'],
              ['eye-view', '眼观实像', '#2dd4bf', 'rgba(45,212,191,0.22)'],
              ['eye-single', '眼睛与眼镜', '#4ade80', 'rgba(74,222,128,0.22)'],
              ['mode-d', '厚透镜像差', '#fbbf24', 'rgba(251,191,36,0.22)'],
            ] as const
          ).map(([id, label, borderColor, activeBg]) => {
            const active = activeLabTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => switchLabTab(id)}
                style={{
                  minHeight: 38,
                  padding: '0 16px',
                  borderRadius: 9,
                  border: active ? `1px solid ${borderColor}` : '1px solid rgba(148,163,184,0.28)',
                  background: active ? activeBg : 'rgba(30,41,59,0.72)',
                  color: '#f8fafc',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                {label}
                {id !== 'mode-a' && (
                  // Content beyond the junior-high syllabus; aria-hidden keeps the tab's accessible name unchanged.
                  <span
                    aria-hidden="true"
                    title="超出初中课程要求的拓展内容"
                    style={{
                      marginLeft: 7,
                      padding: '1px 6px',
                      borderRadius: 6,
                      border: `1px solid ${borderColor}`,
                      color: borderColor,
                      fontSize: 15,
                      fontWeight: 700,
                      lineHeight: '18px',
                      verticalAlign: 'middle',
                    }}
                  >
                    拓展
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
          <button
            type="button"
            onClick={cycleQualityMode}
            style={{
              minHeight: 38,
              padding: '0 12px',
              borderRadius: 9,
              border: '1px solid rgba(148,163,184,0.35)',
              background: 'rgba(30,41,59,0.78)',
              color: '#e2e8f0',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {qualityLabel}
          </button>
          <button
            type="button"
            onClick={() => setShowNotes(true)}
            style={{
              minHeight: 38,
              padding: '0 14px',
              borderRadius: 9,
              border: '1px solid rgba(92, 224, 178, 0.52)',
              background: 'rgba(19, 36, 58, 0.85)',
              color: '#5ce0b2',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            原理说明
          </button>
          <button
            type="button"
            onClick={resetAll}
            style={{
              minHeight: 38,
              padding: '0 12px',
              borderRadius: 9,
              border: '1px solid rgba(148,163,184,0.35)',
              background: 'rgba(30,41,59,0.78)',
              color: '#e2e8f0',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            重置
          </button>
        </div>
      </nav>

      <StageFrame watermark={watermark.visible}>
        {labMode === 'mode-a' && reversibilitySplitView ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Upper pane: Mirrored swapped object (RIGHT) & screen (LEFT), synced camera */}
            <div style={{ position: 'relative', flex: 1, minHeight: 0, borderBottom: '2px solid rgba(56, 189, 248, 0.7)' }}>
              <ConvexLensCanvas
                labMode="mode-a"
                fLedAlign={fLedAlign}
                modeBObject={modeBObject}
                modeBSectionCut={modeBSectionCut}
                eyeFocalLengthCm={eyeFocalLengthCm}
                eyeAxialElongationCm={eyeAxialElongationCm}
                eyeGlassesEnabled={eyeGlassesEnabled}
                eyeGlassesFocalCm={eyeGlassesFocalCm}
                eyeObjectAtInfinity={eyeObjectAtInfinity}
                eyeObjectDistCm={eyeObjectDistCm}
                aberrationPreset={aberrationPreset}
                thickLensMaterial={thickLensMaterial}
                thickLensRadiusCm={thickLensRadiusCm}
                thickLensStopSide={thickLensStopSide}
                focalLengthCm={focalLengthCm}
                lensXCm={-lensXCm}
                objectDistanceCm={swappedObjectDistCm}
                screenDistanceCm={swappedScreenDistCm}
                sourceKind={sourceKind}
                sourceDiameterCm={sourceDiameterCm}
                sourceOffsetYCm={sourceOffsetYCm}
                collimatedParallel={collimatedParallel}
                screenMaterial={screenMaterial}
                screenRemoved={screenRemoved}
                showSpatialImage={showSpatialImage}
                occluderMode={occluderMode}
                occluderXCm={occluderXCm}
                occluderOffsetYCm={occluderOffsetYCm}
                showBlindZone={showBlindZone}
                rayDisplayLevel={rayDisplayLevel}
                candleBaseYCm={candleBaseYCm}
                waxHeightCm={CANDLE_DEFAULT_WAX_HEIGHT_CM}
                lensOffsetYCm={lensOffsetYCm}
                screenOffsetYCm={screenOffsetYCm}
                reversibilityGhostXCm={null}
                mirrorOpticalX
                isSplitPane
                minObjectDistanceCm={splitMinRealU}
                onRegisterPoseApplier={(fn) => {
                  upperPoseApplierRef.current = fn;
                }}
                onCameraPoseChange={(pos, target) => {
                  lowerPoseApplierRef.current?.(pos, target);
                }}
                qualityMode={qualityMode}
                cameraCommand={cameraCommand}
                onDragObjectDistance={applySplitConjugateFromUpperU}
                onDragSourceOffsetY={setSourceOffsetYCm}
                onDragCandleBaseY={setCandleBaseYCm}
                onDragLensPosition={handleDragLensPosition}
                onDragScreenDistance={applySplitConjugateFromLowerU}
                onDragScreenOffsetY={setScreenOffsetYCm}
                onDragOccluderX={setOccluderXCm}
                onDragOccluderOffsetY={setOccluderOffsetYCm}
                onRenderStatusChange={(status) => {
                  if (status.error) setRenderStatus(status);
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  top: 8,
                  left: 14,
                  background: 'rgba(88, 28, 135, 0.88)',
                  border: '1px solid rgba(192, 132, 252, 0.65)',
                  borderRadius: 8,
                  padding: '4px 10px',
                  color: '#f3e8ff',
                  fontSize: 19,
                  fontWeight: 700,
                  pointerEvents: 'none',
                  zIndex: 11,
                }}
              >
                互换 · 物右 u&apos;={swappedObjectDistCm.toFixed(1)} · 屏左 {swappedScreenDistCm.toFixed(1)} cm
              </div>
            </div>
            {/* Lower pane: Original setup (source LEFT, screen RIGHT), synced camera */}
            <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
              <ConvexLensCanvas
                labMode="mode-a"
                fLedAlign={fLedAlign}
                modeBObject={modeBObject}
                modeBSectionCut={modeBSectionCut}
                eyeFocalLengthCm={eyeFocalLengthCm}
                eyeAxialElongationCm={eyeAxialElongationCm}
                eyeGlassesEnabled={eyeGlassesEnabled}
                eyeGlassesFocalCm={eyeGlassesFocalCm}
                eyeObjectAtInfinity={eyeObjectAtInfinity}
                eyeObjectDistCm={eyeObjectDistCm}
                aberrationPreset={aberrationPreset}
                thickLensMaterial={thickLensMaterial}
                thickLensRadiusCm={thickLensRadiusCm}
                thickLensStopSide={thickLensStopSide}
                focalLengthCm={focalLengthCm}
                lensXCm={lensXCm}
                objectDistanceCm={objectDistanceCm}
                screenDistanceCm={screenDistanceCm}
                sourceKind={sourceKind}
                sourceDiameterCm={sourceDiameterCm}
                sourceOffsetYCm={sourceOffsetYCm}
                collimatedParallel={collimatedParallel}
                screenMaterial={screenMaterial}
                screenRemoved={screenRemoved}
                showSpatialImage={showSpatialImage}
                occluderMode={occluderMode}
                occluderXCm={occluderXCm}
                occluderOffsetYCm={occluderOffsetYCm}
                showBlindZone={showBlindZone}
                rayDisplayLevel={rayDisplayLevel}
                candleBaseYCm={candleBaseYCm}
                waxHeightCm={CANDLE_DEFAULT_WAX_HEIGHT_CM}
                lensOffsetYCm={lensOffsetYCm}
                screenOffsetYCm={screenOffsetYCm}
                reversibilityGhostXCm={reversibilityGhostXCm}
                isSplitPane
                minObjectDistanceCm={splitMinRealU}
                onRegisterPoseApplier={(fn) => {
                  lowerPoseApplierRef.current = fn;
                }}
                onCameraPoseChange={(pos, target) => {
                  upperPoseApplierRef.current?.(pos, target);
                }}
                qualityMode={qualityMode}
                cameraCommand={cameraCommand}
                onActiveTierChange={setActiveTier}
                onDragObjectDistance={applySplitConjugateFromLowerU}
                onDragSourceOffsetY={setSourceOffsetYCm}
                onDragCandleBaseY={setCandleBaseYCm}
                onDragLensPosition={handleDragLensPosition}
                onDragScreenDistance={applySplitConjugateFromUpperU}
                onDragScreenOffsetY={setScreenOffsetYCm}
                onDragOccluderX={setOccluderXCm}
                onDragOccluderOffsetY={setOccluderOffsetYCm}
                onRenderStatusChange={setRenderStatus}
              />
              <div
                style={{
                  position: 'absolute',
                  top: 8,
                  left: 14,
                  background: 'rgba(11, 21, 38, 0.88)',
                  border: '1px solid rgba(56, 189, 248, 0.55)',
                  borderRadius: 8,
                  padding: '4px 10px',
                  color: '#e0f2fe',
                  fontSize: 19,
                  fontWeight: 700,
                  pointerEvents: 'none',
                  zIndex: 11,
                }}
              >
                原图 · 物左 u={objectDistanceCm.toFixed(1)} · 屏右 {screenDistanceCm.toFixed(1)} cm
              </div>
            </div>
          </div>
        ) : (
        <ConvexLensCanvas
          labMode={labMode}
          fLedAlign={fLedAlign}
          modeBObject={modeBObject}
          modeBSectionCut={modeBSectionCut}
          modeBNezhaPose={modeBNezhaPose}
          modeBNezhaPlaying={modeBNezhaPlaying}
          modeBRetinaEnabled={modeBRetinaEnabled}
          modeBRetinaDistCm={modeBRetinaDistCm}
          modeBRetinaBlurFactor={modeBRetinaMetrics.blurFactor}
          overlayRightOffsetPx={overlayRightOffsetPx}
          eyeFocalLengthCm={eyeFocalLengthCm}
          eyeAxialElongationCm={eyeAxialElongationCm}
          eyeGlassesEnabled={eyeGlassesEnabled}
          eyeGlassesFocalCm={eyeGlassesFocalCm}
          eyeObjectAtInfinity={eyeObjectAtInfinity}
          eyeObjectDistCm={eyeObjectDistCm}
          eyeShowLabels={eyeShowLabels}
          eyeSubMode={eyeSubMode}
          eyeViewSourceKind={eyeViewSourceKind}
          eyeViewLensF={eyeViewLensF}
          eyeViewObjU={eyeViewObjU}
          eyeViewEyeX={eyeViewEyeX}
          eyeViewGlassesEnabled={eyeViewGlassesEnabled}
          eyeViewGlassesFocalCm={eyeViewGlassesFocalCm}
          aberrationPreset={aberrationPreset}
          thickLensMaterial={thickLensMaterial}
          thickLensRadiusCm={thickLensRadiusCm}
          thickLensStopSide={thickLensStopSide}
          focalLengthCm={focalLengthCm}
          lensXCm={lensXCm}
          objectDistanceCm={objectDistanceCm}
          screenDistanceCm={screenDistanceCm}
          sourceKind={sourceKind}
          sourceDiameterCm={sourceDiameterCm}
          sourceOffsetYCm={sourceOffsetYCm}
          collimatedParallel={collimatedParallel}
          screenMaterial={screenMaterial}
          screenRemoved={screenRemoved}
          showSpatialImage={showSpatialImage}
          screenLoupeEnabled={screenLoupeEnabled}
          loupeCenterNorm={loupeCenterNorm}
          occluderMode={occluderMode}
          occluderXCm={occluderXCm}
          occluderOffsetYCm={occluderOffsetYCm}
          showBlindZone={showBlindZone}
          rayDisplayLevel={rayDisplayLevel}
          candleBaseYCm={candleBaseYCm}
          waxHeightCm={CANDLE_DEFAULT_WAX_HEIGHT_CM}
          lensOffsetYCm={lensOffsetYCm}
          screenOffsetYCm={screenOffsetYCm}
          reversibilityGhostXCm={reversibilityGhostXCm}
          qualityMode={qualityMode}
          cameraCommand={cameraCommand}
          onActiveTierChange={setActiveTier}
          onDragObjectDistance={setObjectDistanceCm}
          onDragSourceOffsetY={setSourceOffsetYCm}
          onDragCandleBaseY={setCandleBaseYCm}
          onDragLensPosition={handleDragLensPosition}
          onDragScreenDistance={setScreenDistanceCm}
          onDragScreenOffsetY={setScreenOffsetYCm}
          onDragOccluderX={setOccluderXCm}
          onDragOccluderOffsetY={setOccluderOffsetYCm}
          onDragEyeViewX={setEyeViewEyeX}
          onRenderStatusChange={setRenderStatus}
        />
        )}

        {/* Visible WebGL2 failure / context-loss recovery banner (prevents silent black stage) */}
        {renderStatus.error && (
          <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
            <span>{renderStatus.error}</span>
            <button type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
          </div>
        )}

        {/* Independent Mode B Retina (inverted) + Brain Visual Cortex (upright restored) Side-by-Side Windows */}
        {labMode === 'mode-b' && modeBRetinaEnabled && (
          <div
            style={{
              position: 'absolute',
              right: overlayRightOffsetPx,
              top: 18,
              width: 586,
              height: 196,
              color: '#f8fafc',
              zIndex: 11,
              pointerEvents: 'none',
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'flex-start',
            }}
          >
            {/* Window 1: Retina inverted real image (left = w - 966, top = 40, 168×168) */}
            <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ height: 26, fontSize: 15, fontWeight: 700, color: '#fed7aa', lineHeight: '26px' }}>
                视网膜（倒立实像）
              </div>
              <div
                style={{
                  width: 168,
                  height: 168,
                  borderRadius: '50%',
                  border: '2px solid rgba(251, 146, 60, 0.88)',
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              />
            </div>
            {/* Arrow between Retina and Brain */}
            <div
              style={{
                width: 18,
                height: 190,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                paddingTop: 22,
                color: '#7dd3fc',
                fontSize: 16,
                fontWeight: 800,
              }}
            >
              →
            </div>
            {/* Window 2: Brain visual cortex upright restored view (left = w - 780, top = 40, 168×168) */}
            <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ height: 26, fontSize: 15, fontWeight: 700, color: '#bae6fd', lineHeight: '26px' }}>
                大脑视觉（正立还原）
              </div>
              <div
                style={{
                  width: 168,
                  height: 168,
                  borderRadius: '50%',
                  border: '2px solid rgba(56, 189, 248, 0.88)',
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              />
            </div>
            {/* Right control card */}
            <div
              style={{
                width: 220,
                marginLeft: 12,
                marginTop: 12,
                padding: '10px 12px',
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(251, 146, 60, 0.55)',
                borderRadius: 12,
                boxSizing: 'border-box',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 15,
                color: '#cbd5e1',
                pointerEvents: 'auto',
                backdropFilter: 'blur(8px)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15, color: '#fed7aa' }}>视觉成像</strong>
                <span
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: modeBRetinaMetrics.sharpnessPct >= 85 ? '#4ade80' : '#fbbf24',
                  }}
                >
                  相对清晰度 {modeBRetinaMetrics.sharpnessPct}%
                </span>
              </div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  color: modeBRetinaMetrics.focusColor,
                  lineHeight: 1.25,
                }}
              >
                {modeBRetinaMetrics.focusLabel}
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums', fontSize: 15 }}>
                <span>视网膜：{modeBRetinaDistCm.toFixed(2)} cm</span>
                <span>
                  像高：
                  {modeBRetinaMetrics.imageHeightCm !== null
                    ? `${modeBRetinaMetrics.imageHeightCm.toFixed(2)} cm`
                    : '—'}
                </span>
              </div>
              <input
                type="range"
                min={focalLengthCm <= 2.2 ? 1.8 : 1.4}
                max={focalLengthCm <= 2.2 ? 4.2 : 40}
                step={focalLengthCm <= 2.2 ? 0.02 : 0.2}
                value={modeBRetinaDistCm}
                onChange={(e) => setModeBRetinaDistCm(Number(e.target.value))}
                style={{ width: '100%', touchAction: 'pan-x' }}
              />
              <button
                type="button"
                disabled={paraxial.imageType !== 'real' || modeBRetinaMetrics.imageDistCm === null}
                onClick={() => {
                  if (modeBRetinaMetrics.imageDistCm !== null && Number.isFinite(modeBRetinaMetrics.imageDistCm)) {
                    const minRet = focalLengthCm <= 2.2 ? 1.8 : 1.4;
                    const maxRet = focalLengthCm <= 2.2 ? 4.2 : 40;
                    const clamped = Math.max(minRet, Math.min(maxRet, modeBRetinaMetrics.imageDistCm));
                    setModeBRetinaDistCm(Number(clamped.toFixed(2)));
                  }
                }}
                style={{
                  minHeight: 38,
                  borderRadius: 8,
                  border: '1px solid rgba(74, 222, 128, 0.55)',
                  background: 'rgba(74, 222, 128, 0.16)',
                  color: '#dcfce7',
                  cursor: paraxial.imageType === 'real' ? 'pointer' : 'not-allowed',
                  fontSize: 15,
                  fontWeight: 600,
                }}
              >
                视网膜对焦（{focalLengthCm <= 2.2 ? "v'" : 'v'} ={' '}
                {modeBRetinaMetrics.imageDistCm !== null ? modeBRetinaMetrics.imageDistCm.toFixed(2) : '—'} cm）
              </button>
            </div>
          </div>
        )}

        {/* Draggable Vintage Brass Handheld Magnifying Glass Overlay (All Modes except split-view) */}
        {screenLoupeEnabled && !(labMode === 'mode-a' && reversibilitySplitView) && (
          <div
            ref={stageOverlayRef}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 14 }}
          >
            <div
              onPointerDown={(ev) => {
                ev.stopPropagation();
                window.getSelection()?.removeAllRanges();
                try {
                  (ev.currentTarget as HTMLDivElement).setPointerCapture(ev.pointerId);
                } catch {
                  // Ignore synthetic pointer capture failures
                }
                loupeDragRef.current = {
                  startX: ev.clientX,
                  startY: ev.clientY,
                  origX: loupeCenterNorm.x,
                  origY: loupeCenterNorm.y,
                };
              }}
              onPointerMove={(ev) => {
                const drag = loupeDragRef.current;
                const box = stageOverlayRef.current?.getBoundingClientRect();
                if (!drag || !box) return;
                const nx = Math.max(0.1, Math.min(0.9, drag.origX + (ev.clientX - drag.startX) / Math.max(1, box.width)));
                const ny = Math.max(0.15, Math.min(0.84, drag.origY + (ev.clientY - drag.startY) / Math.max(1, box.height)));
                setLoupeCenterNorm({ x: nx, y: ny });
              }}
              onPointerUp={(ev) => {
                loupeDragRef.current = null;
                if ((ev.currentTarget as HTMLDivElement).hasPointerCapture(ev.pointerId)) {
                  try {
                    (ev.currentTarget as HTMLDivElement).releasePointerCapture(ev.pointerId);
                  } catch {
                    // Ignore already-released capture
                  }
                }
              }}
              onPointerCancel={(ev) => {
                loupeDragRef.current = null;
                if ((ev.currentTarget as HTMLDivElement).hasPointerCapture(ev.pointerId)) {
                  try {
                    (ev.currentTarget as HTMLDivElement).releasePointerCapture(ev.pointerId);
                  } catch {
                    // Ignore
                  }
                }
              }}
              onLostPointerCapture={() => {
                loupeDragRef.current = null;
              }}
              title="拖动放大镜移动位置"
              style={{
                position: 'absolute',
                left: `${loupeCenterNorm.x * 100}%`,
                top: `${loupeCenterNorm.y * 100}%`,
                width: 224,
                height: 224,
                transform: 'translate(-50%, -50%)',
                cursor: 'grab',
                pointerEvents: 'auto',
                userSelect: 'none',
                touchAction: 'none',
              }}
            >
              <svg
                width="310"
                height="310"
                viewBox="-112 -112 310 310"
                style={{ overflow: 'visible', display: 'block', filter: 'drop-shadow(0 10px 22px rgba(0,0,0,0.62))' }}
              >
                <defs>
                  <linearGradient id="brassRim" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#f3d2a2" />
                    <stop offset="30%" stopColor="#b87344" />
                    <stop offset="68%" stopColor="#6b3b1e" />
                    <stop offset="100%" stopColor="#e2ad74" />
                  </linearGradient>
                  <linearGradient id="brassHandle" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#4f2913" />
                    <stop offset="35%" stopColor="#e8b882" />
                    <stop offset="65%" stopColor="#a05a2c" />
                    <stop offset="100%" stopColor="#3c1e0c" />
                  </linearGradient>
                </defs>
                {/* Vintage turned brass handle extending bottom-right at 45° */}
                <g transform="rotate(45)">
                  <rect x="101" y="-11" width="16" height="22" rx="3" fill="url(#brassRim)" stroke="#3d1e0b" strokeWidth="1.5" />
                  <rect x="115" y="-8" width="12" height="16" rx="2" fill="#1e293b" stroke="#cbd5e1" strokeWidth="1" />
                  <path
                    d="M 127 -8 L 210 -12 C 218 -12 222 -6 222 0 C 222 6 218 12 210 12 L 127 8 Z"
                    fill="url(#brassHandle)"
                    stroke="#3d1e0b"
                    strokeWidth="1.5"
                  />
                  <circle cx="226" cy="0" r="11" fill="url(#brassRim)" stroke="#3d1e0b" strokeWidth="1.5" />
                </g>
                {/* Outer & inner turned brass circular bezel surrounding the 204px WebGL glass lens */}
                <circle cx="0" cy="0" r="107" fill="none" stroke="url(#brassRim)" strokeWidth="11" />
                <circle cx="0" cy="0" r="101" fill="none" stroke="#fef3c7" strokeOpacity="0.45" strokeWidth="1.4" />
                <circle cx="0" cy="0" r="112" fill="none" stroke="#3d1e0b" strokeWidth="1.5" />
              </svg>
            </div>
          </div>
        )}

        {/* Concise context-sensitive top-left physical status badge (no bulky drawer or redundant HUD) */}
        {!(labMode === 'mode-a' && reversibilitySplitView) &&
          labMode === 'mode-a' &&
          paraxial.isOutOfBenchRange &&
          paraxial.imageDistanceCm !== null && (
            <div
              style={{
                position: 'absolute',
                top: 18,
                left: 22,
                background: 'rgba(124, 45, 18, 0.9)',
                border: '1px solid rgba(251, 146, 60, 0.72)',
                borderRadius: 10,
                padding: '7px 14px',
                color: '#ffedd5',
                fontSize: 19,
                fontWeight: 600,
                pointerEvents: 'none',
                zIndex: 10,
                backdropFilter: 'blur(6px)',
              }}
            >
              实像超出光具座（v = {paraxial.imageDistanceCm.toFixed(1)} cm）
            </div>
          )}

        {/* Mode A rule sentence + image-distance / magnification readings + whether the screen sits on the image plane */}
        {labMode === 'mode-a' && !reversibilitySplitView && (
          <RegimeStatusBadge
            paraxial={paraxial}
            screenDistanceCm={screenDistanceCm}
            screenRemoved={screenRemoved}
            collimatedParallel={collimatedParallel}
            showConclusion={showSpatialImage}
            belowWarning={paraxial.isOutOfBenchRange && paraxial.imageDistanceCm !== null}
          />
        )}

        {labMode === 'mode-b' && modeBObject === 'sphere' && (
          <div
            style={{
              position: 'absolute',
              top: 18,
              left: 22,
              background: 'rgba(15, 23, 42, 0.86)',
              border: '1px solid rgba(245, 158, 11, 0.6)',
              borderRadius: 10,
              padding: '7px 14px',
              color: '#fef3c7',
              fontSize: 19,
              fontWeight: 700,
              pointerEvents: 'none',
              zIndex: 10,
              backdropFilter: 'blur(8px)',
            }}
          >
            {modeBNPrime > 1
              ? `玻璃体 n′=1.336 · ${SPHERE_SHORT_LABELS[sphereState.state]}`
              : SPHERE_SHORT_LABELS[sphereState.state]}
          </div>
        )}

        {labMode === 'mode-c' && eyeSubMode === 'single-eye' && (
          <div
            style={{
              position: 'absolute',
              top: 18,
              left: 22,
              background: 'rgba(15, 23, 42, 0.86)',
              border: '1px solid rgba(74, 222, 128, 0.45)',
              borderRadius: 10,
              padding: '7px 14px',
              color: '#e2e8f0',
              fontSize: 19,
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              pointerEvents: 'none',
              zIndex: 10,
              backdropFilter: 'blur(8px)',
            }}
          >
            {eyeRefraction.kind === 'emmetropia'
              ? '正常眼'
              : `${eyeRefraction.kind === 'myopia' ? '近视约 ' : '远视约 '}${Math.abs(eyeRefraction.correctionDiopters * 100).toFixed(0)} 度`}
            {' · '}光斑 {eyeResult.retinalBlurRadiusCm.toFixed(2)} cm
          </div>
        )}

        {labMode === 'mode-d' && (
          <div
            style={{
              position: 'absolute',
              top: 18,
              left: 22,
              background: 'rgba(15, 23, 42, 0.86)',
              border: '1px solid rgba(251, 191, 36, 0.45)',
              borderRadius: 10,
              padding: '7px 14px',
              color: '#e2e8f0',
              fontSize: 19,
              fontVariantNumeric: 'tabular-nums',
              pointerEvents: 'none',
              zIndex: 10,
              backdropFilter: 'blur(8px)',
            }}
          >
            {thickLensTelemetry.metricLabel} {thickLensTelemetry.metricValue} · f = {thickLensTelemetry.fEffCm.toFixed(1)} cm · 边缘厚度 {thickLensTelemetry.edgeThicknessCm.toFixed(2)} cm
          </div>
        )}

        {/* Contextual top-right card ONLY when a movable occlusion card is active */}
        {!(labMode === 'mode-a' && reversibilitySplitView) &&
          labMode === 'mode-a' &&
          occluderMode === 1 && (
            <ModeAOccluderPill
              occluderXCm={occluderXCm}
              occluderOffsetYCm={occluderOffsetYCm}
              objectDistanceCm={objectDistanceCm}
              showBlindZone={showBlindZone}
              onChangeOccluderOffsetY={setOccluderOffsetYCm}
              onChangeOccluderX={setOccluderXCm}
              onToggleShowBlindZone={() => setShowBlindZone((v) => !v)}
              onClearOcclusion={() => {
                setOccluderMode(0);
                setOccluderOffsetYCm(0);
                setActiveOccPreset(null);
              }}
            />
          )}

        {/* Dual Comparison Card: Retinal Physical Image S'' vs Brain Subjective Visual Perception */}
        {labMode === 'mode-c' && eyeSubMode === 'view-lens' && (
          <EyeViewingPerceptionCard
            result={eyeViewingResult}
            sourceKind={eyeViewSourceKind}
            rightOffsetPx={overlayRightOffsetPx}
          />
        )}

        {/* Always-accessible bottom-left viewpoint & tool pills */}
        <div
          style={{
            position: 'absolute',
            bottom: 12,
            left: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            zIndex: 12,
          }}
        >
          <button
            type="button"
            onClick={() => issueCamera(getDefaultCameraPreset())}
            style={{
              minHeight: 38,
              padding: '0 14px',
              borderRadius: 999,
              border: '1px solid rgba(148, 163, 184, 0.38)',
              background: 'rgba(15, 23, 42, 0.84)',
              color: '#e2e8f0',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              backdropFilter: 'blur(6px)',
            }}
          >
            重置视角
          </button>
          {labMode === 'mode-b' && focalLengthCm <= 2.2 && (
            <button
              type="button"
              onClick={() => issueCamera('mode-b-eye')}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: '1px solid rgba(74, 222, 128, 0.55)',
                background: 'rgba(20, 83, 45, 0.55)',
                color: '#dcfce7',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
              }}
            >
              眼球特写
            </button>
          )}
          {labMode === 'mode-a' && (
            <button
              type="button"
              onClick={() => setShowSpatialImage((v) => !v)}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: showSpatialImage ? '1px solid #38bdf8' : '1px solid rgba(148, 163, 184, 0.38)',
                background: showSpatialImage ? 'rgba(56, 189, 248, 0.24)' : 'rgba(15, 23, 42, 0.84)',
                color: '#e0f2fe',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
              }}
            >
              显示像：{showSpatialImage ? '开' : '关'}
            </button>
          )}
          {!(labMode === 'mode-a' && reversibilitySplitView) && (
            <button
              type="button"
              onClick={() => setScreenLoupeEnabled((v) => !v)}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: screenLoupeEnabled ? '1px solid #38bdf8' : '1px solid rgba(148, 163, 184, 0.38)',
                background: screenLoupeEnabled ? 'rgba(56, 189, 248, 0.28)' : 'rgba(15, 23, 42, 0.84)',
                color: '#e0f2fe',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
              }}
            >
              {screenLoupeEnabled ? '关闭放大镜' : '放大镜'}
            </button>
          )}
          {labMode === 'mode-a' && (
            <button
              type="button"
              onClick={() => issueCamera('screen-front')}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: '1px solid rgba(56, 189, 248, 0.5)',
                background: 'rgba(15, 23, 42, 0.84)',
                color: '#e0f2fe',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
              }}
            >
              正视光屏
            </button>
          )}
          {labMode === 'mode-a' && screenMaterial === 'frosted-glass' && (
            <button
              type="button"
              onClick={() => issueCamera('screen-rear')}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: '1px solid rgba(16, 185, 129, 0.5)',
                background: 'rgba(15, 23, 42, 0.84)',
                color: '#d1fae5',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
              }}
            >
              磨砂屏后
            </button>
          )}
          <span
            style={{
              color: 'rgba(203, 213, 225, 0.78)',
              fontSize: 15,
              pointerEvents: 'none',
              marginLeft: 6,
            }}
          >
            {labMode === 'mode-c' && eyeSubMode === 'view-lens'
              ? '左键拖动人眼 / 旋转 · 右键平移 · 滚轮缩放'
              : labMode === 'mode-c' || labMode === 'mode-d'
                ? '左键旋转 · 右键平移 · 滚轮缩放'
                : '左键拖元件/旋转 · 右键平移 · 滚轮缩放'}
          </span>
        </div>
      </StageFrame>

      <LessonControlBar ariaLabel="凸透镜成像控制栏">
        <div
          ref={bottomBarRef}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'nowrap', width: '100%' }}
        >
          {labMode === 'mode-c' && eyeSubMode === 'view-lens' && (
            <EyeViewingControlBarSlice
              eyeViewSourceKind={eyeViewSourceKind}
              eyeViewLensF={eyeViewLensF}
              eyeViewObjU={eyeViewObjU}
              eyeViewEyeX={eyeViewEyeX}
              eyeViewGlassesEnabled={eyeViewGlassesEnabled}
              eyeViewGlassesFocalCm={eyeViewGlassesFocalCm}
              eyeShowLabels={eyeShowLabels}
              eyeViewingResult={eyeViewingResult}
              presetMenuOpen={bottomMenu === 'eye-preset'}
              onTogglePresetMenu={() => toggleBottomMenu('eye-preset')}
              onClosePresetMenu={() => setBottomMenu(null)}
              onChangeSourceKind={setEyeViewSourceKind}
              onChangeLensF={setEyeViewLensF}
              onChangeObjU={setEyeViewObjU}
              onChangeEyeX={setEyeViewEyeX}
              onChangeGlassesEnabled={setEyeViewGlassesEnabled}
              onChangeGlassesFocalCm={setEyeViewGlassesFocalCm}
              onToggleLabels={() => setEyeShowLabels((v) => !v)}
            />
          )}

          {labMode === 'mode-c' && eyeSubMode === 'single-eye' && (
            <SingleEyeControlBarSlice
              eyeObjectAtInfinity={eyeObjectAtInfinity}
              eyeObjectDistCm={eyeObjectDistCm}
              eyeAxialElongationCm={eyeAxialElongationCm}
              eyeFocalLengthCm={eyeFocalLengthCm}
              eyeGlassesEnabled={eyeGlassesEnabled}
              eyeGlassesFocalCm={eyeGlassesFocalCm}
              eyeShowLabels={eyeShowLabels}
              eyeRefraction={eyeRefraction}
              exactGlassesFocalCm={exactGlassesFocalCm}
              onChangeObjectAtInfinity={setEyeObjectAtInfinity}
              onChangeObjectDistCm={setEyeObjectDistCm}
              onChangeAxialElongationCm={setEyeAxialElongationCm}
              onChangeFocalLengthCm={setEyeFocalLengthCm}
              onChangeGlassesEnabled={setEyeGlassesEnabled}
              onChangeGlassesFocalCm={setEyeGlassesFocalCm}
              onToggleLabels={() => setEyeShowLabels((v) => !v)}
            />
          )}

          {labMode === 'mode-d' && (
            <ThickLensControlBarGroups
              aberrationPreset={aberrationPreset}
              thickLensMaterial={thickLensMaterial}
              thickLensRadiusCm={thickLensRadiusCm}
              thickLensStopSide={thickLensStopSide}
              onSelectAberration={(id) => {
                setAberrationPreset(id);
                if (id === 'chromatic') setThickLensMaterial('N-SF11');
              }}
              onSelectMaterial={setThickLensMaterial}
              onSelectStopSide={setThickLensStopSide}
              onChangeRadiusCm={setThickLensRadiusCm}
            />
          )}

          {labMode === 'mode-b' && (
            <ModeBControlBarGroups
              modeBObject={modeBObject}
              modeBSectionCut={modeBSectionCut}
              modeBRetinaEnabled={modeBRetinaEnabled}
              modeBNezhaPose={modeBNezhaPose}
              modeBNezhaPlaying={modeBNezhaPlaying}
              focalLengthCm={focalLengthCm}
              sphereState={sphereState}
              sphereAvail={sphereAvail}
              openMenu={bottomMenu === 'sphere' || bottomMenu === 'nezha' ? bottomMenu : null}
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              onChangeObject={setModeBObject}
              onToggleSectionCut={() => setModeBSectionCut((v) => !v)}
              onToggleRetina={() => {
                const next = !modeBRetinaEnabled;
                setModeBRetinaEnabled(next);
                if (next) {
                  const fEye = EYE_F_MAX_CM;
                  const uEye = Math.max(12, objectDistanceCm);
                  setFocalLengthCm(fEye);
                  setObjectDistanceCm(uEye);
                  const rawV = (EYE_N_VITREOUS * uEye * fEye) / Math.max(0.2, uEye - fEye);
                  setModeBRetinaDistCm(Number(Math.max(1.8, Math.min(4.2, rawV)).toFixed(2)));
                  issueCamera('studio');
                } else if (focalLengthCm <= 2.2) {
                  setFocalLengthCm(10);
                  issueCamera('studio');
                }
              }}
              onChangeNezhaPose={setModeBNezhaPose}
              onToggleNezhaPlaying={() => setModeBNezhaPlaying((v) => !v)}
              onChangeObjectDistanceCm={setObjectDistanceCm}
            />
          )}

          {labMode === 'mode-a' && (
            <ModeAControlBarGroups
              sourceKind={sourceKind}
              collimatedParallel={collimatedParallel}
              sourceAlign={sourceKind === 'candle' ? candleAlign : fLedAlign}
              screenMaterial={screenMaterial}
              screenRemoved={screenRemoved}
              paraxial={paraxial}
              activeOccPreset={activeOccPreset}
              occluderMode={occluderMode}
              openMenu={
                bottomMenu === 'source' || bottomMenu === 'screen' || bottomMenu === 'occluder'
                  ? bottomMenu
                  : null
              }
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              onSelectSource={(sk) => {
                setSourceKind(sk);
                setCollimatedParallel(false);
              }}
              onSelectCollimatedParallel={() => {
                if (reversibilitySplitView) exitReversibilitySplit();
                setSourceKind('uniform-disk');
                setSourceDiameterCm(12);
                setCollimatedParallel(true);
              }}
              onChangeSourceAlign={(align) => {
                if (sourceKind === 'candle') {
                  setCandleAlign(align);
                  setCandleBaseYCm(
                    align === 'above-axis'
                      ? CANDLE_ABOVE_AXIS_BASE_Y_CM
                      : CANDLE_CENTER_AXIS_BASE_Y_CM,
                  );
                } else {
                  setFLedAlign(align);
                }
              }}
              onChangeScreenMaterial={setScreenMaterial}
              onToggleScreenRemoved={() => setScreenRemoved((v) => !v)}
              onViewVirtualEye={() => {
                setScreenRemoved(true);
                issueCamera('virtual-eye');
              }}
              onToggleOcclusionPreset={toggleOcclusionPreset}
              onClearOcclusion={() => {
                setOccluderMode(0);
                setOccluderOffsetYCm(0);
                setActiveOccPreset(null);
              }}
            />
          )}

          {(labMode === 'mode-a' || labMode === 'mode-b') && (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
                <span>物距 u</span>
                <input
                  type="range"
                  min={
                    labMode === 'mode-b'
                      ? SPHERE_MIN_U_CM
                      : reversibilitySplitView
                        ? splitMinRealU
                        : MIN_OBJECT_DISTANCE_CM
                  }
                  max={MAX_OBJECT_DISTANCE_CM}
                  // Mode B sphere presets land on sub-millimetre conjugate distances (u = 20.44031 cm for the exact
                  // sphere at f = 10 cm) and the exact-sphere window is |u - u_sphere| <= 1e-4 cm (SPHERE_STATE_TOL_CM),
                  // so step at one tenth of it: the keyboard walks inside that window instead of jumping over it, and
                  // the thumb no longer snaps a preset value onto the 0.5 cm grid on first touch.
                  step={labMode === 'mode-b' ? 0.00001 : 0.5}
                  value={objectDistanceCm}
                  onChange={(e) => {
                    const nextU = Number(e.target.value);
                    if (labMode === 'mode-a' && reversibilitySplitView) {
                      applySplitConjugateFromLowerU(nextU);
                    } else {
                      setObjectDistanceCm(nextU);
                    }
                  }}
                  style={{ width: 84, touchAction: 'pan-x' }}
                />
                <input
                  type="number"
                  aria-label="精确物距 (cm)"
                  title="输入精确物距 (cm)，回车确认"
                  min={
                    labMode === 'mode-b'
                      ? SPHERE_MIN_U_CM
                      : reversibilitySplitView
                        ? splitMinRealU
                        : MIN_OBJECT_DISTANCE_CM
                  }
                  max={MAX_OBJECT_DISTANCE_CM}
                  step={0.1}
                  value={uDraft ?? String(Number(objectDistanceCm.toFixed(2)))}
                  onChange={(e) => {
                    setUDraft(e.target.value);
                  }}
                  onBlur={() => {
                    if (uDraft === null) return;
                    const trimmed = uDraft.trim();
                    setUDraft(null);
                    if (trimmed === '') return;
                    const parsed = Number(trimmed);
                    if (!Number.isFinite(parsed)) return;
                    const minAllowed =
                      labMode === 'mode-b'
                        ? SPHERE_MIN_U_CM
                        : reversibilitySplitView
                          ? splitMinRealU
                          : MIN_OBJECT_DISTANCE_CM;
                    const clamped = Number(Math.max(minAllowed, Math.min(MAX_OBJECT_DISTANCE_CM, parsed)).toFixed(2));
                    if (labMode === 'mode-a' && reversibilitySplitView) {
                      applySplitConjugateFromLowerU(clamped);
                    } else {
                      setObjectDistanceCm(clamped);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      (e.currentTarget as HTMLInputElement).blur();
                    } else if (e.key === 'Escape') {
                      setUDraft(null);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  style={{
                    width: 60,
                    height: 38,
                    padding: '0 6px',
                    borderRadius: 6,
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    background: 'rgba(15, 23, 42, 0.85)',
                    color: '#f8fafc',
                    fontSize: 15,
                    fontVariantNumeric: 'tabular-nums',
                    textAlign: 'right',
                  }}
                />
                <span style={{ color: '#94a3b8', fontSize: 15 }}>cm</span>
              </label>
              {labMode === 'mode-a' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 15, whiteSpace: 'nowrap' }}>
                  <span>屏</span>
                  <input
                    type="range"
                    min={reversibilitySplitView ? splitMinRealU : MIN_SCREEN_DISTANCE_CM}
                    max={reversibilitySplitView ? MAX_OBJECT_DISTANCE_CM : MAX_SCREEN_DISTANCE_CM}
                    step={0.5}
                    value={screenDistanceCm}
                    onChange={(e) => {
                      const nextV = Number(e.target.value);
                      if (reversibilitySplitView) {
                        applySplitConjugateFromUpperU(nextV);
                      } else {
                        setScreenDistanceCm(nextV);
                      }
                    }}
                    style={{ width: 82, touchAction: 'pan-x' }}
                  />
                  <span style={{ minWidth: 52, fontSize: 15, color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>
                    {screenDistanceCm.toFixed(1)}cm
                  </span>
                </label>
              )}
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 5 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 15, whiteSpace: 'nowrap' }}>
                  <span>f</span>
                  <input
                    type="range"
                    min={labMode === 'mode-b' ? 1.5 : BENCH_FOCAL_MIN_CM}
                    max={BENCH_FOCAL_MAX_CM}
                    step={labMode === 'mode-b' ? 0.1 : BENCH_FOCAL_STEP_CM}
                    value={focalLengthCm}
                    onChange={(e) => {
                      const nextF = Number(e.target.value);
                      setFocalLengthCm(nextF);
                      if (labMode === 'mode-b' && nextF > 2.2) {
                        setModeBRetinaEnabled(false);
                      }
                      if (labMode === 'mode-a' && reversibilitySplitView) {
                        applySplitConjugateFromLowerU(objectDistanceCm, nextF);
                      }
                    }}
                    style={{ width: 72, touchAction: 'pan-x' }}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => toggleBottomMenu('focal')}
                  style={{
                    minHeight: 40,
                    padding: '0 9px',
                    borderRadius: 8,
                    border: bottomMenu === 'focal' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.38)',
                    background: bottomMenu === 'focal' ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.78)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {focalLengthCm.toFixed(1)}cm ▴
                </button>
                {bottomMenu === 'focal' && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      right: 0,
                      minWidth: 152,
                      background: 'rgba(15, 23, 42, 0.97)',
                      border: '1px solid rgba(56, 189, 248, 0.48)',
                      borderRadius: 10,
                      padding: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      zIndex: 30,
                      boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
                    }}
                  >
                    {(labMode === 'mode-b' ? MODE_B_TYPICAL_FOCAL_LENGTHS_CM : TYPICAL_FOCAL_LENGTHS_CM).map((fVal) => (
                      <button
                        key={fVal}
                        type="button"
                        onClick={() => {
                          setFocalLengthCm(fVal);
                          if (labMode === 'mode-a' && reversibilitySplitView) {
                            applySplitConjugateFromLowerU(objectDistanceCm, fVal);
                          }
                          if (labMode === 'mode-b') {
                            if (fVal <= 2.2) {
                              const vEye =
                                (EYE_N_VITREOUS * objectDistanceCm * fVal) / Math.max(0.1, objectDistanceCm - fVal);
                              setModeBRetinaDistCm(Number(Math.max(1.8, Math.min(4.2, vEye)).toFixed(2)));
                              setModeBRetinaEnabled(true);
                              issueCamera('studio');
                            } else {
                              setModeBRetinaEnabled(false);
                              if (focalLengthCm <= 2.2) issueCamera('studio');
                            }
                          }
                          setBottomMenu(null);
                        }}
                        style={{
                          minHeight: 38,
                          padding: '4px 10px',
                          borderRadius: 7,
                          border: Math.abs(focalLengthCm - fVal) < 0.08 ? '1px solid #38bdf8' : '1px solid transparent',
                          background: Math.abs(focalLengthCm - fVal) < 0.08 ? 'rgba(56,189,248,0.24)' : 'transparent',
                          color: '#f8fafc',
                          cursor: 'pointer',
                          fontSize: 15,
                          textAlign: 'left',
                        }}
                      >
                        f = {fVal} cm{fVal === 10 ? '（标准）' : fVal === 1.7 ? '（眼球）' : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {labMode === 'mode-a' && (
            <>
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
              <button
                type="button"
                onClick={snapScreenToRealImage}
                disabled={!canSnapRealImage}
                style={{
                  minHeight: 40,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(16,185,129,0.55)',
                  background: canSnapRealImage ? 'rgba(16,185,129,0.22)' : 'rgba(30,41,59,0.5)',
                  color: '#f8fafc',
                  cursor: canSnapRealImage ? 'pointer' : 'not-allowed',
                  fontSize: 15,
                  whiteSpace: 'nowrap',
                }}
              >
                对焦实像
              </button>
              <button
                type="button"
                disabled={!canSnapShadow}
                onClick={snapScreenToShadow}
                title={canSnapShadow ? '将光屏对焦至“1”字屏清晰黑影面' : '启用左侧“1”字遮挡或平行光后可用'}
                style={{
                  minHeight: 40,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: canSnapShadow ? '1px solid rgba(244,63,94,0.6)' : '1px solid rgba(148,163,184,0.26)',
                  background: canSnapShadow ? 'rgba(244,63,94,0.22)' : 'rgba(30,41,59,0.45)',
                  color: canSnapShadow ? '#ffe4e6' : '#94a3b8',
                  cursor: canSnapShadow ? 'pointer' : 'not-allowed',
                  opacity: canSnapShadow ? 1 : 0.55,
                  fontSize: 15,
                  whiteSpace: 'nowrap',
                }}
              >
                对焦黑影
              </button>
              <button
                type="button"
                onClick={toggleReversibilitySplit}
                style={{
                  minHeight: 40,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: reversibilitySplitView ? '1px solid #c084fc' : '1px solid rgba(167,139,250,0.55)',
                  background: reversibilitySplitView ? 'rgba(147,51,234,0.38)' : 'rgba(167,139,250,0.22)',
                  color: '#f8fafc',
                  cursor: 'pointer',
                  fontSize: 15,
                  whiteSpace: 'nowrap',
                }}
              >
                {reversibilitySplitView ? '退出双联' : '物屏互换'}
              </button>
              <button
                type="button"
                onClick={alignAllCenters}
                style={{
                  minHeight: 40,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(251,191,36,0.55)',
                  background: 'rgba(251,191,36,0.18)',
                  color: '#fef3c7',
                  cursor: 'pointer',
                  fontSize: 15,
                  whiteSpace: 'nowrap',
                }}
              >
                共轴对齐
              </button>
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-expanded={bottomMenu === 'ray'}
                  onClick={() => toggleBottomMenu('ray')}
                  style={{
                    minHeight: 40,
                    padding: '0 11px',
                    borderRadius: 8,
                    border: bottomMenu === 'ray' ? '1px solid #38bdf8' : '1px solid rgba(56,189,248,0.55)',
                    background: bottomMenu === 'ray' ? 'rgba(56,189,248,0.3)' : 'rgba(56,189,248,0.18)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  光路：{RAY_SHORT_LABELS[rayDisplayLevel]} ▴
                </button>
                {bottomMenu === 'ray' && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      right: 0,
                      minWidth: 164,
                      background: 'rgba(15, 23, 42, 0.97)',
                      border: '1px solid rgba(56, 189, 248, 0.48)',
                      borderRadius: 10,
                      padding: 6,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      zIndex: 30,
                      boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
                    }}
                  >
                    {([0, 1, 2, 3, 4] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          setRayDisplayLevel(lvl);
                          setBottomMenu(null);
                        }}
                        style={{
                          minHeight: 38,
                          padding: '4px 10px',
                          borderRadius: 7,
                          border: rayDisplayLevel === lvl ? '1px solid #38bdf8' : '1px solid transparent',
                          background: rayDisplayLevel === lvl ? 'rgba(56,189,248,0.24)' : 'transparent',
                          color: '#f8fafc',
                          cursor: 'pointer',
                          fontSize: 15,
                          textAlign: 'left',
                        }}
                      >
                        {RAY_LEVEL_LABELS[lvl]}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </LessonControlBar>

      <LessonNotesModal
        open={showNotes}
        onClose={() => setShowNotes(false)}
        titleId="convex-lens-notes-title"
        title="凸透镜成像规律 · 科学模型与教学边界"
      >
        <div className="standalone-note-block">
          <h3>核心物理方程（外部空气理想薄透镜）</h3>
          <p>
            主光路与光屏严格遵循高斯薄透镜公式{' '}
            <Formula>
              <Frac num="1" den={<Var>u</Var>} />
              <Op>+</Op>
              <Frac num="1" den={<Var>v</Var>} />
              <Op>=</Op>
              <Frac num="1" den={<Var>f</Var>} />
            </Formula>
            ，横向放大率{' '}
            <Formula>
              <Var>m</Var>
              <Op>=</Op>
              <Op>−</Op>
              <Frac num={<Var>v</Var>} den={<Var>u</Var>} />
            </Formula>
            ，三维立体物的轴向（纵深）放大率为{' '}
            <Formula>
              <Var sub="∥">m</Var>
              <Op>=</Op>
              <Var sup="2">m</Var>
            </Formula>
            。物距 <Formula><Var>u</Var><Op>&gt;</Op><Var>f</Var></Formula> 成倒立实像（<Formula><Var>v</Var><Op>&gt;</Op>0</Formula>）；
            <Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula> 出射平行光不成像；
            <Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula> 成正立放大虚像（<Formula><Var>v</Var><Op>&lt;</Op>0</Formula>）。
            3D 双凸玻璃壳仅作外观呈现，模式 A/B 折射严格发生在 <Formula><Var>x</Var><Op>=</Op>0</Formula> 薄透镜平面。
          </p>
        </div>
        <div className="standalone-note-block">
          <h3>有限孔径积分、遮挡黑影与光屏显示</h3>
          <p>
            光屏逐像素执行反向孔径 Fibonacci 采样与精确几何立体角加权：遮住半个透镜时，其余半个孔径仍将物点完整聚焦，相对通光率减半；挡板离开透镜后，落入盲区的物点光线被全挡而呈现残缺像；将“1”字开孔屏置于{' '}
            <Formula>1.5<Var>f</Var></Formula> 处并用宽幅背光照明，可在 <Formula>3<Var>f</Var></Formula> 处成 2 倍放大倒立清晰黑影；平行准直光下阴影倍率{' '}
            <Formula><Var>M</Var><Op>=</Op>1<Op>−</Op><Frac num={<Var sub="s">x</Var>} den={<Var>f</Var>} /></Formula>
            。把“1”字屏移到透镜右侧（B2）时，宽幅背光的几何半影宽约{' '}
            <Formula><Var>D</Var><Op>·</Op><Frac num={<><Op>(</Op><Var sub="s">x</Var><Op>−</Op><Var sub="o">x</Var><Op>)</Op></>} den={<><Var>u</Var><Op>+</Op><Var sub="o">x</Var></>} /></Formula>{' '}
            ≈ <Unit>8 cm</Unit>，远大于笔画宽 <Unit>0.46 cm</Unit>，“1”字被糊开而不可分辨，光屏呈现的是板面的对称软阴影；锐利可辨的字形影子需要点状背光，或像 B1 那样由透镜把挡板本身成像。
            默认“黑底哑光屏”为教室投影高对比背景，F-LED 与烛焰采用单调非饱和色调映射以清晰呈现半遮挡变暗（非绝对光度计标定）。
          </p>
        </div>
        <div className="standalone-note-block">
          <h3>视觉放大与物理计算解耦（立体物、约化眼与厚透镜）</h3>
          <p>
            <strong>立体物的像（模式 B）</strong>：保持 1:1 真实 <Unit>cm</Unit> 光具座比例尺；切入人眼模式（<Formula><Var>f</Var><Op>≤</Op>2.2<Unit>cm</Unit></Formula>）时自动启用玻璃体折射率{' '}
            <Formula><Var>n′</Var><Op>=</Op>1.336</Formula>，通过“眼球特写”相机变焦与右上角视网膜放大窗观察微缩实像（视网膜窗按中心弥散圆作均匀散焦近似，“相对清晰度”百分比为感知映射而非物理信噪比）。
            <br />
            <strong>眼观实像与单眼（模式 C）</strong>：为照顾后排可读性，3D 剖面眼球几何放大显示，但所有聚焦判断与眼内相对焦深{' '}
            <Formula><Frac num={<Var sub="e">v′</Var>} den={<Var sub="retina">v′</Var>} /></Formula>{' '}
            严格由独立约化眼 2×2 ABCD 矩阵驱动（简化瞳孔与眼主平面重合）。
            <br />
            <strong>厚透镜像差（模式 D）</strong>：基于双球面 3D 矢量 Snell 折射与 SCHOTT N-BK7 / N-SF11 / PMMA 官方色散数据实算六类几何像差；面板右上读数为当前材料/厚度/光阑/视场的实时口径，与计划书基准值（如{' '}
            <Formula><Var>Δ</Var><Var sub="LSA">x</Var><Op>=</Op><Op>−</Op>2.303<Unit>cm</Unit></Formula>）对应的特定参考工况数值不同，属工况差异而非模型误差。
          </p>
        </div>
        <div className="standalone-note-block">
          <h3>不可推断边界声明</h3>
          <p>
            1. 场景中“显示像”开启时的空中悬浮实像仅为空间成像位置示意；实际教室空气中侧视无光屏不可见，须由光屏漫反射或从像后正对光束观察。
            <br />
            2. 全课均属几何光学模型，不包含波动光学衍射艾里斑、相干干涉，也不把特殊光线的教学配色等同单色激光波长或把虚线延长线当作真实传播光线。
            <br />
            3. 约化眼不含非球面角膜与梯度折射率晶状体；磨砂玻璃屏执行漫透射，实体光束在屏面终止，背面呈现左右镜像透射像。
          </p>
        </div>
      </LessonNotesModal>
    </div>
  );
}
