import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { EYE_F_MAX_CM, EYE_F_MIN_CM, EYE_GLASSES_TO_H_CM } from '../domain/optics/humanEyeEngine';
import {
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
  EYE_VIEW_MAX_U_CM,
  EYE_VIEW_MIN_U_CM,
} from './convexLens/constants';
import {
  CONVEX_LENS_NOTES_TITLES,
  ConvexLensNotesContent,
  type ConvexLensLabTabId,
} from './convexLens/ConvexLensNotesContent';
import { EyeViewingControlBarSlice, EyeViewingTopToolbar } from './convexLens/EyeViewingPanels';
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
import { ModeBControlBarGroups, ModeBTopToolbar, type ModeBDropupId } from './convexLens/ModeBPanel';
import { ModeCSharedCanvas } from './convexLens/ModeCSharedCanvas';
import { buildInitialModeAStateFromUrl } from './convexLens/modes/bench/initModeAFromUrl';
import { ModeAStageView } from './convexLens/modes/bench/ModeAStageView';
import { EyeViewingStageView } from './convexLens/modes/eyeViewing/EyeViewingStageView';
import { SingleEyeStageView } from './convexLens/modes/singleEye/SingleEyeStageView';
import { ModeBStageView } from './convexLens/modes/solid3d/ModeBStageView';
import { SingleEyeControlBarSlice, SingleEyeTopToolbar } from './convexLens/SingleEyePanels';
import { StageQuickActionsBar } from './convexLens/StageQuickActionsBar';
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
  const mainPoseGetterRef = useRef<
    (() => { pos: [number, number, number]; target: [number, number, number] }) | null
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

  const modeC = useModeCState(initialModeConfig.eyeSub);

  const toggleBottomMenu = (id: Exclude<BottomMenuId, null>) =>
    setBottomMenu((cur) => (cur === id ? null : id));

  useEffect(() => {
    if (bottomMenu === null) return;
    const onDocPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (target?.closest?.(`[data-menu-id="${bottomMenu}"]`)) return;
      if (document.querySelector(`[data-menu-id="${bottomMenu}"]`)) {
        setBottomMenu(null);
        return;
      }
      if (!topBarRef.current?.contains(target) && !bottomBarRef.current?.contains(target)) {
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

  const getDefaultCameraPreset = (): LessonCameraPreset =>
    labMode === 'mode-c' ? (modeC.eyeSubMode === 'view-lens' ? 'eye-view-lens' : 'eye-lab') : 'side-2d';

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
    setUDraft(null);
    if (labMode === 'mode-c') {
      if (modeC.eyeSubMode === 'view-lens') {
        modeC.setEyeViewSourceKind('f-led');
        modeC.setEyeViewLensF(EYE_VIEW_DEFAULT_F_CM);
        modeC.setEyeViewLensX(0);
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
          : Math.round((1 / (1 + (modeC.eyeResult.retinalBlurRadiusCm / 0.04) ** 2)) * 100);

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
    screenMaterial: modeA.screenMaterial,
  });

  useSceneDirector('convex-lens', {
    getState: () => ({
      labMode,
      focalLengthCm: activeFocalLengthCm,
      objectDistanceCm: activeObjectDistanceCm,
      screenDistanceCm: labMode === 'mode-a' ? derivedA.effectiveScreenDistanceCm : activeImageDistanceCm,
      sourceKind: activeSourceKind,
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
          modeB.setObjectDistanceCm(Math.max(minU, Math.min(MAX_OBJECT_DISTANCE_CM, patch.objectDistanceCm)));
        }
        return;
      }
      if (labMode === 'mode-c') {
        if (modeC.eyeSubMode === 'view-lens') {
          if (typeof patch.focalLengthCm === 'number') {
            modeC.setEyeViewLensF(Math.max(5, Math.min(18, patch.focalLengthCm)));
          }
          if (typeof patch.objectDistanceCm === 'number') {
            modeC.setEyeViewObjU(Math.max(EYE_VIEW_MIN_U_CM, Math.min(EYE_VIEW_MAX_U_CM, patch.objectDistanceCm)));
          }
        } else {
          if (typeof patch.focalLengthCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_FOCAL_LENGTH',
              focalLengthCm: Math.max(EYE_F_MIN_CM, Math.min(EYE_F_MAX_CM, patch.focalLengthCm)),
            });
          }
          if (typeof patch.objectDistanceCm === 'number') {
            modeC.dispatchSingleEye({
              type: 'SET_OBJECT_TARGET',
              objectAtInfinity: false,
              objectDistCm: Math.max(10, Math.min(50, patch.objectDistanceCm)),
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
  });

  const activeLabTab: ConvexLensLabTabId =
    labMode === 'mode-c' ? (modeC.eyeSubMode === 'view-lens' ? 'eye-view' : 'eye-single') : labMode;

  const switchLabTab = (next: ConvexLensLabTabId) => {
    setBottomMenu(null);
    if (next !== activeLabTab) dispatchModeA({ type: 'CLEAR_GHOST' });
    setUDraft(null);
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
      if (modeB.modeBViewMode === '3d' && modeB.focalLengthCm <= 2.2) {
        issueCamera('mode-b-eye');
      } else {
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

  const handleEyeViewGlassesEnabled = (enabled: boolean) => {
    if (enabled && !modeC.eyeViewGlassesEnabled) {
      const minEyeX = Math.max(3.1, modeC.minGlassesGapCm + 1.4);
      const safeEyeX = Number(Math.max(minEyeX, Math.min(50, modeC.eyeViewEyeX)).toFixed(1));
      if (safeEyeX !== modeC.eyeViewEyeX) modeC.setEyeViewEyeX(safeEyeX);
      modeC.setEyeViewGlassesX(
        Number(Math.max(modeC.minGlassesGapCm, Math.min(safeEyeX - 1.4, safeEyeX - EYE_GLASSES_TO_H_CM)).toFixed(2)),
      );
    }
    modeC.setEyeViewGlassesEnabled(enabled);
  };

  const registerPoseApplier = (
    fn: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => {
    mainPoseApplierRef.current = fn;
  };
  const registerPoseGetter = (
    fn: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => {
    mainPoseGetterRef.current = fn;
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
              canSnapShadow={derivedA.canSnapShadow}
              canAutoFocusShadow={derivedA.canAutoFocusShadow}
              activeAutoFocusShadow={derivedA.activeAutoFocusShadow}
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
                setOccluderPanelCollapsed(false);
                dispatchModeA({ type: 'TOGGLE_OCCLUSION_PRESET', presetId });
              }}
              onChangeOccluderCardSize={(sizeCm) => dispatchModeA({ type: 'SET_OCCLUDER_CARD_SIZE', sizeCm })}
              onToggleSpatialSilhouette={() => dispatchModeA({ type: 'TOGGLE_SPATIAL_SILHOUETTE' })}
              onSnapShadow={() => dispatchModeA({ type: 'SNAP_SCREEN_TO_SHADOW' })}
              onToggleAutoFocusShadow={() => dispatchModeA({ type: 'TOGGLE_AUTO_FOCUS_SHADOW' })}
            />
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
              onChangeGlassesEnabled={handleEyeViewGlassesEnabled}
              onChangeGlassesFocalCm={modeC.setEyeViewGlassesFocalCm}
              onApplyPreset={(preset) => {
                const safeEyeX = Number(
                  Math.max(preset.glassesEnabled ? 3.1 : 3, Math.min(50, preset.eyeXCm)).toFixed(1),
                );
                modeC.setEyeViewLensX(0);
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
              <EyeViewingStageView modeC={modeC} />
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
            !modeA.reversibilitySplitView
          }
          candleProbeEnabled={modeA.candleProbeEnabled}
          showFrostedRearBtn={
            labMode === 'mode-a' && !modeA.screenRemoved && modeA.screenMaterial === 'frosted-glass'
          }
          onToggleCandleProbe={() =>
            dispatchModeA({ type: 'SET_CANDLE_PROBE_ENABLED', enabled: !modeA.candleProbeEnabled })
          }
          onFocusModeBEye={() => issueCamera('mode-b-eye')}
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
              eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
              eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
              eyeViewingResult={modeC.eyeViewingResult}
              onChangeSourceKind={modeC.setEyeViewSourceKind}
              onChangeGlassesEnabled={handleEyeViewGlassesEnabled}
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
                    setCameraCommand(null);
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
              benchRulerMode={benchRulerMode}
              onToggleBenchRulerMode={() =>
                setBenchRulerMode((m) => (m === 'centered' ? 'zero-to-100' : 'centered'))
              }
              openMenu={bottomMenu === 'screen' || bottomMenu === 'source-more' ? bottomMenu : null}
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
