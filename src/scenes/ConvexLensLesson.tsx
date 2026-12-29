import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  CANDLE_FLAME_HEIGHT_CM,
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
import { clampOccluderXCm } from '../domain/optics/occlusionModel';
import { getModeBMinObjectDistanceCm } from '../domain/optics/thinLens3d';
import { EYE_GLASSES_TO_H_CM } from '../domain/optics/humanEyeEngine';
import { ConvexLensCanvas, type ConvexLensCameraPreset } from '../render/ConvexLensCanvas';
import { ModeBCanvas, type ModeBCameraPreset } from '../render/optics/ModeBCanvas';
import { ModeCCanvas, type ModeCCameraPreset } from '../render/optics/ModeCCanvas';
import { ModeB2DRayLocusCanvas } from '../render/optics/ModeB2DRayLocusCanvas';
import type { BenchRulerMode } from '../render/optics/opticalBenchBuilder';
import type { GpuOccluderMode } from '../render/optics/screenApertureShader';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { readMergedUrlParams } from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { StageFrame } from '../ui/StageFrame';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import {
  BAR_DIVIDER_STYLE,
  EYE_VIEW_DEFAULT_EYE_X_CM,
  EYE_VIEW_DEFAULT_F_CM,
  EYE_VIEW_DEFAULT_GLASSES_F_CM,
  EYE_VIEW_DEFAULT_U_CM,
} from './convexLens/constants';
import {
  CONVEX_LENS_NOTES_TITLES,
  ConvexLensNotesContent,
  type ConvexLensLabTabId,
} from './convexLens/ConvexLensNotesContent';
import {
  EyeViewingControlBarSlice,
  EyeViewingPerceptionCard,
  EyeViewingTopToolbar,
} from './convexLens/EyeViewingPanels';
import { ModeABottomControls } from './convexLens/ModeABottomControls';
import {
  ModeACandleProbePill,
  ModeAOccluderPill,
  ModeATopLowFreqGroup,
  type ModeAMenuId,
} from './convexLens/ModeAPanel';
import {
  createInitialModeAState,
  modeAReducer,
  selectModeADerived,
} from './convexLens/modeAReducer';
import {
  RAY_LEVELS,
  SCREEN_MATERIALS,
  SOURCE_KINDS,
  parseInitialModeConfig,
  resolveInitialFocalLengthCm,
} from './convexLens/modeASnapshots';
import {
  ModeBStageOverlays,
  SingleEyeStatusBadge,
} from './convexLens/ModeBCDStageOverlays';
import {
  ModeBControlBarGroups,
  ModeBTopToolbar,
  type ModeBDropupId,
} from './convexLens/ModeBPanel';
import { RegimeStatusBadge } from './convexLens/RegimeStatusBadge';
import {
  SingleEyeControlBarSlice,
  SingleEyeTopToolbar,
} from './convexLens/SingleEyePanels';
import { useModeBState } from './convexLens/useModeBState';
import { useModeCState } from './convexLens/useModeCState';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

type BottomMenuId =
  | 'focal'
  | 'eye-preset'
  | Exclude<ModeAMenuId, null>
  | Exclude<ModeBDropupId, null>
  | null;

type RenderStatus = { ready: boolean; error?: string };
type LessonCameraPreset = ConvexLensCameraPreset | ModeBCameraPreset | ModeCCameraPreset;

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

  // Shell-level state (decoupled from per-mode physics/interaction state machines)
  const [labMode, setLabMode] = useState<'mode-a' | 'mode-b' | 'mode-c'>(initialModeConfig.mode);
  const [benchRulerMode, setBenchRulerMode] = useState<BenchRulerMode>('centered');
  const [uDraft, setUDraft] = useState<string | null>(null);
  const cancelUDraftRef = useRef(false);
  const [bottomMenu, setBottomMenu] = useState<BottomMenuId>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [lowerRenderStatus, setLowerRenderStatus] = useState<RenderStatus>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{ id: number; preset: LessonCameraPreset } | null>(null);
  const [isModeBEyeView, setIsModeBEyeView] = useState(false);

  const topBarRef = useRef<HTMLElement | null>(null);
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  const camSeqRef = useRef(0);
  const savedBeforeModeBEyeRef = useRef<{ pos: [number, number, number]; target: [number, number, number] } | null>(
    null,
  );
  const mainPoseApplierRef = useRef<
    ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null
  >(null);
  const mainPoseGetterRef = useRef<
    (() => { pos: [number, number, number]; target: [number, number, number] }) | null
  >(null);

  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');

  // 1. Mode A: Pure reducer state machine (single source of truth for all Mode A invariants)
  const [modeA, dispatchModeA] = useReducer(modeAReducer, undefined, () => {
    const rawU = rawUrlParams.get('u')?.trim() ?? '';
    const hasExplicitU = rawU !== '' && Number.isFinite(Number(rawU)) && Number(rawU) > 0;
    const rawV = rawUrlParams.get('v')?.trim() ?? '';
    const hasExplicitV = rawV !== '' && Number.isFinite(Number(rawV)) && Number(rawV) > 0;
    const initF = Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, initialFocalLengthCm));
    const useDefaultCandleU =
      !hasExplicitU && initialModeConfig.mode === 'mode-a' && initialUrl.sourceKind === 'candle';
    const initU = useDefaultCandleU ? 30 : initialUrl.objectDistanceCm;
    const initScreenDist =
      useDefaultCandleU && !hasExplicitV && initU > initF + 0.1
        ? Number(
            Math.max(
              MIN_SCREEN_DISTANCE_CM,
              Math.min(MAX_SCREEN_DISTANCE_CM, (initU * initF) / (initU - initF)),
            ).toFixed(2),
          )
        : initialUrl.screenDistanceCm;
    const rawProbe = rawUrlParams.get('probeFrac');
    const parsedProbe = rawProbe !== null && rawProbe.trim() !== '' ? Number(rawProbe) : NaN;
    return createInitialModeAState({
      focalLengthCm: initF,
      objectDistanceCm: initU,
      screenDistanceCm: initScreenDist,
      rayDisplayLevel:
        initialUrl.rayDisplayLevel === 3
          ? 0
          : initialUrl.rayDisplayLevel === 4
            ? 1
            : initialUrl.rayDisplayLevel,
      showLightCone: initialUrl.rayDisplayLevel === 3 || initialUrl.rayDisplayLevel === 4,
      sourceKind: initialUrl.sourceKind,
      screenMaterial: initialUrl.screenMaterial,
      screenRemoved: initialModeConfig.screenRemoved,
      candleProbeEnabled:
        rawUrlParams.get('candleProbe') === '1' || rawUrlParams.get('candleProbe') === 'true',
      candleProbeFrac: Number.isFinite(parsedProbe) ? Math.max(0, Math.min(1, parsedProbe)) : 0.5,
    });
  });
  const derivedA = useMemo(() => selectModeADerived(modeA), [modeA]);

  // 2. Mode B: Isolated 2D locus + 3D geometric object imaging state
  const modeB = useModeBState({
    initialView: initialModeConfig.view,
    initialObject: initialModeConfig.obj,
    initialFocalLengthCm: initialModeConfig.mode === 'mode-b' ? initialFocalLengthCm : 10,
    initialObjectDistanceCm: initialUrl.objectDistanceCm,
    initialRetinaEnabled:
      initialModeConfig.mode === 'mode-b' && initialModeConfig.view === '3d' && initialFocalLengthCm <= 2.2,
  });

  // 3. Mode C: Isolated human eye + eye-viewing-lens state
  const modeC = useModeCState(initialModeConfig.eyeSub);

  // Smooth triangular sweep along the candle flame's vertical centerline when auto-scan is active
  useEffect(() => {
    if (
      !modeA.candleProbeEnabled ||
      !modeA.candleProbeAutoScan ||
      labMode !== 'mode-a' ||
      modeA.sourceKind !== 'candle' ||
      modeA.collimatedParallel ||
      modeA.reversibilitySplitView
    ) {
      return;
    }
    let rafId = 0;
    let lastTs = performance.now();
    let dir = 1;
    let cur = modeA.candleProbeFrac;
    const speedPerSec = 0.36;
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      cur += dir * speedPerSec * dt;
      if (cur >= 1) {
        cur = 1;
        dir = -1;
      } else if (cur <= 0) {
        cur = 0;
        dir = 1;
      }
      dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac: Number(cur.toFixed(3)) });
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
    // Intentionally start from the current candleProbeFrac when auto-scan toggles on
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    modeA.candleProbeEnabled,
    modeA.candleProbeAutoScan,
    labMode,
    modeA.sourceKind,
    modeA.collimatedParallel,
    modeA.reversibilitySplitView,
  ]);

  // Unified dropdown/dropup menu dismiss on Escape or outside click
  const toggleBottomMenu = (id: Exclude<BottomMenuId, null>) =>
    setBottomMenu((cur) => (cur === id ? null : id));

  useEffect(() => {
    if (bottomMenu === null) return;
    const onDocPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node;
      const inTop = Boolean(topBarRef.current?.contains(target));
      const inBottom = Boolean(bottomBarRef.current?.contains(target));
      if (!inTop && !inBottom) setBottomMenu(null);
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

  const overlayRightOffsetPx = 22;

  const getDefaultCameraPreset = (): LessonCameraPreset => {
    if (labMode === 'mode-c') {
      return modeC.eyeSubMode === 'view-lens' ? 'eye-view-lens' : 'eye-lab';
    }
    return 'side-2d';
  };

  const issueCamera = (preset: LessonCameraPreset) => {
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

  const resetAll = () => {
    setBottomMenu(null);
    setUDraft(null);

    if (labMode === 'mode-c') {
      if (modeC.eyeSubMode === 'view-lens') {
        modeC.setEyeViewSourceKind('f-led');
        modeC.setEyeViewLensF(EYE_VIEW_DEFAULT_F_CM);
        modeC.setEyeViewObjU(EYE_VIEW_DEFAULT_U_CM);
        modeC.setEyeViewEyeX(EYE_VIEW_DEFAULT_EYE_X_CM);
        modeC.setEyeViewGlassesEnabled(false);
        modeC.setEyeViewGlassesFocalCm(EYE_VIEW_DEFAULT_GLASSES_F_CM);
        modeC.setEyeViewGlassesX(Number(Math.max(1.7, EYE_VIEW_DEFAULT_EYE_X_CM - EYE_GLASSES_TO_H_CM).toFixed(2)));
        modeC.dispatchSingleEye({ type: 'SET_SHOW_LABELS', showLabels: true });
      } else {
        modeC.dispatchSingleEye({ type: 'RESET' });
      }
      issueCamera(getDefaultCameraPreset());
      return;
    }

    if (labMode === 'mode-b') {
      modeB.resetModeB();
      issueCamera('side-2d');
      return;
    }

    dispatchModeA({ type: 'RESET_ALL' });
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

  useStageMetrics('convex-lens', {
    focalLengthCm: activeFocalLengthCm,
    objectDistanceCm: activeObjectDistanceCm,
    screenDistanceCm: derivedA.effectiveScreenDistanceCm,
    imageDistanceCm: activeImageDistanceCm,
    sharpnessPct: derivedA.sharpnessPct,
    regime: activeParaxial.regime,
    sourceKind: modeA.sourceKind,
    screenMaterial: modeA.screenMaterial,
  });

  useSceneDirector('convex-lens', {
    getState: () => ({
      labMode,
      focalLengthCm: activeFocalLengthCm,
      objectDistanceCm: activeObjectDistanceCm,
      screenDistanceCm: derivedA.effectiveScreenDistanceCm,
      sourceKind: modeA.sourceKind,
      screenMaterial: modeA.screenMaterial,
      occluderMode: modeA.occluderMode,
      occluderXCm: modeA.occluderXCm,
      rayDisplayLevel:
        modeA.showLightCone && modeA.rayDisplayLevel === 0
          ? 3
          : modeA.showLightCone && modeA.rayDisplayLevel === 1
            ? 4
            : modeA.rayDisplayLevel,
      collimatedParallel: modeA.collimatedParallel,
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
      setUDraft(null);
      if (labMode === 'mode-b') {
        const nextF = typeof patch.focalLengthCm === 'number' ? patch.focalLengthCm : modeB.focalLengthCm;
        if (typeof patch.focalLengthCm === 'number') modeB.setFocalLengthCm(patch.focalLengthCm);
        if (typeof patch.objectDistanceCm === 'number') {
          const minU = getModeBMinObjectDistanceCm(modeB.modeBObject, nextF);
          modeB.setObjectDistanceCm(
            Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, patch.objectDistanceCm)),
          );
        }
        return;
      }
      if (labMode === 'mode-c') {
        if (modeC.eyeSubMode === 'view-lens') {
          if (typeof patch.focalLengthCm === 'number') {
            modeC.setEyeViewLensF(Math.max(5, Math.min(18, patch.focalLengthCm)));
          }
          if (typeof patch.objectDistanceCm === 'number') {
            modeC.setEyeViewObjU(Math.max(4, Math.min(45, patch.objectDistanceCm)));
          }
        } else {
          if (typeof patch.focalLengthCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_FOCAL_LENGTH',
              focalLengthCm: Math.max(1.45, Math.min(1.75, patch.focalLengthCm)),
            });
          }
          if (typeof patch.objectDistanceCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_OBJECT_TARGET',
              objectAtInfinity: false,
              objectDistCm: Math.max(8, Math.min(50, patch.objectDistanceCm)),
            });
          }
        }
        return;
      }
      dispatchModeA({
        type: 'APPLY_DIRECTOR_PATCH',
        patch: {
          focalLengthCm: typeof patch.focalLengthCm === 'number' ? patch.focalLengthCm : undefined,
          objectDistanceCm: typeof patch.objectDistanceCm === 'number' ? patch.objectDistanceCm : undefined,
          screenDistanceCm: typeof patch.screenDistanceCm === 'number' ? patch.screenDistanceCm : undefined,
          sourceKind: typeof patch.sourceKind === 'string' ? (patch.sourceKind as SourceKind) : undefined,
          screenMaterial:
            typeof patch.screenMaterial === 'string' ? (patch.screenMaterial as ScreenMaterialKind) : undefined,
          occluderMode:
            typeof patch.occluderMode === 'number' ? (patch.occluderMode as GpuOccluderMode) : undefined,
          occluderXCm: typeof patch.occluderXCm === 'number' ? patch.occluderXCm : undefined,
          rayDisplayLevel:
            typeof patch.rayDisplayLevel === 'number' ? (patch.rayDisplayLevel as RayDisplayLevel) : undefined,
          collimatedParallel:
            typeof patch.collimatedParallel === 'boolean' ? patch.collimatedParallel : undefined,
        },
      });
    },
    reset: resetAll,
    setNormalizedProgress: (progress) => {
      const clamped = Math.max(0, Math.min(1, progress));
      setUDraft(null);
      if (labMode === 'mode-b') {
        const nextU = modeB.modeBMinU + clamped * (MAX_OBJECT_DISTANCE_CM - modeB.modeBMinU);
        modeB.setObjectDistanceCm(Number(nextU.toFixed(1)));
        return;
      }
      if (labMode === 'mode-c') {
        if (modeC.eyeSubMode === 'view-lens') {
          const nextU = 6 + clamped * (40 - 6);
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
    getReadyStatus: () => {
      if (labMode === 'mode-b' && modeB.modeBViewMode === '2d') {
        return { ready: true };
      }
      return {
        ready: lowerRenderStatus.ready && !lowerRenderStatus.error,
        error: lowerRenderStatus.error,
      };
    },
  });

  const activeLabTab: ConvexLensLabTabId =
    labMode === 'mode-c' ? (modeC.eyeSubMode === 'view-lens' ? 'eye-view' : 'eye-single') : labMode;

  const switchLabTab = (next: ConvexLensLabTabId) => {
    setBottomMenu(null);
    if (next !== activeLabTab) dispatchModeA({ type: 'CLEAR_GHOST' });
    setUDraft(null);
    const nextLabMode = next === 'mode-a' ? 'mode-a' : next === 'mode-b' ? 'mode-b' : 'mode-c';
    if (nextLabMode !== labMode) {
      if (nextLabMode === 'mode-b' && modeB.modeBViewMode === '2d') {
        setLowerRenderStatus({ ready: true });
      } else {
        setLowerRenderStatus({ ready: false });
      }
    }
    if (next === 'mode-a') {
      setLabMode('mode-a');
      issueCamera('side-2d');
    } else {
      if (modeA.reversibilitySplitView) {
        dispatchModeA({ type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true });
      }
      if (next === 'mode-b') {
        setLabMode('mode-b');
        if (modeB.modeBViewMode === '3d' && modeB.focalLengthCm <= 2.2) {
          setIsModeBEyeView(true);
          issueCamera('mode-b-eye');
        } else {
          setIsModeBEyeView(false);
          setCameraCommand(null);
        }
      } else if (next === 'eye-view') {
        setLabMode('mode-c');
        modeC.setEyeSubMode('view-lens');
        issueCamera('eye-view-lens');
      } else {
        setLabMode('mode-c');
        modeC.setEyeSubMode('single-eye');
        issueCamera('eye-lab');
      }
    }
  };

  const handleToggleReversibilitySplit = () => {
    setCameraCommand(null);
    if (modeA.reversibilitySplitView) {
      dispatchModeA({ type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true });
    } else {
      dispatchModeA({ type: 'ENTER_REVERSIBILITY_SPLIT' });
    }
  };

  const handleSnapRealImageWithDraft = () => {
    let overrideU: number | undefined;
    if (uDraft !== null) {
      const trimmed = uDraft.trim();
      if (trimmed !== '') {
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed)) overrideU = parsed;
      }
      setUDraft(null);
    }
    dispatchModeA({ type: 'SNAP_SCREEN_TO_REAL_IMAGE', overrideU });
  };

  return (
    <div
      className="lesson-shell"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, height: '100%', gap: 8 }}
    >
      {/* Top scenario navigation bar (3-zone layout) */}
      <nav
        ref={topBarRef}
        aria-label="凸透镜成像教学模式"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '6px 10px',
          borderRadius: 12,
          border: '1px solid rgba(148, 163, 184, 0.2)',
          background: 'rgba(11, 21, 36, 0.94)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {mergedTopbar.merged && (
            <>
              <h1 className="standalone-title" style={{ marginRight: 4 }}>
                {mergedTopbar.title}
              </h1>
              <div style={{ ...BAR_DIVIDER_STYLE, margin: '0 2px' }} aria-hidden="true" />
            </>
          )}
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
                  padding: '0 9px',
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
          <div style={{ ...BAR_DIVIDER_STYLE, margin: '0 1px' }} aria-hidden="true" />
          <span
            aria-hidden="true"
            title="超出初中课程标准的拓展探究内容"
            style={{
              padding: '0 2px',
              color: '#cbd5e1',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              userSelect: 'none',
            }}
          >
            拓展:
          </span>
          {(
            [
              ['eye-view', '眼观实像'],
              ['mode-b', '立体物的像'],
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
                  padding: '0 9px',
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

        {/* Middle zone: active-mode low-frequency equipment & display switches */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flex: '1 1 auto',
            minWidth: 0,
            gap: 5,
            padding: '0 4px',
          }}
        >
          {labMode === 'mode-a' && (
            <>
              <ModeATopLowFreqGroup
                sourceKind={modeA.sourceKind}
                collimatedParallel={modeA.collimatedParallel}
                reversibilitySplitView={modeA.reversibilitySplitView}
                canReversibilitySplit={derivedA.canReversibilitySplit}
                activeOccPreset={modeA.activeOccPreset}
                occluderMode={modeA.occluderMode}
                occluderCardSizeCm={modeA.occluderCardSizeCm}
                canSnapShadow={derivedA.canSnapShadow}
                openMenu={bottomMenu === 'occluder' || bottomMenu === 'special-source' ? bottomMenu : null}
                onToggleMenu={toggleBottomMenu}
                onCloseMenu={() => setBottomMenu(null)}
                onSelectSource={(sk) => {
                  setUDraft(null);
                  dispatchModeA({ type: 'SWITCH_SOURCE', nextKey: sk });
                }}
                onSelectCollimatedParallel={() => {
                  setUDraft(null);
                  dispatchModeA({ type: 'SWITCH_SOURCE', nextKey: 'parallel' });
                }}
                onToggleReversibilitySplit={handleToggleReversibilitySplit}
                onToggleOcclusionPreset={(presetId) => {
                  if (modeA.reversibilitySplitView) setCameraCommand(null);
                  dispatchModeA({ type: 'TOGGLE_OCCLUSION_PRESET', presetId });
                }}
                onChangeOccluderCardSize={(sizeCm) => dispatchModeA({ type: 'SET_OCCLUDER_CARD_SIZE', sizeCm })}
                onSnapShadow={() => dispatchModeA({ type: 'SNAP_SCREEN_TO_SHADOW' })}
              />

              <button
                type="button"
                aria-pressed={benchRulerMode === 'zero-to-100'}
                title="切换光具座标尺刻度：-50 ~ +50 cm（默认）或 0 ~ 100 cm"
                onClick={() => setBenchRulerMode((m) => (m === 'centered' ? 'zero-to-100' : 'centered'))}
                style={{
                  minHeight: 38,
                  padding: '0 9px',
                  borderRadius: 8,
                  border:
                    benchRulerMode === 'zero-to-100'
                      ? '1px solid #38bdf8'
                      : '1px solid rgba(148,163,184,0.34)',
                  background:
                    benchRulerMode === 'zero-to-100' ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.78)',
                  color: benchRulerMode === 'zero-to-100' ? '#e0f2fe' : '#cbd5e1',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                  touchAction: 'manipulation',
                }}
              >
                {benchRulerMode === 'centered' ? '标尺 -50~+50' : '标尺 0~100'}
              </button>
            </>
          )}

          {labMode === 'mode-c' && modeC.eyeSubMode === 'single-eye' && (
            <SingleEyeTopToolbar
              eyePresetMode={modeC.eyePresetMode}
              eyeShowLabels={modeC.eyeShowLabels}
              eyeAutoAccommodate={modeC.eyeAutoAccommodate}
              onToggleLabels={() => modeC.dispatchSingleEye({ type: 'TOGGLE_LABELS' })}
              onToggleAutoAccommodate={() => modeC.dispatchSingleEye({ type: 'TOGGLE_AUTO_ACCOMMODATE' })}
            />
          )}

          {labMode === 'mode-c' && modeC.eyeSubMode === 'view-lens' && (
            <EyeViewingTopToolbar
              eyeViewObjU={modeC.eyeViewObjU}
              eyeViewEyeX={modeC.eyeViewEyeX}
              eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
              eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
              eyeShowLabels={modeC.eyeShowLabels}
              presetMenuOpen={bottomMenu === 'eye-preset'}
              onTogglePresetMenu={() => toggleBottomMenu('eye-preset')}
              onClosePresetMenu={() => setBottomMenu(null)}
              onChangeLensF={modeC.setEyeViewLensF}
              onChangeObjU={modeC.setEyeViewObjU}
              onChangeEyeX={modeC.updateEyeViewEyeX}
              onChangeGlassesEnabled={(enabled) => {
                if (enabled && !modeC.eyeViewGlassesEnabled) {
                  const safeEyeX = Number(Math.max(3.1, Math.min(50, modeC.eyeViewEyeX)).toFixed(1));
                  if (safeEyeX !== modeC.eyeViewEyeX) modeC.setEyeViewEyeX(safeEyeX);
                  modeC.setEyeViewGlassesX(Number(Math.max(1.7, safeEyeX - EYE_GLASSES_TO_H_CM).toFixed(2)));
                }
                modeC.setEyeViewGlassesEnabled(enabled);
              }}
              onChangeGlassesFocalCm={modeC.setEyeViewGlassesFocalCm}
              onApplyPreset={(preset) => {
                const safeEyeX = Number(
                  Math.max(preset.glassesEnabled ? 3.1 : 3, Math.min(50, preset.eyeXCm)).toFixed(1),
                );
                modeC.setEyeViewLensF(preset.lensFocalLengthCm);
                modeC.setEyeViewObjU(preset.objectDistanceCm);
                modeC.setEyeViewEyeX(safeEyeX);
                modeC.setEyeViewGlassesFocalCm(preset.glassesFocalCm);
                modeC.setEyeViewGlassesX(Number(Math.max(1.7, safeEyeX - EYE_GLASSES_TO_H_CM).toFixed(2)));
                modeC.setEyeViewGlassesEnabled(preset.glassesEnabled);
              }}
              onToggleLabels={() => modeC.dispatchSingleEye({ type: 'TOGGLE_LABELS' })}
            />
          )}
        </div>

        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => {
              setBottomMenu(null);
              setShowNotes(true);
            }}
            style={{
              minHeight: 38,
              padding: '0 12px',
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
            onClick={cycleQualityMode}
            title="切换渲染画质档位"
            style={{
              minHeight: 38,
              padding: '0 10px',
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
          {mergedTopbar.merged && mergedTopbar.toggleFullscreen && (
            <button
              type="button"
              aria-pressed={mergedTopbar.isFullscreen}
              onClick={mergedTopbar.toggleFullscreen}
              style={{
                minHeight: 38,
                padding: '0 10px',
                borderRadius: 9,
                border: mergedTopbar.isFullscreen
                  ? '1px solid #38bdf8'
                  : '1px solid rgba(148,163,184,0.26)',
                background: mergedTopbar.isFullscreen ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.58)',
                color: mergedTopbar.isFullscreen ? '#f8fafc' : '#cbd5e1',
                cursor: 'pointer',
                fontSize: 15,
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
            >
              {mergedTopbar.isFullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </nav>

      <StageFrame watermark={isStandalone || watermark.visible}>
        <>
          {labMode === 'mode-b' && modeB.modeBViewMode === '2d' && (
            <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
              <ModeB2DRayLocusCanvas
                shape={modeB.modeB2DShape}
                focalLengthCm={modeB.focalLengthCm}
                objectDistanceCm={modeB.objectDistanceCm}
                minObjectDistanceCm={modeB.modeBMinU}
                pointProgress={modeB.modeB2DPointT}
                playing={modeB.modeB2DPlaying}
                showFullLocus={modeB.modeB2DShowFullLocus}
                resetViewNonce={modeB.modeB2DResetNonce}
                onPointProgressChange={modeB.setModeB2DPointT}
                onPlayingChange={modeB.setModeB2DPlaying}
                onObjectDistanceChange={modeB.setObjectDistanceCm}
              />
            </div>
          )}
          {labMode === 'mode-b' && modeB.modeBViewMode !== '2d' && (
            <div style={{ position: 'absolute', inset: 0 }}>
              <ModeBCanvas
                modeBObject={modeB.modeBObject}
                modeBRetinaEnabled={modeB.modeBRetinaEnabled}
                modeBRetinaDistCm={modeB.modeBRetinaDistCm}
                modeBRetinaBlurFactor={modeB.modeBRetinaMetrics.blurFactor}
                overlayRightOffsetPx={overlayRightOffsetPx}
                focalLengthCm={modeB.focalLengthCm}
                lensXCm={modeB.lensXCm}
                lensOffsetYCm={modeB.lensOffsetYCm}
                objectDistanceCm={modeB.objectDistanceCm}
                rulerMode={benchRulerMode}
                qualityMode={qualityMode}
                cameraCommand={
                  cameraCommand &&
                  (cameraCommand.preset === 'studio' ||
                    cameraCommand.preset === 'side-2d' ||
                    cameraCommand.preset === 'mode-b-eye')
                    ? { id: cameraCommand.id, preset: cameraCommand.preset as ModeBCameraPreset }
                    : null
                }
                onActiveTierChange={setActiveTier}
                onDragObjectDistance={modeB.setObjectDistanceCm}
                onDragLensPosition={modeB.handleDragLensPosition}
                onRegisterPoseApplier={(fn) => {
                  mainPoseApplierRef.current = fn;
                }}
                onRegisterPoseGetter={(fn) => {
                  mainPoseGetterRef.current = fn;
                }}
                onRenderStatusChange={setLowerRenderStatus}
              />
            </div>
          )}
          {labMode === 'mode-c' && (
            <div style={{ position: 'absolute', inset: 0 }}>
              <ModeCCanvas
                eyeSubMode={modeC.eyeSubMode}
                eyeFocalLengthCm={modeC.eyeFocalLengthCm}
                eyeAxialElongationCm={modeC.eyeAxialElongationCm}
                eyeGlassesEnabled={modeC.eyeGlassesEnabled}
                eyeGlassesFocalCm={modeC.eyeGlassesFocalCm}
                eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
                eyeObjectDistCm={modeC.eyeObjectDistCm}
                eyeShowLabels={modeC.eyeShowLabels}
                eyeViewSourceKind={modeC.eyeViewSourceKind}
                eyeViewLensF={modeC.eyeViewLensF}
                eyeViewObjU={modeC.eyeViewObjU}
                eyeViewEyeX={modeC.eyeViewEyeX}
                eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
                eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
                eyeViewGlassesX={modeC.eyeViewGlassesX}
                qualityMode={qualityMode}
                cameraCommand={
                  cameraCommand &&
                  (cameraCommand.preset === 'eye-lab' || cameraCommand.preset === 'eye-view-lens')
                    ? { id: cameraCommand.id, preset: cameraCommand.preset as ModeCCameraPreset }
                    : null
                }
                onActiveTierChange={setActiveTier}
                onDragEyeViewX={modeC.updateEyeViewEyeX}
                onDragEyeViewObjU={modeC.setEyeViewObjU}
                onDragEyeViewGlassesX={(nextGX) => {
                  modeC.setEyeViewGlassesX(Number(Math.max(1.7, Math.min(modeC.eyeViewEyeX - 1.4, nextGX)).toFixed(1)));
                }}
                onRenderStatusChange={setLowerRenderStatus}
              />
            </div>
          )}
          {labMode === 'mode-a' && (
            <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
              <ConvexLensCanvas
                fLedAlign={modeA.fLedAlign}
                focalLengthCm={modeA.focalLengthCm}
                lensXCm={modeA.lensXCm}
                objectDistanceCm={modeA.objectDistanceCm}
                screenDistanceCm={
                  modeA.reversibilitySplitView ? modeA.screenDistanceCm : derivedA.effectiveScreenDistanceCm
                }
                sourceKind={modeA.sourceKind}
                sourceDiameterCm={modeA.sourceDiameterCm}
                sourceOffsetYCm={modeA.sourceOffsetYCm}
                collimatedParallel={modeA.collimatedParallel}
                screenMaterial={modeA.screenMaterial}
                rulerMode={benchRulerMode}
                screenRemoved={modeA.screenRemoved}
                showSpatialImage={derivedA.effectiveShowSpatialImage}
                occluderMode={modeA.occluderMode}
                occluderXCm={derivedA.effectiveOccXCm}
                occluderOffsetYCm={modeA.occluderOffsetYCm}
                occluderCardSizeCm={modeA.occluderCardSizeCm}
                showBlindZone={modeA.showBlindZone}
                rayDisplayLevel={modeA.rayDisplayLevel}
                showLightCone={modeA.showLightCone}
                rayAnimNonce={modeA.rayAnimNonce}
                rayAnimHidden={modeA.rayAnimState === 'hidden-after-drag'}
                onRayAnimComplete={() => dispatchModeA({ type: 'COMPLETE_RAY_ANIM' })}
                candleBaseYCm={modeA.candleBaseYCm}
                waxHeightCm={modeA.waxHeightCm}
                candleProbeEnabled={!modeA.reversibilitySplitView && modeA.candleProbeEnabled}
                candleProbeFrac={modeA.candleProbeFrac}
                onDragCandleProbeFrac={(frac) =>
                  dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac, stopAutoScan: true })
                }
                lensOffsetYCm={modeA.lensOffsetYCm}
                screenOffsetYCm={
                  modeA.reversibilitySplitView ? modeA.screenOffsetYCm : derivedA.effectiveScreenOffsetYCm
                }
                reversibilityGhostXCm={modeA.reversibilityGhostXCm}
                reverseRays={modeA.reversibilitySplitView ? modeA.lowerReverseRays : false}
                isSplitPane={modeA.reversibilitySplitView}
                minObjectDistanceCm={modeA.reversibilitySplitView ? derivedA.splitMinRealU : undefined}
                splitConjugate={
                  modeA.reversibilitySplitView
                    ? {
                        lensXCm: -modeA.lensXCm,
                        objectDistanceCm: derivedA.swappedObjectDistCm,
                        screenDistanceCm: derivedA.swappedScreenDistCm,
                        occluderXCm: clampOccluderXCm({
                          occluderMode: modeA.occluderMode,
                          occluderXCm: modeA.occluderXCm,
                          objectDistanceCm: derivedA.swappedObjectDistCm,
                          screenDistanceCm: derivedA.swappedScreenDistCm,
                          screenRemoved: modeA.screenRemoved,
                          collimatedParallel: modeA.collimatedParallel,
                          lensXCm: -modeA.lensXCm,
                        }),
                        onDragObjectDistance: (u) =>
                          dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u, fromSplitUpper: true }),
                        onDragLensPosition: (upperX, nextY) =>
                          dispatchModeA({ type: 'DRAG_LENS_POSITION', nextLensX: -upperX, nextLensY: nextY }),
                        onDragScreenDistance: (u) =>
                          dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u }),
                      }
                    : null
                }
                qualityMode={qualityMode}
                cameraCommand={
                  cameraCommand &&
                  (cameraCommand.preset === 'studio' ||
                    cameraCommand.preset === 'side-2d' ||
                    cameraCommand.preset === 'screen-rear')
                    ? { id: cameraCommand.id, preset: cameraCommand.preset }
                    : null
                }
                onRegisterPoseApplier={(fn) => {
                  mainPoseApplierRef.current = fn;
                }}
                onRegisterPoseGetter={(fn) => {
                  mainPoseGetterRef.current = fn;
                }}
                onActiveTierChange={setActiveTier}
                onDragObjectDistance={(u) => dispatchModeA({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: u })}
                onDragSourceOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_SOURCE_OFFSET_Y', offsetYCm })}
                onDragCandleBaseY={(baseYCm) => dispatchModeA({ type: 'SET_CANDLE_BASE_Y', baseYCm })}
                onDragLensPosition={(nextLensX, nextLensY) =>
                  dispatchModeA({ type: 'DRAG_LENS_POSITION', nextLensX, nextLensY })
                }
                onDragScreenDistance={(d) => dispatchModeA({ type: 'SET_SCREEN_DISTANCE', screenDistanceCm: d })}
                onDragScreenOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_SCREEN_OFFSET_Y', offsetYCm })}
                onDragOccluderX={(xCm) => dispatchModeA({ type: 'SET_OCCLUDER_X', xCm })}
                onDragOccluderOffsetY={(offsetYCm) => dispatchModeA({ type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm })}
                onRenderStatusChange={setLowerRenderStatus}
              />
              {modeA.reversibilitySplitView && (
                <>
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: '50%',
                      height: 2,
                      background: 'rgba(56, 189, 248, 0.72)',
                      pointerEvents: 'none',
                      zIndex: 10,
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(50% + 8px)',
                      left: 14,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      zIndex: 11,
                    }}
                  >
                    <button
                      type="button"
                      aria-pressed={modeA.lowerReverseRays}
                      onClick={() => dispatchModeA({ type: 'TOGGLE_LOWER_REVERSE_RAYS' })}
                      title="切换逆向光路（像→物）"
                      style={{
                        minHeight: 38,
                        padding: '4px 12px',
                        borderRadius: 8,
                        border: modeA.lowerReverseRays
                          ? '1px solid #fde047'
                          : '1px solid rgba(148,163,184,0.38)',
                        background: modeA.lowerReverseRays
                          ? 'rgba(234, 179, 8, 0.34)'
                          : 'rgba(30, 41, 59, 0.82)',
                        color: modeA.lowerReverseRays ? '#fef9c3' : '#e2e8f0',
                        fontSize: 16,
                        fontWeight: 700,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        touchAction: 'manipulation',
                      }}
                    >
                      逆向光路
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </>

        {lowerRenderStatus.error && (
          <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
            <span>{lowerRenderStatus.error}</span>
            <button type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
          </div>
        )}

        {labMode === 'mode-b' && (
          <ModeBStageOverlays
            modeBViewMode={modeB.modeBViewMode}
            modeBObject={modeB.modeBObject}
            modeB2DShape={modeB.modeB2DShape}
            modeB2DPointT={modeB.modeB2DPointT}
            modeBRetinaEnabled={modeB.modeBRetinaEnabled}
            modeBRetinaDistCm={modeB.modeBRetinaDistCm}
            modeBRetinaMetrics={modeB.modeBRetinaMetrics}
            modeBNPrime={modeB.modeBNPrime}
            modeBImaging={modeB.modeBImaging}
            sphereState={modeB.sphereState}
            focalLengthCm={modeB.focalLengthCm}
            objectDistanceCm={modeB.objectDistanceCm}
            paraxial={modeB.paraxial}
            overlayRightOffsetPx={overlayRightOffsetPx}
            onChangeRetinaDistCm={modeB.setModeBRetinaDistCm}
          />
        )}

        {labMode === 'mode-a' && !modeA.reversibilitySplitView && (() => {
          const v = derivedA.paraxial.imageDistanceCm;
          let warningText: string | null = modeA.collimatedParallel ? null : derivedA.focusLimitNotice;
          if (!modeA.collimatedParallel && warningText === null && v !== null) {
            if (derivedA.paraxial.imageType === 'real') {
              if (derivedA.paraxial.isOutOfBenchRange) {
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

              <RegimeStatusBadge
                paraxial={derivedA.paraxial}
                collimatedParallel={modeA.collimatedParallel}
                sourceKind={modeA.sourceKind}
                sourceOffsetYCm={modeA.sourceOffsetYCm}
                lensOffsetYCm={modeA.lensOffsetYCm}
                showConclusion
              />
            </div>
          );
        })()}

        {labMode === 'mode-c' && modeC.eyeSubMode === 'single-eye' && (
          <SingleEyeStatusBadge
            eyePresetMode={modeC.eyePresetMode}
            exactGlassesFocalCm={modeC.exactGlassesFocalCm}
            eyeRefraction={modeC.eyeRefraction}
            eyeFocalLengthCm={modeC.eyeFocalLengthCm}
            eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
            eyeObjectDistCm={modeC.eyeObjectDistCm}
            retinalBlurRadiusCm={modeC.eyeResult.retinalBlurRadiusCm}
          />
        )}

        {labMode === 'mode-a' &&
          !modeA.reversibilitySplitView &&
          (modeA.occluderMode === 1 ||
            (modeA.sourceKind === 'candle' && !modeA.collimatedParallel && modeA.candleProbeEnabled)) && (
            <div
              style={{
                position: 'absolute',
                top: 18,
                right: overlayRightOffsetPx,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                gap: 10,
                pointerEvents: 'none',
                zIndex: 12,
              }}
            >
              {modeA.occluderMode === 1 && (
                <ModeAOccluderPill
                  occluderXCm={derivedA.effectiveOccXCm}
                  occluderOffsetYCm={modeA.occluderOffsetYCm}
                  occluderCardSizeCm={modeA.occluderCardSizeCm}
                  objectDistanceCm={modeA.objectDistanceCm}
                  collimatedParallel={modeA.collimatedParallel}
                  lensXCm={modeA.lensXCm}
                  showBlindZone={modeA.showBlindZone}
                  onChangeOccluderOffsetY={(offsetYCm) =>
                    dispatchModeA({ type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm })
                  }
                  onChangeOccluderX={(xCm) => dispatchModeA({ type: 'SET_OCCLUDER_X', xCm })}
                  onToggleShowBlindZone={() => dispatchModeA({ type: 'TOGGLE_BLIND_ZONE' })}
                  onClearOcclusion={() => dispatchModeA({ type: 'CLEAR_OCCLUSION' })}
                />
              )}
              {modeA.sourceKind === 'candle' &&
                !modeA.collimatedParallel &&
                modeA.candleProbeEnabled && (() => {
                  const probeYCm =
                    modeA.candleBaseYCm + modeA.waxHeightCm + modeA.candleProbeFrac * CANDLE_FLAME_HEIGHT_CM;
                  const imageYCm =
                    derivedA.paraxial.signedMagnification !== null
                      ? modeA.lensOffsetYCm + derivedA.paraxial.signedMagnification * (probeYCm - modeA.lensOffsetYCm)
                      : null;
                  return (
                    <ModeACandleProbePill
                      probeFrac={modeA.candleProbeFrac}
                      probeYCm={probeYCm}
                      imageYCm={imageYCm}
                      imageType={derivedA.paraxial.imageType}
                      autoScan={modeA.candleProbeAutoScan}
                      onChangeProbeFrac={(frac) =>
                        dispatchModeA({ type: 'SET_CANDLE_PROBE_FRAC', frac, stopAutoScan: true })
                      }
                      onToggleAutoScan={() => dispatchModeA({ type: 'TOGGLE_CANDLE_PROBE_AUTO_SCAN' })}
                      onClose={() => dispatchModeA({ type: 'SET_CANDLE_PROBE_ENABLED', enabled: false })}
                    />
                  );
                })()}
            </div>
          )}

        {labMode === 'mode-c' && modeC.eyeSubMode === 'view-lens' && (
          <EyeViewingPerceptionCard
            result={modeC.eyeViewingResult}
            sourceKind={modeC.eyeViewSourceKind}
            lensFocalLengthCm={modeC.eyeViewLensF}
            eyeXCm={modeC.eyeViewEyeX}
            glassesEnabled={modeC.eyeViewGlassesEnabled}
            glassesFocalCm={modeC.eyeViewGlassesFocalCm}
            glassesXCm={modeC.eyeViewGlassesX}
          />
        )}

        {/* Bottom-left quick camera & interaction hint pill */}
        <div
          style={{
            position: 'absolute',
            bottom: 14,
            left: 16,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 8,
            zIndex: 12,
          }}
        >
          {labMode === 'mode-a' &&
            modeA.sourceKind === 'candle' &&
            !modeA.collimatedParallel &&
            !modeA.reversibilitySplitView && (
            <button
              type="button"
              aria-pressed={modeA.candleProbeEnabled}
              onClick={() =>
                dispatchModeA({ type: 'SET_CANDLE_PROBE_ENABLED', enabled: !modeA.candleProbeEnabled })
              }
              style={{
                minHeight: 38,
                padding: '0 14px',
                borderRadius: 999,
                border: modeA.candleProbeEnabled
                  ? '1px solid #facc15'
                  : '1px solid rgba(148, 163, 184, 0.38)',
                background: modeA.candleProbeEnabled
                  ? 'rgba(250, 204, 21, 0.26)'
                  : 'rgba(15, 23, 42, 0.84)',
                color: modeA.candleProbeEnabled ? '#fef08a' : '#e2e8f0',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: modeA.candleProbeEnabled ? 700 : 600,
                backdropFilter: 'blur(6px)',
                touchAction: 'manipulation',
              }}
            >
              {modeA.candleProbeEnabled ? '移动火焰的发光点：开' : '移动火焰的发光点：关'}
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              title={
                labMode === 'mode-b' && modeB.modeBViewMode === '2d'
                  ? '仅恢复 2D 视图默认缩放与居中，不改变实验参数'
                  : '仅恢复默认视角（正视/默认机位），不改变实验参数'
              }
              onClick={() => {
                if (labMode === 'mode-b' && modeB.modeBViewMode === '2d') {
                  modeB.setModeB2DResetNonce((n) => n + 1);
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
            {labMode === 'mode-b' && modeB.modeBViewMode === '3d' && modeB.focalLengthCm <= 2.2 && (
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
            {labMode === 'mode-a' && !modeA.screenRemoved && modeA.screenMaterial === 'frosted-glass' && (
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
              {labMode === 'mode-b' && modeB.modeBViewMode === '2d'
                ? '拖拽 P 或图形 · 拖拽空白平移 · 滚轮缩放 · 双击复原'
                : labMode === 'mode-c' && modeC.eyeSubMode === 'view-lens'
                  ? modeC.eyeViewGlassesEnabled
                    ? '左键拖动物体/镜片/人眼 / 旋转 · 右键平移 · 滚轮缩放'
                    : '左键拖动物体或人眼 / 旋转 · 右键平移 · 滚轮缩放'
                  : labMode === 'mode-c'
                    ? '左键旋转 · 右键平移 · 滚轮缩放'
                    : '左键拖元件/旋转 · 右键平移 · 滚轮缩放'}
            </span>
          </div>
        </div>
      </StageFrame>

      <LessonControlBar ariaLabel="凸透镜成像控制栏">
        <div
          ref={bottomBarRef}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, flexWrap: 'nowrap', width: '100%' }}
        >
          {labMode === 'mode-c' && modeC.eyeSubMode === 'view-lens' && (
            <EyeViewingControlBarSlice
              eyeViewSourceKind={modeC.eyeViewSourceKind}
              eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
              eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
              eyeViewingResult={modeC.eyeViewingResult}
              onChangeSourceKind={modeC.setEyeViewSourceKind}
              onChangeGlassesEnabled={(enabled) => {
                if (enabled && !modeC.eyeViewGlassesEnabled) {
                  const safeEyeX = Number(Math.max(3.1, Math.min(50, modeC.eyeViewEyeX)).toFixed(1));
                  if (safeEyeX !== modeC.eyeViewEyeX) modeC.setEyeViewEyeX(safeEyeX);
                  modeC.setEyeViewGlassesX(Number(Math.max(1.7, safeEyeX - EYE_GLASSES_TO_H_CM).toFixed(2)));
                }
                modeC.setEyeViewGlassesEnabled(enabled);
              }}
              onChangeGlassesFocalCm={modeC.setEyeViewGlassesFocalCm}
            />
          )}

          {labMode === 'mode-c' && modeC.eyeSubMode === 'single-eye' && (
            <SingleEyeControlBarSlice
              eyePresetMode={modeC.eyePresetMode}
              eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
              eyeObjectDistCm={modeC.eyeObjectDistCm}
              eyeAxialElongationCm={modeC.eyeAxialElongationCm}
              eyeFocalLengthCm={modeC.eyeFocalLengthCm}
              eyeGlassesEnabled={modeC.eyeGlassesEnabled}
              eyeGlassesFocalCm={modeC.eyeGlassesFocalCm}
              exactGlassesFocalCm={modeC.exactGlassesFocalCm}
              onApplyPreset={(preset) => modeC.dispatchSingleEye({ type: 'APPLY_PRESET', preset })}
              onChangeObjectTarget={(objectAtInfinity, objectDistCm) =>
                modeC.dispatchSingleEye({ type: 'SET_OBJECT_TARGET', objectAtInfinity, objectDistCm })
              }
              onChangeAxialElongationCm={(axialElongationCm) =>
                modeC.dispatchSingleEye({ type: 'SET_AXIAL_ELONGATION', axialElongationCm })
              }
              onChangeFocalLengthCm={(focalLengthCm) =>
                modeC.dispatchSingleEye({ type: 'SET_FOCAL_LENGTH', focalLengthCm })
              }
              onChangeGlasses={(enabled, focalCm) =>
                modeC.dispatchSingleEye({ type: 'SET_GLASSES', enabled, focalCm })
              }
            />
          )}

          {labMode === 'mode-b' && (
            <>
              <ModeBTopToolbar
                modeBViewMode={modeB.modeBViewMode}
                modeB2DShape={modeB.modeB2DShape}
                modeBObject={modeB.modeBObject}
                modeBRetinaEnabled={modeB.modeBRetinaEnabled}
                onChangeViewMode={(nextView) => {
                  modeB.setModeBViewMode(nextView);
                  setBottomMenu(null);
                  if (nextView === '2d') {
                    modeB.setModeBRetinaEnabled(false);
                    setLowerRenderStatus({ ready: true });
                    if (isModeBEyeView) issueCamera('side-2d');
                    if (modeB.focalLengthCm <= 2.2) modeB.setFocalLengthCm(10);
                  } else {
                    setLowerRenderStatus({ ready: false });
                  }
                }}
                onChange2DShape={(shape) => {
                  setUDraft(null);
                  modeB.change2DShape(shape);
                }}
                onChangeObject={(kind) => {
                  setUDraft(null);
                  modeB.changeObject(kind);
                }}
                onToggleRetina={() => modeB.toggleRetina(() => issueCamera('side-2d'))}
              />
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
              <ModeBControlBarGroups
                modeBViewMode={modeB.modeBViewMode}
                modeB2DPlaying={modeB.modeB2DPlaying}
                modeB2DShowFullLocus={modeB.modeB2DShowFullLocus}
                modeBObject={modeB.modeBObject}
                focalLengthCm={modeB.focalLengthCm}
                minObjectDistanceCm={modeB.modeBMinU}
                sphereState={modeB.sphereState}
                sphereAvail={modeB.sphereAvail}
                openMenu={bottomMenu === 'sphere' ? bottomMenu : null}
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
            </>
          )}

          {labMode === 'mode-a' && (
            <ModeABottomControls
              state={modeA}
              derived={derivedA}
              dispatch={dispatchModeA}
              openMenu={
                bottomMenu === 'focal' || bottomMenu === 'screen' || bottomMenu === 'source-more'
                  ? bottomMenu
                  : null
              }
              onToggleMenu={toggleBottomMenu}
              onCloseMenu={() => setBottomMenu(null)}
              uDraft={uDraft}
              onChangeUDraft={setUDraft}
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
