import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  MAX_FOCAL_LENGTH_CM,
  MAX_OBJECT_DISTANCE_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_FOCAL_LENGTH_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
  parseConvexLensUrlParams,
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../domain/optics/presets';
import { getModeBMinObjectDistanceCm } from '../domain/optics/thinLens3d';
import type { ConvexLensCameraPreset } from '../render/ConvexLensCanvas';
import type { ModeBCameraPreset } from '../render/optics/ModeBCanvas';
import type { ModeCCameraPreset } from '../render/optics/ModeCCanvas';
import type { BenchRulerMode } from '../render/optics/opticalBenchBuilder';
import type { GpuOccluderMode } from '../render/optics/screenApertureShader';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { buildPresetQueryString, readMergedUrlParams } from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { StageFrame } from '../ui/StageFrame';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import {
  EYE_VIEW_MAX_U_CM,
  EYE_VIEW_MIN_U_CM,
} from './convexLens/constants';
import {
  CONVEX_LENS_NOTES_TITLES,
  ConvexLensNotesContent,
  type ConvexLensLabTabId,
} from './convexLens/ConvexLensNotesContent';
import { ConvexLensTopNav } from './convexLens/ConvexLensTopNav';
import { computeSingleEyeSharpnessPct } from './convexLens/eyeStateReducer';
import { EyeViewingControlBarSlice } from './convexLens/EyeViewingPanels';
import { ModeABottomControls } from './convexLens/ModeABottomControls';
import { ModeATopLowFreqGroup, type ModeAMenuId } from './convexLens/ModeAPanel';
import { modeAReducer, selectModeADerived } from './convexLens/modeAReducer';
import {
  RAY_LEVELS,
  SCREEN_MATERIALS,
  SOURCE_KINDS,
  parseInitialModeConfig,
  resolveInitialFocalLengthCm,
} from './convexLens/modeASnapshots';
import { ModeBControlBarGroups, type ModeBDropupId } from './convexLens/ModeBPanel';
import { ModeCSharedCanvas } from './convexLens/ModeCSharedCanvas';
import { buildInitialModeAStateFromUrl } from './convexLens/modes/bench/initModeAFromUrl';
import { ModeAStageView } from './convexLens/modes/bench/ModeAStageView';
import { EyeViewingStageView } from './convexLens/modes/eyeViewing/EyeViewingStageView';
import { SingleEyeStageView } from './convexLens/modes/singleEye/SingleEyeStageView';
import { ModeBStageView } from './convexLens/modes/solid3d/ModeBStageView';
import { SingleEyeControlBarSlice } from './convexLens/SingleEyePanels';
import { StageQuickActionsBar } from './convexLens/StageQuickActionsBar';
import { useModeBState } from './convexLens/useModeBState';
import { useModeCState } from './convexLens/useModeCState';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

type BottomMenuId =
  | 'eye-preset'
  | Exclude<ModeAMenuId, null>
  | Exclude<ModeBDropupId, null>
  | null;

type RenderStatus = { ready: boolean; error?: string };
type LessonCameraPreset = ConvexLensCameraPreset | ModeBCameraPreset | ModeCCameraPreset;

const OVERLAY_RIGHT_OFFSET_PX = 22;

export function ConvexLensLesson() {
  const rawUrlParams = useMemo(() => readMergedUrlParams(), []);
  const initialUrl = useMemo(() => parseConvexLensUrlParams(rawUrlParams), [rawUrlParams]);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const mergedTopbar = useMergedStandaloneTopbar();

  const initialModeConfig = useMemo(() => parseInitialModeConfig(rawUrlParams), [rawUrlParams]);
  const initialFocalLengthCm = useMemo(
    () => resolveInitialFocalLengthCm(rawUrlParams, initialModeConfig, initialUrl.focalLengthCm),
    [initialModeConfig, initialUrl.focalLengthCm, rawUrlParams],
  );

  // Shell-level state (thin container over 4 isolated mode modules)
  const [labMode, setLabMode] = useState<'mode-a' | 'mode-b' | 'mode-c'>(initialModeConfig.mode);
  const [benchRulerMode, setBenchRulerMode] = useState<BenchRulerMode>('centered');
  const [uDraft, setUDraft] = useState<string | null>(null);
  const uDraftRef = useRef<string | null>(null);
  const updateUDraft = useCallback((next: string | null) => {
    uDraftRef.current = next;
    setUDraft(next);
  }, []);
  const cancelUDraftRef = useRef(false);
  const [bottomMenu, setBottomMenu] = useState<BottomMenuId>(null);
  const [occluderPanelCollapsed, setOccluderPanelCollapsed] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [lowerRenderStatus, setLowerRenderStatus] = useState<RenderStatus>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{ id: number; preset: LessonCameraPreset } | null>(null);

  const topBarRef = useRef<HTMLElement | null>(null);
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  const camSeqRef = useRef(0);
  const mainPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null
  >(null);

  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');

  // Isolated mode state hooks
  const [modeA, dispatchModeA] = useReducer(modeAReducer, undefined, () =>
    buildInitialModeAStateFromUrl(rawUrlParams, initialModeConfig, initialUrl, initialFocalLengthCm),
  );
  const derivedA = useMemo(() => selectModeADerived(modeA), [modeA]);

  const modeB = useModeBState({
    initialView: initialModeConfig.view,
    initialObject: initialModeConfig.obj,
    initialFocalLengthCm: initialModeConfig.mode === 'mode-b' ? initialFocalLengthCm : 10,
    initialObjectDistanceCm: initialUrl.objectDistanceCm,
    initialRetinaEnabled:
      initialModeConfig.mode === 'mode-b' && initialModeConfig.view === '3d' && initialFocalLengthCm <= 2.2,
  });

  const initialModeCParams = useMemo(() => {
    if (initialModeConfig.mode !== 'mode-c') return undefined;
    const rawF = rawUrlParams.get('f');
    const rawU = rawUrlParams.get('u');
    const rawInf = rawUrlParams.get('inf')?.trim().toLowerCase();
    const fNum = rawF !== null && rawF.trim() !== '' ? Number(rawF) : NaN;
    const uNum = rawU !== null && rawU.trim() !== '' ? Number(rawU) : NaN;
    return {
      ...(Number.isFinite(fNum) ? { focalLengthCm: fNum } : {}),
      ...(Number.isFinite(uNum) ? { objectDistanceCm: uNum } : {}),
      ...(rawInf === '1' || rawInf === 'true' || rawInf === 'on'
        ? { objectAtInfinity: true }
        : rawInf === '0' || rawInf === 'false' || rawInf === 'off'
          ? { objectAtInfinity: false }
          : {}),
    };
  }, [initialModeConfig.mode, rawUrlParams]);

  const modeC = useModeCState(initialModeConfig.eyeSub, initialModeCParams);

  const commitUDraft = useCallback(() => {
    const raw = uDraftRef.current;
    if (raw === null) return;
    updateUDraft(null);
    const trimmed = raw.trim();
    if (trimmed !== '') {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: parsed });
      }
    }
  }, [updateUDraft]);

  const closeBottomMenu = useCallback(
    (commitDraft = false) => {
      if (commitDraft) {
        commitUDraft();
      } else {
        updateUDraft(null);
      }
      setBottomMenu(null);
    },
    [commitUDraft, updateUDraft],
  );

  const toggleBottomMenu = (id: Exclude<BottomMenuId, null>) => {
    if (bottomMenu === 'source-more') {
      commitUDraft();
    }
    setBottomMenu((cur) => (cur === id ? null : id));
  };

  useEffect(() => {
    if (bottomMenu === null) return;
    const onDocPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (target?.closest?.(`[data-menu-id="${bottomMenu}"]`)) return;
      if (document.querySelector(`[data-menu-id="${bottomMenu}"]`)) {
        closeBottomMenu(true);
        return;
      }
      if (!topBarRef.current?.contains(target) && !bottomBarRef.current?.contains(target)) {
        closeBottomMenu(true);
      }
    };
    const onDocKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') closeBottomMenu(false);
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onDocKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [bottomMenu, closeBottomMenu]);

  const getDefaultCameraPreset = (): LessonCameraPreset =>
    labMode === 'mode-c'
      ? modeC.eyeSubMode === 'view-lens'
        ? 'eye-view-lens'
        : 'eye-lab'
      : 'side-2d';

  const issueCamera = (preset: LessonCameraPreset) => {
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, preset });
  };

  const modeACameraCommand = useMemo(
    () =>
      cameraCommand &&
      (cameraCommand.preset === 'studio' ||
        cameraCommand.preset === 'side-2d' ||
        cameraCommand.preset === 'screen-rear')
        ? { id: cameraCommand.id, preset: cameraCommand.preset as ConvexLensCameraPreset }
        : null,
    [cameraCommand],
  );
  const modeBCameraCommand = useMemo(
    () =>
      cameraCommand &&
      (cameraCommand.preset === 'studio' ||
        cameraCommand.preset === 'side-2d' ||
        cameraCommand.preset === 'mode-b-eye')
        ? { id: cameraCommand.id, preset: cameraCommand.preset as ModeBCameraPreset }
        : null,
    [cameraCommand],
  );
  const modeCCameraCommand = useMemo(
    () =>
      cameraCommand &&
      (cameraCommand.preset === 'eye-lab' || cameraCommand.preset === 'eye-view-lens')
        ? { id: cameraCommand.id, preset: cameraCommand.preset as ModeCCameraPreset }
        : null,
    [cameraCommand],
  );

  const resetAll = () => {
    setBottomMenu(null);
    updateUDraft(null);
    if (labMode === 'mode-c') {
      if (modeC.eyeSubMode === 'view-lens') {
        modeC.resetEyeViewing();
      } else {
        modeC.dispatchSingleEye({ type: 'RESET' });
      }
      issueCamera(getDefaultCameraPreset());
      return;
    }
    if (labMode === 'mode-b') {
      modeB.resetModeB();
      if (modeB.modeBViewMode === '3d') {
        issueCamera('side-2d');
      } else {
        setCameraCommand(null);
      }
      return;
    }
    dispatchModeA({ type: 'RESET_ALL' });
    setBenchRulerMode('centered');
    setOccluderPanelCollapsed(false);
    issueCamera('side-2d');
  };

  useLessonShortcuts({ disabled: showNotes, onReset: resetAll });

  const activeParaxial = labMode === 'mode-b' ? modeB.paraxial : derivedA.paraxial;
  const activeFocalLengthCm =
    labMode === 'mode-b'
      ? modeB.focalLengthCm
      : labMode === 'mode-c'
        ? modeC.eyeSubMode === 'view-lens'
          ? modeC.eyeViewLensF
          : modeC.eyeFocalLengthCm
        : modeA.focalLengthCm;
  const activeObjectDistanceCm =
    labMode === 'mode-b'
      ? modeB.objectDistanceCm
      : labMode === 'mode-c'
        ? modeC.eyeSubMode === 'view-lens'
          ? modeC.eyeViewObjU
          : modeC.eyeObjectAtInfinity
            ? Number.POSITIVE_INFINITY
            : modeC.eyeObjectDistCm
        : modeA.objectDistanceCm;
  const activeImageDistanceCm =
    labMode === 'mode-c'
      ? modeC.eyeSubMode === 'view-lens'
        ? (modeC.eyeViewingResult.primaryImageXCm ?? Number.POSITIVE_INFINITY)
        : modeC.eyeResult.retinaDistCm
      : (activeParaxial.imageDistanceCm ?? Number.POSITIVE_INFINITY);

  // Mode-accurate stage telemetry (avoid reporting stale Mode A metrics in Mode B / Mode C)
  const activeSharpnessPct =
    labMode === 'mode-a'
      ? derivedA.sharpnessPct
      : labMode === 'mode-b'
        ? modeB.modeBRetinaMetrics.sharpnessPct
        : modeC.eyeSubMode === 'view-lens'
          ? modeC.eyeViewingResult.perceivedSharpnessPct
          : computeSingleEyeSharpnessPct(modeC.eyeResult.retinalBlurRadiusCm);

  const activeSourceKind =
    labMode === 'mode-c'
      ? modeC.eyeSubMode === 'view-lens'
        ? modeC.eyeViewSourceKind
        : modeC.eyePresetMode
      : labMode === 'mode-a'
        ? modeA.sourceKind
        : modeB.modeBObject;

  useStageMetrics('convex-lens', {
    labMode,
    focalLengthCm: activeFocalLengthCm,
    objectDistanceCm: activeObjectDistanceCm,
    screenDistanceCm: labMode === 'mode-a' ? derivedA.effectiveScreenDistanceCm : activeImageDistanceCm,
    imageDistanceCm: activeImageDistanceCm,
    sharpnessPct: activeSharpnessPct,
    regime: labMode === 'mode-c' ? modeC.eyeSubMode : activeParaxial.regime,
    sourceKind: activeSourceKind,
    screenMaterial: labMode === 'mode-a' ? modeA.screenMaterial : 'none',
  });

  useSceneDirector('convex-lens', {
    getState: () =>
      labMode === 'mode-b'
        ? {
            labMode,
            modeBViewMode: modeB.modeBViewMode,
            modeBObject: modeB.modeBObject,
            modeBRetinaEnabled: modeB.modeBRetinaEnabled,
            modeB2DPlaying: modeB.modeB2DPlaying,
            modeB2DPointT: modeB.modeB2DPointT,
            modeB2DShowFullLocus: modeB.modeB2DShowFullLocus,
            focalLengthCm: modeB.focalLengthCm,
            objectDistanceCm: modeB.objectDistanceCm,
          }
        : labMode === 'mode-c'
          ? modeC.eyeSubMode === 'view-lens'
            ? { labMode, focalLengthCm: modeC.eyeViewLensF, objectDistanceCm: modeC.eyeViewObjU }
            : {
                labMode,
                eyePresetMode: modeC.eyePresetMode,
                eyeAxialElongationCm: modeC.eyeAxialElongationCm,
                focalLengthCm: modeC.eyeFocalLengthCm,
                objectDistanceCm: modeC.eyeObjectDistCm,
                eyeObjectAtInfinity: modeC.eyeObjectAtInfinity,
                eyeGlassesEnabled: modeC.eyeGlassesEnabled,
                eyeGlassesFocalCm: modeC.eyeGlassesFocalCm,
                eyeAccommodationLimitHit: modeC.eyeAccommodationLimitHit,
              }
          : {
              labMode,
              focalLengthCm: modeA.focalLengthCm,
              objectDistanceCm: modeA.objectDistanceCm,
              screenDistanceCm: derivedA.effectiveScreenDistanceCm,
              sourceKind: modeA.sourceKind,
              screenMaterial: modeA.screenMaterial,
              occluderMode: modeA.occluderMode,
              occluderXCm: modeA.occluderXCm,
              rayDisplayLevel:
                modeA.showLightCone && modeA.rayDisplayLevel === 0 ? 3
                : modeA.showLightCone && modeA.rayDisplayLevel === 1 ? 4
                : modeA.rayDisplayLevel,
              collimatedParallel: modeA.collimatedParallel,
            },
    applyState: (patch) => {
      if (labMode === 'mode-b') {
        validatePreset(patch, {
          modeBViewMode: presetEnum(['2d', '3d'] as const),
          modeBObject: presetEnum(['sphere', 'cube', 'cone'] as const),
          modeBRetinaEnabled: presetBoolean,
          modeB2DPlaying: presetBoolean,
          modeB2DPointT: presetNumber(0, 1),
          modeB2DShowFullLocus: presetBoolean,
          focalLengthCm: presetNumber(MIN_FOCAL_LENGTH_CM, MAX_FOCAL_LENGTH_CM),
          objectDistanceCm: presetNumber(MIN_OBJECT_DISTANCE_CM, MAX_OBJECT_DISTANCE_CM),
        });
        updateUDraft(null);
        const nextView = patch.modeBViewMode === '2d' || patch.modeBViewMode === '3d' ? patch.modeBViewMode : modeB.modeBViewMode;
        const nextObj = patch.modeBObject === 'sphere' || patch.modeBObject === 'cube' || patch.modeBObject === 'cone' ? patch.modeBObject : modeB.modeBObject;
        const nextRetina = typeof patch.modeBRetinaEnabled === 'boolean' ? patch.modeBRetinaEnabled : modeB.modeBRetinaEnabled;
        if (patch.modeBViewMode === '2d' || patch.modeBViewMode === '3d') modeB.setModeBViewMode(patch.modeBViewMode);
        if (patch.modeBObject === 'sphere' || patch.modeBObject === 'cube' || patch.modeBObject === 'cone') modeB.changeObject(patch.modeBObject);
        if (typeof patch.modeBRetinaEnabled === 'boolean') modeB.setModeBRetinaEnabled(patch.modeBRetinaEnabled);
        if (typeof patch.modeB2DPlaying === 'boolean') modeB.setModeB2DPlaying(patch.modeB2DPlaying);
        if (typeof patch.modeB2DPointT === 'number') modeB.setModeB2DPointT(patch.modeB2DPointT);
        if (typeof patch.modeB2DShowFullLocus === 'boolean') modeB.setModeB2DShowFullLocus(patch.modeB2DShowFullLocus);
        const nextF = typeof patch.focalLengthCm === 'number' ? patch.focalLengthCm : nextView === '3d' && nextRetina ? 1.7 : modeB.focalLengthCm;
        if (typeof patch.focalLengthCm === 'number') modeB.setFocalLengthCm(patch.focalLengthCm);
        if (typeof patch.objectDistanceCm === 'number') {
          modeB.setObjectDistanceCm(
            Math.max(getModeBMinObjectDistanceCm(nextObj, nextF), Math.min(MAX_OBJECT_DISTANCE_CM, patch.objectDistanceCm)),
          );
        }
        return;
      }
      if (labMode === 'mode-c') {
        if (modeC.eyeSubMode === 'view-lens') {
          validatePreset(patch, {
            focalLengthCm: presetNumber(5, 18),
            objectDistanceCm: presetNumber(EYE_VIEW_MIN_U_CM, EYE_VIEW_MAX_U_CM),
            eyeViewEyeX: presetNumber(3, 50),
            eyeViewGlassesEnabled: presetBoolean,
            eyeViewGlassesFocalCm: presetNumber(-400, 400),
            eyeViewShowLabels: presetBoolean,
            eyeViewSourceKind: presetEnum(['f-led', 'candle'] as const),
          });
          updateUDraft(null);
          if (typeof patch.focalLengthCm === 'number') modeC.setEyeViewLensF(Math.max(5, Math.min(18, patch.focalLengthCm)));
          if (typeof patch.objectDistanceCm === 'number') modeC.setEyeViewObjU(Math.max(EYE_VIEW_MIN_U_CM, Math.min(EYE_VIEW_MAX_U_CM, patch.objectDistanceCm)));
          if (typeof patch.eyeViewEyeX === 'number') modeC.updateEyeViewEyeX(patch.eyeViewEyeX);
          if (typeof patch.eyeViewGlassesEnabled === 'boolean') modeC.setEyeViewGlassesEnabledSafe(patch.eyeViewGlassesEnabled);
          if (typeof patch.eyeViewGlassesFocalCm === 'number') modeC.setEyeViewGlassesFocalCm(patch.eyeViewGlassesFocalCm);
          if (typeof patch.eyeViewShowLabels === 'boolean') modeC.setEyeViewShowLabels(patch.eyeViewShowLabels);
          if (patch.eyeViewSourceKind === 'f-led' || patch.eyeViewSourceKind === 'candle') {
            modeC.setEyeViewSourceKind(patch.eyeViewSourceKind);
          }
        } else {
          validatePreset(patch, {
            eyePresetMode: presetEnum(['emmetropia', 'myopia', 'hyperopia', 'presbyopia'] as const),
            eyeAxialElongationCm: presetNumber(-0.42, 0.42),
            objectDistanceCm: presetNumber(10, 104),
            eyeObjectAtInfinity: presetBoolean,
            eyeGlassesEnabled: presetBoolean,
            eyeGlassesFocalCm: presetNumber(-400, 400),
            eyeShowLabels: presetBoolean,
          });
          updateUDraft(null);
          if (
            patch.eyePresetMode === 'emmetropia' ||
            patch.eyePresetMode === 'myopia' ||
            patch.eyePresetMode === 'hyperopia' ||
            patch.eyePresetMode === 'presbyopia'
          ) {
            modeC.dispatchSingleEye({ type: 'APPLY_PRESET', preset: patch.eyePresetMode });
          }
          if (typeof patch.eyeAxialElongationCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_AXIAL_ELONGATION',
              axialElongationCm: patch.eyeAxialElongationCm,
            });
          }
          if (typeof patch.eyeObjectAtInfinity === 'boolean' || typeof patch.objectDistanceCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_OBJECT_TARGET',
              objectAtInfinity: typeof patch.eyeObjectAtInfinity === 'boolean' ? patch.eyeObjectAtInfinity : false,
              objectDistCm: typeof patch.objectDistanceCm === 'number' ? Math.max(10, Math.min(104, patch.objectDistanceCm)) : modeC.eyeObjectDistCm,
            });
          }
          if (typeof patch.eyeGlassesEnabled === 'boolean' || typeof patch.eyeGlassesFocalCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_GLASSES',
              enabled: typeof patch.eyeGlassesEnabled === 'boolean' ? patch.eyeGlassesEnabled : undefined,
              focalCm: typeof patch.eyeGlassesFocalCm === 'number' ? patch.eyeGlassesFocalCm : undefined,
            });
          }
          if (typeof patch.eyeShowLabels === 'boolean') {
            modeC.dispatchSingleEye({ type: 'SET_SHOW_LABELS', showLabels: patch.eyeShowLabels });
          }
        }
        return;
      }
      validatePreset(patch, {
        focalLengthCm: presetNumber(BENCH_FOCAL_MIN_CM, BENCH_FOCAL_MAX_CM),
        objectDistanceCm: presetNumber(MIN_OBJECT_DISTANCE_CM, MAX_OBJECT_DISTANCE_CM),
        screenDistanceCm: presetNumber(MIN_SCREEN_DISTANCE_CM, MAX_SCREEN_DISTANCE_CM),
        sourceKind: presetEnum(SOURCE_KINDS),
        screenMaterial: presetEnum(SCREEN_MATERIALS),
        occluderMode: presetEnum([0, 1, 2]),
        occluderXCm: presetNumber(-50, 50),
        occluderOffsetYCm: presetNumber(-18, 18),
        occluderCardSizeCm: presetNumber(2, 20),
        rayDisplayLevel: presetEnum(RAY_LEVELS),
        showLightCone: presetBoolean,
        showSpatialImage: presetBoolean,
        showSpatialSilhouette: presetBoolean,
        showBlindZone: presetBoolean,
        oneShapeRayTarget: presetEnum(['silhouette', 'source'] as const),
        candleProbeEnabled: presetBoolean,
        candleProbeFrac: presetNumber(0, 1),
        playRayAnim: presetBoolean,
        collimatedParallel: presetBoolean,
      });
      updateUDraft(null);
      setBottomMenu(null);
      dispatchModeA({
        type: 'APPLY_DIRECTOR_PATCH',
        patch: {
          focalLengthCm: typeof patch.focalLengthCm === 'number' ? patch.focalLengthCm : undefined,
          objectDistanceCm: typeof patch.objectDistanceCm === 'number' ? patch.objectDistanceCm : undefined,
          screenDistanceCm: typeof patch.screenDistanceCm === 'number' ? patch.screenDistanceCm : undefined,
          sourceKind: typeof patch.sourceKind === 'string' ? (patch.sourceKind as SourceKind) : undefined,
          screenMaterial: typeof patch.screenMaterial === 'string' ? (patch.screenMaterial as ScreenMaterialKind) : undefined,
          occluderMode: typeof patch.occluderMode === 'number' ? (patch.occluderMode as GpuOccluderMode) : undefined,
          occluderXCm: typeof patch.occluderXCm === 'number' ? patch.occluderXCm : undefined,
          occluderOffsetYCm: typeof patch.occluderOffsetYCm === 'number' ? patch.occluderOffsetYCm : undefined,
          occluderCardSizeCm: typeof patch.occluderCardSizeCm === 'number' ? patch.occluderCardSizeCm : undefined,
          rayDisplayLevel: typeof patch.rayDisplayLevel === 'number' ? (patch.rayDisplayLevel as RayDisplayLevel) : undefined,
          showLightCone: typeof patch.showLightCone === 'boolean' ? patch.showLightCone : undefined,
          showSpatialImage: typeof patch.showSpatialImage === 'boolean' ? patch.showSpatialImage : undefined,
          showSpatialSilhouette: typeof patch.showSpatialSilhouette === 'boolean' ? patch.showSpatialSilhouette : undefined,
          showBlindZone: typeof patch.showBlindZone === 'boolean' ? patch.showBlindZone : undefined,
          oneShapeRayTarget:
            patch.oneShapeRayTarget === 'silhouette' || patch.oneShapeRayTarget === 'source'
              ? patch.oneShapeRayTarget
              : undefined,
          candleProbeEnabled: typeof patch.candleProbeEnabled === 'boolean' ? patch.candleProbeEnabled : undefined,
          candleProbeFrac: typeof patch.candleProbeFrac === 'number' ? patch.candleProbeFrac : undefined,
          playRayAnim: typeof patch.playRayAnim === 'boolean' ? patch.playRayAnim : undefined,
          collimatedParallel: typeof patch.collimatedParallel === 'boolean' ? patch.collimatedParallel : undefined,
        },
      });
    },
    reset: resetAll,
    setNormalizedProgress: (progress) => {
      const clamped = Math.max(0, Math.min(1, progress));
      updateUDraft(null);
      if (labMode === 'mode-b') {
        const nextU = modeB.modeBMinU + clamped * (MAX_OBJECT_DISTANCE_CM - modeB.modeBMinU);
        modeB.setObjectDistanceCm(Number(nextU.toFixed(1)));
        return;
      }
      if (labMode === 'mode-c') {
        if (modeC.eyeSubMode === 'view-lens') {
          const nextU = EYE_VIEW_MIN_U_CM + clamped * (EYE_VIEW_MAX_U_CM - EYE_VIEW_MIN_U_CM);
          modeC.setEyeViewObjU(Number(nextU.toFixed(1)));
        } else {
          const nextU = 10 + clamped * (50 - 10);
          modeC.dispatchSingleEye({
            type: 'SET_OBJECT_TARGET',
            objectAtInfinity: false,
            objectDistCm: Number(nextU.toFixed(1)),
          });
        }
        return;
      }
      const minU = modeA.reversibilitySplitView ? derivedA.splitMinRealU : MIN_OBJECT_DISTANCE_CM;
      const nextU = minU + clamped * (MAX_OBJECT_DISTANCE_CM - minU);
      dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: Number(nextU.toFixed(1)) });
    },
    getReadyStatus: () =>
      labMode === 'mode-b' && modeB.modeBViewMode === '2d'
        ? { ready: true }
        : { ready: lowerRenderStatus.ready && !lowerRenderStatus.error, error: lowerRenderStatus.error },
    setCameraPose: (pos, target, smooth = false) => {
      mainPoseApplierRef.current?.(pos, target, smooth);
    },
    getUrlQuery: () => {
      if (labMode === 'mode-b') {
        return buildPresetQueryString({
          mode: 'mode-b', view: modeB.modeBViewMode, obj: modeB.modeBObject,
          f: modeB.focalLengthCm, u: modeB.objectDistanceCm,
        });
      }
      if (labMode === 'mode-c') {
        const isView = modeC.eyeSubMode === 'view-lens';
        return buildPresetQueryString(
          isView
            ? { mode: 'eye-view', f: modeC.eyeViewLensF, u: modeC.eyeViewObjU }
            : {
                mode: 'eye-single',
                u: modeC.eyeObjectDistCm,
                inf: modeC.eyeObjectAtInfinity,
              },
        );
      }
      const rayLevel =
        modeA.showLightCone && modeA.rayDisplayLevel === 0 ? 3
          : modeA.showLightCone && modeA.rayDisplayLevel === 1 ? 4
            : modeA.rayDisplayLevel;
      return buildPresetQueryString({
        mode: 'mode-a', f: modeA.focalLengthCm, u: modeA.objectDistanceCm,
        v: Number(derivedA.effectiveScreenDistanceCm.toFixed(1)),
        source: modeA.collimatedParallel ? 'parallel' : modeA.sourceKind,
        screen: modeA.screenRemoved ? 'none' : modeA.screenMaterial,
        rayLevel,
        ...(modeA.showLightCone && rayLevel !== 3 && rayLevel !== 4 ? { cone: true } : {}),
        ...(modeA.candleProbeEnabled ? { candleProbe: true, probeFrac: Number(modeA.candleProbeFrac.toFixed(2)) } : {}),
      });
    },
  });

  const activeLabTab: ConvexLensLabTabId =
    labMode === 'mode-c' ? (modeC.eyeSubMode === 'view-lens' ? 'eye-view' : 'eye-single') : labMode;

  const switchLabTab = (next: ConvexLensLabTabId) => {
    setBottomMenu(null);
    if (next !== activeLabTab) dispatchModeA({ type: 'CLEAR_GHOST' });
    updateUDraft(null);
    const nextLabMode = next === 'mode-a' ? 'mode-a' : next === 'mode-b' ? 'mode-b' : 'mode-c';
    if (nextLabMode !== labMode) {
      setLowerRenderStatus(
        nextLabMode === 'mode-b' && modeB.modeBViewMode === '2d' ? { ready: true } : { ready: false },
      );
    }
    if (next === 'mode-a') {
      setLabMode('mode-a');
      issueCamera('side-2d');
      return;
    }
    if (modeA.reversibilitySplitView) {
      dispatchModeA({ type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true });
    }
    if (next === 'mode-b') {
      setLabMode('mode-b');
      setCameraCommand(null);
    } else if (next === 'eye-view') {
      setLabMode('mode-c');
      modeC.setEyeSubMode('view-lens');
      issueCamera('eye-view-lens');
    } else {
      setLabMode('mode-c');
      modeC.setEyeSubMode('single-eye');
      issueCamera('eye-lab');
    }
  };

  const handleToggleReversibilitySplit = () => {
    setCameraCommand(null);
    dispatchModeA(
      modeA.reversibilitySplitView
        ? { type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true }
        : { type: 'ENTER_REVERSIBILITY_SPLIT' },
    );
  };

  const handleSnapRealImageWithDraft = () => {
    let overrideU: number | undefined;
    if (uDraftRef.current !== null) {
      const trimmed = uDraftRef.current.trim();
      if (trimmed !== '') {
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) overrideU = parsed;
      }
      updateUDraft(null);
    }
    dispatchModeA({ type: 'SNAP_SCREEN_TO_REAL_IMAGE', overrideU });
  };

  const handleEyeViewGlassesEnabled = modeC.setEyeViewGlassesEnabledSafe;

  const registerPoseApplier = (
    fn: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => {
    mainPoseApplierRef.current = fn;
  };
  const registerPoseGetter = () => {
    // Reserved for external director pose queries
  };

  return (
    <div
      className="lesson-shell"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, height: '100%', gap: 8 }}
    >
      <ConvexLensTopNav
        navRef={topBarRef}
        activeLabTab={activeLabTab}
        onSwitchLabTab={switchLabTab}
        mergedTopbar={mergedTopbar}
        middleSlot={
          labMode === 'mode-a' ? (
            <ModeATopLowFreqGroup
              sourceKind={modeA.sourceKind}
              collimatedParallel={modeA.collimatedParallel}
              reversibilitySplitView={modeA.reversibilitySplitView}
              canReversibilitySplit={derivedA.canReversibilitySplit}
              activeOccPreset={modeA.activeOccPreset}
              occluderMode={modeA.occluderMode}
              occluderCardSizeCm={modeA.occluderCardSizeCm}
              showSpatialSilhouette={modeA.showSpatialSilhouette}
              canShowSpatialSilhouette={derivedA.canShowSpatialSilhouette}
              spatialSilhouetteKind={derivedA.spatialSilhouetteKind}
              oneShapeRayTarget={modeA.oneShapeRayTarget}
              contract={derivedA.contract}
              canSnapShadow={derivedA.canSnapShadow}
              canAutoFocusShadow={derivedA.canAutoFocusShadow}
              activeAutoFocusShadow={derivedA.activeAutoFocusShadow}
              openMenu={bottomMenu === 'occluder' || bottomMenu === 'special-source' ? bottomMenu : null}
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              onSelectSource={(sk) => {
                updateUDraft(null);
                dispatchModeA({ type: 'SWITCH_SOURCE', nextKey: sk });
              }}
              onSelectCollimatedParallel={() => {
                updateUDraft(null);
                dispatchModeA({ type: 'SWITCH_SOURCE', nextKey: 'parallel' });
              }}
              onToggleReversibilitySplit={handleToggleReversibilitySplit}
              onToggleOcclusionPreset={(presetId) => {
                if (modeA.reversibilitySplitView) setCameraCommand(null);
                setOccluderPanelCollapsed(false);
                dispatchModeA({ type: 'TOGGLE_OCCLUSION_PRESET', presetId });
              }}
              onChangeOccluderCardSize={(sizeCm) => dispatchModeA({ type: 'SET_OCCLUDER_CARD_SIZE', sizeCm })}
              onToggleOneShapeRayTarget={() => dispatchModeA({ type: 'TOGGLE_ONE_SHAPE_RAY_TARGET' })}
              onToggleSpatialSilhouette={() => dispatchModeA({ type: 'TOGGLE_SPATIAL_SILHOUETTE' })}
              onSnapShadow={() => dispatchModeA({ type: 'SNAP_SCREEN_TO_SHADOW' })}
              onToggleAutoFocusShadow={() => dispatchModeA({ type: 'TOGGLE_AUTO_FOCUS_SHADOW' })}
            />
          ) : null
        }
        onOpenNotes={() => {
          setBottomMenu(null);
          setShowNotes(true);
        }}
        onCycleQuality={cycleQualityMode}
        qualityLabel={qualityLabel}
      />

      <StageFrame watermark={isStandalone || watermark.visible}>
        {/* Seamless studio cyclorama backdrop matching createStudioBackdropTexture('charcoal') so cross-mode tab switches never flash dark void */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            background:
              'radial-gradient(ellipse 104% 96% at 50% 48%, rgba(210, 218, 232, 0.09) 0%, rgba(148, 160, 178, 0.035) 45%, rgba(6, 8, 12, 0) 100%), linear-gradient(180deg, #080a0e 0%, #0f1218 54%, #12161e 70%, #090b10 100%)',
          }}
        />
        {labMode === 'mode-a' && (
          <ModeAStageView
            modeA={modeA}
            derivedA={derivedA}
            dispatchModeA={dispatchModeA}
            benchRulerMode={benchRulerMode}
            qualityMode={qualityMode}
            cameraCommand={modeACameraCommand}
            overlayRightOffsetPx={OVERLAY_RIGHT_OFFSET_PX}
            occluderPanelCollapsed={occluderPanelCollapsed}
            onToggleOccluderPanelCollapsed={() => setOccluderPanelCollapsed((c) => !c)}
            onActiveTierChange={setActiveTier}
            onRegisterPoseApplier={registerPoseApplier}
            onRegisterPoseGetter={registerPoseGetter}
            onRenderStatusChange={setLowerRenderStatus}
          />
        )}

        {labMode === 'mode-b' && (
          <ModeBStageView
            modeB={modeB}
            benchRulerMode={benchRulerMode}
            qualityMode={qualityMode}
            cameraCommand={modeBCameraCommand}
            overlayRightOffsetPx={OVERLAY_RIGHT_OFFSET_PX}
            onActiveTierChange={setActiveTier}
            onRegisterPoseApplier={registerPoseApplier}
            onRegisterPoseGetter={registerPoseGetter}
            onRenderStatusChange={setLowerRenderStatus}
          />
        )}

        {labMode === 'mode-c' && (
          <>
            <ModeCSharedCanvas
              modeC={modeC}
              qualityMode={qualityMode}
              cameraCommand={modeCCameraCommand}
              onActiveTierChange={setActiveTier}
              onRegisterPoseApplier={registerPoseApplier}
              onRegisterPoseGetter={registerPoseGetter}
              onRenderStatusChange={setLowerRenderStatus}
            />
            {modeC.eyeSubMode === 'single-eye' ? (
              <SingleEyeStageView modeC={modeC} />
            ) : (
              <EyeViewingStageView modeC={modeC} overlayRightOffsetPx={OVERLAY_RIGHT_OFFSET_PX} />
            )}
          </>
        )}

        {lowerRenderStatus.error && (
          <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
            <span>{lowerRenderStatus.error}</span>
            <button type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
          </div>
        )}

        <StageQuickActionsBar
          labMode={labMode}
          modeBViewMode={modeB.modeBViewMode}
          modeBFocalLengthCm={modeB.focalLengthCm}
          eyeSubMode={modeC.eyeSubMode}
          eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
          showCandleProbeToggle={
            labMode === 'mode-a' &&
            modeA.sourceKind === 'candle' &&
            !modeA.collimatedParallel &&
            !modeA.reversibilitySplitView &&
            !derivedA.contract.useOccluderEdgeMode
          }
          candleProbeEnabled={modeA.candleProbeEnabled}
          showFrostedRearBtn={
            labMode === 'mode-a' &&
            !modeA.screenRemoved &&
            !modeA.reversibilitySplitView &&
            modeA.screenMaterial === 'frosted-glass'
          }
          onToggleCandleProbe={() =>
            dispatchModeA({ type: 'SET_CANDLE_PROBE_ENABLED', enabled: !modeA.candleProbeEnabled })
          }
          onFocusModeBEye={() => issueCamera('mode-b-eye')}
          onFocusStudioView={
            labMode === 'mode-a' && !modeA.reversibilitySplitView
              ? () => issueCamera('studio')
              : undefined
          }
          onResetView={() => {
            if (labMode === 'mode-b' && modeB.modeBViewMode === '2d') {
              modeB.setModeB2DResetNonce((n) => n + 1);
            } else {
              issueCamera(getDefaultCameraPreset());
            }
          }}
          onResetAll={resetAll}
          onFocusFrostedRear={() => issueCamera('screen-rear')}
        />
      </StageFrame>

      <LessonControlBar ariaLabel="凸透镜成像控制栏">
        <div
          ref={bottomBarRef}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            flexWrap: 'nowrap',
            width: '100%',
          }}
        >
          {labMode === 'mode-c' && modeC.eyeSubMode === 'view-lens' && (
            <EyeViewingControlBarSlice
              eyeViewSourceKind={modeC.eyeViewSourceKind}
              eyeViewLensF={modeC.eyeViewLensF}
              eyeViewObjU={modeC.eyeViewObjU}
              eyeViewEyeX={modeC.eyeViewEyeX}
              eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
              eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
              eyeViewGlassesX={modeC.eyeViewGlassesX}
              eyeViewingResult={modeC.eyeViewingResult}
              eyeShowLabels={modeC.eyeViewShowLabels}
              onToggleLabels={() => modeC.setEyeViewShowLabels((v) => !v)}
              presetMenuOpen={bottomMenu === 'eye-preset'}
              onTogglePresetMenu={() => toggleBottomMenu('eye-preset')}
              onClosePresetMenu={() => setBottomMenu(null)}
              onChangeLensF={modeC.setEyeViewLensF}
              onChangeObjU={modeC.setEyeViewObjU}
              onChangeEyeX={modeC.updateEyeViewEyeX}
              onChangeSourceKind={modeC.setEyeViewSourceKind}
              onChangeGlassesEnabled={handleEyeViewGlassesEnabled}
              onChangeGlassesFocalCm={modeC.setEyeViewGlassesFocalCm}
              onApplyPreset={modeC.applyEyeViewingPreset}
            />
          )}

          {labMode === 'mode-c' && modeC.eyeSubMode === 'single-eye' && (
            <SingleEyeControlBarSlice
              eyePresetMode={modeC.eyePresetMode}
              eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
              eyeObjectDistCm={modeC.eyeObjectDistCm}
              eyeAxialElongationCm={modeC.eyeAxialElongationCm}
              eyeFocalLengthCm={modeC.eyeFocalLengthCm}
              eyeAccommodationLimitHit={modeC.eyeAccommodationLimitHit}
              eyeGlassesEnabled={modeC.eyeGlassesEnabled}
              eyeGlassesFocalCm={modeC.eyeGlassesFocalCm}
              exactGlassesFocalCm={modeC.exactGlassesFocalCm}
              eyeShowLabels={modeC.eyeShowLabels}
              onToggleLabels={() => modeC.dispatchSingleEye({ type: 'TOGGLE_LABELS' })}
              onApplyPreset={(preset) => modeC.dispatchSingleEye({ type: 'APPLY_PRESET', preset })}
              onChangeObjectTarget={(objectAtInfinity, objectDistCm) =>
                modeC.dispatchSingleEye({ type: 'SET_OBJECT_TARGET', objectAtInfinity, objectDistCm })
              }
              onChangeAxialElongationCm={(axialElongationCm) =>
                modeC.dispatchSingleEye({ type: 'SET_AXIAL_ELONGATION', axialElongationCm })
              }
              onChangeGlasses={(enabled, focalCm) =>
                modeC.dispatchSingleEye({ type: 'SET_GLASSES', enabled, focalCm })
              }
            />
          )}

          {labMode === 'mode-b' && (
            <ModeBControlBarGroups
              modeBViewMode={modeB.modeBViewMode}
              modeBRetinaEnabled={modeB.modeBRetinaEnabled}
              modeB2DShape={modeB.modeB2DShape}
              modeB2DPlaying={modeB.modeB2DPlaying}
              modeB2DShowFullLocus={modeB.modeB2DShowFullLocus}
              modeBObject={modeB.modeBObject}
              focalLengthCm={modeB.focalLengthCm}
              modeBNPrime={modeB.modeBNPrime}
              isEyeAutoFocusActive={modeB.isEyeAutoFocusActive}
              minObjectDistanceCm={modeB.modeBMinU}
              sphereState={modeB.sphereState}
              sphereAvail={modeB.sphereAvail}
              openMenu={bottomMenu === 'sphere' ? bottomMenu : null}
              onChangeViewMode={(nextView) => {
                modeB.setModeBViewMode(nextView);
                setBottomMenu(null);
                if (nextView === '2d') {
                  modeB.setModeBRetinaEnabled(false);
                  setLowerRenderStatus({ ready: true });
                  setCameraCommand(null);
                  if (modeB.manualFocalLengthCm <= 2.2) modeB.setFocalLengthCm(10);
                } else {
                  setLowerRenderStatus({ ready: false });
                }
              }}
              onToggleRetina={() => {
                setBottomMenu(null);
                modeB.toggleRetina(undefined, () => issueCamera('side-2d'));
              }}
              onChange2DShape={(shape) => {
                updateUDraft(null);
                modeB.change2DShape(shape);
              }}
              onChangeObject={(kind) => {
                setBottomMenu(null);
                updateUDraft(null);
                modeB.changeObject(kind);
              }}
              onToggle2DPlaying={() => modeB.setModeB2DPlaying((v) => !v)}
              onToggle2DFullLocus={() => modeB.setModeB2DShowFullLocus((v) => !v)}
              onReset2DLocus={() => {
                modeB.setModeB2DPointT(0);
                modeB.setModeB2DPlaying(true);
              }}
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              onChangeObjectDistanceCm={modeB.setObjectDistanceCm}
            />
          )}

          {labMode === 'mode-a' && (
            <ModeABottomControls
              state={modeA}
              derived={derivedA}
              dispatch={dispatchModeA}
              benchRulerMode={benchRulerMode}
              onToggleBenchRulerMode={() =>
                setBenchRulerMode((m) => (m === 'centered' ? 'zero-to-100' : 'centered'))
              }
              openMenu={bottomMenu === 'screen' || bottomMenu === 'source-more' ? bottomMenu : null}
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              uDraft={uDraft}
              onChangeUDraft={updateUDraft}
              cancelUDraftRef={cancelUDraftRef}
              onSnapRealImageWithDraft={handleSnapRealImageWithDraft}
            />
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
