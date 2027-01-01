import { useMemo, useRef, useState } from 'react';
import type { OpticalMaterialId } from '../domain/optics/snellThickLens';
import { ModeDCanvas, type ModeDCameraPreset } from '../render/optics/ModeDCanvas';
import type { AberrationPresetId } from '../render/optics/thickLensRig';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { buildPresetQueryString, readMergedUrlParams, readUrlEnum, readUrlNumber } from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { StageFrame } from '../ui/StageFrame';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { BAR_DIVIDER_STYLE } from './convexLens/constants';
import { ThickLensNotesContent } from './convexLens/ConvexLensNotesContent';
import {
  ThickLensControlBarGroups,
  ThickLensStatusBadge,
  ThickLensTopToolbar,
} from './convexLens/ThickLensPanel';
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
  const prevMaterialBeforeChromaticRef = useRef<OpticalMaterialId | null>(null);

  const issueCamera = (preset: ModeDCameraPreset) => {
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, preset });
  };

  const resetAll = () => {
    prevMaterialBeforeChromaticRef.current = null;
    resetModeD();
    issueCamera('thick-lens');
  };

  useLessonShortcuts({
    disabled: showNotes,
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
      const nextPreset =
        typeof patch.aberrationPreset === 'string'
          ? (patch.aberrationPreset as AberrationPresetId)
          : aberrationPreset;
      const nextStop =
        patch.thickLensStopSide === 'front' || patch.thickLensStopSide === 'rear'
          ? patch.thickLensStopSide
          : thickLensStopSide;
      if (typeof patch.aberrationPreset === 'string') {
        prevMaterialBeforeChromaticRef.current = null;
        setAberrationPreset(nextPreset);
      }
      if (typeof patch.thickLensMaterial === 'string') {
        prevMaterialBeforeChromaticRef.current = null;
        setThickLensMaterial(patch.thickLensMaterial as OpticalMaterialId);
      }
      if (typeof patch.thickLensRadiusCm === 'number') {
        setThickLensRadiusCm(patch.thickLensRadiusCm);
      }
      if (patch.thickLensStopSide === 'front' || patch.thickLensStopSide === 'rear') {
        setThickLensStopSide(nextStop);
      }
      const nextCam = getThickLensCameraPreset(nextPreset, nextStop);
      const prevCam = getThickLensCameraPreset(aberrationPreset, thickLensStopSide);
      if (nextCam !== prevCam) issueCamera(nextCam);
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
    getUrlQuery: () => buildPresetQueryString({
      aberration: aberrationPreset,
      material: thickLensMaterial,
      radius: thickLensRadiusCm,
      stop: thickLensStopSide,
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
          border: '1px solid var(--pvl-bar-border)',
          background: 'var(--pvl-bar-bg)',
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
              if (id === 'chromatic' && aberrationPreset !== 'chromatic') {
                prevMaterialBeforeChromaticRef.current = thickLensMaterial;
                setThickLensMaterial('N-SF11');
              } else if (id !== 'chromatic' && aberrationPreset === 'chromatic' && prevMaterialBeforeChromaticRef.current) {
                setThickLensMaterial(prevMaterialBeforeChromaticRef.current);
                prevMaterialBeforeChromaticRef.current = null;
              }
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
              border: '1px solid var(--pvl-control-border)',
              background: 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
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
              border: '1px solid var(--pvl-control-border)',
              background: 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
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
              border: '1px solid var(--accent)',
              background: 'var(--pvl-control-bg)',
              color: 'var(--accent)',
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
              border: '1px solid var(--pvl-control-border)',
              background: 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
            }}
          >
            {qualityLabel}
          </button>
          {mergedTopbar.merged && mergedTopbar.toggleTheme && (
            <button
              type="button"
              aria-pressed={mergedTopbar.isLightTheme}
              data-testid="theme-toggle"
              title="切换暗色实验棚 / 明亮教室高对比外观"
              onClick={mergedTopbar.toggleTheme}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: mergedTopbar.isLightTheme
                  ? '1px solid var(--pvl-control-active-border)'
                  : '1px solid var(--pvl-control-border)',
                background: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                color: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
                cursor: 'pointer',
                fontSize: 15.5,
                whiteSpace: 'nowrap',
              }}
            >
              {mergedTopbar.isLightTheme ? '暗色主题' : '明亮教室'}
            </button>
          )}
          {mergedTopbar.merged && mergedTopbar.toggleFullscreen && (
            <button
              type="button"
              aria-pressed={mergedTopbar.isFullscreen}
              onClick={mergedTopbar.toggleFullscreen}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: mergedTopbar.isFullscreen
                  ? '1px solid var(--pvl-control-active-border)'
                  : '1px solid var(--pvl-control-border)',
                background: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                color: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
                cursor: 'pointer',
                fontSize: 15.5,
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

        <div className="stage-boundary-hint">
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
            onSelectMaterial={(mat) => {
              prevMaterialBeforeChromaticRef.current = null;
              setThickLensMaterial(mat);
            }}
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
