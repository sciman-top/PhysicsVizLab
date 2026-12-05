import { useEffect, useState } from 'react';
import { evaluateJoule } from '../domain/joule';
import {
  DRUDE_CURRENT_DEFAULT,
  DRUDE_CURRENT_MAX,
  DRUDE_CURRENT_MIN,
  DRUDE_RESISTANCE_DEFAULT,
  DRUDE_RESISTANCE_MAX,
  DRUDE_RESISTANCE_MIN,
} from '../domain/joule-drude';
import { JouleCanvas } from '../render/JouleCanvas';
import { JouleDrudeCanvas } from '../render/JouleDrudeCanvas';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { useWatermark } from '../render/Watermark';
import { JOULE_INPUTS, SHOT_SPECS, jouleManifest } from './manifest';

const SPEEDS = [0.5, 1, 2] as const;
const STANDALONE_SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;

function StandaloneJouleLesson() {
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(1);
  const [currentA, setCurrentA] = useState<number>(DRUDE_CURRENT_DEFAULT);
  const [resistanceOhm, setResistanceOhm] = useState<number>(DRUDE_RESISTANCE_DEFAULT);
  const [showTracer, setShowTracer] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);

  const powerW = currentA * currentA * resistanceOhm;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      event.preventDefault();
      setPlaying((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleReset = () => {
    setCurrentA(DRUDE_CURRENT_DEFAULT);
    setResistanceOhm(DRUDE_RESISTANCE_DEFAULT);
    setSpeed(1);
    setResetSignal((n) => n + 1);
  };

  return (
    <article className="lesson-page standalone-lesson">
      <section className="joule-layout">
        <StageFrame watermark>
          <div className="joule-stage standalone-stage">
            <JouleDrudeCanvas
              currentA={currentA}
              resistanceOhm={resistanceOhm}
              speed={speed}
              playing={playing}
              showTracer={showTracer}
              resetSignal={resetSignal}
              randomSeed={jouleManifest.randomSeed ?? 42}
            />
          </div>
        </StageFrame>

        <section className="standalone-bar" aria-label="动画控制">
          <div className="standalone-group">
            <button type="button" className="primary-action" onClick={() => setPlaying((v) => !v)}>
              {playing ? '暂停' : '播放'}
            </button>
            <button type="button" className="secondary-action" onClick={handleReset}>
              复位
            </button>
          </div>

          <label className="standalone-select">
            <span>速度</span>
            <select aria-label="播放速度" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              {STANDALONE_SPEEDS.map((value) => <option key={value} value={value}>{value}×</option>)}
            </select>
          </label>

          <label className="standalone-range">
            <span>I</span>
            <input
              aria-label="电流"
              type="range"
              min={DRUDE_CURRENT_MIN}
              max={DRUDE_CURRENT_MAX}
              step={0.1}
              value={currentA}
              onChange={(event) => setCurrentA(Number(event.target.value))}
            />
            <output>{currentA.toFixed(1)} A</output>
          </label>

          <label className="standalone-range">
            <span>R</span>
            <input
              aria-label="电阻"
              type="range"
              min={DRUDE_RESISTANCE_MIN}
              max={DRUDE_RESISTANCE_MAX}
              step={1}
              value={resistanceOhm}
              onChange={(event) => setResistanceOhm(Number(event.target.value))}
            />
            <output>{resistanceOhm.toFixed(0)} Ω</output>
          </label>

          <span className="standalone-power" aria-label="电热功率">
            P = I²R = {powerW.toFixed(1)} W
          </span>

          <div className="standalone-group standalone-toggles">
            <label>
              <input
                type="checkbox"
                checked={showTracer}
                onChange={(event) => setShowTracer(event.target.checked)}
              />
              示踪轨迹
            </label>
          </div>
        </section>
      </section>
    </article>
  );
}

/**
 * Joule-heating scene, restructured around the film stage.
 *
 * Inside `.stage-frame`: the animation and the on-screen readout the audience
 * must see. Outside: sliders, transport, model notes. The split is the whole
 * point — the delivered MP4 must be the stage, never the page.
 *
 * The I and R sliders are an **override for parameter review**, not the film
 * inputs. Left at "follow film" the stage runs the three-phase programme from
 * `src/domain/joule.ts`; pinning a value is what lets a keyframe demonstrate
 * "I×3 ⇒ Q×9" with a single held input. Two different things were previously
 * both called "current", which is why the delivered formula could disagree with
 * the delivered number.
 */
export function JouleLesson() {
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  if (isStandalone) return <StandaloneJouleLesson />;
  return <WorkbenchJouleLesson />;
}

function WorkbenchJouleLesson() {
  const durationSeconds = SHOT_SPECS.joule.durationSeconds;
  const setup = SHOT_SPECS.joule.setup;
  const [currentOverride, setCurrentOverride] = useState<number | null>(null);
  const [resistanceOverride, setResistanceOverride] = useState<number | null>(null);
  const clock = useTeachingClock({
    durationSeconds,
    initialTimeSeconds: typeof setup.t === 'number' ? setup.t : JOULE_INPUTS.timeSeconds.default,
  });
  const overridden = currentOverride !== null || resistanceOverride !== null;
  const state = evaluateJoule(clock.state.t, {
    seed: jouleManifest.randomSeed ?? 0,
    durationSeconds,
    ...(currentOverride !== null
      ? { constantCurrentA: currentOverride, constantResistanceOhm: resistanceOverride ?? JOULE_INPUTS.resistanceOhm.default }
      : {}),
  });
  const watermark = useWatermark();
  useStageMetrics('joule', {
    time_seconds: state.timeSeconds,
    current_a: state.currentA,
    resistance_ohm: state.resistanceOhm,
    energy_j: state.energyJ,
    power_w: state.powerW,
    phase_index: state.phaseIndex,
  });

  const pinInputs = () => {
    setCurrentOverride(state.currentA);
    setResistanceOverride(state.resistanceOhm);
  };

  useSceneDirector('joule', {
    getState: () => ({
      t: clock.state.t,
      ...(currentOverride !== null ? { currentA: currentOverride } : {}),
      ...(resistanceOverride !== null ? { resistanceOhm: resistanceOverride } : {}),
    }),
    applyState: (patch) => {
      const nextT = typeof patch.t === 'number' ? patch.t : clock.state.t;
      if (typeof patch.t === 'number') clock.seek(patch.t);
      const hasI = typeof patch.currentA === 'number';
      const hasR = typeof patch.resistanceOhm === 'number';
      if (hasI || hasR) {
        const baseline = evaluateJoule(nextT, { seed: jouleManifest.randomSeed ?? 0, durationSeconds });
        setCurrentOverride(hasI ? (patch.currentA as number) : baseline.currentA);
        setResistanceOverride(hasR ? (patch.resistanceOhm as number) : baseline.resistanceOhm);
      } else {
        setCurrentOverride(null);
        setResistanceOverride(null);
      }
    },
    reset: () => {
      clock.reset();
      setCurrentOverride(null);
      setResistanceOverride(null);
    },
    setNormalizedProgress: (progress) => {
      clock.seek(progress * durationSeconds);
    },
    getReadyStatus: () => ({ ready: true, detail: 'canvas2d-ready' }),
    togglePlay: () => clock.toggle(),
    stepClock: (deltaSeconds) => clock.step(deltaSeconds),
  });

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电热</p>
          <h1>{jouleManifest.title}</h1>
          <p>Q = I²Rt 的定量关系与微观粒子隐喻分层呈现。</p>
        </div>
      </header>

      <section className="joule-layout">
        <StageFrame watermark={watermark.visible}>
          <div className="joule-stage">
            <p className="stage-title">
              <span>焦耳热</span>
            </p>
            <JouleCanvas
              timeSeconds={clock.state.t}
              {...(currentOverride !== null ? { constantCurrentA: currentOverride, constantResistanceOhm: resistanceOverride ?? JOULE_INPUTS.resistanceOhm.default } : {})}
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

          <p className="field-note">
            参数对照（用于关键帧与教学比较）：{overridden ? '已固定 I / R，Q 按 Q = I²Rt 累加' : '默认按成片的三段程序变化'}
          </p>

          <label className="field range-field">
            <span>电流 I <output>{state.currentA.toFixed(1)} A</output></span>
            <input
              aria-label="电流"
              type="range"
              min={JOULE_INPUTS.currentA.min}
              max={JOULE_INPUTS.currentA.max}
              step={JOULE_INPUTS.currentA.step}
              value={state.currentA}
              onChange={(event) => {
                const next = Number(event.target.value);
                setCurrentOverride(next);
                if (resistanceOverride === null) setResistanceOverride(state.resistanceOhm);
              }}
            />
          </label>
          <label className="field range-field">
            <span>电阻 R <output>{state.resistanceOhm.toFixed(0)} Ω</output></span>
            <input
              aria-label="电阻"
              type="range"
              min={JOULE_INPUTS.resistanceOhm.min}
              max={JOULE_INPUTS.resistanceOhm.max}
              step={JOULE_INPUTS.resistanceOhm.step}
              value={state.resistanceOhm}
              onChange={(event) => {
                const next = Number(event.target.value);
                setResistanceOverride(next);
                if (currentOverride === null) setCurrentOverride(state.currentA);
              }}
            />
          </label>
          {overridden ? (
            <button
              type="button"
              className="secondary-action"
              aria-label="恢复成片参数程序"
              onClick={() => { setCurrentOverride(null); setResistanceOverride(null); }}
            >
              恢复成片程序
            </button>
          ) : (
            <button
              type="button"
              className="secondary-action"
              aria-label="固定当前参数做对照"
              onClick={pinInputs}
            >
              固定当前 I / R 做对照
            </button>
          )}

          <dl className="state-facts">
            <div><dt>时间</dt><dd>{state.timeSeconds.toFixed(1)} s</dd></div>
            <div><dt>焦耳热</dt><dd>{state.energyJ.toFixed(1)} J</dd></div>
            <div><dt>当前 I / R</dt><dd>{state.currentA} A / {state.resistanceOhm} Ω</dd></div>
            <div><dt>功率 I²R</dt><dd>{state.powerW.toFixed(0)} W</dd></div>
          </dl>
          <p className="model-equation">
            成片程序：1 A·2 Ω（0–4 s）→ 2 A·2 Ω（4–8 s）→ 2 A·4 Ω（8–12 s）；每段只改一个因素，Q–t 斜率因此依次变为 4 倍与 2 倍。
          </p>
          <details className="assumption-note">
            <summary>科学表述边界</summary>
            {jouleManifest.assumptions.map((item) => (
              <p key={item}>{item}</p>
            ))}
            {jouleManifest.nonInferences.map((item) => (
              <p key={item}>{item}</p>
            ))}
          </details>
        </aside>
      </section>
    </article>
  );
}
