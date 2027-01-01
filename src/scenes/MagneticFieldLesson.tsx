import { useEffect, useMemo, useRef, useState } from 'react';
import {
  WMM2025_DEFAULT,
  computeWmmDipoleState,
  type MagneticSceneId,
} from '../domain/magneticField';
import {
  WMM2025_EPOCH,
  WMM2025_VALID_END,
  evaluateWmm2025Geodetic,
  findWmm2025DipPoles,
} from '../domain/wmm2025';
import {
  MagneticField3DCanvas,
  type MagneticCameraCommandType,
} from '../render/MagneticField3DCanvas';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlEnum,
} from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Sym, Vec } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { presetBoolean, presetEnum, validatePreset } from './presetValidation';

const SCENE_IDS = ['bar', 'horseshoe', 'earth'] as const;

const SCENE_LABELS: Record<MagneticSceneId, string> = {
  bar: '条形磁体',
  horseshoe: '蹄形磁体',
  earth: '地球磁场',
};

export function MagneticFieldLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();

  const [sceneId, setSceneId] = useState<MagneticSceneId>(() =>
    readUrlEnum(urlParams, 'magnet', SCENE_IDS, readUrlEnum(urlParams, 'scene', SCENE_IDS, 'bar')),
  );
  const [translucent, setTranslucent] = useState(() => readUrlBoolean(urlParams, 'xray', false));
  const [section2d, setSection2d] = useState(
    () =>
      readUrlEnum(urlParams, 'magnet', SCENE_IDS, readUrlEnum(urlParams, 'scene', SCENE_IDS, 'bar')) !== 'earth' &&
      readUrlBoolean(urlParams, 'section2d', false),
  );
  const [showCompass, setShowCompass] = useState(() => readUrlBoolean(urlParams, 'compass', false));
  const [compassMode, setCompassMode] = useState<'3d' | 'horizontal'>(() =>
    readUrlEnum(urlParams, 'compassMode', ['3d', 'horizontal'] as const, 'horizontal'),
  );
  const [showFieldLines, setShowFieldLines] = useState(() => readUrlBoolean(urlParams, 'lines', false));
  const [showDirectionPulses, setShowDirectionPulses] = useState(true);
  const [showEarthLabels, setShowEarthLabels] = useState(() => readUrlBoolean(urlParams, 'labels', false));
  const [playing, setPlaying] = useState(true);
  const [showNotes, setShowNotes] = useState(false);
  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');

  const [renderStatus, setRenderStatus] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{ id: number; type: MagneticCameraCommandType } | null>(null);
  const camSeqRef = useRef(0);

  // Built-in 360° video recording state
  const [recordingActive, setRecordingActive] = useState(false);
  const [recordingProgress, setRecordingProgress] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Single-source offline NOAA/BGS WMM2025 12th-degree model (zero network requests, zero 1st/12th-order drift)
  const today = useMemo(() => new Date(), []);
  const earthDipole = useMemo(
    () => computeWmmDipoleState(today, WMM2025_DEFAULT),
    [today],
  );
  const earthDipPoles = useMemo(
    () => findWmm2025DipPoles(earthDipole.decimalYear),
    [earthDipole.decimalYear],
  );
  const citySamples = useMemo(() => {
    const yr = earthDipole.decimalYear;
    const fmt = (lat: number, lon: number) => {
      const el = evaluateWmm2025Geodetic(lat, lon, 0, yr);
      return {
        dec: `${Math.abs(el.declinationDeg).toFixed(1)}°${el.declinationDeg < 0 ? 'W' : 'E'}`,
        inc: `${Math.round(el.inclinationDeg)}°`,
      };
    };
    return {
      beijing: fmt(39.9, 116.4),
      shanghai: fmt(31.2, 121.5),
      guangzhou: fmt(23.1, 113.3),
    };
  }, [earthDipole.decimalYear]);

  const todayLabel = useMemo(() => {
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, [today]);

  const issueCameraCommand = (type: MagneticCameraCommandType) => {
    if ((type === 'top' || type === 'bottom') && section2d) {
      setSection2d(false);
    }
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, type });
  };

  const switchScene = (next: MagneticSceneId) => {
    if (recordingActive) {
      setRecordingActive(false);
    }
    setCameraCommand(null);
    setSceneId(next);
    if (next === 'earth') {
      setSection2d(false);
    }
  };

  const toggleSection2d = () => {
    const next = !section2d;
    setSection2d(next);
    if (!next) {
      issueCameraCommand('reset');
    }
  };

  const reset = () => {
    // Restore camera position, orientation, and zoom, and exit 2D section view if active.
    setSection2d(false);
    issueCameraCommand('reset');
  };

  const hasActiveMotion = sceneId === 'earth' || (showFieldLines && showDirectionPulses);

  useLessonShortcuts({
    disabled: showNotes || recordingActive,
    onTogglePlay: () => { if (hasActiveMotion) setPlaying((v) => !v); },
    onReset: reset,
  });

  useStageMetrics('magnetic-field', {
    scene: sceneId,
    translucent,
    section2d,
    show_field_lines: showFieldLines,
    show_direction_pulses: showDirectionPulses,
    show_compass: showCompass,
    compass_mode: compassMode,
    show_earth_labels: showEarthLabels,
    playing,
  });

  useSceneDirector('magnetic-field', {
    getState: () => ({
      scene: sceneId,
      translucent,
      section2d,
      showFieldLines,
      showDirectionPulses,
      showCompass,
      compassMode,
      showEarthLabels,
      playing,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        scene: presetEnum(SCENE_IDS),
        translucent: presetBoolean,
        section2d: presetBoolean,
        showFieldLines: presetBoolean,
        showDirectionPulses: presetBoolean,
        showCompass: presetBoolean,
        compassMode: presetEnum(['3d', 'horizontal'] as const),
        showEarthLabels: presetBoolean,
        playing: presetBoolean,
      });
      const effectiveScene = typeof patch.scene === 'string' ? (patch.scene as MagneticSceneId) : sceneId;
      if (typeof patch.scene === 'string') switchScene(effectiveScene);
      if (typeof patch.translucent === 'boolean') setTranslucent(patch.translucent);
      if (effectiveScene === 'earth') {
        setSection2d(false);
      } else if (typeof patch.section2d === 'boolean') {
        if (section2d && !patch.section2d && effectiveScene === sceneId) {
          issueCameraCommand('reset');
        }
        setSection2d(patch.section2d);
      }
      if (typeof patch.showFieldLines === 'boolean') setShowFieldLines(patch.showFieldLines);
      if (typeof patch.showDirectionPulses === 'boolean') setShowDirectionPulses(patch.showDirectionPulses);
      if (typeof patch.showCompass === 'boolean') setShowCompass(patch.showCompass);
      if (patch.compassMode === '3d' || patch.compassMode === 'horizontal') setCompassMode(patch.compassMode);
      if (typeof patch.showEarthLabels === 'boolean') setShowEarthLabels(patch.showEarthLabels);
      if (typeof patch.playing === 'boolean') setPlaying(patch.playing);
    },
    reset,
    togglePlay: () => setPlaying((v) => !v),
    setNormalizedProgress: () => {},
    getReadyStatus: () => ({ ...renderStatus, detail: `magnetic-field-3d-${sceneId}` }),
    getUrlQuery: () => buildPresetQueryString({
      magnet: sceneId,
      xray: translucent,
      section2d: sceneId !== 'earth' ? section2d : false,
      lines: showFieldLines,
      compass: showCompass,
      compassMode,
      labels: showEarthLabels,
    }),
  });

  const phaseHint =
    sceneId === 'bar'
      ? translucent
        ? '条形磁体透视 · 外部 N→S，内部 S→N 形成闭合曲线'
        : section2d
          ? '条形磁体 2D 剖面 · 衔接铁屑实验抽象出的平面磁感线'
          : '条形磁体磁场 · 两极最密集，外部由 N 极指向 S 极'
      : sceneId === 'horseshoe'
        ? translucent
          ? '蹄形磁体透视 · 统一电流环求解，内部磁感线由 S 极经 U 弯回到 N 极闭合'
          : section2d
            ? '蹄形磁体 2D 剖面 · 两极中央方向近似平行（中心小区域近似匀强），边缘存在弯曲'
            : '蹄形磁体磁场 · 两极中央方向近似平行（N→S，中心近似匀强），边缘存在弯曲'
        : translucent
          ? '地球磁场透视 · 类比等效磁偶极子（非真实大磁铁，外部为 WMM2025 12 阶球谐）'
          : '地球磁场 · WMM2025 完整 12 阶球谐（地磁 S 极在地理北极附近）';

  return (
    <article className="lesson-page standalone-lesson">
      <section className="lesson-grid motor-layout">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div
            className="motor-stage"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              overflow: 'hidden',
              gridTemplateRows: 'minmax(0, 1fr)',
            }}
          >
            <MagneticField3DCanvas
              sceneId={sceneId}
              translucent={translucent}
              section2d={section2d}
              showCompass={showCompass}
              compassMode={compassMode}
              showFieldLines={showFieldLines}
              showDirectionPulses={showDirectionPulses}
              showEarthLabels={showEarthLabels}
              playing={playing}
              qualityMode={qualityMode}
              earthDipole={earthDipole}
              cameraCommand={cameraCommand}
              recordingActive={recordingActive}
              onRecordingProgress={setRecordingProgress}
              onRecordingFinished={(res) => {
                setRecordingActive(false);
                setRecordingProgress(0);
                if (toastTimerRef.current !== null) {
                  window.clearTimeout(toastTimerRef.current);
                }
                setToastMessage(res.message);
                toastTimerRef.current = window.setTimeout(() => {
                  toastTimerRef.current = null;
                  setToastMessage(null);
                }, 4200);
              }}
              onQualityTierChange={setActiveTier}
              onRenderStatusChange={setRenderStatus}
            />

            {/* Top-left pedagogical phase pill */}
            <div className="stage-phase-hint" data-testid="magnetic-phase-hint">
              {phaseHint}
            </div>

            {/* Top-right subtle WMM2025 real-time geomagnetic axis readout (Earth scene only) */}
            {sceneId === 'earth' && (
              <div className="stage-readout-card" data-testid="wmm-readout">
                <div className="readout-title">WMM2025 12 阶 · {todayLabel}</div>
                <div>北磁倾极 {earthDipPoles.northDipLatDeg.toFixed(1)}°N, {Math.abs(earthDipPoles.northDipLonDeg).toFixed(1)}°{earthDipPoles.northDipLonDeg >= 0 ? 'E' : 'W'}</div>
                <div className="readout-sub">内置 WMM2025（12 阶离线 · {WMM2025_EPOCH}–{WMM2025_VALID_END}）</div>
              </div>
            )}

            {/* Recording toast */}
            {toastMessage && (
              <div role="status" className="stage-toast">
                {toastMessage}
              </div>
            )}

            {/* Bottom-left scientific boundary micro-note */}
            <div className="stage-boundary-hint" data-testid="magnetic-boundary-hint">
              {sceneId === 'earth'
                ? showCompass && compassMode === 'horizontal'
                  ? '水平指南针响应当地地表水平磁场 · 东亚偏西由高阶非偶极场决定（并非直指北磁倾极）· 拖动可测北京/广州偏角'
                  : 'WMM2025 12 阶球谐 · 东亚偏西由高阶非偶极场决定（并非直指磁倾极）· 光点仅示方向 · 双击回中国视角'
                : showFieldLines && showDirectionPulses
                  ? '光点仅表征磁感线方向（不表示磁场流动）· 铁屑仅示线形不示方向 · 疏密与亮度为定性参考 · 双击回正'
                  : '铁屑与无光点磁感线仅示线形不示方向 · 疏密与亮度为定性参考 · 双击回正'}
            </div>
          </div>
        </StageFrame>

        <LessonControlBar className="standalone-bar motor-bar">
          {/* Scene Switcher */}
          <div className="standalone-group standalone-group-boxed" role="group" aria-label="磁场场景切换">
            {SCENE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                disabled={recordingActive}
                aria-pressed={sceneId === id}
                className={sceneId === id ? 'primary-action' : 'secondary-action'}
                onClick={() => switchScene(id)}
              >
                {SCENE_LABELS[id]}
              </button>
            ))}
            <span className="standalone-divider" aria-hidden="true" />
            <button
              type="button"
              aria-pressed={showFieldLines}
              className={showFieldLines ? 'primary-action' : 'secondary-action'}
              onClick={() => setShowFieldLines((v) => !v)}
              title={
                sceneId === 'earth'
                  ? '显示或隐藏地球磁感线与红蓝磁极柱'
                  : '显示或隐藏磁感线'
              }
            >
              磁感线
            </button>
            <button
              type="button"
              disabled={!showFieldLines}
              aria-pressed={showFieldLines && showDirectionPulses}
              className={showFieldLines && showDirectionPulses ? 'primary-action' : 'secondary-action'}
              onClick={() => setShowDirectionPulses((v) => !v)}
              title={
                showFieldLines
                  ? '开关方向光点：关闭后仅显示静态无方向线形（类比铁屑分布，便于课堂提问磁场方向）'
                  : '请先开启「磁感线」后再切换方向光点'
              }
            >
              方向光点
            </button>
          </div>

          {/* Pedagogical Tools */}
          <div className="standalone-group standalone-group-boxed" role="group" aria-label="教学工具">
            <button
              type="button"
              aria-pressed={translucent}
              className={translucent ? 'primary-action' : 'secondary-action'}
              onClick={() => setTranslucent((v) => !v)}
              title={
                sceneId === 'earth'
                  ? '半透明透视地球内部，显示倾斜等效大条形磁体与内部 S→N 闭合磁感线'
                  : '半透明透视磁体内部，观察 S→N 闭合磁感线'
              }
            >
              透视
            </button>
            {sceneId !== 'earth' ? (
              <>
                <button
                  type="button"
                  disabled={recordingActive}
                  aria-pressed={section2d}
                  className={section2d ? 'primary-action' : 'secondary-action'}
                  onClick={toggleSection2d}
                  title="切换 XY 平面 2D 剖面视图与 3D 自由视角"
                >
                  2D 剖面
                </button>
                <button
                  type="button"
                  disabled={recordingActive}
                  className="secondary-action"
                  onClick={reset}
                >
                  复位
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={recordingActive}
                  className="secondary-action"
                  onClick={() => issueCameraCommand('top')}
                  title="一键平滑俯视北极与地磁 S 极"
                >
                  北极
                </button>
                <button
                  type="button"
                  disabled={recordingActive}
                  className="secondary-action"
                  onClick={() => issueCameraCommand('bottom')}
                  title="一键平滑仰视南极与地磁 N 极"
                >
                  南极
                </button>
                <button
                  type="button"
                  disabled={recordingActive}
                  className="secondary-action"
                  onClick={reset}
                >
                  复位
                </button>
                <button
                  type="button"
                  aria-pressed={showEarthLabels}
                  className={showEarthLabels ? 'primary-action' : 'secondary-action'}
                  onClick={() => setShowEarthLabels((v) => !v)}
                  title="开关地理南北极与地磁南北极标注"
                >
                  标注
                </button>
              </>
            )}

            <button
              type="button"
              aria-pressed={showCompass}
              className={showCompass ? 'primary-action' : 'secondary-action'}
              onClick={() => setShowCompass((v) => !v)}
              title="开关可自由拖拽的小磁针探针"
            >
              小磁针
            </button>
            {sceneId === 'earth' && (
              <div
                className="standalone-segmented"
                role="group"
                aria-label="地磁小磁针模式"
              >
                <button
                  type="button"
                  disabled={!showCompass}
                  aria-pressed={compassMode === 'horizontal'}
                  className={compassMode === 'horizontal' ? 'primary-action' : 'secondary-action'}
                  onClick={() => setCompassMode('horizontal')}
                  title="水平指南针（仅响应地表水平磁场分量）"
                >
                  水平指南针
                </button>
                <button
                  type="button"
                  disabled={!showCompass}
                  aria-pressed={compassMode === '3d'}
                  className={compassMode === '3d' ? 'primary-action' : 'secondary-action'}
                  onClick={() => setCompassMode('3d')}
                  title="3D 自由磁针（含磁倾角）"
                >
                  3D 磁针
                </button>
              </div>
            )}
          </div>

          {/* Playback, 360° Record, Quality, Notes */}
          <div className="standalone-group standalone-group-boxed" role="group" aria-label="播放与录屏控制">
            <button
              type="button"
              disabled={!hasActiveMotion || recordingActive}
              aria-pressed={hasActiveMotion && playing}
              className="secondary-action"
              onClick={() => setPlaying((v) => !v)}
              title={
                recordingActive
                  ? '360° 录屏进行中，暂停/播放已锁定'
                  : hasActiveMotion
                    ? '播放或暂停动画（快捷键 Space）'
                    : '请先开启「磁感线」与「方向光点」后再控制动画播放'
              }
            >
              {hasActiveMotion && playing ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              aria-pressed={recordingActive}
              className={recordingActive ? 'primary-action' : 'secondary-action'}
              onClick={() => setRecordingActive((v) => !v)}
              title="自动平滑环绕 360° 并录制导出高清视频（方便插入 PPT）"
            >
              {recordingActive ? `录制中 ${Math.round(recordingProgress * 100)}%` : '360° 录屏'}
            </button>
            <button
              type="button"
              disabled={recordingActive}
              className="secondary-action"
              onClick={cycleQualityMode}
              title={
                recordingActive
                  ? '360° 录屏期间已锁定高清画质'
                  : '切换画质档位：自动 / 高清录屏极清档 / 教室核显流畅档'
              }
            >
              {qualityLabel}
            </button>
            <button type="button" className="standalone-info-btn" onClick={() => setShowNotes(true)}>
              原理说明
            </button>
          </div>
        </LessonControlBar>
      </section>

      <LessonNotesModal
        open={showNotes}
        titleId="magnetic-field-notes-title"
        title="磁场与磁感线 · 课堂教学要点"
        onClose={() => setShowNotes(false)}
      >
        <h4>一、课堂核心结论（必懂要点）</h4>
        <ul>
          <li><strong>假想闭合曲线</strong>：磁感线是为形象描述磁场而引入的模型，不是真实存在的线，且空间中任意两条磁感线永不相交。</li>
          <li><strong>外 N→S，内 S→N</strong>：磁体外部磁感线由 <Sym>N</Sym> 极出发回到 <Sym>S</Sym> 极；开启「透视」可见内部由 <Sym>S</Sym> 极回到 <Sym>N</Sym> 极，构成完整闭合回路。</li>
          <li><strong>方向与强弱</strong>：空间某点小磁针静止时 <Sym>N</Sym> 极所指方向即该点磁场（<Vec tone="field">B</Vec>）的切线方向；磁感线越密集处磁场越强。</li>
          <li><strong>铁屑实验辨析</strong>：撒铁屑只能显示磁感线的<strong>形状与疏密</strong>，<strong>不能直接显示方向</strong>；开启磁感线后可随时关闭「方向光点」用于课堂提问方向判定。</li>
        </ul>

        <h4>二、条形磁体与蹄形磁体</h4>
        <ul>
          <li><strong>条形磁体</strong>：两极端面附近磁感线最密集（磁场最强），开启「透视」后可将小磁针直接拖入磁体内部探测内部 <Sym>S</Sym>→<Sym>N</Sym> 方向。</li>
          <li><strong>蹄形磁体</strong>：两极开口<strong>中央区域磁场方向近似平行</strong>（中心小区域近似匀强，注意方向平行不代表整个气隙场强处处严格相等），靠近开口与 U 形弯处存在明显边缘弯曲。</li>
        </ul>

        <h4>三、地球磁场与磁偏角</h4>
        <ul>
          <li><strong>地理极与地磁极相反</strong>：地理北极附近是<strong>地磁 <Sym>S</Sym> 极</strong>，地理南极附近是<strong>地磁 <Sym>N</Sym> 极</strong>，所以地表外部磁感线大致由南指向北。</li>
          <li><strong>重要防迷思</strong>：地球内部<strong>并不是真的有一块固体大条形磁体</strong>；透视中的红蓝磁体与内部闭合线仅为教学类比，真实地磁场主要源自液态外核导电流体的运动（地球发电机效应）。</li>
          <li><strong>磁偏角与磁倾极</strong>：当前日期下 WMM2025 估算北磁倾极约 {earthDipPoles.northDipLatDeg.toFixed(1)}°N, {Math.abs(earthDipPoles.northDipLonDeg).toFixed(1)}°{earthDipPoles.northDipLonDeg >= 0 ? 'E' : 'W'}，南磁倾极约 {Math.abs(earthDipPoles.southDipLatDeg).toFixed(1)}°S, {Math.abs(earthDipPoles.southDipLonDeg).toFixed(1)}°{earthDipPoles.southDipLonDeg >= 0 ? 'E' : 'W'}（南北磁倾极不对跖）；中国东部（北京约 {citySamples.beijing.dec}、上海约 {citySamples.shanghai.dec}、广州约 {citySamples.guangzhou.dec}）磁偏角偏西，是因为<strong>高阶非偶极磁场扭曲了当地水平磁场方向</strong>，指南针并非简单连向固定极点。</li>
          <li><strong>水平指南针 vs 3D 磁针</strong>：默认「水平指南针」贴近地表响应当地地表水平磁场分量（对应日常指南针，打开即位于中国中东部偏西区）；切换「3D 磁针」则按真实空间位置采样三维总磁场 <Vec tone="field">B</Vec>，可观察磁倾角（北京地表约 {citySamples.beijing.inc} 斜向下扎入地面）并与 3D 磁感线切线一致。</li>
        </ul>

        <h4>四、模型简化与科学边界（教师备课参考）</h4>
        <ul>
          <li><strong>视觉编码与布线边界</strong>：磁感线形状由底层物理模型数值积分决定，线条数量与初始分布经教学展示设计，因此疏密与颜色亮度仅作定性参考（不代表精确磁通量或特斯拉数值）；流动光点仅用于指示方向，<strong>不表示静态磁场在流动</strong>；小磁针偏转采用平滑过阻尼插值，不模拟真实惯性振荡。</li>
          <li><strong>条形/蹄形求解模型</strong>：内外全空间统一采用等效闭合矩形束缚电流环 Biot–Savart 模型与 RK4 数值积分（∇·<Vec tone="field">B</Vec> = 0）；蹄形直臂采用渐增束缚电流经验权重以贴近铁磁体跨气隙分布；条形近轴远延线在视域边界平滑淡出，不代表磁感线存在端点。</li>
          <li><strong>WMM2025 适用范围</strong>：地球外部磁感线、小磁针与城市偏角共用内置离线 NOAA/BGS WMM2025 12 阶球谐模型（官方导航适用高度 −1～850 km、有效期 {WMM2025_EPOCH}–{WMM2025_VALID_END}）；延伸至约 3.45 倍地球半径展示的是不含太阳风与外磁层扰动的纯内源主磁场势场外推；地球内部仅示意部分主闭合回路，探针仅在球外探测。</li>
        </ul>
      </LessonNotesModal>
    </article>
  );
}
