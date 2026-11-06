import { useState } from 'react';
import { evaluateJoule } from '../domain/joule';
import { JouleCanvas } from '../render/JouleCanvas';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { useKeyboardTransport } from '../ui/useKeyboardTransport';

const DURATION_SECONDS = 12;
const SPEEDS = [0.5, 1, 2] as const;

export function JouleLesson() {
  // PRD F02 (parameterised physics): current and resistance were previously
  // hard-coded to 1 A / 2 ohm inside the component, so students could only
  // watch time pass — they could not run the "same time, different R" control
  // that the Q = I²Rt lesson actually needs. Both are now real inputs.
  const [currentA, setCurrentA] = useState(1);
  const [resistanceOhm, setResistanceOhm] = useState(2);
  const clock = useTeachingClock({ durationSeconds: DURATION_SECONDS, initialTimeSeconds: 3 });
  const state = evaluateJoule(clock.state.t, 42, DURATION_SECONDS, currentA, resistanceOhm);
  // docs/04: Space = play/pause, arrows = single step.
  useKeyboardTransport({ stepSeconds: 0.5, onTogglePlay: clock.toggle, onStep: clock.step });

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电热</p>
          <h1>电流热效应：时间如何影响热量？</h1>
          <p>用可重建的教学时间轴观察趋势，再区分定量规律与微观粒子隐喻。</p>
        </div>
        <div className="hero-question">
          <span>本课核心问题</span>
          <strong>在电流和电阻相同时，为什么加热时间越长，产生的热量越多？</strong>
        </div>
      </header>
      <section className="joule-layout">
        <div className="visual-card">
          <JouleCanvas timeSeconds={clock.state.t} currentA={currentA} resistanceOhm={resistanceOhm} />
        </div>
        <aside className="control-card">
          <p className="eyebrow">确定性时间轴</p>
          <h2>观察趋势</h2>

          <div className="motor-actions">
            <button type="button" className="primary-action" onClick={clock.toggle}>
              {clock.state.playing ? '暂停' : '播放'}
            </button>
            <button type="button" className="secondary-action" onClick={() => clock.step(0.5)}>单步 +0.5 s</button>
            <button type="button" className="secondary-action" onClick={clock.reset}>复位</button>
          </div>

          <label className="field range-field">
            <span>教学时间 <output>{clock.state.t.toFixed(1)} s</output></span>
            <input
              aria-label="教学时间"
              type="range"
              min="0"
              max={DURATION_SECONDS}
              step="0.1"
              value={clock.state.t}
              onChange={(event) => clock.seek(Number(event.target.value))}
            />
          </label>

          <label className="field">
            <span>播放速度</span>
            <select
              aria-label="播放速度"
              value={clock.state.speed}
              onChange={(event) => clock.setSpeed(Number(event.target.value))}
            >
              {SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
            </select>
          </label>

          <label className="field range-field">
            <span>电流 I <output>{currentA.toFixed(1)} A</output></span>
            <input
              aria-label="电流"
              type="range"
              min="0.5"
              max="3"
              step="0.1"
              value={currentA}
              onChange={(event) => setCurrentA(Number(event.target.value))}
            />
          </label>
          <label className="field range-field">
            <span>电阻 R <output>{resistanceOhm.toFixed(0)} Ω</output></span>
            <input
              aria-label="电阻"
              type="range"
              min="1"
              max="10"
              step="1"
              value={resistanceOhm}
              onChange={(event) => setResistanceOhm(Number(event.target.value))}
            />
          </label>

          <dl className="state-facts">
            <div><dt>时间</dt><dd>{state.timeSeconds.toFixed(1)} s</dd></div>
            <div><dt>焦耳热</dt><dd>{state.energyJ.toFixed(1)} J</dd></div>
            <div><dt>电流 / 电阻</dt><dd>{state.currentA} A / {state.resistanceOhm} Ω</dd></div>
          </dl>
          <p className="model-equation">Q = I²Rt = ({state.currentA} A)² × {state.resistanceOhm} Ω × {state.timeSeconds.toFixed(1)} s = {state.energyJ.toFixed(1)} J</p>
          <details className="assumption-note" open>
            <summary>科学表述边界</summary>
            <p>粒子闪光和颜色只是 S1/S2 视觉隐喻，并非电子散射的数值模拟。画面中的相对趋势不是热量 Q 的测量值。</p>
            <p>教学示例默认 I=1 A、R=2 Ω，12 s 时为 24 J；改 I 或 R 只改变定量关系，不改变粒子隐喻的定性含义。</p>
          </details>
        </aside>
      </section>
    </article>
  );
}
