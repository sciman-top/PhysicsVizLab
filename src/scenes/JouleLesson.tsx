import { useState } from 'react';
import { evaluateJoule } from '../domain/joule';
import { JouleCanvas } from '../render/JouleCanvas';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { useWatermark } from '../ui/Watermark';
import { JOULE_INPUTS, SHOT_SPECS, jouleManifest } from './manifest';

const SPEEDS = [0.5, 1, 2] as const;

/**
 * Joule-heating scene, restructured around the film stage.
 *
 * Inside `.stage-frame`: the animation and the on-screen readout the audience
 * must see. Outside: sliders, transport, model notes. The split is the whole
 * point — the delivered MP4 must be the stage, never the page.
 */
export function JouleLesson() {
  const durationSeconds = SHOT_SPECS.joule.durationSeconds;
  const setup = SHOT_SPECS.joule.setup;
  const [currentA, setCurrentA] = useState(
    typeof setup.currentA === 'number' ? setup.currentA : JOULE_INPUTS.currentA.default,
  );
  const [resistanceOhm, setResistanceOhm] = useState(
    typeof setup.resistanceOhm === 'number' ? setup.resistanceOhm : JOULE_INPUTS.resistanceOhm.default,
  );
  const clock = useTeachingClock({
    durationSeconds,
    initialTimeSeconds: typeof setup.t === 'number' ? setup.t : JOULE_INPUTS.timeSeconds.default,
  });
  const state = evaluateJoule(
    clock.state.t,
    jouleManifest.randomSeed ?? 0,
    durationSeconds,
    currentA,
    resistanceOhm,
  );
  const watermark = useWatermark();

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电热</p>
          <h1>电流热效应：时间如何影响热量？</h1>
          <p>Q = I²Rt 的定量关系与微观粒子隐喻分层呈现。</p>
        </div>
      </header>

      <section className="joule-layout">
        <StageFrame watermark={watermark.visible}>
          <div className="joule-stage">
            {/* Only the scene name. The parameter readout lives inside the canvas,
                which owns its own reserved header band — printing `t / I / R` here
                as well duplicated the line and made the frame read as an overlay. */}
            <p className="stage-title">
              <span>焦耳热</span>
            </p>
            <JouleCanvas
              timeSeconds={clock.state.t}
              currentA={currentA}
              resistanceOhm={resistanceOhm}
              durationSeconds={durationSeconds}
              randomSeed={jouleManifest.randomSeed ?? 0}
            />
          </div>
        </StageFrame>

        <aside className="control-card">
          <p className="eyebrow">工作台</p>
          <h2>参数与时序</h2>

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
              max={JOULE_INPUTS.timeSeconds.max}
              step={JOULE_INPUTS.timeSeconds.step}
              value={clock.state.t}
              onChange={(event) => clock.seek(Number(event.target.value))}
            />
          </label>

          <label className="field">
            <span>播放速度</span>
            <select aria-label="播放速度" value={clock.state.speed} onChange={(event) => clock.setSpeed(Number(event.target.value))}>
              {SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
            </select>
          </label>

          <label className="field range-field">
            <span>电流 I <output>{currentA.toFixed(1)} A</output></span>
            <input
              aria-label="电流"
              type="range"
              min={JOULE_INPUTS.currentA.min}
              max={JOULE_INPUTS.currentA.max}
              step={JOULE_INPUTS.currentA.step}
              value={currentA}
              onChange={(event) => setCurrentA(Number(event.target.value))}
            />
          </label>
          <label className="field range-field">
            <span>电阻 R <output>{resistanceOhm.toFixed(0)} Ω</output></span>
            <input
              aria-label="电阻"
              type="range"
              min={JOULE_INPUTS.resistanceOhm.min}
              max={JOULE_INPUTS.resistanceOhm.max}
              step={JOULE_INPUTS.resistanceOhm.step}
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
          <details className="assumption-note">
            <summary>科学表述边界</summary>
            <p>粒子闪光和颜色只是 S1/S2 视觉隐喻，并非电子散射的数值模拟。画面中的相对趋势不是热量 Q 的测量值。</p>
            <p>教学示例默认 I=1 A、R=2 Ω，12 s 时为 24 J。</p>
          </details>
        </aside>
      </section>
    </article>
  );
}
