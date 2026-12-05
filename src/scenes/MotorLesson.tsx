import { useEffect, useState } from 'react';
import { MotorCanvas } from '../render/MotorCanvas';
import { evaluateMotor, type MotorMode } from '../domain/dc-motor';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { useWatermark } from '../render/Watermark';
import { dcMotorManifest, MOTOR_DURATION_SECONDS, SHOT_SPECS } from './manifest';

const MODE_LABELS: Record<MotorMode, string> = {
  basic: '无换向器',
  manual_swap: '手动换接',
  commutator: '有换向器',
};

export function MotorLesson() {
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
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
  const [showB, setShowB] = useState(setup.showB !== false);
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

  useEffect(() => {
    if (!isStandalone) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      event.preventDefault();
      clock.toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clock, isStandalone]);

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

  if (isStandalone) {
    return (
      <article className="lesson-page standalone-lesson">
        <section className="lesson-grid motor-layout">
          <StageFrame watermark>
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
                minimal
              />
            </div>
          </StageFrame>

          <section className="standalone-bar" aria-label="动画控制">
            <div className="standalone-group">
              <button type="button" className="primary-action" onClick={clock.toggle}>{clock.state.playing ? '暂停' : '运行'}</button>
              <button type="button" className="secondary-action" onClick={reset}>复位</button>
              <select aria-label="电动机播放速度" value={clock.state.speed} onChange={(event) => clock.setSpeed(Number(event.target.value))}>
                <option value="0.5">0.5×</option>
                <option value="1">1×</option>
                <option value="2">2×</option>
              </select>
            </div>

            <div className="standalone-group">
              {(Object.keys(MODE_LABELS) as MotorMode[]).map((value) => (
                <button
                  key={value}
                  type="button"
                  className={mode === value ? 'choice selected' : 'choice'}
                  aria-pressed={mode === value}
                  onClick={() => changeSetup(() => { setMode(value); setManualSwap(false); })}
                >
                  {MODE_LABELS[value]}
                </button>
              ))}
              {mode === 'manual_swap' && (
                <button type="button" className="manual-swap" onClick={() => setManualSwap((value) => !value)} aria-pressed={manualSwap}>
                  {manualSwap ? '恢复方向' : '手动换接'}
                </button>
              )}
            </div>

            <div className="standalone-group standalone-toggles">
              <label><input type="checkbox" checked={showB} onChange={(event) => setShowB(event.target.checked)} />B</label>
              <label><input type="checkbox" checked={showI} onChange={(event) => setShowI(event.target.checked)} />I</label>
              <label><input type="checkbox" checked={showF} onChange={(event) => setShowF(event.target.checked)} />F</label>
              <label><input type="checkbox" checked={reverseMagnetic} onChange={(event) => changeSetup(() => setReverseMagnetic(event.target.checked))} />反转磁极</label>
              <label><input type="checkbox" checked={reversePower} onChange={(event) => changeSetup(() => setReversePower(event.target.checked))} />反转电源</label>
            </div>
          </section>
        </section>
      </article>
    );
  }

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
