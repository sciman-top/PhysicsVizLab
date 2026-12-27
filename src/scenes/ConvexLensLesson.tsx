import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  BENCH_MAX_X_CM,
  BENCH_MIN_X_CM,
  CANDLE_CENTER_AXIS_BASE_Y_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  CANDLE_FLAME_HEIGHT_CM,
  DEFAULT_LENS_RADIUS_CM,
  DEFAULT_SCREEN_DISTANCE_CM,
  MAX_FOCAL_LENGTH_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_FOCAL_LENGTH_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
  OCCLUSION_PRESETS,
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
  computeLocus2DRays,
  sampleShape2DPoint,
  type LocusShape2D,
} from '../domain/optics/locus2d';
import {
  classifySphereConjugateState,
  evaluateModeBObjectImaging,
  getModeBMinObjectDistanceCm,
  getSpherePresetAvailability,
  solveThinLensParaxial,
} from '../domain/optics/thinLens3d';
import {
  ConvexLensCanvas,
  type ConvexLensCameraPreset,
  type FLedAlignmentMode,
} from '../render/ConvexLensCanvas';
import { ModeB2DRayLocusCanvas } from '../render/optics/ModeB2DRayLocusCanvas';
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
import { Formula, Op, Unit, Var } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import {
  CONVEX_LENS_NOTES_TITLES,
  ConvexLensNotesContent,
  type ConvexLensLabTabId,
} from './convexLens/ConvexLensNotesContent';
import {
  BAR_DIVIDER_STYLE,
  EYE_VIEW_DEFAULT_EYE_X_CM,
  EYE_VIEW_DEFAULT_F_CM,
  EYE_VIEW_DEFAULT_GLASSES_F_CM,
  EYE_VIEW_DEFAULT_U_CM,
  MODE_B_TYPICAL_FOCAL_LENGTHS_CM,
  RAY_LEVEL_LABELS,
  SPHERE_SHORT_LABELS,
  THICK_LENS_MATERIAL_META,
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
  type ModeBViewMode,
} from './convexLens/ModeBPanel';
import { RegimeStatusBadge } from './convexLens/RegimeStatusBadge';
import { SingleEyeControlBarSlice } from './convexLens/SingleEyePanels';
import { ThickLensControlBarGroups } from './convexLens/ThickLensPanel';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

type BottomMenuId =
  | 'focal'
  | 'display'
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

const SOURCE_KINDS = ['f-led', 'candle', 'point-bulb', 'uniform-disk'] as const;
const SCREEN_MATERIALS = ['black-matte', 'white-matte', 'frosted-glass'] as const;
const RAY_LEVELS = [0, 1, 2, 3, 4] as const;

type RenderStatus = { ready: boolean; error?: string };

/**
 * Minimum object distance in dual reversibility split-view rounded up to the 0.5 cm slider grid
 * so u > f always produces a real image with conjugate v <= MAX_OBJECT_DISTANCE_CM (50 cm),
 * while keeping u = 2f and 50.0 cm strictly reachable on the 0.5 cm slider.
 */
function computeSplitMinRealU(focalLengthCm: number): number {
  const minForBench =
    (focalLengthCm * MAX_OBJECT_DISTANCE_CM) / Math.max(2, MAX_OBJECT_DISTANCE_CM - focalLengthCm);
  return Math.ceil(Math.max(focalLengthCm + 0.8, minForBench) / 0.5) * 0.5;
}

export function ConvexLensLesson() {
  const rawUrlParams = useMemo(() => readMergedUrlParams(), []);
  const initialUrl = useMemo(() => parseConvexLensUrlParams(rawUrlParams), [rawUrlParams]);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();

  const initialModeConfig = useMemo(() => {
    const rawMode = rawUrlParams.get('mode');
    const rawView = rawUrlParams.get('modeBView');
    const rawPose = rawUrlParams.get('nezhaPose');
    const hasNezhaPose =
      rawPose === 'thrust' || rawPose === 'crane' || rawPose === 'flourish' || rawPose === 'stance';
    const hasModeBView = rawView === '2d' || rawView === '3d';
    let mode: 'mode-a' | 'mode-b' | 'mode-c' | 'mode-d' = 'mode-a';
    let eyeSub: 'single-eye' | 'view-lens' = 'single-eye';
    if (rawMode === 'mode-a' || rawMode === 'mode-b' || rawMode === 'mode-c' || rawMode === 'mode-d') {
      mode = rawMode;
    } else if (rawMode === 'eye-single') {
      mode = 'mode-c';
      eyeSub = 'single-eye';
    } else if (rawMode === 'eye-view') {
      mode = 'mode-c';
      eyeSub = 'view-lens';
    } else if (hasModeBView || hasNezhaPose) {
      mode = 'mode-b';
    }
    const view: ModeBViewMode = rawView === '3d' || (hasNezhaPose && rawView !== '2d') ? '3d' : '2d';
    const obj: ModeBObjectKind = view === '3d' && hasNezhaPose ? 'nezha' : 'sphere';
    const rawPlay = rawUrlParams.get('nezhaPlay');
    const nezhaPlay =
      rawPlay === '1' || rawPlay === 'true'
        ? true
        : rawPlay === '0' || rawPlay === 'false'
          ? false
          : rawPose === 'flourish';
    const hasExplicitScreen =
      (rawUrlParams.get('v') !== null && rawUrlParams.get('v')!.trim() !== '') ||
      (rawUrlParams.get('screen') !== null && rawUrlParams.get('screen')!.trim() !== '');
    return {
      mode,
      eyeSub,
      obj,
      view,
      nezhaPose: hasNezhaPose ? rawPose : ('stance' as NezhaPoseId),
      nezhaPlay,
      screenRemoved: !hasExplicitScreen,
    };
  }, [rawUrlParams]);

  // Respect Mode B's full [1.4, 25] cm domain when URL lands directly on mode-b (e.g. ?mode=mode-b&f=1.7)
  const initialFocalLengthCm = useMemo(() => {
    if (initialModeConfig.mode === 'mode-b') {
      const rawF = rawUrlParams.get('f');
      if (rawF !== null && rawF.trim() !== '') {
        const parsed = Number(rawF);
        if (Number.isFinite(parsed) && parsed > 0) {
          const minF = initialModeConfig.view === '2d' ? BENCH_FOCAL_MIN_CM : MIN_FOCAL_LENGTH_CM;
          return Number(Math.max(minF, Math.min(MAX_FOCAL_LENGTH_CM, parsed)).toFixed(2));
        }
      }
    }
    return Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, initialUrl.focalLengthCm));
  }, [initialModeConfig.mode, initialModeConfig.view, initialUrl.focalLengthCm, rawUrlParams]);

  const [labMode, setLabMode] = useState<'mode-a' | 'mode-b' | 'mode-c' | 'mode-d'>(initialModeConfig.mode);
  const [fLedAlign, setFLedAlign] = useState<FLedAlignmentMode>('center-axis');
  const [candleAlign, setCandleAlign] = useState<FLedAlignmentMode>('center-axis');
  const [modeBObject, setModeBObject] = useState<ModeBObjectKind>(initialModeConfig.obj);
  const [modeBNezhaPose, setModeBNezhaPose] = useState<NezhaPoseId>(initialModeConfig.nezhaPose);
  const [modeBNezhaPlaying, setModeBNezhaPlaying] = useState<boolean>(initialModeConfig.nezhaPlay);
  const [modeBRetinaEnabled, setModeBRetinaEnabled] = useState(
    () => initialModeConfig.mode === 'mode-b' && initialModeConfig.view === '3d' && initialFocalLengthCm <= 2.2,
  );
  const [modeBRetinaDistCm, setModeBRetinaDistCm] = useState(() => {
    if (initialModeConfig.mode === 'mode-b' && initialFocalLengthCm <= 2.2) {
      const minU = getModeBMinObjectDistanceCm(initialModeConfig.obj, initialFocalLengthCm);
      const safeU = Math.max(minU, initialUrl.objectDistanceCm);
      const vEye = (EYE_N_VITREOUS * safeU * initialFocalLengthCm) / Math.max(0.1, safeU - initialFocalLengthCm);
      return Number(Math.max(1.8, Math.min(4.2, vEye)).toFixed(2));
    }
    return 2.44;
  });
  const [modeBViewMode, setModeBViewMode] = useState<ModeBViewMode>(initialModeConfig.view);
  const [modeB2DPlaying, setModeB2DPlaying] = useState(true);
  const [modeB2DPointT, setModeB2DPointT] = useState(0.12);
  const [modeB2DShowFullLocus, setModeB2DShowFullLocus] = useState(true);
  const [modeB2DResetNonce, setModeB2DResetNonce] = useState(0);
  const modeB2DShape: LocusShape2D =
    modeBObject === 'sphere' ? 'circle' : modeBObject === 'cone' ? 'triangle' : 'square';

  // Phase 4B: Thick-lens & 6-aberration lab state
  const [aberrationPreset, setAberrationPreset] = useState<AberrationPresetId>('spherical');
  const [thickLensMaterial, setThickLensMaterial] = useState<OpticalMaterialId>('N-BK7');
  const [thickLensRadiusCm, setThickLensRadiusCm] = useState(10);
  const [thickLensStopSide, setThickLensStopSide] = useState<'front' | 'rear'>('front');

  // Phase 4A: Decoupled Reduced-Eye & Myopia/Hyperopia Correction + Eye Viewing Convex Lens state
  const [eyeSubMode, setEyeSubMode] = useState<'single-eye' | 'view-lens'>(initialModeConfig.eyeSub);
  const [eyeFocalLengthCm, setEyeFocalLengthCm] = useState(EYE_F_MAX_CM);
  const [eyeAxialElongationCm, setEyeAxialElongationCm] = useState(0);
  const [eyeGlassesEnabled, setEyeGlassesEnabled] = useState(false);
  const [eyeGlassesFocalCm, setEyeGlassesFocalCm] = useState(-12.1);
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
  const [eyeViewGlassesX, setEyeViewGlassesX] = useState(
    Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)),
  );

  const [focalLengthCm, setFocalLengthCm] = useState(initialFocalLengthCm);
  const [lensXCm, setLensXCm] = useState(0);
  const [objectDistanceCm, setObjectDistanceCm] = useState(() => {
    if (initialModeConfig.mode === 'mode-b') {
      const minU = getModeBMinObjectDistanceCm(initialModeConfig.obj, initialFocalLengthCm);
      return Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, initialUrl.objectDistanceCm));
    }
    return initialUrl.objectDistanceCm;
  });
  const [uDraft, setUDraft] = useState<string | null>(null);
  const cancelUDraftRef = useRef(false);
  const [screenDistanceCm, setScreenDistanceCm] = useState(initialUrl.screenDistanceCm);
  const [rayDisplayLevel, setRayDisplayLevel] = useState<RayDisplayLevel>(initialUrl.rayDisplayLevel);
  const [showBlindZone, setShowBlindZone] = useState(true);
  const [sourceKind, setSourceKind] = useState<SourceKind>(initialUrl.sourceKind);
  const [sourceDiameterCm, setSourceDiameterCm] = useState(12);
  const [sourceOffsetYCm, setSourceOffsetYCm] = useState(0);
  const [collimatedParallel, setCollimatedParallel] = useState(false);
  const [screenMaterial, setScreenMaterial] = useState<ScreenMaterialKind>(initialUrl.screenMaterial);
  const [screenRemoved, setScreenRemoved] = useState(initialModeConfig.screenRemoved);
  const [focusLimitNoticeState, setFocusLimitNoticeState] = useState<{ key: string; text: string } | null>(null);
  const [showSpatialImage, setShowSpatialImage] = useState(true);
  const [showRuleConclusion, setShowRuleConclusion] = useState(true);
  const [autoFocusScreen, setAutoFocusScreen] = useState(false);
  const [rayAnimState, setRayAnimState] = useState<'idle' | 'playing' | 'done' | 'hidden-after-drag'>('idle');
  const [rayAnimNonce, setRayAnimNonce] = useState(0);
  const [screenLoupeEnabled, setScreenLoupeEnabled] = useState(false);
  const [loupeCenterNorm, setLoupeCenterNorm] = useState<{ x: number; y: number }>({ x: 0.72, y: 0.46 });
  const stageOverlayRef = useRef<HTMLDivElement | null>(null);
  const loupeDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const [occluderMode, setOccluderMode] = useState<GpuOccluderMode>(0);
  const [occluderXCm, setOccluderXCm] = useState(-15);
  const [occluderOffsetYCm, setOccluderOffsetYCm] = useState(0);
  const [activeOccPreset, setActiveOccPreset] = useState<OcclusionPresetId | null>(null);

  const [candleBaseYCm, setCandleBaseYCm] = useState(CANDLE_CENTER_AXIS_BASE_Y_CM);
  const [waxHeightCm, setWaxHeightCm] = useState(CANDLE_DEFAULT_WAX_HEIGHT_CM);
  const [lensOffsetYCm, setLensOffsetYCm] = useState(0);
  const [screenOffsetYCm, setScreenOffsetYCm] = useState(0);

  // Reversibility split-view, imperative zero-rerender camera sync & ghost marker
  const [reversibilityGhostXCm, setReversibilityGhostXCm] = useState<number | null>(null);
  const [reversibilitySplitView, setReversibilitySplitView] = useState(false);
  const [lowerReverseRays, setLowerReverseRays] = useState(false);
  const upperPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number]) => void) | null
  >(null);
  const lowerPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number]) => void) | null
  >(null);
  const preSplitSnapshotRef = useRef<{
    focalLengthCm: number;
    lensXCm: number;
    objectDistanceCm: number;
    screenDistanceCm: number;
    sourceKind: SourceKind;
    fLedAlign: FLedAlignmentMode;
    candleAlign: FLedAlignmentMode;
    sourceDiameterCm: number;
    sourceOffsetYCm: number;
    collimatedParallel: boolean;
    screenMaterial: ScreenMaterialKind;
    screenRemoved: boolean;
    showSpatialImage: boolean;
    showRuleConclusion: boolean;
    occluderMode: GpuOccluderMode;
    occluderXCm: number;
    occluderOffsetYCm: number;
    activeOccPreset: OcclusionPresetId | null;
    rayDisplayLevel: RayDisplayLevel;
    showBlindZone: boolean;
    candleBaseYCm: number;
    waxHeightCm: number;
    lensOffsetYCm: number;
    screenOffsetYCm: number;
    screenLoupeEnabled: boolean;
  } | null>(null);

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
  const [upperRenderStatus, setUpperRenderStatus] = useState<RenderStatus>({ ready: false });
  const [lowerRenderStatus, setLowerRenderStatus] = useState<RenderStatus>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{
    id: number;
    preset: ConvexLensCameraPreset;
  } | null>(null);
  const camSeqRef = useRef(0);
  const [isModeBEyeView, setIsModeBEyeView] = useState(false);
  const savedBeforeModeBEyeRef = useRef<{
    pos: [number, number, number];
    target: [number, number, number];
  } | null>(null);
  const mainPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null
  >(null);
  const mainPoseGetterRef = useRef<
    (() => { pos: [number, number, number]; target: [number, number, number] }) | null
  >(null);

  const issueCamera = (preset: ConvexLensCameraPreset) => {
    if (preset !== 'mode-b-eye') {
      setIsModeBEyeView(false);
      savedBeforeModeBEyeRef.current = null;
    }
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, preset });
  };

  const toggleModeBEyeView = () => {
    if (isModeBEyeView) {
      const saved = savedBeforeModeBEyeRef.current;
      setIsModeBEyeView(false);
      savedBeforeModeBEyeRef.current = null;
      if (saved && mainPoseApplierRef.current) {
        mainPoseApplierRef.current(saved.pos, saved.target, true);
      } else {
        issueCamera(getDefaultCameraPreset());
      }
      return;
    }
    savedBeforeModeBEyeRef.current = mainPoseGetterRef.current?.() ?? null;
    setIsModeBEyeView(true);
    issueCamera('mode-b-eye');
  };

  const paraxial = useMemo(
    () => solveThinLensParaxial(focalLengthCm, objectDistanceCm, lensOffsetYCm, lensXCm),
    [focalLengthCm, objectDistanceCm, lensOffsetYCm, lensXCm],
  );

  const modeBNPrime = labMode === 'mode-b' && focalLengthCm <= 2.2 ? EYE_N_VITREOUS : 1;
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

  // Refractive error (emmetropia / myopia / hyperopia) is defined for the RELAXED eye (f_max = 1.70 cm),
  // never conflated with dynamic physiological accommodation when focusing on near objects.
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

  // Mode B Retina Window sharpness, exact vitreous image distance v' = n' * v, and exact per-object image height
  const modeBRetinaMetrics = useMemo(() => {
    if (labMode !== 'mode-b') {
      return {
        cocCm: null,
        imageDistCm: null,
        sharpnessPct: 0,
        blurFactor: 0,
        imageHeightCm: null,
        focusLabel: '',
        focusColor: '#cbd5e1',
      };
    }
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
  }, [focalLengthCm, labMode, modeBImaging, modeBRetinaDistCm, paraxial]);

  const exitReversibilitySplit = (restoreSnapshot = true) => {
    if (reversibilitySplitView) {
      setUpperRenderStatus({ ready: false });
      setLowerRenderStatus({ ready: false });
      setCameraCommand(null);
    } else {
      setUpperRenderStatus({ ready: false });
    }
    setReversibilitySplitView(false);
    setLowerReverseRays(false);
    setReversibilityGhostXCm(null);
    upperPoseApplierRef.current = null;
    lowerPoseApplierRef.current = null;

    const snap = preSplitSnapshotRef.current;
    preSplitSnapshotRef.current = null;
    if (restoreSnapshot && snap) {
      setFocalLengthCm(snap.focalLengthCm);
      setLensXCm(snap.lensXCm);
      setObjectDistanceCm(snap.objectDistanceCm);
      setScreenDistanceCm(snap.screenDistanceCm);
      setSourceKind(snap.sourceKind);
      setFLedAlign(snap.fLedAlign);
      setCandleAlign(snap.candleAlign);
      setSourceDiameterCm(snap.sourceDiameterCm);
      setSourceOffsetYCm(snap.sourceOffsetYCm);
      setCollimatedParallel(snap.collimatedParallel);
      setScreenMaterial(snap.screenMaterial);
      setScreenRemoved(snap.screenRemoved);
      setShowSpatialImage(snap.showSpatialImage);
      setShowRuleConclusion(snap.showRuleConclusion);
      setOccluderMode(snap.occluderMode);
      setOccluderXCm(snap.occluderXCm);
      setOccluderOffsetYCm(snap.occluderOffsetYCm);
      setActiveOccPreset(snap.activeOccPreset);
      setRayDisplayLevel(snap.rayDisplayLevel);
      setShowBlindZone(snap.showBlindZone);
      setCandleBaseYCm(snap.candleBaseYCm);
      setWaxHeightCm(snap.waxHeightCm);
      setLensOffsetYCm(snap.lensOffsetYCm);
      setScreenOffsetYCm(snap.screenOffsetYCm);
      setScreenLoupeEnabled(snap.screenLoupeEnabled);
      return { focalLengthCm: snap.focalLengthCm, objectDistanceCm: snap.objectDistanceCm };
    }
    return null;
  };

  const toggleOcclusionPreset = (id: OcclusionPresetId) => {
    setRayAnimState('idle');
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
      // 1字黑影/右侧软阴影初始时为背光屏，且显示光线和光锥
      setSourceKind('uniform-disk');
      setSourceDiameterCm(p.sourceDiameterCm);
      setRayDisplayLevel(4);
    }
    // A/A2 keep the current source kind and diameter entirely.
    setObjectDistanceCm(p.objectDistanceCm);
    setScreenDistanceCm(p.screenDistanceCm);
    setOccluderMode(p.occluderKind === 'half-lens-top' ? 1 : 2);
    if (p.occluderKind !== 'half-lens-top') {
      disableAutoFocus();
    }
    setOccluderXCm(p.occluderXCm);
    setOccluderOffsetYCm(0);
    // The occlusion presets are defined by what the screen shows: restore it if the teacher removed it.
    setScreenRemoved(false);
    if (id === 'A' || id === 'A2') setShowBlindZone(true);
    setActiveOccPreset(id === 'A2' ? 'A' : id);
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
      setCandleBaseYCm(Number(-(waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5).toFixed(2)));
    }
  };

  const handleDragLensPosition = (nextLensX: number, nextLensY: number) => {
    const sourceAbsX = lensXCm - objectDistanceCm;
    const screenAbsX = lensXCm + screenDistanceCm;
    if (labMode === 'mode-a' && reversibilitySplitView) {
      const f = focalLengthCm;
      const minU = computeSplitMinRealU(f);
      const minLensX = Math.max(-20, sourceAbsX + minU);
      const maxLensX = Math.min(20, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
      let clampedLensX = Number(Math.max(minLensX, Math.min(maxLensX, nextLensX)).toFixed(1));
      let nextU = Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
      let nextV = Number(
        Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, (nextU * f) / Math.max(0.1, nextU - f))).toFixed(1),
      );
      // Guarantee BOTH lower pane and mirrored upper pane stay strictly inside [BENCH_MIN_X_CM, BENCH_MAX_X_CM]:
      // lower source: lensX - u >= -50; lower screen: lensX + v <= 55;
      // upper screen: -lensX - u >= -50; upper source: -lensX + v <= 55.
      for (let iter = 0; iter < 3; iter += 1) {
        const outOfRail =
          clampedLensX - nextU < BENCH_MIN_X_CM ||
          clampedLensX + nextV > BENCH_MAX_X_CM ||
          -clampedLensX - nextU < BENCH_MIN_X_CM ||
          -clampedLensX + nextV > BENCH_MAX_X_CM;
        if (!outOfRail) break;
        const maxSafeOffset = Math.max(
          0,
          Math.min(20, Math.abs(BENCH_MIN_X_CM) - nextU, BENCH_MAX_X_CM - nextV),
        );
        const nextClamped = Number(Math.max(-maxSafeOffset, Math.min(maxSafeOffset, clampedLensX)).toFixed(1));
        if (nextClamped === clampedLensX) break;
        clampedLensX = nextClamped;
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
    if (labMode === 'mode-b') {
      const minU = getModeBMinObjectDistanceCm(modeBObject, focalLengthCm);
      const minLensX = Math.max(BENCH_MIN_X_CM + 12, sourceAbsX + minU);
      const maxLensX = Math.min(BENCH_MAX_X_CM - 12, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
      const clampedLensX = Number(
        Math.max(Math.min(minLensX, maxLensX), Math.min(Math.max(minLensX, maxLensX), nextLensX)).toFixed(1),
      );
      setLensXCm(clampedLensX);
      setObjectDistanceCm(Number(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1)));
      setLensOffsetYCm(nextLensY);
      return;
    }
    if (screenRemoved) {
      const minLensX = Math.max(BENCH_MIN_X_CM + 12, sourceAbsX + MIN_OBJECT_DISTANCE_CM);
      const maxLensX = Math.min(BENCH_MAX_X_CM - 12, sourceAbsX + MAX_OBJECT_DISTANCE_CM);
      const clampedLensX = Number(
        Math.max(Math.min(minLensX, maxLensX), Math.min(Math.max(minLensX, maxLensX), nextLensX)).toFixed(1),
      );
      const nextU = Number(Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1));
      setLensXCm(clampedLensX);
      setObjectDistanceCm(nextU);
      if (occluderMode !== 0) {
        const rawOccX = Number((lensXCm + occluderXCm - clampedLensX).toFixed(1));
        const maxOccX = occluderMode === 1 ? 0 : BENCH_MAX_X_CM - 2 - clampedLensX;
        setOccluderXCm(Math.max(-nextU + 1.5, Math.min(maxOccX, rawOccX)));
      }
      setLensOffsetYCm(nextLensY);
      return;
    }
    const rawMinLensX = Math.max(-20, sourceAbsX + MIN_OBJECT_DISTANCE_CM, screenAbsX - MAX_SCREEN_DISTANCE_CM);
    const rawMaxLensX = Math.min(20, sourceAbsX + MAX_OBJECT_DISTANCE_CM, screenAbsX - MIN_SCREEN_DISTANCE_CM);
    const clampedLensX = Number(
      (rawMinLensX > rawMaxLensX
        ? Math.max(-20, Math.min(20, (rawMinLensX + rawMaxLensX) * 0.5))
        : Math.max(rawMinLensX, Math.min(rawMaxLensX, nextLensX))
      ).toFixed(1),
    );
    const nextU = Number(
      Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, clampedLensX - sourceAbsX)).toFixed(1),
    );
    const maxVForLens = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - clampedLensX);
    const nextV = Number(
      Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxVForLens, screenAbsX - clampedLensX)).toFixed(1),
    );
    setLensXCm(clampedLensX);
    setObjectDistanceCm(nextU);
    if (autoFocusScreen) {
      syncAutoFocusForOptics(nextU, focalLengthCm, clampedLensX);
    } else {
      setScreenDistanceCm(nextV);
    }
    hideRayAnimOnObjectMove();
    if (occluderMode !== 0) {
      const rawOccX = Number((lensXCm + occluderXCm - clampedLensX).toFixed(1));
      const maxOccX = occluderMode === 1 ? 0 : nextV - 1.5;
      setOccluderXCm(Math.max(-nextU + 1.5, Math.min(maxOccX, rawOccX)));
    }
    setLensOffsetYCm(nextLensY);
  };

  const effectiveOccXCm =
    occluderMode === 2
      ? Math.max(
          collimatedParallel ? -48 : -objectDistanceCm + 1.5,
          Math.min(screenDistanceCm - 1.5, occluderXCm),
        )
      : occluderXCm;

  const focusContextKey = `${labMode}|${focalLengthCm}|${objectDistanceCm}|${lensXCm}|${screenRemoved}|${collimatedParallel}`;
  const focusLimitNotice = focusLimitNoticeState?.key === focusContextKey ? focusLimitNoticeState.text : null;

  const canSnapRealImage =
    paraxial.imageType === 'real' &&
    paraxial.imageDistanceCm !== null &&
    !collimatedParallel &&
    occluderMode !== 2 &&
    !reversibilitySplitView;
  const canReversibilitySplit = reversibilitySplitView || (!collimatedParallel && occluderMode !== 2);
  const isCollimatedInfiniteU = labMode === 'mode-a' && collimatedParallel;
  const maxScreenReachCm = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - lensXCm);
  const canAutoFocusScreen =
    labMode === 'mode-a' &&
    !collimatedParallel &&
    !screenRemoved &&
    !reversibilitySplitView &&
    occluderMode !== 2 &&
    paraxial.imageType === 'real' &&
    paraxial.imageDistanceCm !== null &&
    paraxial.imageDistanceCm >= MIN_SCREEN_DISTANCE_CM &&
    paraxial.imageDistanceCm <= maxScreenReachCm;
  const activeAutoFocus = autoFocusScreen && canAutoFocusScreen;
  const effectiveScreenDistanceCm =
    activeAutoFocus && paraxial.imageDistanceCm !== null
      ? Number(paraxial.imageDistanceCm.toFixed(2))
      : screenDistanceCm;

  const cocDiameterCm = useMemo(() => {
    if (paraxial.imageType !== 'real' || paraxial.imageDistanceCm === null) return null;
    return analyticCoCDiameterCm(DEFAULT_LENS_RADIUS_CM, effectiveScreenDistanceCm, paraxial.imageDistanceCm);
  }, [paraxial, effectiveScreenDistanceCm]);

  const sharpnessPct = useMemo(() => {
    if (cocDiameterCm === null) return 0;
    return Math.round((1 / (1 + (cocDiameterCm / 0.85) ** 2)) * 100);
  }, [cocDiameterCm]);
  const effectiveScreenOffsetYCm = (() => {
    if (!activeAutoFocus || paraxial.signedMagnification === null) return screenOffsetYCm;
    const srcCenterY =
      sourceKind === 'candle'
        ? candleBaseYCm + waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5
        : sourceKind === 'f-led'
          ? (fLedAlign === 'center-axis' ? 0 : 1.775) + sourceOffsetYCm
          : sourceOffsetYCm;
    const imgCenterY = lensOffsetYCm + paraxial.signedMagnification * (srcCenterY - lensOffsetYCm);
    return Number(Math.max(-3.5, Math.min(3.5, imgCenterY)).toFixed(2));
  })();
  const canPlayRayAnim =
    labMode === 'mode-a' &&
    !collimatedParallel &&
    (sourceKind === 'point-bulb' || sourceKind === 'f-led' || sourceKind === 'candle');

  const disableAutoFocus = () => {
    if (activeAutoFocus) {
      setScreenOffsetYCm(effectiveScreenOffsetYCm);
    }
    setAutoFocusScreen(false);
  };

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

  const syncAutoFocusForOptics = (nextU: number, nextF: number, nextLensX = lensXCm) => {
    if (!autoFocusScreen) return;
    if (labMode !== 'mode-a' || collimatedParallel || screenRemoved || reversibilitySplitView || occluderMode === 2) {
      disableAutoFocus();
      return;
    }
    const nextSol = solveThinLensParaxial(nextF, nextU, lensOffsetYCm);
    const maxReach = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - nextLensX);
    if (
      nextSol.imageType !== 'real' ||
      nextSol.imageDistanceCm === null ||
      nextSol.imageDistanceCm < MIN_SCREEN_DISTANCE_CM ||
      nextSol.imageDistanceCm > maxReach
    ) {
      disableAutoFocus();
    } else {
      setScreenDistanceCm(Number(nextSol.imageDistanceCm.toFixed(2)));
    }
  };

  const hideRayAnimOnObjectMove = () => {
    setRayAnimState((prev) => (prev === 'playing' || prev === 'done' ? 'hidden-after-drag' : prev));
  };

  const playRayAnimation = () => {
    if (!canPlayRayAnim) return;
    setRayDisplayLevel(1);
    setRayAnimState('playing');
    setRayAnimNonce((n) => n + 1);
  };

  const canSnapShadow =
    occluderMode === 2 &&
    (collimatedParallel || (effectiveOccXCm < -focalLengthCm - 0.1 && effectiveOccXCm > -objectDistanceCm));

  const snapScreenToRealImage = () => {
    setScreenRemoved(false);
    // If the user edited the u input box and clicked this button directly, honor the pending draft value
    let effectiveU = objectDistanceCm;
    if (uDraft !== null) {
      const parsed = Number(uDraft.trim());
      if (Number.isFinite(parsed)) {
        const minAllowed =
          labMode === 'mode-b'
            ? modeBMinU
            : reversibilitySplitView
              ? computeSplitMinRealU(focalLengthCm)
              : MIN_OBJECT_DISTANCE_CM;
        const decimals = labMode === 'mode-b' ? 5 : 2;
        effectiveU = Number(Math.max(minAllowed, Math.min(MAX_OBJECT_DISTANCE_CM, parsed)).toFixed(decimals));
        setUDraft(null);
        setObjectDistanceCm(effectiveU);
      }
    }
    const activeParaxial =
      effectiveU === objectDistanceCm
        ? paraxial
        : solveThinLensParaxial(focalLengthCm, effectiveU, lensOffsetYCm, lensXCm);
    const nextKey = `${labMode}|${focalLengthCm}|${effectiveU}|${lensXCm}|false|${collimatedParallel}`;
    if (activeParaxial.imageType === 'real' && activeParaxial.imageDistanceCm !== null) {
      if (labMode === 'mode-a' && reversibilitySplitView) {
        setFocusLimitNoticeState(null);
        applySplitConjugateFromLowerU(effectiveU);
      } else {
        const maxAllowedDist = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - lensXCm);
        const vTheory = activeParaxial.imageDistanceCm;
        const exactV = Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxAllowedDist, vTheory));
        setScreenDistanceCm(Number(exactV.toFixed(2)));
        if (vTheory < MIN_SCREEN_DISTANCE_CM - 1e-4) {
          setFocusLimitNoticeState({
            key: nextKey,
            text: `实像小于光屏最近行程（v = ${vTheory.toFixed(2)} cm）`,
          });
        } else if (vTheory > maxAllowedDist + 1e-4) {
          setFocusLimitNoticeState({
            key: nextKey,
            text: `实像超出光屏最远行程（v = ${vTheory.toFixed(1)} cm）`,
          });
        } else {
          setFocusLimitNoticeState(null);
        }
      }
      // Also vertically center the screen on the real image so off-axis lenses/sources align dead-center!
      if (activeParaxial.signedMagnification !== null) {
        const srcCenterY =
          sourceKind === 'candle'
            ? candleBaseYCm + waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5
            : sourceKind === 'f-led'
              ? (fLedAlign === 'center-axis' ? 0 : 1.775) + sourceOffsetYCm
              : sourceOffsetYCm;
        const imgCenterY = lensOffsetYCm + activeParaxial.signedMagnification * (srcCenterY - lensOffsetYCm);
        setScreenOffsetYCm(Number(Math.max(-3.5, Math.min(3.5, imgCenterY)).toFixed(2)));
      }
    }
  };

  const snapScreenToShadow = () => {
    if (reversibilitySplitView) {
      exitReversibilitySplit();
    }
    setScreenRemoved(false);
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
  const splitMinRealU = useMemo(() => computeSplitMinRealU(focalLengthCm), [focalLengthCm]);

  const applySplitConjugateFromLowerU = (rawU: number, fOverride?: number) => {
    const f = fOverride ?? focalLengthCm;
    const minU = computeSplitMinRealU(f);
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
    setRayAnimState('idle');
    if (reversibilitySplitView) {
      exitReversibilitySplit(true);
      return;
    }
    // Snapshot current Mode A state so exiting split-view restores the user's prior scene
    preSplitSnapshotRef.current = {
      focalLengthCm,
      lensXCm,
      objectDistanceCm,
      screenDistanceCm,
      sourceKind,
      fLedAlign,
      candleAlign,
      sourceDiameterCm,
      sourceOffsetYCm,
      collimatedParallel,
      screenMaterial,
      screenRemoved,
      showSpatialImage,
      showRuleConclusion,
      occluderMode,
      occluderXCm,
      occluderOffsetYCm,
      activeOccPreset,
      rayDisplayLevel,
      showBlindZone,
      candleBaseYCm,
      waxHeightCm,
      lensOffsetYCm,
      screenOffsetYCm,
      screenLoupeEnabled,
    };

    // Reset split-view initial state to match Mode A initial defaults (f=10, u=25, candle, centered)
    setCameraCommand(null);
    setUpperRenderStatus({ ready: false });
    setLowerRenderStatus({ ready: false });
    setFocalLengthCm(10);
    setLensXCm(0);
    setSourceKind('candle');
    setFLedAlign('center-axis');
    setCandleAlign('center-axis');
    setSourceDiameterCm(12);
    setSourceOffsetYCm(0);
    setCollimatedParallel(false);
    setScreenMaterial('black-matte');
    setScreenRemoved(false);
    setShowSpatialImage(true);
    setShowRuleConclusion(true);
    setOccluderMode(0);
    setOccluderXCm(-15);
    setOccluderOffsetYCm(0);
    setActiveOccPreset(null);
    setRayDisplayLevel(1);
    setShowBlindZone(true);
    setCandleBaseYCm(CANDLE_CENTER_AXIS_BASE_Y_CM);
    setWaxHeightCm(CANDLE_DEFAULT_WAX_HEIGHT_CM);
    setLensOffsetYCm(0);
    setScreenOffsetYCm(0);
    setScreenLoupeEnabled(false);
    disableAutoFocus();
    applySplitConjugateFromLowerU(25, 10);
    setReversibilitySplitView(true);
  };

  // Linked swapped distances for the upper split-view pane (u' = screenDist, screenDist' = u)
  const swappedObjectDistCm = Number(
    Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(MAX_OBJECT_DISTANCE_CM, screenDistanceCm)).toFixed(1),
  );
  const swappedScreenDistCm = Number(
    Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(MAX_SCREEN_DISTANCE_CM, objectDistanceCm)).toFixed(1),
  );

  const getThickLensCameraPreset = (
    preset: AberrationPresetId,
    stopSide: 'front' | 'rear',
  ): ConvexLensCameraPreset => {
    if (preset === 'astigmatism') return 'thick-lens-astigmatism';
    if (preset === 'distortion' && stopSide === 'rear') return 'thick-lens-distortion-rear';
    return 'thick-lens';
  };

  const getDefaultCameraPreset = (): ConvexLensCameraPreset => {
    if (labMode === 'mode-c') {
      return eyeSubMode === 'view-lens' ? 'eye-view-lens' : 'eye-lab';
    }
    if (labMode === 'mode-d') {
      return getThickLensCameraPreset(aberrationPreset, thickLensStopSide);
    }
    return 'side-2d';
  };

  const resetAll = () => {
    setScreenLoupeEnabled(false);
    setLoupeCenterNorm({ x: 0.72, y: 0.46 });
    setBottomMenu(null);
    setUDraft(null);
    setRayAnimState('idle');
    disableAutoFocus();

    if (labMode === 'mode-c') {
      if (eyeSubMode === 'view-lens') {
        setEyeViewSourceKind('f-led');
        setEyeViewLensF(EYE_VIEW_DEFAULT_F_CM);
        setEyeViewObjU(EYE_VIEW_DEFAULT_U_CM);
        setEyeViewEyeX(EYE_VIEW_DEFAULT_EYE_X_CM);
        setEyeViewGlassesEnabled(false);
        setEyeViewGlassesFocalCm(EYE_VIEW_DEFAULT_GLASSES_F_CM);
        setEyeViewGlassesX(Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)));
        setEyeShowLabels(true);
      } else {
        setEyeFocalLengthCm(EYE_F_MAX_CM);
        setEyeAxialElongationCm(0);
        setEyeGlassesEnabled(false);
        setEyeGlassesFocalCm(-12.1);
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
      setModeBRetinaEnabled(false);
      setModeB2DPointT(0.12);
      setModeB2DPlaying(true);
      setModeB2DShowFullLocus(true);
      setModeB2DResetNonce((n) => n + 1);
      setModeBRetinaDistCm(2.44);
      issueCamera('side-2d');
      return;
    }

    setFocalLengthCm(10);
    setLensXCm(0);
    setObjectDistanceCm(25);
    setScreenDistanceCm(DEFAULT_SCREEN_DISTANCE_CM);
    setSourceKind('candle');
    setFLedAlign('center-axis');
    setCandleAlign('center-axis');
    setSourceDiameterCm(12);
    setSourceOffsetYCm(0);
    setCollimatedParallel(false);
    setScreenMaterial('black-matte');
    setScreenRemoved(true);
    setShowSpatialImage(true);
    setShowRuleConclusion(true);
    setOccluderMode(0);
    setOccluderXCm(-15);
    setOccluderOffsetYCm(0);
    setActiveOccPreset(null);
    setRayDisplayLevel(1);
    setShowBlindZone(true);
    setCandleBaseYCm(CANDLE_CENTER_AXIS_BASE_Y_CM);
    setWaxHeightCm(CANDLE_DEFAULT_WAX_HEIGHT_CM);
    setLensOffsetYCm(0);
    setScreenOffsetYCm(0);
    exitReversibilitySplit(false);
    issueCamera('side-2d');
  };

  useLessonShortcuts({
    disabled: showNotes,
    onReset: resetAll,
  });

  useStageMetrics('convex-lens', {
    focalLengthCm,
    objectDistanceCm,
    screenDistanceCm: effectiveScreenDistanceCm,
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
      screenDistanceCm: effectiveScreenDistanceCm,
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
      const minF =
        labMode === 'mode-a'
          ? BENCH_FOCAL_MIN_CM
          : labMode === 'mode-b' && modeBViewMode === '2d'
            ? BENCH_FOCAL_MIN_CM
            : MIN_FOCAL_LENGTH_CM;
      const maxF = labMode === 'mode-a' ? BENCH_FOCAL_MAX_CM : MAX_FOCAL_LENGTH_CM;
      const nextF =
        typeof patch.focalLengthCm === 'number'
          ? Math.max(minF, Math.min(maxF, patch.focalLengthCm))
          : focalLengthCm;
      const willStaySplit =
        labMode === 'mode-a' && reversibilitySplitView && patch.collimatedParallel !== true;
      const nextCollimated =
        typeof patch.collimatedParallel === 'boolean' ? patch.collimatedParallel : collimatedParallel;
      const nextOccMode =
        typeof patch.occluderMode === 'number' ? (patch.occluderMode as GpuOccluderMode) : occluderMode;
      let nextU = objectDistanceCm;
      if (typeof patch.focalLengthCm === 'number') setFocalLengthCm(nextF);
      if (typeof patch.objectDistanceCm === 'number') {
        setUDraft(null);
        if (willStaySplit) {
          applySplitConjugateFromLowerU(patch.objectDistanceCm, nextF);
        } else if (labMode === 'mode-b') {
          const safeMinU = getModeBMinObjectDistanceCm(modeBObject, nextF);
          nextU = Math.max(safeMinU, Math.min(MAX_OBJECT_DISTANCE_CM, patch.objectDistanceCm));
          setObjectDistanceCm(nextU);
        } else {
          nextU = patch.objectDistanceCm;
          setObjectDistanceCm(nextU);
        }
      } else if (typeof patch.focalLengthCm === 'number' && willStaySplit) {
        applySplitConjugateFromLowerU(objectDistanceCm, nextF);
      } else if (typeof patch.focalLengthCm === 'number' && labMode === 'mode-b') {
        const safeMinU = getModeBMinObjectDistanceCm(modeBObject, nextF);
        if (objectDistanceCm < safeMinU) {
          setUDraft(null);
          nextU = safeMinU;
          setObjectDistanceCm(safeMinU);
        }
      }
      if (typeof patch.screenDistanceCm === 'number' && !willStaySplit) {
        disableAutoFocus();
        setScreenDistanceCm(patch.screenDistanceCm);
      } else if (
        labMode === 'mode-a' &&
        !willStaySplit &&
        (typeof patch.focalLengthCm === 'number' || typeof patch.objectDistanceCm === 'number')
      ) {
        if (nextCollimated || nextOccMode === 2) {
          disableAutoFocus();
        } else {
          syncAutoFocusForOptics(nextU, nextF);
        }
      }
      if (typeof patch.sourceKind === 'string') setSourceKind(patch.sourceKind as SourceKind);
      if (typeof patch.screenMaterial === 'string') setScreenMaterial(patch.screenMaterial as ScreenMaterialKind);
      if (typeof patch.occluderMode === 'number') {
        if (patch.occluderMode === 2) disableAutoFocus();
        setOccluderMode(patch.occluderMode as GpuOccluderMode);
        if (patch.occluderMode === 0) setActiveOccPreset(null);
      }
      if (typeof patch.occluderXCm === 'number') setOccluderXCm(patch.occluderXCm);
      if (typeof patch.rayDisplayLevel === 'number') setRayDisplayLevel(patch.rayDisplayLevel as RayDisplayLevel);
      if (typeof patch.collimatedParallel === 'boolean') {
        if (patch.collimatedParallel) {
          if (reversibilitySplitView) exitReversibilitySplit();
          disableAutoFocus();
        }
        setCollimatedParallel(patch.collimatedParallel);
      }
    },
    reset: resetAll,
    setNormalizedProgress: (progress) => {
      const clamped = Math.max(0, Math.min(1, progress));
      setUDraft(null);
      if (labMode === 'mode-a' && reversibilitySplitView) {
        const nextU = splitMinRealU + clamped * (MAX_OBJECT_DISTANCE_CM - splitMinRealU);
        applySplitConjugateFromLowerU(nextU);
        return;
      }
      const minU = labMode === 'mode-b' ? modeBMinU : MIN_OBJECT_DISTANCE_CM;
      const nextU = minU + clamped * (MAX_OBJECT_DISTANCE_CM - minU);
      setObjectDistanceCm(Number(nextU.toFixed(1)));
    },
    getReadyStatus: () => {
      if (labMode === 'mode-a' && reversibilitySplitView) {
        const error = upperRenderStatus.error ?? lowerRenderStatus.error;
        return {
          ready: upperRenderStatus.ready && lowerRenderStatus.ready && !error,
          error,
        };
      }
      return {
        ready: lowerRenderStatus.ready && !lowerRenderStatus.error,
        error: lowerRenderStatus.error,
      };
    },
  });

  const activeLabTab: ConvexLensLabTabId =
    labMode === 'mode-c'
      ? eyeSubMode === 'view-lens'
        ? 'eye-view'
        : 'eye-single'
      : labMode;

  const switchLabTab = (next: ConvexLensLabTabId) => {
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
      issueCamera('side-2d');
      return;
    }
    const restoredFromSplit = exitReversibilitySplit();
    const effectiveF = restoredFromSplit ? restoredFromSplit.focalLengthCm : focalLengthCm;
    const effectiveU = restoredFromSplit ? restoredFromSplit.objectDistanceCm : objectDistanceCm;
    disableAutoFocus();
    if (next !== 'mode-b') {
      setModeBRetinaEnabled(false);
      // Avoid stranding f = 1.7 cm eyeball micro-scale when navigating away from mode-b to eye/thick-lens tabs
      if (effectiveF <= 2.2) {
        setFocalLengthCm(10);
      }
    }
    if (next === 'mode-b') {
      setLabMode('mode-b');
      setLensXCm(0);
      setLensOffsetYCm(0);
      const safeMinU = getModeBMinObjectDistanceCm(modeBObject, effectiveF);
      if (effectiveU < safeMinU) setObjectDistanceCm(safeMinU);
      issueCamera('side-2d');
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
      issueCamera(getThickLensCameraPreset(aberrationPreset, thickLensStopSide));
    }
  };

  return (
    <div
      className="lesson-shell"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, height: '100%', gap: 8 }}
    >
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
              ['mode-a', '凸透镜成像'],
              ['eye-single', '眼睛与眼镜'],
            ] as const
          ).map(([id, label]) => {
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
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
                  background: active ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
                  color: active ? '#f8fafc' : '#e2e8f0',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                {label}
              </button>
            );
          })}
          <div style={{ ...BAR_DIVIDER_STYLE, margin: '0 2px' }} aria-hidden="true" />
          <span
            aria-hidden="true"
            title="超出初中课程标准的拓展探究内容"
            style={{
              padding: '0 4px 0 2px',
              color: '#cbd5e1',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              userSelect: 'none',
            }}
          >
            拓展：
          </span>
          {(
            [
              ['eye-view', '眼观实像'],
              ['mode-b', '立体物的像'],
              ['mode-d', '厚透镜像差'],
            ] as const
          ).map(([id, label]) => {
            const active = activeLabTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => switchLabTab(id)}
                style={{
                  minHeight: 38,
                  padding: '0 15px',
                  borderRadius: 9,
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                  background: active ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.68)',
                  color: active ? '#f8fafc' : '#cbd5e1',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: active ? 700 : 600,
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
          <button
            type="button"
            onClick={cycleQualityMode}
            title="切换渲染画质档位"
            style={{
              minHeight: 38,
              padding: '0 12px',
              borderRadius: 9,
              border: '1px solid rgba(148,163,184,0.26)',
              background: 'rgba(30,41,59,0.58)',
              color: '#cbd5e1',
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
        </div>
      </nav>

      <StageFrame watermark={isStandalone || watermark.visible}>
        {labMode === 'mode-a' && reversibilitySplitView ? (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Upper pane: Mirrored swapped object (RIGHT) & screen (LEFT), synced camera */}
            <div style={{ position: 'relative', flex: 1, minHeight: 0, borderBottom: '2px solid rgba(56, 189, 248, 0.7)' }}>
              <ConvexLensCanvas
                labMode="mode-a"
                fLedAlign={fLedAlign}
                modeBObject={modeBObject}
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
                rayAnimNonce={rayAnimNonce}
                rayAnimHidden={rayAnimState === 'hidden-after-drag'}
                onRayAnimComplete={() => setRayAnimState((s) => (s === 'playing' ? 'done' : s))}
                candleBaseYCm={candleBaseYCm}
                waxHeightCm={waxHeightCm}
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
                onDragObjectDistance={(u) => {
                  hideRayAnimOnObjectMove();
                  applySplitConjugateFromUpperU(u);
                }}
                onDragSourceOffsetY={(y) => {
                  hideRayAnimOnObjectMove();
                  setSourceOffsetYCm(y);
                }}
                onDragCandleBaseY={(y) => {
                  hideRayAnimOnObjectMove();
                  setCandleBaseYCm(y);
                }}
                onDragLensPosition={(upperX, nextY) => handleDragLensPosition(-upperX, nextY)}
                onDragScreenDistance={applySplitConjugateFromLowerU}
                onDragScreenOffsetY={(y) => {
                  disableAutoFocus();
                  setScreenOffsetYCm(y);
                }}
                onDragOccluderX={setOccluderXCm}
                onDragOccluderOffsetY={setOccluderOffsetYCm}
                onRenderStatusChange={setUpperRenderStatus}
              />
              {upperRenderStatus.error && (
                <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
                  <span>{upperRenderStatus.error}</span>
                  <button type="button" onClick={() => window.location.reload()}>
                    重新加载页面
                  </button>
                </div>
              )}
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
                rayAnimNonce={rayAnimNonce}
                rayAnimHidden={rayAnimState === 'hidden-after-drag'}
                onRayAnimComplete={() => setRayAnimState((s) => (s === 'playing' ? 'done' : s))}
                candleBaseYCm={candleBaseYCm}
                waxHeightCm={waxHeightCm}
                lensOffsetYCm={lensOffsetYCm}
                screenOffsetYCm={screenOffsetYCm}
                reversibilityGhostXCm={reversibilityGhostXCm}
                reverseRays={lowerReverseRays}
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
                onDragObjectDistance={(u) => {
                  hideRayAnimOnObjectMove();
                  applySplitConjugateFromLowerU(u);
                }}
                onDragSourceOffsetY={(y) => {
                  hideRayAnimOnObjectMove();
                  setSourceOffsetYCm(y);
                }}
                onDragCandleBaseY={(y) => {
                  hideRayAnimOnObjectMove();
                  setCandleBaseYCm(y);
                }}
                onDragLensPosition={handleDragLensPosition}
                onDragScreenDistance={applySplitConjugateFromUpperU}
                onDragScreenOffsetY={(y) => {
                  disableAutoFocus();
                  setScreenOffsetYCm(y);
                }}
                onDragOccluderX={setOccluderXCm}
                onDragOccluderOffsetY={setOccluderOffsetYCm}
                onRenderStatusChange={setLowerRenderStatus}
              />
              {lowerRenderStatus.error && (
                <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
                  <span>{lowerRenderStatus.error}</span>
                  <button type="button" onClick={() => window.location.reload()}>
                    重新加载页面
                  </button>
                </div>
              )}
              <div
                style={{
                  position: 'absolute',
                  top: 8,
                  left: 14,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  zIndex: 11,
                }}
              >
                <div
                  style={{
                    background: 'rgba(11, 21, 38, 0.88)',
                    border: '1px solid rgba(56, 189, 248, 0.55)',
                    borderRadius: 8,
                    padding: '4px 10px',
                    color: '#e0f2fe',
                    fontSize: 19,
                    fontWeight: 700,
                    pointerEvents: 'none',
                  }}
                >
                  原图 · 物左 u={objectDistanceCm.toFixed(1)} · 屏右 {screenDistanceCm.toFixed(1)} cm
                </div>
                <button
                  type="button"
                  aria-pressed={lowerReverseRays}
                  onClick={() => {
                    const next = !lowerReverseRays;
                    setLowerReverseRays(next);
                    if (next && (rayDisplayLevel === 0 || rayDisplayLevel === 3)) {
                      setRayDisplayLevel(rayDisplayLevel === 3 ? 4 : 1);
                    }
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 12px',
                    borderRadius: 8,
                    border: lowerReverseRays ? '1px solid #fde047' : '1px solid #f59e0b',
                    background: lowerReverseRays ? 'rgba(234, 179, 8, 0.38)' : 'rgba(245, 158, 11, 0.24)',
                    color: lowerReverseRays ? '#fef9c3' : '#fef3c7',
                    fontSize: 16,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    touchAction: 'manipulation',
                  }}
                >
                  {lowerReverseRays ? '逆向光路：开 (像→物)' : '逆向光路：关'}
                </button>
              </div>
            </div>
          </div>
        ) : (
        <>
          {labMode === 'mode-b' && modeBViewMode === '2d' && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
              <ModeB2DRayLocusCanvas
                shape={modeB2DShape}
                focalLengthCm={focalLengthCm}
                objectDistanceCm={objectDistanceCm}
                minObjectDistanceCm={modeBMinU}
                pointProgress={modeB2DPointT}
                playing={modeB2DPlaying}
                showFullLocus={modeB2DShowFullLocus}
                resetViewNonce={modeB2DResetNonce}
                onPointProgressChange={setModeB2DPointT}
                onPlayingChange={setModeB2DPlaying}
                onObjectDistanceChange={setObjectDistanceCm}
              />
            </div>
          )}
          <div style={{ position: 'absolute', inset: 0, display: labMode === 'mode-b' && modeBViewMode === '2d' ? 'none' : 'block' }}>
            <ConvexLensCanvas
          labMode={labMode}
          fLedAlign={fLedAlign}
          modeBObject={modeBObject}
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
          eyeViewGlassesX={eyeViewGlassesX}
          aberrationPreset={aberrationPreset}
          thickLensMaterial={thickLensMaterial}
          thickLensRadiusCm={thickLensRadiusCm}
          thickLensStopSide={thickLensStopSide}
          focalLengthCm={focalLengthCm}
          lensXCm={lensXCm}
          objectDistanceCm={objectDistanceCm}
          screenDistanceCm={effectiveScreenDistanceCm}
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
          occluderXCm={effectiveOccXCm}
          occluderOffsetYCm={occluderOffsetYCm}
          showBlindZone={showBlindZone}
          rayDisplayLevel={rayDisplayLevel}
          rayAnimNonce={rayAnimNonce}
          rayAnimHidden={rayAnimState === 'hidden-after-drag'}
          onRayAnimComplete={() => setRayAnimState((s) => (s === 'playing' ? 'done' : s))}
          candleBaseYCm={candleBaseYCm}
          waxHeightCm={waxHeightCm}
          lensOffsetYCm={lensOffsetYCm}
          screenOffsetYCm={effectiveScreenOffsetYCm}
          reversibilityGhostXCm={reversibilityGhostXCm}
          qualityMode={qualityMode}
          cameraCommand={cameraCommand}
          onRegisterPoseApplier={(fn) => {
            mainPoseApplierRef.current = fn;
          }}
          onRegisterPoseGetter={(fn) => {
            mainPoseGetterRef.current = fn;
          }}
          onActiveTierChange={setActiveTier}
          onDragObjectDistance={(u) => {
            hideRayAnimOnObjectMove();
            syncAutoFocusForOptics(u, focalLengthCm);
            setObjectDistanceCm(u);
          }}
          onDragSourceOffsetY={(y) => {
            hideRayAnimOnObjectMove();
            setSourceOffsetYCm(y);
          }}
          onDragCandleBaseY={(y) => {
            hideRayAnimOnObjectMove();
            setCandleBaseYCm(y);
          }}
          onDragLensPosition={handleDragLensPosition}
          onDragScreenDistance={(d) => {
            disableAutoFocus();
            setScreenDistanceCm(d);
          }}
          onDragScreenOffsetY={(y) => {
            disableAutoFocus();
            setScreenOffsetYCm(y);
          }}
          onDragOccluderX={setOccluderXCm}
          onDragOccluderOffsetY={setOccluderOffsetYCm}
          onDragEyeViewX={updateEyeViewEyeX}
          onDragEyeViewObjU={setEyeViewObjU}
          onDragEyeViewGlassesX={(nextGX) => {
            setEyeViewGlassesX(Number(Math.max(1.7, Math.min(eyeViewEyeX - 1.4, nextGX)).toFixed(1)));
          }}
          onRenderStatusChange={setLowerRenderStatus}
        />
          </div>
        </>
        )}

        {/* Visible WebGL2 failure / context-loss recovery banner (prevents silent black stage) */}
        {!(labMode === 'mode-a' && reversibilitySplitView) && lowerRenderStatus.error && (
          <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
            <span>{lowerRenderStatus.error}</span>
            <button type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
          </div>
        )}

        {/* Independent Mode B Retina (inverted) + Brain Visual Cortex (upright restored) Side-by-Side Windows */}
        {labMode === 'mode-b' && modeBViewMode === '3d' && modeBRetinaEnabled && (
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
            {/* Window 1: Retina inverted real image (top = 18 + 26 = 44, 168×168, aligned with RETINA_WINDOW_TOP_PX) */}
            <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ height: 26, fontSize: 16, fontWeight: 700, color: '#fed7aa', lineHeight: '26px' }}>
                视网膜（倒立实像）
              </div>
              <div
                style={{
                  width: 168,
                  height: 168,
                  borderRadius: 12,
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
            {/* Window 2: Brain visual cortex upright restored view (top = 18 + 26 = 44, 168×168, aligned with RETINA_WINDOW_TOP_PX) */}
            <div style={{ width: 168, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ height: 26, fontSize: 16, fontWeight: 700, color: '#bae6fd', lineHeight: '26px' }}>
                大脑视觉（正立还原）
              </div>
              <div
                style={{
                  width: 168,
                  height: 168,
                  borderRadius: 12,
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
                <strong style={{ fontSize: 16, color: '#fed7aa' }}>视觉成像</strong>
                <span
                  style={{
                    fontSize: 16,
                    fontWeight: 700,
                    color: modeBRetinaMetrics.sharpnessPct >= 85 ? '#4ade80' : '#fbbf24',
                  }}
                >
                  相对清晰度 {modeBRetinaMetrics.sharpnessPct}%
                </span>
              </div>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 600,
                  color: modeBRetinaMetrics.focusColor,
                  lineHeight: 1.25,
                }}
              >
                {modeBRetinaMetrics.focusLabel}
              </div>
              <div style={{ fontVariantNumeric: 'tabular-nums', fontSize: 16 }}>
                像高：
                {modeBRetinaMetrics.imageHeightCm !== null
                  ? `${modeBRetinaMetrics.imageHeightCm.toFixed(2)} cm`
                  : '—'}
              </div>
              <input
                type="range"
                aria-label="视网膜位置距离"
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
                  border:
                    paraxial.imageType === 'real' && modeBRetinaMetrics.imageDistCm !== null
                      ? '1px solid rgba(74, 222, 128, 0.55)'
                      : '1px dashed rgba(148,163,184,0.42)',
                  background:
                    paraxial.imageType === 'real' && modeBRetinaMetrics.imageDistCm !== null
                      ? 'rgba(74, 222, 128, 0.16)'
                      : 'rgba(15,23,42,0.55)',
                  color:
                    paraxial.imageType === 'real' && modeBRetinaMetrics.imageDistCm !== null
                      ? '#dcfce7'
                      : '#cbd5e1',
                  opacity:
                    paraxial.imageType === 'real' && modeBRetinaMetrics.imageDistCm !== null ? 1 : 0.72,
                  cursor:
                    paraxial.imageType === 'real' && modeBRetinaMetrics.imageDistCm !== null
                      ? 'pointer'
                      : 'not-allowed',
                  fontSize: 15,
                  fontWeight: 600,
                  touchAction: 'manipulation',
                }}
              >
                视网膜对焦
              </button>
            </div>
          </div>
        )}

        {/* Draggable Vintage Brass Handheld Magnifying Glass Overlay (All Modes except split-view and Mode B 2D) */}
        {screenLoupeEnabled && !(labMode === 'mode-a' && reversibilitySplitView) && !(labMode === 'mode-b' && modeBViewMode === '2d') && (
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
        {(() => {
          if (labMode !== 'mode-a' || reversibilitySplitView) {
            return null;
          }
          const v = paraxial.imageDistanceCm;
          let warningText: string | null = collimatedParallel ? null : focusLimitNotice;
          if (!collimatedParallel && warningText === null && v !== null) {
            if (paraxial.imageType === 'real') {
              if (paraxial.isOutOfBenchRange) {
                warningText = `实像超出光具座（v = ${v.toFixed(1)} cm）`;
              } else if (v < MIN_SCREEN_DISTANCE_CM - 1e-4) {
                warningText = `实像小于光屏最近行程（v = ${v.toFixed(2)} cm）`;
              }
            }
          }
          return (
            <div
              style={{
                position: 'absolute',
                top: 18,
                left: 22,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 8,
                pointerEvents: 'none',
                zIndex: 10,
              }}
            >
              {warningText !== null && (
                <div
                  data-testid="convex-lens-boundary-warning"
                  style={{
                    background: 'rgba(124, 45, 18, 0.9)',
                    border: '1px solid rgba(251, 146, 60, 0.72)',
                    borderRadius: 10,
                    padding: '7px 14px',
                    color: '#ffedd5',
                    fontSize: 19,
                    fontWeight: 600,
                    backdropFilter: 'blur(6px)',
                  }}
                >
                  {warningText}
                </div>
              )}

              {/* Mode A concise rule sentence + magnification */}
              <RegimeStatusBadge
                paraxial={paraxial}
                collimatedParallel={collimatedParallel}
                sourceKind={sourceKind}
                sourceOffsetYCm={sourceOffsetYCm}
                lensOffsetYCm={lensOffsetYCm}
                showConclusion={showRuleConclusion}
              />
            </div>
          );
        })()}

        {labMode === 'mode-b' && (() => {
          if (modeBViewMode === '2d') {
            const pObj2D = sampleShape2DPoint(modeB2DShape, objectDistanceCm, modeB2DPointT);
            const rays2D = computeLocus2DRays(pObj2D, focalLengthCm, -45, 55);
            const circleLocusLabel: Record<typeof sphereState.state, string> = {
              1: '扁椭圆',
              2: '正圆',
              3: '长椭圆',
              4: '抛物线',
              5: '双曲线',
              6: '抛物线',
              7: '虚椭圆',
            };
            const shapeTitle =
              modeB2DShape === 'square'
                ? '正方形'
                : modeB2DShape === 'triangle'
                  ? '等边三角形'
                  : `圆 · ${circleLocusLabel[sphereState.state]}`;
            return (
              <div
                style={{
                  position: 'absolute',
                  top: 18,
                  left: 22,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  background: 'rgba(15, 23, 42, 0.88)',
                  border: '1px solid rgba(56, 189, 248, 0.55)',
                  borderRadius: 10,
                  padding: '7px 14px',
                  color: '#e2e8f0',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  zIndex: 10,
                  backdropFilter: 'blur(8px)',
                }}
              >
                <div style={{ fontSize: 19, fontWeight: 700, color: '#bae6fd' }}>
                  {shapeTitle}
                </div>
                <div style={{ fontSize: 19, fontWeight: 600 }}>
                  {rays2D.imagePoint && rays2D.localMagnification !== null ? (
                    <>
                      {rays2D.imageType === 'virtual' ? '虚像 · ' : ''}
                      <Formula>
                        |<Var>m</Var>|<Op>=</Op>{Math.abs(rays2D.localMagnification).toFixed(2)}
                      </Formula>
                    </>
                  ) : (
                    '焦面不成像'
                  )}
                </div>
              </div>
            );
          }
          return (
          <div
            style={{
              position: 'absolute',
              top: 18,
              left: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              background: 'rgba(15, 23, 42, 0.86)',
              border:
                modeBObject === 'sphere'
                  ? '1px solid rgba(245, 158, 11, 0.6)'
                  : '1px solid rgba(167, 139, 250, 0.55)',
              borderRadius: 10,
              padding: '7px 14px',
              color: '#e2e8f0',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              zIndex: 10,
              backdropFilter: 'blur(8px)',
            }}
          >
            {modeBObject === 'sphere' && (
              <div style={{ fontSize: 19, fontWeight: 700, color: '#fef3c7' }}>
                {modeBNPrime > 1 ? (
                  <>
                    玻璃体 <Formula><Var>n′</Var><Op>=</Op>1.336</Formula> · {SPHERE_SHORT_LABELS[sphereState.state]}
                  </>
                ) : (
                  SPHERE_SHORT_LABELS[sphereState.state]
                )}
              </div>
            )}
            {modeBObject !== 'sphere' && modeBImaging.regime === 'straddling-focus' && (
              <div style={{ fontSize: 19, fontWeight: 700, color: '#fde68a' }}>
                横跨焦平面 · 右实像 + 左虚像分裂
              </div>
            )}
            <div style={{ fontSize: 19, fontWeight: 600 }}>
              {paraxial.imageDistanceCm !== null && paraxial.signedMagnification !== null ? (
                <>
                  {modeBImaging.regime === 'virtual'
                    ? '虚像 · '
                    : modeBImaging.regime === 'straddling-focus'
                      ? '中心点 · '
                      : ''}
                  <Formula>
                    |<Var>m</Var>|<Op>=</Op>{Math.abs(paraxial.signedMagnification).toFixed(2)}
                  </Formula>
                  {' · 轴向 '}
                  <Formula>
                    <Var sub="∥">m</Var><Op>=</Op>{(modeBNPrime * paraxial.signedMagnification ** 2).toFixed(2)}
                  </Formula>
                </>
              ) : (
                '焦面附近 · 像趋无穷远'
              )}
            </div>
          </div>
          );
        })()}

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
            {eyeFocalLengthCm < EYE_F_MAX_CM - 0.01 ? ' · 晶状体调节中' : ''}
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
            {thickLensMaterial}（{THICK_LENS_MATERIAL_META[thickLensMaterial].shortCn}） · {thickLensTelemetry.metricLabel} {thickLensTelemetry.metricValue} ·{' '}
            <Formula>
              <Var>f</Var><Op>=</Op>{thickLensTelemetry.fEffCm.toFixed(1)}<Unit>cm</Unit>
            </Formula>{' '}
            · 边缘厚度 {thickLensTelemetry.edgeThicknessCm.toFixed(2)} <Unit>cm</Unit>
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
            lensFocalLengthCm={eyeViewLensF}
            eyeXCm={eyeViewEyeX}
            glassesEnabled={eyeViewGlassesEnabled}
            glassesFocalCm={eyeViewGlassesFocalCm}
            glassesXCm={eyeViewGlassesX}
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
            title={
              labMode === 'mode-b' && modeBViewMode === '2d'
                ? '仅恢复 2D 视图默认缩放与居中，不改变实验参数'
                : '仅恢复默认视角（正视/默认机位），不改变实验参数'
            }
            onClick={() => {
              if (labMode === 'mode-b' && modeBViewMode === '2d') {
                setModeB2DResetNonce((n) => n + 1);
              } else {
                issueCamera(getDefaultCameraPreset());
              }
            }}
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
              touchAction: 'manipulation',
            }}
          >
            重置视角
          </button>
          <button
            type="button"
            onClick={resetAll}
            title="重置当前页面全部参数与视角（快捷键 R）"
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
              touchAction: 'manipulation',
            }}
          >
            重置全部
          </button>
          {labMode === 'mode-b' && modeBViewMode === '3d' && focalLengthCm <= 2.2 && (
            <button
              type="button"
              aria-pressed={isModeBEyeView}
              title={isModeBEyeView ? '再次点击恢复原视角' : '切换至眼球特写'}
              onClick={toggleModeBEyeView}
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: isModeBEyeView ? '1px solid #4ade80' : '1px solid rgba(148, 163, 184, 0.38)',
                background: isModeBEyeView ? 'rgba(74, 222, 128, 0.28)' : 'rgba(15, 23, 42, 0.84)',
                color: isModeBEyeView ? '#dcfce7' : '#e2e8f0',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                backdropFilter: 'blur(6px)',
                touchAction: 'manipulation',
              }}
            >
              眼球特写
            </button>
          )}
          {labMode === 'mode-a' && !screenRemoved && screenMaterial === 'frosted-glass' && (
            <button
              type="button"
              onClick={() => issueCamera('screen-rear')}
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
                touchAction: 'manipulation',
              }}
            >
              磨砂屏后
            </button>
          )}
          {!(labMode === 'mode-a' && reversibilitySplitView) && !(labMode === 'mode-b' && modeBViewMode === '2d') && (
            <button
              type="button"
              aria-pressed={screenLoupeEnabled}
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
                touchAction: 'manipulation',
              }}
            >
              {screenLoupeEnabled ? '关闭放大镜' : '放大镜'}
            </button>
          )}
          <span
            style={{
              padding: '5px 12px',
              borderRadius: 999,
              border: '1px solid rgba(148, 163, 184, 0.24)',
              background: 'rgba(11, 18, 30, 0.82)',
              color: '#cbd5e1',
              fontSize: 15,
              lineHeight: '20px',
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
              marginLeft: 4,
              backdropFilter: 'blur(6px)',
            }}
          >
            {labMode === 'mode-b' && modeBViewMode === '2d'
              ? '拖拽 P 或图形 · 拖拽空白平移 · 滚轮缩放 · 双击复原'
              : labMode === 'mode-c' && eyeSubMode === 'view-lens'
              ? eyeViewGlassesEnabled
                ? '左键拖动物体/镜片/人眼 / 旋转 · 右键平移 · 滚轮缩放'
                : '左键拖动物体或人眼 / 旋转 · 右键平移 · 滚轮缩放'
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
              onChangeEyeX={updateEyeViewEyeX}
              onChangeGlassesEnabled={(enabled) => {
                if (enabled && !eyeViewGlassesEnabled) {
                  const safeEyeX = Number(Math.max(3.1, Math.min(50, eyeViewEyeX)).toFixed(1));
                  if (safeEyeX !== eyeViewEyeX) setEyeViewEyeX(safeEyeX);
                  setEyeViewGlassesX(Number(Math.max(1.7, safeEyeX - EYE_GLASSES_TO_H_CM).toFixed(2)));
                }
                setEyeViewGlassesEnabled(enabled);
              }}
              onChangeGlassesFocalCm={setEyeViewGlassesFocalCm}
              onApplyPreset={(preset) => {
                const safeEyeX = Number(
                  Math.max(preset.glassesEnabled ? 3.1 : 3, Math.min(50, preset.eyeXCm)).toFixed(1),
                );
                setEyeViewLensF(preset.lensFocalLengthCm);
                setEyeViewObjU(preset.objectDistanceCm);
                setEyeViewEyeX(safeEyeX);
                setEyeViewGlassesFocalCm(preset.glassesFocalCm);
                setEyeViewGlassesX(Number(Math.max(1.7, safeEyeX - EYE_GLASSES_TO_H_CM).toFixed(2)));
                setEyeViewGlassesEnabled(preset.glassesEnabled);
              }}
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
                const nextCam = getThickLensCameraPreset(id, thickLensStopSide);
                const prevCam = getThickLensCameraPreset(aberrationPreset, thickLensStopSide);
                if (nextCam !== prevCam) issueCamera(nextCam);
              }}
              onSelectMaterial={setThickLensMaterial}
              onSelectStopSide={(side) => {
                setThickLensStopSide(side);
                if (aberrationPreset === 'distortion') {
                  issueCamera(getThickLensCameraPreset('distortion', side));
                }
              }}
              onChangeRadiusCm={setThickLensRadiusCm}
            />
          )}

          {labMode === 'mode-b' && (
            <ModeBControlBarGroups
              modeBViewMode={modeBViewMode}
              modeB2DShape={modeB2DShape}
              modeB2DPlaying={modeB2DPlaying}
              modeB2DShowFullLocus={modeB2DShowFullLocus}
              modeBObject={modeBObject}
              modeBRetinaEnabled={modeBRetinaEnabled}
              modeBNezhaPose={modeBNezhaPose}
              modeBNezhaPlaying={modeBNezhaPlaying}
              focalLengthCm={focalLengthCm}
              minObjectDistanceCm={modeBMinU}
              sphereState={sphereState}
              sphereAvail={sphereAvail}
              openMenu={bottomMenu === 'sphere' || bottomMenu === 'nezha' ? bottomMenu : null}
              onChangeViewMode={(nextView) => {
                setModeBViewMode(nextView);
                setBottomMenu(null);
                if (nextView === '2d') {
                  setModeBRetinaEnabled(false);
                  if (isModeBEyeView) {
                    issueCamera('side-2d');
                  }
                  if (modeBObject === 'nezha') {
                    setModeBObject('cube');
                  }
                  if (focalLengthCm <= 2.2) {
                    setFocalLengthCm(10);
                  }
                }
              }}
              onChange2DShape={(shape) => {
                const nextObj: ModeBObjectKind =
                  shape === 'circle' ? 'sphere' : shape === 'triangle' ? 'cone' : 'cube';
                setModeBObject(nextObj);
                const nextMinU = getModeBMinObjectDistanceCm(nextObj, focalLengthCm);
                if (objectDistanceCm < nextMinU) {
                  setUDraft(null);
                  setObjectDistanceCm(nextMinU);
                }
                setModeB2DPointT(0);
                setModeB2DPlaying(true);
              }}
              onToggle2DPlaying={() => setModeB2DPlaying((v) => !v)}
              onToggle2DFullLocus={() => setModeB2DShowFullLocus((v) => !v)}
              onReset2DLocus={() => {
                setModeB2DPointT(0);
                setModeB2DPlaying(true);
              }}
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              onChangeObject={(nextKind) => {
                setModeBObject(nextKind);
                const nextMinU = getModeBMinObjectDistanceCm(nextKind, focalLengthCm);
                if (objectDistanceCm < nextMinU) {
                  setUDraft(null);
                  setObjectDistanceCm(nextMinU);
                }
              }}
              onToggleRetina={() => {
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
                  issueCamera('side-2d');
                } else if (focalLengthCm <= 2.2) {
                  setFocalLengthCm(10);
                  issueCamera('side-2d');
                }
              }}
              onChangeNezhaPose={setModeBNezhaPose}
              onToggleNezhaPlaying={() => setModeBNezhaPlaying((v) => !v)}
              onChangeObjectDistanceCm={setObjectDistanceCm}
            />
          )}

          {labMode === 'mode-a' && (
            <>
              <ModeAControlBarGroups
                section="source-screen"
                sourceKind={sourceKind}
                collimatedParallel={collimatedParallel}
                sourceAlign={sourceKind === 'candle' ? candleAlign : fLedAlign}
                waxHeightCm={waxHeightCm}
                onChangeWaxHeightCm={setWaxHeightCm}
                onAlignAllCenters={alignAllCenters}
                screenMaterial={screenMaterial}
                screenRemoved={screenRemoved}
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
                  if (sk === 'point-bulb' && occluderMode === 2) return;
                  setSourceKind(sk);
                  setCollimatedParallel(false);
                  if (sk !== 'point-bulb' && sk !== 'f-led' && sk !== 'candle') {
                    setRayAnimState('idle');
                  }
                  if (occluderMode === 2 && (sk === 'f-led' || sk === 'candle') && (rayDisplayLevel === 3 || rayDisplayLevel === 4)) {
                    setRayDisplayLevel(2);
                  }
                  if (sk === 'point-bulb') {
                    setSourceOffsetYCm(lensOffsetYCm);
                    if (!reversibilitySplitView) {
                      setUDraft(null);
                      setObjectDistanceCm(focalLengthCm);
                      syncAutoFocusForOptics(focalLengthCm, focalLengthCm);
                      hideRayAnimOnObjectMove();
                    }
                    if (rayDisplayLevel === 0) {
                      setRayDisplayLevel(4);
                    }
                  } else {
                    // Keep source switching consistent across F-LED, backlight disk, and candle
                    setSourceOffsetYCm(0);
                  }
                  if (activeOccPreset === 'B1' || activeOccPreset === 'B2' || activeOccPreset === 'B3') {
                    setActiveOccPreset(null);
                  }
                }}
                onSelectCollimatedParallel={() => {
                  if (reversibilitySplitView) exitReversibilitySplit();
                  disableAutoFocus();
                  setRayAnimState('idle');
                  setSourceKind('uniform-disk');
                  setSourceDiameterCm(12);
                  setSourceOffsetYCm(0);
                  setCollimatedParallel(true);
                  if (activeOccPreset === 'B1' || activeOccPreset === 'B2' || activeOccPreset === 'B3') {
                    setActiveOccPreset(null);
                  }
                }}
                onChangeSourceAlign={(align) => {
                  setSourceOffsetYCm(0);
                  if (sourceKind === 'candle') {
                    setCandleAlign(align);
                    setCandleBaseYCm(
                      align === 'above-axis'
                        ? Number((-waxHeightCm).toFixed(2))
                        : Number(-(waxHeightCm + CANDLE_FLAME_HEIGHT_CM * 0.5).toFixed(2)),
                    );
                  } else {
                    setFLedAlign(align);
                  }
                }}
                onSelectScreenMaterial={(mat) => {
                  const safeLensX = Number(Math.max(-20, Math.min(20, lensXCm)).toFixed(1));
                  const maxSafeV = Math.min(MAX_SCREEN_DISTANCE_CM, BENCH_MAX_X_CM - safeLensX);
                  const safeV = Number(
                    Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(maxSafeV, screenDistanceCm)).toFixed(1),
                  );
                  if (safeLensX !== lensXCm) setLensXCm(safeLensX);
                  if (safeV !== screenDistanceCm) setScreenDistanceCm(safeV);
                  setScreenMaterial(mat);
                  setScreenRemoved(false);
                }}
                onRemoveScreen={() => {
                  disableAutoFocus();
                  setScreenRemoved(true);
                }}
                onToggleOcclusionPreset={toggleOcclusionPreset}
                onClearOcclusion={() => {
                  setOccluderMode(0);
                  setOccluderOffsetYCm(0);
                  setActiveOccPreset(null);
                }}
              />
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
              <button
                type="button"
                onClick={snapScreenToRealImage}
                disabled={!canSnapRealImage}
                title={
                  canSnapRealImage
                    ? '将光屏移动至理论实像位置（如未装光屏将自动装回）'
                    : occluderMode === 2
                      ? '1字屏模式下已禁用对焦实像，请使用“对焦黑影”或手动移动光屏'
                      : reversibilitySplitView
                        ? '物屏互换双联模式下请直接拖动屏距对比'
                        : collimatedParallel
                          ? '平行光模式下实像位于焦点，请使用“对焦黑影”或手动移动光屏'
                          : '仅在成实像时可用'
                }
                style={{
                  minHeight: 40,
                  minWidth: 84,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: canSnapRealImage ? '1px solid rgba(148,163,184,0.42)' : '1px dashed rgba(148,163,184,0.42)',
                  background: canSnapRealImage ? 'rgba(30,41,59,0.88)' : 'rgba(15,23,42,0.55)',
                  color: canSnapRealImage ? '#f1f5f9' : '#cbd5e1',
                  cursor: canSnapRealImage ? 'pointer' : 'not-allowed',
                  opacity: canSnapRealImage ? 1 : 0.72,
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                对焦实像
              </button>
              <button
                type="button"
                aria-pressed={activeAutoFocus}
                disabled={!canAutoFocusScreen}
                onClick={() => {
                  if (!canAutoFocusScreen) return;
                  if (activeAutoFocus) {
                    disableAutoFocus();
                  } else {
                    if (paraxial.imageDistanceCm !== null) {
                      setScreenDistanceCm(Number(paraxial.imageDistanceCm.toFixed(2)));
                    }
                    setAutoFocusScreen(true);
                  }
                }}
                title={
                  canAutoFocusScreen
                    ? '开启后光屏随物体同步移动，始终显示清晰实像'
                    : occluderMode === 2
                      ? '1字屏模式下已禁用自动对焦，请使用“对焦黑影”或手动移动光屏'
                      : '仅在已装光屏且实像位于光具座内时可开启'
                }
                style={{
                  minHeight: 40,
                  minWidth: 84,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: activeAutoFocus
                    ? '1px solid #10b981'
                    : canAutoFocusScreen
                      ? '1px solid rgba(148,163,184,0.42)'
                      : '1px dashed rgba(148,163,184,0.42)',
                  background: activeAutoFocus
                    ? 'rgba(16,185,129,0.28)'
                    : canAutoFocusScreen
                      ? 'rgba(30,41,59,0.88)'
                      : 'rgba(15,23,42,0.55)',
                  color: activeAutoFocus ? '#d1fae5' : canAutoFocusScreen ? '#f1f5f9' : '#cbd5e1',
                  cursor: canAutoFocusScreen ? 'pointer' : 'not-allowed',
                  opacity: canAutoFocusScreen ? 1 : 0.72,
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                自动对焦
              </button>
              <button
                type="button"
                disabled={!canSnapShadow}
                onClick={snapScreenToShadow}
                title={canSnapShadow ? '将光屏对焦至“1”字屏清晰黑影面' : '启用左侧“1”字遮挡或平行光后可用'}
                style={{
                  minHeight: 40,
                  minWidth: 84,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: canSnapShadow ? '1px solid rgba(148,163,184,0.42)' : '1px dashed rgba(148,163,184,0.42)',
                  background: canSnapShadow ? 'rgba(30,41,59,0.88)' : 'rgba(15,23,42,0.55)',
                  color: canSnapShadow ? '#f1f5f9' : '#cbd5e1',
                  cursor: canSnapShadow ? 'pointer' : 'not-allowed',
                  opacity: canSnapShadow ? 1 : 0.72,
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                对焦黑影
              </button>
              <button
                type="button"
                aria-pressed={reversibilitySplitView}
                disabled={!canReversibilitySplit}
                onClick={() => {
                  if (!canReversibilitySplit) return;
                  toggleReversibilitySplit();
                }}
                title={
                  canReversibilitySplit
                    ? reversibilitySplitView
                      ? '退出物屏互换双联对照'
                      : '开启上下双联视图对比光路可逆性'
                    : collimatedParallel
                      ? '平行光模式下物距为无穷远，不可进行物屏互换'
                      : '1字屏模式下已禁用物屏互换'
                }
                style={{
                  minHeight: 40,
                  minWidth: 84,
                  padding: '0 10px',
                  borderRadius: 8,
                  border: reversibilitySplitView
                    ? '1px solid #38bdf8'
                    : canReversibilitySplit
                      ? '1px solid rgba(148,163,184,0.42)'
                      : '1px dashed rgba(148,163,184,0.42)',
                  background: reversibilitySplitView
                    ? 'rgba(56,189,248,0.26)'
                    : canReversibilitySplit
                      ? 'rgba(30,41,59,0.88)'
                      : 'rgba(15,23,42,0.55)',
                  color: reversibilitySplitView ? '#e0f2fe' : canReversibilitySplit ? '#f1f5f9' : '#cbd5e1',
                  cursor: canReversibilitySplit ? 'pointer' : 'not-allowed',
                  opacity: canReversibilitySplit ? 1 : 0.72,
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                {reversibilitySplitView ? '退出双联' : '物屏互换'}
              </button>
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
              <ModeAControlBarGroups
                section="occluder"
                sourceKind={sourceKind}
                collimatedParallel={collimatedParallel}
                sourceAlign={sourceKind === 'candle' ? candleAlign : fLedAlign}
                waxHeightCm={waxHeightCm}
                onChangeWaxHeightCm={setWaxHeightCm}
                onAlignAllCenters={alignAllCenters}
                screenMaterial={screenMaterial}
                screenRemoved={screenRemoved}
                activeOccPreset={activeOccPreset}
                occluderMode={occluderMode}
                openMenu={
                  bottomMenu === 'source' || bottomMenu === 'screen' || bottomMenu === 'occluder'
                    ? bottomMenu
                    : null
                }
                onToggleMenu={toggleBottomMenu}
                onCloseMenu={() => setBottomMenu(null)}
                onSelectSource={() => {}}
                onSelectCollimatedParallel={() => {}}
                onChangeSourceAlign={() => {}}
                onSelectScreenMaterial={() => {}}
                onRemoveScreen={() => {}}
                onToggleOcclusionPreset={toggleOcclusionPreset}
                onClearOcclusion={() => {
                  setOccluderMode(0);
                  setOccluderOffsetYCm(0);
                  setActiveOccPreset(null);
                }}
              />
            </>
          )}

          {(labMode === 'mode-a' || labMode === 'mode-b') && (
            <>
              {/* Pedagogical order: f (lens focal length) -> u (object distance) -> screen distance */}
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                <button
                  type="button"
                  aria-expanded={bottomMenu === 'focal'}
                  onClick={() => toggleBottomMenu('focal')}
                  title="选择典型焦距或连续微调焦距 f"
                  style={{
                    minHeight: 40,
                    width: 124,
                    padding: '0 8px',
                    borderRadius: 8,
                    border: bottomMenu === 'focal' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
                    background: bottomMenu === 'focal' ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.88)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  f = {focalLengthCm.toFixed(1)} cm ▴
                </button>
                {bottomMenu === 'focal' && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      left: 0,
                      minWidth: 196,
                      background: 'rgba(15, 23, 42, 0.97)',
                      border: '1px solid rgba(56, 189, 248, 0.48)',
                      borderRadius: 10,
                      padding: 8,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      zIndex: 30,
                      boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
                    }}
                  >
                    <label
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        paddingBottom: 6,
                        marginBottom: 2,
                        borderBottom: '1px solid rgba(148,163,184,0.2)',
                        fontSize: 15,
                        color: '#bae6fd',
                      }}
                    >
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                        连续微调：f = {focalLengthCm.toFixed(1)} cm
                      </span>
                      <input
                        type="range"
                        aria-label="焦距 f (cm)"
                        min={
                          labMode === 'mode-b' && modeBViewMode === '3d'
                            ? MIN_FOCAL_LENGTH_CM
                            : BENCH_FOCAL_MIN_CM
                        }
                        max={labMode === 'mode-b' ? MAX_FOCAL_LENGTH_CM : BENCH_FOCAL_MAX_CM}
                        step={labMode === 'mode-b' ? 0.1 : BENCH_FOCAL_STEP_CM}
                        value={focalLengthCm}
                        onChange={(e) => {
                          const nextF = Number(e.target.value);
                          setFocalLengthCm(nextF);
                          if (labMode === 'mode-b') {
                            const nextMinU = getModeBMinObjectDistanceCm(modeBObject, nextF);
                            const safeU = Math.max(nextMinU, objectDistanceCm);
                            if (safeU !== objectDistanceCm) {
                              setUDraft(null);
                              setObjectDistanceCm(safeU);
                            }
                            if (nextF <= 2.2 && modeBViewMode === '3d') {
                              const vEye =
                                (EYE_N_VITREOUS * safeU * nextF) / Math.max(0.1, safeU - nextF);
                              setModeBRetinaDistCm(Number(Math.max(1.8, Math.min(4.2, vEye)).toFixed(2)));
                              setModeBRetinaEnabled(true);
                            } else if (nextF > 2.2) {
                              setModeBRetinaEnabled(false);
                              if (focalLengthCm <= 2.2 && isModeBEyeView) {
                                issueCamera('side-2d');
                              }
                            }
                          }
                          if (labMode === 'mode-a') {
                            hideRayAnimOnObjectMove();
                            if (reversibilitySplitView) {
                              applySplitConjugateFromLowerU(objectDistanceCm, nextF);
                            } else {
                              syncAutoFocusForOptics(objectDistanceCm, nextF);
                            }
                          }
                        }}
                        style={{ width: '100%', touchAction: 'pan-x' }}
                      />
                    </label>
                    {(labMode === 'mode-b'
                      ? modeBViewMode === '2d'
                        ? MODE_B_TYPICAL_FOCAL_LENGTHS_CM.filter((v) => v >= BENCH_FOCAL_MIN_CM)
                        : MODE_B_TYPICAL_FOCAL_LENGTHS_CM
                      : TYPICAL_FOCAL_LENGTHS_CM
                    ).map((fVal) => (
                      <button
                        key={fVal}
                        type="button"
                        onClick={() => {
                          setFocalLengthCm(fVal);
                          if (labMode === 'mode-a') {
                            hideRayAnimOnObjectMove();
                            if (reversibilitySplitView) {
                              applySplitConjugateFromLowerU(objectDistanceCm, fVal);
                            } else {
                              syncAutoFocusForOptics(objectDistanceCm, fVal);
                            }
                          }
                          if (labMode === 'mode-b') {
                            const nextMinU = getModeBMinObjectDistanceCm(modeBObject, fVal);
                            const safeU = Math.max(nextMinU, objectDistanceCm);
                            if (safeU !== objectDistanceCm) {
                              setUDraft(null);
                              setObjectDistanceCm(safeU);
                            }
                            if (fVal <= 2.2) {
                              const vEye =
                                (EYE_N_VITREOUS * safeU * fVal) / Math.max(0.1, safeU - fVal);
                              setModeBRetinaDistCm(Number(Math.max(1.8, Math.min(4.2, vEye)).toFixed(2)));
                              setModeBRetinaEnabled(true);
                              issueCamera('side-2d');
                            } else {
                              setModeBRetinaEnabled(false);
                              if (focalLengthCm <= 2.2) issueCamera('side-2d');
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

              <label
                title={
                  isCollimatedInfiniteU
                    ? '平行光模式下物距为无穷远 (u = ∞)，切回普通光源后可调'
                    : '调节物体到透镜的距离 u'
                }
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 15,
                  whiteSpace: 'nowrap',
                  opacity: isCollimatedInfiniteU ? 0.72 : 1,
                }}
              >
                <span>物距 u</span>
                <input
                  type="range"
                  disabled={isCollimatedInfiniteU}
                  min={
                    labMode === 'mode-b'
                      ? modeBMinU
                      : reversibilitySplitView
                        ? splitMinRealU
                        : MIN_OBJECT_DISTANCE_CM
                  }
                  max={MAX_OBJECT_DISTANCE_CM}
                  // Mode B sphere presets land on sub-millimetre conjugate distances (u = 20.44031 cm for the exact
                  // sphere at f = 10 cm) and the exact-sphere window is |u - u_sphere| <= 1e-4 cm (SPHERE_STATE_TOL_CM),
                  // so step at one tenth of it: the keyboard walks inside that window instead of jumping over it, and
                  // the thumb no longer snaps a preset value onto the 0.5 cm grid on first touch.
                  step={
                    labMode === 'mode-b'
                      ? modeBViewMode === '2d'
                        ? 0.5
                        : modeBObject === 'sphere'
                          ? 0.00001
                          : 0.1
                      : 0.5
                  }
                  value={objectDistanceCm}
                  onChange={(e) => {
                    hideRayAnimOnObjectMove();
                    const nextU = Number(e.target.value);
                    if (labMode === 'mode-a' && reversibilitySplitView) {
                      applySplitConjugateFromLowerU(nextU);
                    } else {
                      syncAutoFocusForOptics(nextU, focalLengthCm);
                      setObjectDistanceCm(nextU);
                    }
                  }}
                  style={{
                    width: labMode === 'mode-b' ? 150 : 132,
                    touchAction: 'pan-x',
                    cursor: isCollimatedInfiniteU ? 'not-allowed' : 'pointer',
                  }}
                />
                <input
                  type="number"
                  disabled={isCollimatedInfiniteU}
                  aria-label="精确物距 (cm)"
                  title={isCollimatedInfiniteU ? '平行光模式下物距为无穷远 (u = ∞)' : '输入精确物距 (cm)，回车确认'}
                  min={
                    labMode === 'mode-b'
                      ? modeBMinU
                      : reversibilitySplitView
                        ? splitMinRealU
                        : MIN_OBJECT_DISTANCE_CM
                  }
                  max={MAX_OBJECT_DISTANCE_CM}
                  step={labMode === 'mode-b' ? 'any' : 0.1}
                  value={uDraft ?? String(Number(objectDistanceCm.toFixed(labMode === 'mode-b' ? 5 : 2)))}
                  onChange={(e) => {
                    cancelUDraftRef.current = false;
                    setUDraft(e.target.value);
                  }}
                  onBlur={() => {
                    if (cancelUDraftRef.current) {
                      cancelUDraftRef.current = false;
                      setUDraft(null);
                      return;
                    }
                    if (uDraft === null) return;
                    const trimmed = uDraft.trim();
                    setUDraft(null);
                    if (trimmed === '') return;
                    const parsed = Number(trimmed);
                    if (!Number.isFinite(parsed)) return;
                    const minAllowed =
                      labMode === 'mode-b'
                        ? modeBMinU
                        : reversibilitySplitView
                          ? splitMinRealU
                          : MIN_OBJECT_DISTANCE_CM;
                    const decimals = labMode === 'mode-b' ? 5 : 2;
                    const clamped = Number(
                      Math.max(minAllowed, Math.min(MAX_OBJECT_DISTANCE_CM, parsed)).toFixed(decimals),
                    );
                    if (labMode === 'mode-a' && reversibilitySplitView) {
                      hideRayAnimOnObjectMove();
                      applySplitConjugateFromLowerU(clamped);
                    } else {
                      hideRayAnimOnObjectMove();
                      syncAutoFocusForOptics(clamped, focalLengthCm);
                      setObjectDistanceCm(clamped);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      cancelUDraftRef.current = false;
                      (e.currentTarget as HTMLInputElement).blur();
                    } else if (e.key === 'Escape') {
                      cancelUDraftRef.current = true;
                      setUDraft(null);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  style={{
                    width: labMode === 'mode-b' ? 86 : 74,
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
                <span style={{ color: '#cbd5e1', fontSize: 15 }}>cm</span>
              </label>

              {labMode === 'mode-a' && (
                <label
                  title={screenRemoved ? '请先在光屏菜单装上光屏后调节屏距' : '调节光屏与透镜的距离'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 15,
                    whiteSpace: 'nowrap',
                    opacity: screenRemoved ? 0.72 : 1,
                  }}
                >
                  <span>屏距</span>
                  <input
                    type="range"
                    disabled={screenRemoved}
                    min={reversibilitySplitView ? splitMinRealU : MIN_SCREEN_DISTANCE_CM}
                    max={reversibilitySplitView ? MAX_OBJECT_DISTANCE_CM : MAX_SCREEN_DISTANCE_CM}
                    step={0.5}
                    value={effectiveScreenDistanceCm}
                    onChange={(e) => {
                      disableAutoFocus();
                      const nextV = Number(e.target.value);
                      if (reversibilitySplitView) {
                        applySplitConjugateFromUpperU(nextV);
                      } else {
                        setScreenDistanceCm(nextV);
                      }
                    }}
                    style={{ width: 110, touchAction: 'pan-x', cursor: screenRemoved ? 'not-allowed' : 'pointer' }}
                  />
                  <span style={{ minWidth: 62, fontSize: 15, color: '#cbd5e1', fontVariantNumeric: 'tabular-nums' }}>
                    {screenRemoved ? '未装屏' : `${effectiveScreenDistanceCm.toFixed(1)} cm`}
                  </span>
                </label>
              )}
            </>
          )}

          {labMode === 'mode-a' && (
            <>
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
              <button
                type="button"
                disabled={!canPlayRayAnim}
                aria-pressed={canPlayRayAnim && (rayAnimState === 'playing' || rayAnimState === 'done')}
                onClick={playRayAnimation}
                title={
                  canPlayRayAnim
                    ? '播放两条特殊光线射出并相交于像点的动态过程（拖动物体后光线隐藏，可再次点击重播）'
                    : '选择成像物体（点光源 / F灯板 / 蜡烛）后可用'
                }
                style={{
                  minHeight: 40,
                  minWidth: 84,
                  padding: '0 10px',
                  borderRadius: 8,
                  border:
                    canPlayRayAnim && (rayAnimState === 'playing' || rayAnimState === 'done')
                      ? '1px solid #f59e0b'
                      : canPlayRayAnim
                        ? '1px solid rgba(148,163,184,0.42)'
                        : '1px dashed rgba(148,163,184,0.42)',
                  background:
                    canPlayRayAnim && (rayAnimState === 'playing' || rayAnimState === 'done')
                      ? 'rgba(245,158,11,0.24)'
                      : canPlayRayAnim
                        ? 'rgba(30,41,59,0.88)'
                        : 'rgba(15,23,42,0.55)',
                  color:
                    canPlayRayAnim && (rayAnimState === 'playing' || rayAnimState === 'done')
                      ? '#fef3c7'
                      : canPlayRayAnim
                        ? '#f1f5f9'
                        : '#cbd5e1',
                  cursor: canPlayRayAnim ? 'pointer' : 'not-allowed',
                  opacity: canPlayRayAnim ? 1 : 0.72,
                  fontSize: 15,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                }}
              >
                光线动画
              </button>

              {/* 显示层统一收口：光路级别 + 空中示意像 + 规律结论 */}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-expanded={bottomMenu === 'display'}
                  onClick={() => toggleBottomMenu('display')}
                  style={{
                    minHeight: 40,
                    width: 148,
                    padding: '0 8px',
                    borderRadius: 8,
                    border: bottomMenu === 'display' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
                    background: bottomMenu === 'display' ? 'rgba(56,189,248,0.28)' : 'rgba(30,41,59,0.88)',
                    color: bottomMenu === 'display' ? '#e0f2fe' : '#f1f5f9',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 600,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  }}
                >
                  显示：{RAY_SHORT_LABELS[rayDisplayLevel]} ▴
                </button>
                {bottomMenu === 'display' && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 8px)',
                      right: 0,
                      minWidth: 192,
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
                    {([0, 1, 2, 3, 4] as const).map((lvl) => {
                      const coneDisabled =
                        occluderMode === 2 &&
                        (sourceKind === 'f-led' || sourceKind === 'candle') &&
                        !collimatedParallel &&
                        (lvl === 3 || lvl === 4);
                      return (
                        <button
                          key={lvl}
                          type="button"
                          disabled={coneDisabled}
                          title={coneDisabled ? '1字屏下 F灯/蜡烛仅显示光线，不支持光锥' : undefined}
                          onClick={() => {
                            if (coneDisabled) return;
                            setRayAnimState('idle');
                            setRayDisplayLevel(lvl);
                            setBottomMenu(null);
                          }}
                          style={{
                            minHeight: 38,
                            padding: '4px 10px',
                            borderRadius: 7,
                            border: rayDisplayLevel === lvl
                              ? '1px solid #38bdf8'
                              : coneDisabled
                                ? '1px dashed rgba(148,163,184,0.42)'
                                : '1px solid transparent',
                            background: rayDisplayLevel === lvl ? 'rgba(56,189,248,0.24)' : 'transparent',
                            color: coneDisabled ? '#cbd5e1' : '#f8fafc',
                            opacity: coneDisabled ? 0.72 : 1,
                            cursor: coneDisabled ? 'not-allowed' : 'pointer',
                            fontSize: 15,
                            textAlign: 'left',
                          }}
                        >
                          {RAY_LEVEL_LABELS[lvl]}
                        </button>
                      );
                    })}
                    <div
                      style={{
                        borderTop: '1px solid rgba(148,163,184,0.22)',
                        marginTop: 4,
                        paddingTop: 6,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <button
                        type="button"
                        aria-pressed={showSpatialImage}
                        onClick={() => setShowSpatialImage((v) => !v)}
                        style={{
                          minHeight: 38,
                          padding: '4px 10px',
                          borderRadius: 7,
                          border: showSpatialImage ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                          background: showSpatialImage ? 'rgba(56,189,248,0.2)' : 'rgba(30,41,59,0.75)',
                          color: '#f8fafc',
                          cursor: 'pointer',
                          fontSize: 15,
                          textAlign: 'left',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        空中示意像：{showSpatialImage ? '开' : '关'}
                      </button>
                      <button
                        type="button"
                        aria-pressed={showRuleConclusion}
                        onClick={() => setShowRuleConclusion((v) => !v)}
                        style={{
                          minHeight: 38,
                          padding: '4px 10px',
                          borderRadius: 7,
                          border: showRuleConclusion ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.28)',
                          background: showRuleConclusion ? 'rgba(74,222,128,0.18)' : 'rgba(30,41,59,0.75)',
                          color: '#f8fafc',
                          cursor: 'pointer',
                          fontSize: 15,
                          textAlign: 'left',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        规律结论：{showRuleConclusion ? '开' : '关'}
                      </button>
                    </div>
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
        title={CONVEX_LENS_NOTES_TITLES[activeLabTab]}
      >
        <ConvexLensNotesContent activeTab={activeLabTab} />
      </LessonNotesModal>
    </div>
  );
}
