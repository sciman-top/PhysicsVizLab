import { useMemo, useRef, useState } from 'react';
import { type MotorMode } from '../domain/dc-motor';
import { Motor3DCanvas, type MotorStepRequest } from '../render/Motor3DCanvas';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlEnum,
  readUrlNumber,
} from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Var, Vec } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

const MODE_LABELS: Record<MotorMode, string> = {
  basic: '无换向器',
  manual_swap: '换接演示',
  commutator: '有换向器',
};

const MODE_TITLES: Record<MotorMode, string> = {
  basic: '无换向器：线圈越过平衡位置后电流不反向，来回摆动并停在平衡位置附近',
  manual_swap: '人工换接的自动示意：每次越过平衡位置时动画自动演示对调外接导线',
  commutator: '有换向器：两个铜半环与电刷配合实现周期性自动换向与持续转动',
};

const MOTOR_MODES = ['basic', 'manual_swap', 'commutator'] as const;

const DEFAULT_PHASE_HINTS: Record<MotorMode, string> = {
  basic: '无换向器 · 过平衡位置后力矩反向，线圈往复摆动',
  manual_swap: '换接演示 · 过平衡位置自动对调外接线',
  commutator: '换向器通电 · 安培力矩驱动持续转动',
};

export function MotorLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(() => readUrlNumber(urlParams, 'speed', 0.35, { min: 0.05, max: 2.5, step: 0.05 }));
  const [mode, setMode] = useState<MotorMode>(() => readUrlEnum(urlParams, 'mode', MOTOR_MODES, 'commutator'));
  const [reverseMagnetic, setReverseMagnetic] = useState(() => readUrlBoolean(urlParams, 'revB', false));
  const [reversePower, setReversePower] = useState(() => readUrlBoolean(urlParams, 'revI', false));
  const [showB, setShowB] = useState(() => readUrlBoolean(urlParams, 'B', false));
  const [showI, setShowI] = useState(() => readUrlBoolean(urlParams, 'I', true));
  const [showF, setShowF] = useState(() => readUrlBoolean(urlParams, 'F', true));
  const [translucent, setTranslucent] = useState(() => readUrlBoolean(urlParams, 'xray', false));
  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');
  const [phaseHint, setPhaseHint] = useState(() => DEFAULT_PHASE_HINTS[mode]);
  const [showNotes, setShowNotes] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [stepRequest, setStepRequest] = useState<MotorStepRequest | null>(null);
  const [renderStatus, setRenderStatus] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const stepSeqRef = useRef(0);

  const stepByDirection = (dir: -1 | 1) => {
    setPlaying(false);
    stepSeqRef.current += 1;
    setStepRequest({ id: stepSeqRef.current, dir });
  };

  const reset = (targetMode: MotorMode = mode) => {
    setPlaying(false);
    setStepRequest(null);
    setPhaseHint(DEFAULT_PHASE_HINTS[targetMode]);
    setResetSignal((n) => n + 1);
  };

  const switchMode = (nextMode: MotorMode) => {
    setPlaying(false);
    setMode(nextMode);
    setPhaseHint(DEFAULT_PHASE_HINTS[nextMode]);
    setStepRequest(null);
    setResetSignal((n) => n + 1);
  };

  useLessonShortcuts({
    disabled: showNotes,
    onTogglePlay: () => setPlaying((v) => !v),
    onStepForward: () => stepByDirection(1),
    onStepBackward: () => stepByDirection(-1),
    onReset: reset,
  });

  useStageMetrics('dc-motor', {
    mode,
    playing,
    speed,
    reverse_magnetic: reverseMagnetic,
    reverse_power: reversePower,
    show_b: showB,
    show_i: showI,
    show_f: showF,
  });

  useSceneDirector('dc-motor', {
    getState: () => ({
      mode,
      playing,
      speed,
      reverseMagnetic,
      reversePower,
      showB,
      showI,
      showF,
      translucent,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        mode: presetEnum(MOTOR_MODES), speed: presetNumber(0.05, 2.5), playing: presetBoolean,
        reverseMagnetic: presetBoolean, reversePower: presetBoolean, showB: presetBoolean,
        showI: presetBoolean, showF: presetBoolean, translucent: presetBoolean,
      });
      if (typeof patch.mode === 'string' && patch.mode !== mode) {
        switchMode(patch.mode as MotorMode);
      }
      if (typeof patch.playing === 'boolean') setPlaying(patch.playing);
      if (typeof patch.speed === 'number') setSpeed(patch.speed);
      if (typeof patch.reverseMagnetic === 'boolean') setReverseMagnetic(patch.reverseMagnetic);
      if (typeof patch.reversePower === 'boolean') setReversePower(patch.reversePower);
      if (typeof patch.showB === 'boolean') setShowB(patch.showB);
      if (typeof patch.showI === 'boolean') setShowI(patch.showI);
      if (typeof patch.showF === 'boolean') setShowF(patch.showF);
      if (typeof patch.translucent === 'boolean') setTranslucent(patch.translucent);
    },
    reset: () => {
      setMode('commutator');
      setSpeed(0.35);
      setReverseMagnetic(false);
      setReversePower(false);
      setShowB(false);
      setShowI(true);
      setShowF(true);
      setTranslucent(false);
      reset('commutator');
    },
    togglePlay: () => setPlaying((v) => !v),
    stepClock: (delta) => { if (delta !== 0) stepByDirection(delta > 0 ? 1 : -1); },
    setNormalizedProgress: () => {},
    getReadyStatus: () => ({ ...renderStatus, detail: `dc-motor-3d-${mode}` }),
    getUrlQuery: () => buildPresetQueryString({
      mode, speed, revB: reverseMagnetic, revI: reversePower, B: showB, I: showI, F: showF, xray: translucent,
    }),
  });

  return (
    <article className="lesson-page standalone-lesson">
      <section className="lesson-grid motor-layout">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div className="motor-stage">
            <Motor3DCanvas
              onRenderStatusChange={setRenderStatus}
              mode={mode}
              reverseMagnetic={reverseMagnetic}
              reversePower={reversePower}
              showB={showB}
              showI={showI}
              showF={showF}
              translucent={translucent}
              playing={playing}
              speed={speed}
              resetSignal={resetSignal}
              stepRequest={stepRequest}
              qualityMode={qualityMode}
              onQualityTierChange={setActiveTier}
              onPhaseHintChange={setPhaseHint}
            />
            <div className="stage-phase-hint" data-testid="motor-phase-hint">
              {phaseHint}
            </div>
            {mode === 'manual_swap' ? (
              <div className="stage-boundary-hint" data-testid="motor-swap-hint">
                人工换接的自动示意（越过平衡位置时自动演示对调导线）
              </div>
            ) : (
              <div className="stage-boundary-hint" data-testid="motor-boundary-hint">
                单匝等效线圈示意 · 拖拽旋转 3D 视角 · 双击回正
              </div>
            )}
          </div>
        </StageFrame>

        <LessonControlBar className="standalone-bar motor-bar">
          <div className="standalone-group">
            <button type="button" className="primary-action" aria-pressed={playing} onClick={() => setPlaying((v) => !v)}>
              {playing ? '暂停' : '运行'}
            </button>
            <button type="button" className="secondary-action" onClick={() => reset()}>
              复位
            </button>
            <button type="button" className="secondary-action" onClick={() => stepByDirection(-1)} title="向后角度定位至上一个 15° 关键位并暂停（←）">
              步退
            </button>
            <button type="button" className="secondary-action" onClick={() => stepByDirection(1)} title="向前角度定位至下一个 15° 关键位并暂停（→）">
              步进
            </button>
          </div>

          <label className="standalone-range motor-speed-range">
            <span>速度</span>
            <input
              aria-label="电动机播放速度"
              type="range"
              min="0.05"
              max="2.5"
              step="0.05"
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
            />
            <output>{speed.toFixed(2)}×</output>
          </label>

          <div className="standalone-group">
            {(Object.keys(MODE_LABELS) as MotorMode[]).map((value) => (
              <button
                key={value}
                type="button"
                className={mode === value ? 'choice selected' : 'choice'}
                aria-pressed={mode === value}
                title={MODE_TITLES[value]}
                onClick={() => switchMode(value)}
              >
                {MODE_LABELS[value]}
              </button>
            ))}
          </div>

          <div className="standalone-group standalone-toggles standalone-group-boxed">
            <label>
              <input
                type="checkbox"
                checked={reversePower}
                onChange={(event) => setReversePower(event.target.checked)}
              />
              反转电源
            </label>
            <label>
              <input
                type="checkbox"
                checked={reverseMagnetic}
                onChange={(event) => setReverseMagnetic(event.target.checked)}
              />
              反转磁极
            </label>
            <span className="standalone-divider" aria-hidden="true" />
            <button
              type="button"
              className={translucent ? 'choice selected' : 'choice'}
              aria-pressed={translucent}
              onClick={() => setTranslucent((v) => !v)}
              title="将磁极、立柱底座与转轴设为半透明，突出观察线圈与电流"
            >
              半透明
            </button>
            <span className="standalone-divider" aria-hidden="true" />
            <label><input type="checkbox" checked={showI} onChange={(event) => setShowI(event.target.checked)} /><Var tone="current">I</Var></label>
            <label><input type="checkbox" checked={showF} onChange={(event) => setShowF(event.target.checked)} /><Vec tone="force">F</Vec></label>
            <label><input type="checkbox" checked={showB} onChange={(event) => setShowB(event.target.checked)} /><Vec tone="field">B</Vec></label>
            <span className="standalone-divider" aria-hidden="true" />
            <button
              type="button"
              className="choice"
              onClick={cycleQualityMode}
              title="切换画质档位（高画质开启实时软阴影，自动档保护教室核显）"
            >
              {qualityLabel}
            </button>
            <button
              type="button"
              className="standalone-info-btn"
              aria-haspopup="dialog"
              aria-expanded={showNotes}
              onClick={() => setShowNotes(true)}
            >
              原理说明
            </button>
          </div>
        </LessonControlBar>
      </section>

      <LessonNotesModal
        open={showNotes}
        onClose={() => setShowNotes(false)}
        titleId="motor-notes-title"
      >
        <div className="standalone-note-block">
          <h3>一、为何无换向器线圈不能持续转动？换向器起什么作用？</h3>
          <ul>
            <li>
              <strong>平衡位置与力矩反转</strong>：通电线圈在磁场中受安培力产生转动力矩；当线圈转到竖直虚线（平衡位置，线圈平面垂直于磁感线）时力臂归零、力矩为零。若越过平衡位置后电流方向不变，左右两边安培力方向不变，力矩反而<strong>阻碍继续转动</strong>，线圈只能来回摆动并在摩擦阻尼下停在平衡位置。
            </li>
            <li>
              <strong>换向器自动换向</strong>：换向器由两个绝缘分开的铜半环组成，与固定电刷滑动接触。线圈靠<strong>惯性</strong>越过平衡位置处的绝缘缝隙（短暂断电）后，换向器自动交换与电源正负极的连接，使线圈内电流反向、安培力矩恢复推动方向，实现持续单向转动。
            </li>
            <li>
              <strong>转向控制规律</strong>：仅反转磁极或仅反转电源，受力与转向均反向（在有效通电区内切换可观察电磁制动减速并反向加速；若制动归零时恰好落入换向器绝缘缝隙死点，属单线圈断电死点，可点击步进或复位继续观察）；磁极与电源同时反转时，转向保持不变。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block">
          <h3>二、本动画依据的物理原理与视觉映射</h3>
          <ul>
            <li>
              <strong><Vec tone="field">B</Vec> / <Var tone="current">I</Var> / <Vec tone="force">F</Vec> 分层矢量</strong>：以 3D 立体模型（支持自由拖拽旋转视角、双击画布回正）同源展示磁感应强度 <Vec tone="field">B</Vec>、线圈电流 <Var tone="current">I</Var> 与安培力 <Vec tone="force">F</Vec>（符合左手定则），可独立开关各图层拆解受力方向；竖直虚线标示平衡位置（线圈接近时泛琥珀微光）。
            </li>
            <li>
              <strong>实时连续机电动力学</strong>：电枢电流、安培力与电磁力矩由同一套带符号简化反电动势模型派生（正向运转时反电动势削弱电流，反转电磁制动瞬间电流与制动力矩同步增强），并叠加统一的粘滞阻尼与库仑摩擦连续积分；在“换接演示”模式下，动画于线圈每次越过平衡位置时自动演示人工对调外接导线，直观引出“换向器”自动换向的设计思想。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block standalone-note-boundary">
          <h3>三、面向初中教学的简化与科学边界</h3>
          <ul>
            <li>
              <strong>等效结构近似与示意效果</strong>：采用单匝等效线圈与匀强磁场，忽略真实多匝绕组、边缘漏磁、电感暂态及工业换向器机械结构细节；换向缝隙处的微火花仅为换向时刻的视觉事件提示（模型不含电感暂态，<strong>不能推断</strong>真实电火花强弱）；3D 立体模型用于看清空间结构与方向关系，不代表真实机械尺寸比例。
            </li>
            <li>
              <strong>定性箭头与教学参数（S2）</strong>：画面中 <Vec tone="field">B</Vec> / <Var tone="current">I</Var> / <Vec tone="force">F</Vec> 箭头主要用于清晰指示方向与定性变化趋势，<strong>不能推断</strong>真实安培力大小；步退/步进属于暂停态角度定位检查（非物理时间倒放）；线圈角速度与停转时间由教学可视化参数选取，<strong>不能推断</strong>真实电动机的额定转速。
            </li>
          </ul>
        </div>
      </LessonNotesModal>
    </article>
  );
}
