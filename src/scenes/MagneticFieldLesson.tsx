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
  const urlParams = readMergedUrlParams();
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();

  const [sceneId, setSceneId] = useState<MagneticSceneId>(() =>
    readUrlEnum(urlParams, 'scene', SCENE_IDS, 'bar'),
  );
  const [translucent, setTranslucent] = useState(() => readUrlBoolean(urlParams, 'xray', false));
  const [section2d, setSection2d] = useState(
    () =>
      readUrlEnum(urlParams, 'scene', SCENE_IDS, 'bar') !== 'earth' &&
      readUrlBoolean(urlParams, 'section2d', false),
  );
  const [showCompass, setShowCompass] = useState(() => readUrlBoolean(urlParams, 'compass', false));
  const [compassMode, setCompassMode] = useState<'3d' | 'horizontal'>('horizontal');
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

  const reset = () => {
    // Restore camera position, orientation, and zoom, and exit 2D section view if active.
    setSection2d(false);
    issueCameraCommand('reset');
  };

  useLessonShortcuts({
    disabled: showNotes,
    onTogglePlay: () => setPlaying((v) => !v),
  });

  useStageMetrics('magnetic-field', {
    scene: sceneId,
    translucent,
    section2d,
    show_compass: showCompass,
    show_earth_labels: showEarthLabels,
    playing,
  });

  useSceneDirector('magnetic-field', {
    getState: () => ({
      scene: sceneId,
      translucent,
      section2d,
      showCompass,
      showEarthLabels,
      playing,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        scene: presetEnum(SCENE_IDS),
        translucent: presetBoolean,
        section2d: presetBoolean,
        showCompass: presetBoolean,
        showEarthLabels: presetBoolean,
        playing: presetBoolean,
      });
      const effectiveScene = typeof patch.scene === 'string' ? (patch.scene as MagneticSceneId) : sceneId;
      if (typeof patch.scene === 'string') switchScene(effectiveScene);
      if (typeof patch.translucent === 'boolean') setTranslucent(patch.translucent);
      if (effectiveScene === 'earth') {
        setSection2d(false);
      } else if (typeof patch.section2d === 'boolean') {
        setSection2d(patch.section2d);
      }
      if (typeof patch.showCompass === 'boolean') setShowCompass(patch.showCompass);
      if (typeof patch.showEarthLabels === 'boolean') setShowEarthLabels(patch.showEarthLabels);
      if (typeof patch.playing === 'boolean') setPlaying(patch.playing);
    },
    reset,
    togglePlay: () => setPlaying((v) => !v),
    stepClock: () => {},
    setNormalizedProgress: () => {},
    getReadyStatus: () => ({ ...renderStatus, detail: `magnetic-field-3d-${sceneId}` }),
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
            <div
              data-testid="magnetic-phase-hint"
              style={{
                position: 'absolute',
                top: 16,
                left: 18,
                padding: '7px 14px',
                borderRadius: 999,
                background: 'rgba(8, 17, 30, 0.78)',
                border: '1px solid rgba(148, 163, 184, 0.28)',
                color: '#f1f5f9',
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: '0.01em',
                pointerEvents: 'none',
                backdropFilter: 'blur(6px)',
              }}
            >
              {phaseHint}
            </div>

            {/* Top-right subtle WMM2025 real-time geomagnetic axis readout (Earth scene only) */}
            {sceneId === 'earth' && (
              <div
                data-testid="wmm-readout"
                style={{
                  position: 'absolute',
                  top: 16,
                  right: 18,
                  padding: '8px 13px',
                  borderRadius: 12,
                  background: 'rgba(8, 17, 30, 0.76)',
                  border: '1px solid rgba(56, 189, 248, 0.32)',
                  color: '#e2e8f0',
                  fontSize: 12,
                  lineHeight: 1.55,
                  pointerEvents: 'none',
                  backdropFilter: 'blur(6px)',
                  textAlign: 'right',
                }}
              >
                <div style={{ fontWeight: 600, color: '#7dd3fc' }}>
                  WMM2025 12 阶 · {todayLabel}
                </div>
                <div>
                  北磁倾极 {earthDipPoles.northDipLatDeg.toFixed(1)}°N, {Math.abs(earthDipPoles.northDipLonDeg).toFixed(1)}°{earthDipPoles.northDipLonDeg >= 0 ? 'E' : 'W'}
                </div>
                <div style={{ fontSize: 11, opacity: 0.76 }}>
                  内置 WMM2025（12 阶离线 · {WMM2025_EPOCH}–{WMM2025_VALID_END}）
                </div>
              </div>
            )}

            {/* Recording toast */}
            {toastMessage && (
              <div
                role="status"
                style={{
                  position: 'absolute',
                  bottom: 52,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '7px 16px',
                  borderRadius: 999,
                  background: 'rgba(15, 23, 42, 0.9)',
                  border: '1px solid rgba(56, 189, 248, 0.45)',
                  color: '#f8fafc',
                  fontSize: 13,
                  fontWeight: 600,
                  pointerEvents: 'none',
                  zIndex: 12,
                }}
              >
                {toastMessage}
              </div>
            )}

            {/* Bottom-left scientific boundary micro-note */}
            <div className="stage-boundary-hint" data-testid="magnetic-boundary-hint">
              {sceneId === 'earth'
                ? showCompass && compassMode === 'horizontal'
                  ? '水平指南针响应当地地表水平磁场 · 东亚偏西由高阶非偶极场决定（并非直指北磁倾极）· 拖动可测北京/广州偏角'
                  : 'WMM2025 12 阶球谐 · 东亚偏西由高阶非偶极场决定（并非直指磁倾极）· 光点仅示方向 · 双击回中国视角'
                : '光点仅表征磁感线方向（不表示磁场流动）· 铁屑仅示线形不示方向 · 疏密与亮度为定性参考 · 双击回正'}
            </div>
          </div>
        </StageFrame>

        <LessonControlBar className="standalone-bar motor-bar">
          {/* Scene Switcher */}
          <div className="standalone-group" role="group" aria-label="磁场场景切换">
            {SCENE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                disabled={recordingActive}
                className={sceneId === id ? 'primary-action' : 'secondary-action'}
                style={recordingActive ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                onClick={() => switchScene(id)}
              >
                {SCENE_LABELS[id]}
              </button>
            ))}
            <button
              type="button"
              className={showFieldLines ? 'primary-action' : 'secondary-action'}
              onClick={() => setShowFieldLines((v) => !v)}
              title={
                sceneId === 'earth'
                  ? '显示或隐藏地球磁感线与红蓝磁极柱'
                  : '显示或隐藏磁感线'
              }
            >
              {showFieldLines ? '磁感线：开' : '磁感线：关'}
            </button>
            {showFieldLines && (
              <button
                type="button"
                className={showDirectionPulses ? 'primary-action' : 'secondary-action'}
                onClick={() => setShowDirectionPulses((v) => !v)}
                title="开关方向光点：关闭后仅显示静态无方向线形（类比铁屑分布，便于课堂提问磁场方向）"
              >
                {showDirectionPulses ? '方向光点：开' : '方向光点：关'}
              </button>
            )}
          </div>

          {/* Pedagogical Tools */}
          <div className="standalone-group" role="group" aria-label="教学工具">
            <button
              type="button"
              className={translucent ? 'primary-action' : 'secondary-action'}
              onClick={() => setTranslucent((v) => !v)}
              title={
                sceneId === 'earth'
                  ? '半透明透视地球内部，显示倾斜等效大条形磁体与内部 S→N 闭合磁感线'
                  : '半透明透视磁体内部，观察 S→N 闭合磁感线'
              }
            >
              {translucent ? '透视：开' : '透视'}
            </button>
            {sceneId !== 'earth' ? (
              <>
                <button type="button" className="secondary-action" onClick={reset}>
                  复位
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => issueCameraCommand('top')}
                  title="一键平滑俯视北极与地磁 S 极"
                >
                  北极
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  onClick={() => issueCameraCommand('bottom')}
                  title="一键平滑仰视南极与地磁 N 极"
                >
                  南极
                </button>
                <button type="button" className="secondary-action" onClick={reset}>
                  复位
                </button>
                <button
                  type="button"
                  className={showEarthLabels ? 'primary-action' : 'secondary-action'}
                  onClick={() => setShowEarthLabels((v) => !v)}
                  title="开关地理南北极与地磁南北极标注"
                >
                  {showEarthLabels ? '标注：开' : '标注'}
                </button>
              </>
            )}

            <button
              type="button"
              className={showCompass ? 'primary-action' : 'secondary-action'}
              onClick={() => setShowCompass((v) => !v)}
              title="开关可自由拖拽的小磁针探针"
            >
              {showCompass ? '小磁针：开' : '小磁针'}
            </button>
            {sceneId === 'earth' && showCompass && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => setCompassMode((m) => (m === '3d' ? 'horizontal' : '3d'))}
                title="切换 3D 自由磁针（含磁倾角）与水平指南针（仅响应水平磁场分量）"
              >
                {compassMode === '3d' ? '3D 磁针' : '水平指南针'}
              </button>
            )}
          </div>

          {/* Playback, 360° Record, Quality, Notes */}
          <div className="standalone-group">
            <button type="button" className="secondary-action" onClick={() => setPlaying((v) => !v)}>
              {playing ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              className={recordingActive ? 'primary-action' : 'secondary-action'}
              onClick={() => setRecordingActive((v) => !v)}
              title="自动平滑环绕 360° 并录制导出高清视频（方便插入 PPT）"
            >
              {recordingActive ? `录制中 ${Math.round(recordingProgress * 100)}%` : '360° 录屏'}
            </button>
            <button
              type="button"
              className="secondary-action"
              onClick={cycleQualityMode}
              title="切换画质档位：自动 / 高清录屏极清档 / 教室核显流畅档"
            >
              {qualityLabel}
            </button>
            <button type="button" className="secondary-action" onClick={() => setShowNotes(true)}>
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
