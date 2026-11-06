import { useState } from 'react';
import { evaluateJoule } from '../domain/joule';
import { JouleCanvas } from '../render/JouleCanvas';

export function JouleLesson() {
  const [timeSeconds, setTimeSeconds] = useState(3);
  const state = evaluateJoule(timeSeconds, 42);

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
          <JouleCanvas timeSeconds={timeSeconds} />
        </div>
        <aside className="control-card">
          <p className="eyebrow">确定性时间轴</p>
          <h2>观察趋势</h2>
          <label className="field range-field">
            <span>教学时间 <output>{timeSeconds.toFixed(1)} s</output></span>
            <input aria-label="教学时间" type="range" min="0" max="12" step="0.1" value={timeSeconds} onChange={(event) => setTimeSeconds(Number(event.target.value))} />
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
          </details>
        </aside>
      </section>
    </article>
  );
}
