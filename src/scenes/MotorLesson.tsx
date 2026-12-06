import { useEffect, useRef, useState } from 'react';
import { MotorCanvas } from '../render/MotorCanvas';
import { Motor3DCanvas, type MotorStepRequest } from '../render/Motor3DCanvas';
import { evaluateMotor, type MotorMode } from '../domain/dc-motor';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Var, Vec } from '../ui/PhysMath';
import { useWatermark } from '../render/Watermark';
import { dcMotorManifest, MOTOR_DURATION_SECONDS, SHOT_SPECS } from './manifest';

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

function StandaloneMotorLesson() {
  const setup = SHOT_SPECS['dc-motor'].setup;
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(0.35);
  const [mode, setMode] = useState<MotorMode>((setup.mode as MotorMode | undefined) ?? 'commutator');
  const [reverseMagnetic, setReverseMagnetic] = useState(setup.reverseMagnetic === true);
  const [reversePower, setReversePower] = useState(setup.reversePower === true);
  const [showB, setShowB] = useState(false);
  const [showI, setShowI] = useState(setup.showI !== false);
  const [showF, setShowF] = useState(setup.showF !== false);
  const [translucent, setTranslucent] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [stepRequest, setStepRequest] = useState<MotorStepRequest | null>(null);
  const stepSeqRef = useRef(0);

  const stepByDirection = (dir: -1 | 1) => {
    setPlaying(false);
    stepSeqRef.current += 1;
    setStepRequest({ id: stepSeqRef.current, dir });
  };

  const reset = () => {
    setPlaying(false);
    setStepRequest(null);
    setResetSignal((n) => n + 1);
  };

  const switchMode = (nextMode: MotorMode) => {
    setMode(nextMode);
    setStepRequest(null);
    setResetSignal((n) => n + 1);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (showNotes) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        setPlaying((v) => !v);
      } else if (event.code === 'ArrowRight') {
        event.preventDefault();
        stepByDirection(1);
      } else if (event.code === 'ArrowLeft') {
        event.preventDefault();
        stepByDirection(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNotes]);

  return (
    <article className="lesson-page standalone-lesson">
      <section className="lesson-grid motor-layout">
        <StageFrame watermark>
          <div className="motor-stage">
            <Motor3DCanvas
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
            />
            {mode === 'manual_swap' && (
              <div className="stage-boundary-hint" data-testid="motor-swap-hint">
                人工换接的自动示意（越过平衡位置时自动演示对调导线）
              </div>
            )}
          </div>
        </StageFrame>

        <section className="standalone-bar motor-bar-2row" aria-label="动画控制">
          <div className="motor-bar-row">
            <div className="standalone-group">
              <button type="button" className="primary-action" onClick={() => setPlaying((v) => !v)}>
                {playing ? '暂停' : '运行'}
              </button>
              <button type="button" className="secondary-action" onClick={reset}>复位</button>
              <button type="button" className="secondary-action" onClick={() => stepByDirection(-1)} title="向后角度定位至上一个 15° 关键位并暂停（非物理时间倒放，←）">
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
          </div>

          <div className="motor-bar-row">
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

            <div className="standalone-group standalone-toggles">
              <label><input type="checkbox" checked={showI} onChange={(event) => setShowI(event.target.checked)} /><Var tone="current">I</Var></label>
              <label><input type="checkbox" checked={showF} onChange={(event) => setShowF(event.target.checked)} /><Vec tone="force">F</Vec></label>
              <label><input type="checkbox" checked={showB} onChange={(event) => setShowB(event.target.checked)} /><Vec tone="field">B</Vec></label>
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
              <button
                type="button"
                className={translucent ? 'choice selected' : 'choice'}
                aria-pressed={translucent}
                onClick={() => setTranslucent((v) => !v)}
                title="将磁极、立柱底座与转轴设为半透明，突出观察线圈与电流"
              >
                半透明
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
          </div>
        </section>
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

export function MotorLesson() {
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  if (isStandalone) return <StandaloneMotorLesson />;
  return <WorkbenchMotorLesson />;
}

function WorkbenchMotorLesson() {
  // Transport now comes from the shared teaching clock. The previous local
  // `setInterval(50ms)` + `+0.05 * speed` loop made the reached teaching
  // instant depend on timer drift, so the same wall-clock second produced
  // different `t` (and therefore different θ/ω) on a loaded machine.
  const setup = SHOT_SPECS['dc-motor'].setup;
  const clock = useTeachingClock({
    durationSeconds: MOTOR_DURATION_SECONDS,
    initialTimeSeconds: typeof setup.timeSeconds === 'number' ? setup.timeSeconds : 0,
  });
  const [mode, setMode] = useState<MotorMode>((setup.mode as MotorMode | undefined) ?? 'commutator');
  const [reverseMagnetic, setReverseMagnetic] = useState(setup.reverseMagnetic === true);
  const [reversePower, setReversePower] = useState(setup.reversePower === true);
  const [manualSwap, setManualSwap] = useState(setup.manualSwap === true);
  const [showB, setShowB] = useState(false);
  const [showI, setShowI] = useState(setup.showI !== false);
  const [showF, setShowF] = useState(setup.showF !== false);
  const watermark = useWatermark();
  // Same model call the canvas makes; the metrics are the model's own outputs,
  // so an assert can never disagree with the picture it is judging.
  const motorState = evaluateMotor({
    timeSeconds: clock.state.t,
    mode,
    reverseMagnetic,
    reversePower,
    manualSwap,
  });
  useStageMetrics('dc-motor', {
    time_seconds: motorState.timeSeconds,
    mode: motorState.mode,
    theta: motorState.theta,
    omega: motorState.omega,
    current_direction: motorState.currentDirection,
    torque: motorState.torque,
  });

  const reset = () => {
    clock.reset();
    setManualSwap(false);
  };

  /** Changing the physical setup rewinds the timeline, as before. */
  const changeSetup = (apply: () => void) => {
    apply();
    clock.reset();
  };

  useSceneDirector('dc-motor', {
    getState: () => ({
      timeSeconds: clock.state.t,
      mode,
      reverseMagnetic,
      reversePower,
      manualSwap,
      showB,
      showI,
      showF,
    }),
    applyState: (patch) => {
      const nextMode = (patch.mode as MotorMode | undefined) ?? mode;
      if (patch.mode !== undefined) {
        setMode(nextMode);
        if (nextMode !== 'manual_swap') setManualSwap(false);
      }
      if (patch.manualSwap !== undefined) {
        if (patch.manualSwap === true && nextMode !== 'manual_swap') {
          throw new Error('Declared manualSwap=true cannot be applied outside mode "manual_swap"');
        }
        setManualSwap(Boolean(patch.manualSwap));
      }
      if (patch.showB !== undefined) setShowB(Boolean(patch.showB));
      if (patch.showI !== undefined) setShowI(Boolean(patch.showI));
      if (patch.showF !== undefined) setShowF(Boolean(patch.showF));
      if (patch.reverseMagnetic !== undefined) setReverseMagnetic(Boolean(patch.reverseMagnetic));
      if (patch.reversePower !== undefined) setReversePower(Boolean(patch.reversePower));
      if (typeof patch.timeSeconds === 'number') {
        clock.seek(patch.timeSeconds);
      } else if (
        patch.mode !== undefined
        || patch.reverseMagnetic !== undefined
        || patch.reversePower !== undefined
      ) {
        clock.reset();
      }
    },
    reset,
    setNormalizedProgress: (progress) => {
      clock.seek(progress * MOTOR_DURATION_SECONDS);
    },
    getReadyStatus: () => ({ ready: true, detail: 'canvas2d-ready' }),
    togglePlay: () => clock.toggle(),
    stepClock: (deltaSeconds) => clock.step(deltaSeconds),
  });

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电动机</p>
          <h1>{dcMotorManifest.title}</h1>
          <p>用同一套状态观察磁场 B、电流 I、安培力 F 与转动方向，再比较自动换向和手动换接。</p>
        </div>
        <div className="hero-question">
          <span>本课核心问题</span>
          <strong>为什么线圈能连续转动？改变磁场或电源方向后，转向会怎样变化？</strong>
        </div>
      </header>

      <section className="lesson-grid motor-layout">
        <StageFrame watermark={watermark.visible}>
          <div className="motor-stage">
            <MotorCanvas
              timeSeconds={clock.state.t}
              mode={mode}
              reverseMagnetic={reverseMagnetic}
              reversePower={reversePower}
              manualSwap={manualSwap}
              showB={showB}
              showI={showI}
              showF={showF}
            />
          </div>
        </StageFrame>

        <aside className="control-card" aria-labelledby="motor-controls-title">
          <p className="eyebrow">工作台</p>
          <h2 id="motor-controls-title">拆开观察 B / I / F</h2>
          <div className="motor-actions">
            <button type="button" className="primary-action" onClick={clock.toggle}>{clock.state.playing ? '暂停' : '运行'}</button>
            <button type="button" className="secondary-action" onClick={() => clock.step(0.25)}>单步 +0.25 s</button>
            <button type="button" className="secondary-action" onClick={reset}>复位</button>
          </div>

          <label className="field range-field">
            <span>教学时间 <output>{clock.state.t.toFixed(2)} s</output></span>
            <input
              aria-label="电动机教学时间"
              type="range"
              min="0"
              max={MOTOR_DURATION_SECONDS}
              step="0.01"
              value={clock.state.t}
              onChange={(event) => clock.seek(Number(event.target.value))}
            />
          </label>
          <label className="field">
            <span>播放速度</span>
            <select aria-label="电动机播放速度" value={clock.state.speed} onChange={(event) => clock.setSpeed(Number(event.target.value))}>
              <option value="0.5">0.5×</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
            </select>
          </label>

          <fieldset className="motor-fieldset">
            <legend>换向模式</legend>
            <div className="choice-row">
              {(Object.keys(MODE_LABELS) as MotorMode[]).map((value) => (
                <button key={value} type="button" className={mode === value ? 'choice selected' : 'choice'} aria-pressed={mode === value} onClick={() => changeSetup(() => { setMode(value); setManualSwap(false); })}>
                  {MODE_LABELS[value]}
                </button>
              ))}
            </div>
          </fieldset>

          {mode === 'manual_swap' && (
            <button type="button" className="manual-swap" onClick={() => setManualSwap((value) => !value)} aria-pressed={manualSwap}>
              {manualSwap ? '已换接：恢复原电流方向' : '手动换接：改变电流方向'}
            </button>
          )}

          <div className="motor-toggle-grid">
            <label><input type="checkbox" checked={showB} onChange={(event) => setShowB(event.target.checked)} />显示 B</label>
            <label><input type="checkbox" checked={showI} onChange={(event) => setShowI(event.target.checked)} />显示 I</label>
            <label><input type="checkbox" checked={showF} onChange={(event) => setShowF(event.target.checked)} />显示 F</label>
          </div>
          <div className="motor-toggle-grid">
            <label><input type="checkbox" checked={reverseMagnetic} onChange={(event) => changeSetup(() => setReverseMagnetic(event.target.checked))} />反转磁极</label>
            <label><input type="checkbox" checked={reversePower} onChange={(event) => changeSetup(() => setReversePower(event.target.checked))} />反转电源</label>
          </div>

          <details className="assumption-note" open>
            <summary>模型边界</summary>
            {dcMotorManifest.assumptions.map((item) => (
              <p key={item}>{item}</p>
            ))}
            {dcMotorManifest.nonInferences.map((item) => (
              <p key={item}>{item}</p>
            ))}
          </details>
        </aside>
      </section>

      <footer className="lesson-footer">
        当前模式：{MODE_LABELS[mode]} · {reverseMagnetic ? '磁场反向' : '磁场正常'} · {reversePower ? '电源反向' : '电源正常'}
        <span>关键帧与媒体统一由 storyboard 制作链生成。</span>
      </footer>
    </article>
  );
}
