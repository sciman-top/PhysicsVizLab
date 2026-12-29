import { useMemo, useRef, useState } from 'react';
import type { OpticalMaterialId } from '../domain/optics/snellThickLens';
import { ModeDCanvas, type ModeDCameraPreset } from '../render/optics/ModeDCanvas';
import type { AberrationPresetId } from '../render/optics/thickLensRig';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { readMergedUrlParams, readUrlEnum, readUrlNumber } from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { StageFrame } from '../ui/StageFrame';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { BAR_DIVIDER_STYLE } from './convexLens/constants';
import { ThickLensNotesContent } from './convexLens/ConvexLensNotesContent';
import { ThickLensStatusBadge } from './convexLens/ModeBCDStageOverlays';
import { ThickLensControlBarGroups, ThickLensTopToolbar } from './convexLens/ThickLensPanel';
import { useModeDState } from './convexLens/useModeDState';
import { presetEnum, presetNumber, validatePreset } from './presetValidation';

const ABERRATION_PRESETS = [
  'spherical',
  'chromatic',
  'coma',
  'astigmatism',
  'field-curvature',
  'distortion',
] as const satisfies readonly AberrationPresetId[];

const MATERIAL_IDS = ['N-BK7', 'N-SF11', 'PMMA'] as const satisfies readonly OpticalMaterialId[];
const STOP_SIDES = ['front', 'rear'] as const;

function getThickLensCameraPreset(
  preset: AberrationPresetId,
  stopSide: 'front' | 'rear',
): ModeDCameraPreset {
  if (preset === 'astigmatism') return 'thick-lens-astigmatism';
  if (preset === 'distortion' && stopSide === 'rear') return 'thick-lens-distortion-rear';
  return 'thick-lens';
}

export function ThickLensAberrationsLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const mergedTopbar = useMergedStandaloneTopbar();

  const initialAberration = useMemo(
    () => readUrlEnum(urlParams, 'aberration', ABERRATION_PRESETS, 'spherical'),
    [urlParams],
  );
  const initialMaterial = useMemo(
    () =>
      readUrlEnum(
        urlParams,
        'material',
        MATERIAL_IDS,
        initialAberration === 'chromatic' ? 'N-SF11' : 'N-BK7',
      ),
    [initialAberration, urlParams],
  );
  const initialRadiusCm = useMemo(
    () => readUrlNumber(urlParams, 'radius', 10, { min: 6.5, max: 20, step: 0.5 }),
    [urlParams],
  );
  const initialStopSide = useMemo(
    () => readUrlEnum(urlParams, 'stop', STOP_SIDES, 'front'),
    [urlParams],
  );

  const {
    aberrationPreset,
    setAberrationPreset,
    thickLensMaterial,
    setThickLensMaterial,
    thickLensRadiusCm,
    setThickLensRadiusCm,
    thickLensStopSide,
    setThickLensStopSide,
    thickLensTelemetry,
    resetModeD,
  } = useModeDState({
    aberrationPreset: initialAberration,
    materialId: initialMaterial,
    radiusCm: initialRadiusCm,
    stopSide: initialStopSide,
  });

  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode();
  const [renderStatus, setRenderStatus] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const [showNotes, setShowNotes] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<{ id: number; preset: ModeDCameraPreset } | null>(null);
  const camSeqRef = useRef(0);

  const issueCamera = (preset: ModeDCameraPreset) => {
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, preset });
  };

  const resetAll = () => {
    resetModeD();
    issueCamera('thick-lens');
  };

  useLessonShortcuts({
    onReset: resetAll,
  });

  useStageMetrics('thick-lens-aberrations', {
    aberrationPreset,
    thickLensMaterial,
    thickLensRadiusCm,
    thickLensStopSide,
    fEffCm: thickLensTelemetry.fEffCm,
    edgeThicknessCm: thickLensTelemetry.edgeThicknessCm,
  });

  useSceneDirector('thick-lens-aberrations', {
    getState: () => ({
      aberrationPreset,
      thickLensMaterial,
      thickLensRadiusCm,
      thickLensStopSide,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        aberrationPreset: presetEnum(ABERRATION_PRESETS),
        thickLensMaterial: presetEnum(MATERIAL_IDS),
        thickLensRadiusCm: presetNumber(6.5, 20),
        thickLensStopSide: presetEnum(STOP_SIDES),
      });
      if (typeof patch.aberrationPreset === 'string') {
        setAberrationPreset(patch.aberrationPreset as AberrationPresetId);
      }
      if (typeof patch.thickLensMaterial === 'string') {
        setThickLensMaterial(patch.thickLensMaterial as OpticalMaterialId);
      }
      if (typeof patch.thickLensRadiusCm === 'number') {
        setThickLensRadiusCm(patch.thickLensRadiusCm);
      }
      if (patch.thickLensStopSide === 'front' || patch.thickLensStopSide === 'rear') {
        setThickLensStopSide(patch.thickLensStopSide);
      }
    },
    reset: resetAll,
    setNormalizedProgress: (progress) => {
      const clamped = Math.max(0, Math.min(1, progress));
      setThickLensRadiusCm(Number((6.5 + clamped * (20 - 6.5)).toFixed(1)));
    },
    getReadyStatus: () => ({
      ready: renderStatus.ready && !renderStatus.error,
      error: renderStatus.error,
    }),
  });

  return (
    <div
      className="lesson-shell"
      style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, height: '100%', gap: 8 }}
    >
      <nav
        aria-label="厚透镜像差导航"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 12px',
          borderRadius: 12,
          border: '1px solid rgba(148, 163, 184, 0.2)',
          background: 'rgba(11, 21, 36, 0.94)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {mergedTopbar.merged && (
            <>
              <h1 className="standalone-title" style={{ marginRight: 4 }}>
                {mergedTopbar.title}
              </h1>
              <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
            </>
          )}
          <ThickLensTopToolbar
            aberrationPreset={aberrationPreset}
            onSelectAberration={(id) => {
              setAberrationPreset(id);
              if (id === 'chromatic') setThickLensMaterial('N-SF11');
              const nextCam = getThickLensCameraPreset(id, thickLensStopSide);
              const prevCam = getThickLensCameraPreset(aberrationPreset, thickLensStopSide);
              if (nextCam !== prevCam) issueCamera(nextCam);
            }}
          />
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => issueCamera(getThickLensCameraPreset(aberrationPreset, thickLensStopSide))}
            style={{
              minHeight: 38,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.38)',
              background: 'rgba(30,41,59,0.84)',
              color: '#f1f5f9',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            重置视角
          </button>
          <button
            type="button"
            onClick={resetAll}
            style={{
              minHeight: 38,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.38)',
              background: 'rgba(30,41,59,0.84)',
              color: '#f1f5f9',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            重置全部
          </button>
          <button
            type="button"
            onClick={() => setShowNotes(true)}
            style={{
              minHeight: 38,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(56,189,248,0.45)',
              background: 'rgba(14,116,144,0.28)',
              color: '#e0f2fe',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            原理说明
          </button>
          <button
            type="button"
            onClick={cycleQualityMode}
            title="点击切换渲染画质（自动 / 高 / 均衡 / 节能）"
            style={{
              minHeight: 38,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.38)',
              background: 'rgba(15,23,42,0.9)',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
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
                borderRadius: 8,
                border: mergedTopbar.isFullscreen
                  ? '1px solid #38bdf8'
                  : '1px solid rgba(148,163,184,0.38)',
                background: mergedTopbar.isFullscreen ? 'rgba(56,189,248,0.22)' : 'rgba(15,23,42,0.9)',
                color: mergedTopbar.isFullscreen ? '#f8fafc' : '#cbd5e1',
                cursor: 'pointer',
                fontSize: 15,
                whiteSpace: 'nowrap',
              }}
            >
              {mergedTopbar.isFullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </nav>

      <StageFrame watermark={isStandalone || watermark.visible}>
        <div style={{ position: 'absolute', inset: 0 }}>
          <ModeDCanvas
            aberrationPreset={aberrationPreset}
            thickLensMaterial={thickLensMaterial}
            thickLensRadiusCm={thickLensRadiusCm}
            thickLensStopSide={thickLensStopSide}
            qualityMode={qualityMode}
            cameraCommand={cameraCommand}
            onActiveTierChange={setActiveTier}
            onRenderStatusChange={setRenderStatus}
          />
        </div>

        {renderStatus.error && (
          <div className="webgl-context-banner" role="alert" style={{ zIndex: 40 }}>
            <span>{renderStatus.error}</span>
            <button type="button" onClick={() => window.location.reload()}>
              重新加载页面
            </button>
          </div>
        )}

        <ThickLensStatusBadge
          thickLensMaterial={thickLensMaterial}
          metricLabel={thickLensTelemetry.metricLabel}
          metricValue={thickLensTelemetry.metricValue}
          fEffCm={thickLensTelemetry.fEffCm}
          edgeThicknessCm={thickLensTelemetry.edgeThicknessCm}
        />

        <div
          style={{
            position: 'absolute',
            bottom: 12,
            left: 16,
            padding: '5px 12px',
            borderRadius: 8,
            background: 'rgba(15, 23, 42, 0.78)',
            border: '1px solid rgba(148, 163, 184, 0.25)',
            color: '#cbd5e1',
            fontSize: 15,
            pointerEvents: 'none',
            backdropFilter: 'blur(6px)',
          }}
        >
          左键旋转 · 右键平移 · 滚轮缩放
        </div>
      </StageFrame>

      <LessonControlBar ariaLabel="厚透镜像差控制栏">
        <div
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'nowrap', width: '100%' }}
        >
          <ThickLensControlBarGroups
            aberrationPreset={aberrationPreset}
            thickLensMaterial={thickLensMaterial}
            thickLensRadiusCm={thickLensRadiusCm}
            thickLensStopSide={thickLensStopSide}
            onSelectMaterial={setThickLensMaterial}
            onSelectStopSide={(side) => {
              setThickLensStopSide(side);
              if (aberrationPreset === 'distortion') {
                issueCamera(getThickLensCameraPreset('distortion', side));
              }
            }}
            onChangeRadiusCm={setThickLensRadiusCm}
          />
        </div>
      </LessonControlBar>

      <LessonNotesModal
        open={showNotes}
        onClose={() => setShowNotes(false)}
        titleId="thick-lens-aberrations-notes-title"
        title="厚透镜像差 · 真实球面折射与六类像差导学"
      >
        <ThickLensNotesContent />
      </LessonNotesModal>
    </div>
  );
}
