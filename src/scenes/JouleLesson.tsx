import { useEffect, useRef, useState } from 'react';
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
import { createLabAudioController } from '../render/labAudio';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Formula, Frac, Op, Sqrt, Sym, Unit, Var } from '../ui/PhysMath';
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
  const [showNotes, setShowNotes] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const audioRef = useRef<ReturnType<typeof createLabAudioController> | null>(null);

  useEffect(() => {
    const controller = createLabAudioController(false);
    audioRef.current = controller;
    return () => {
      controller.dispose();
      audioRef.current = null;
    };
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      audioRef.current?.setEnabled(next);
      if (next) audioRef.current?.playSwitchClick();
      return next;
    });
  };

  const powerW = currentA * currentA * resistanceOhm;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (showNotes || event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      event.preventDefault();
      setPlaying((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNotes]);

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
            <Var tone="current">I</Var>
            <input
              aria-label="电流"
              type="range"
              min={DRUDE_CURRENT_MIN}
              max={DRUDE_CURRENT_MAX}
              step={0.1}
              value={currentA}
              onChange={(event) => {
                const nextI = Number(event.target.value);
                setCurrentA(nextI);
                audioRef.current?.playPowerPulse(Math.min(1, (nextI * nextI * resistanceOhm) / 250));
              }}
            />
            <output>{currentA.toFixed(1)}<Unit>A</Unit></output>
          </label>

          <label className="standalone-range">
            <Var tone="resistance">R</Var>
            <input
              aria-label="电阻"
              type="range"
              min={DRUDE_RESISTANCE_MIN}
              max={DRUDE_RESISTANCE_MAX}
              step={1}
              value={resistanceOhm}
              onChange={(event) => {
                const nextR = Number(event.target.value);
                setResistanceOhm(nextR);
                audioRef.current?.playPowerPulse(Math.min(1, (currentA * currentA * nextR) / 250));
              }}
            />
            <output>{resistanceOhm.toFixed(0)}<Unit>Ω</Unit></output>
          </label>

          <span className="standalone-power" aria-label="电热功率">
            <Formula>
              <Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var><Op>=</Op>
              <span>{powerW.toFixed(1)}</span><Unit>W</Unit>
            </Formula>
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
            <button
              type="button"
              className="standalone-icon-btn"
              title={soundEnabled ? '关闭功率声音化提示' : '开启功率声音化提示（课堂默认静音）'}
              aria-label="音效开关"
              aria-pressed={soundEnabled}
              onClick={toggleSound}
            >
              {soundEnabled ? '🔊' : '🔇'}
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
        </section>
      </section>

      <LessonNotesModal
        open={showNotes}
        onClose={() => setShowNotes(false)}
        titleId="joule-notes-title"
      >
        <div className="standalone-note-block">
          <h3>一、为何电流 <Var tone="current">I</Var> 不变、增大电阻 <Var tone="resistance">R</Var>（导线变细）时自由电子定向漂移反而变快？</h3>
          <ul>
            <li>
              <strong>宏观解释（欧姆定律与电场）</strong>：同种材料（平均碰撞间隔不变）、等长导线靠变细增大 <Var>R</Var> 且保持 <Var>I</Var> 不变时，由 <Formula><Var>U</Var><Op>=</Op><Var>I</Var><Var>R</Var></Formula> 知电压 <Var>U</Var> 增大、内部电场 <Formula><Var>E</Var><Op>=</Op><Frac num={<Var>U</Var>} den={<Var>L</Var>} /></Formula> 增强，电子所受电场力 <Formula><Var>F</Var><Op>=</Op><Var>e</Var><Var>E</Var></Formula> 变大，两次碰撞间加速更猛，定向漂移速度加快。
            </li>
            <li>
              <strong>微观解释（电流定义与水流类比）</strong>：同种金属自由电子体密度 <Var>n</Var> 不变，导线变细（<Var>S</Var> 减小）后单位长度内自由电子数（<Formula><Var>n</Var><Var>S</Var></Formula>）减少。由 <Formula><Var>I</Var><Op>=</Op><Frac num={<Var>Q</Var>} den={<Var>t</Var>} /><Op>=</Op><Var>n</Var><Var>e</Var><Var>S</Var><Var sub="d">v</Var></Formula>，要保持总电流不变，<Var sub="d">v</Var> 必然增大——恰如捏细水管，总水量不变则水流变急。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block">
          <h3>二、本动画依据的物理原理与视觉编码</h3>
          <ul>
            <li>
              <strong>电阻与几何关系（<Formula><Var>R</Var><Op>=</Op><Var>ρ</Var><Frac num={<Var>L</Var>} den={<Var>S</Var>} /></Formula>）</strong>：同材料、等长圆柱导线横截面积 <Formula><Var>S</Var><Op>∝</Op><Frac num="1" den={<Var>R</Var>} /></Formula>，管径按 <Formula><Var>D</Var><Op>∝</Op><Frac num="1" den={<Sqrt><Var>R</Var></Sqrt>} /></Formula> 缩放，直观体现粗导线阻值小、细电阻丝阻值大。
            </li>
            <li>
              <strong>德鲁德（Drude）导电散射</strong>：自由电子（<Sym tone="electron" sup="−">e</Sym>）始终做无规运动（<Formula><Var tone="current">I</Var><Op>=</Op>0</Formula> 时净漂移为 0）；通电后带负电的电子在左负右正的电场中向右弯曲加速（与规定电流方向向左相反），撞击晶格正离子后向各方向散射（含反向弹回），将获得的超额动能 <Formula><Sym>Δ</Sym><Var sub="k">E</Var></Formula> 传递给晶格激发回弹与火花并转化为内能。
            </li>
            <li>
              <strong>电热功率可视化编码（<Formula><Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula>）</strong>：简谐晶格以恒定固有频率振动，正离子的伪彩色热度编码（冷蓝 → 鲜红，非物理黑体色温）与振动幅度直接编码当前<strong>总电热功率 <Formula><Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula></strong>；任意等 <Formula><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula> 组合视觉强度相同，便于控制变量对照。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block standalone-note-boundary">
          <h3>三、面向初中教学的简化与科学边界</h3>
          <ul>
            <li>
              <strong>速度比例与标度压缩</strong>：真实金属自由电子无规运动速率（受量子费米分布支配，约 <Formula>10<sup className="phys-sup">6</sup><Unit>m/s</Unit></Formula>；室温经典热速率约 <Formula>10<sup className="phys-sup">5</sup><Unit>m/s</Unit></Formula>）远大于定向漂移速度（约 <Formula>10<sup className="phys-sup">−4</sup><Unit>m/s</Unit></Formula>）；动画压缩二者比例，并在二维切片中对电场加速做次线性压缩与上限保护（<Var sub="d">v</Var> 随 <Var>R</Var> 定性递增，非严格线性正比）。
            </li>
            <li>
              <strong>经典半涌现混合模型</strong>：真实金属导电遵循量子费米气体与声子/缺陷散射，本动画以二维经典碰撞散射与恒频阻尼简谐晶格示意——单次撞击的火花与局部回弹由电子真实超额动能驱动，整体稳态热振幅与伪彩色底色锚定 <Formula><Var>P</Var><Op>=</Op><Var sup="2">I</Var><Var>R</Var></Formula> 以保证精确控制变量对照。
            </li>
            <li>
              <strong>功率编码边界与定值电阻假设</strong>：本演示聚焦瞬时电热功率 <Formula><Var>P</Var><Op>=</Op><Var sup="2">I</Var><Var>R</Var></Formula>，不含时间累积（<Formula><Var>Q</Var><Op>=</Op><Var sup="2">I</Var><Var>R</Var><Var>t</Var></Formula>）、热容与散热——冷暖色仅编码总功率而非真实温度（同功率下细导线体积和散热面积更小，真实温升更高）；<Formula>0–250<Unit>W</Unit></Formula> 采用单调饱和映射防离子重叠（精确值看底栏读数），并忽略温升对电阻率的影响。
            </li>
          </ul>
        </div>
      </LessonNotesModal>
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
          <p className="eyebrow">初中物理 · 电热（工作台 / 视频成片轨）</p>
          <h1>{jouleManifest.title}</h1>
          <p>Q = I²Rt 三段确定性程序与微观粒子隐喻分层呈现（独立离线课堂版采用实时德鲁德 P = I²R 模型）。</p>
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
