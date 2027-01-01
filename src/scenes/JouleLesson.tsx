import { useMemo, useState } from 'react';
import {
  DRUDE_CURRENT_DEFAULT,
  DRUDE_CURRENT_MAX,
  DRUDE_CURRENT_MIN,
  DRUDE_RESISTANCE_DEFAULT,
  DRUDE_RESISTANCE_MAX,
  DRUDE_RESISTANCE_MIN,
} from '../domain/joule-drude';
import { JouleDrudeCanvas } from '../render/JouleDrudeCanvas';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlNumber,
} from '../runtime/urlPresets';
import { LessonControlBar } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Formula, Frac, Op, Sqrt, Sym, Unit, Var } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { getSceneManifest } from './manifest';
import { presetBoolean, presetEnum, presetNumber, validatePreset } from './presetValidation';

const STANDALONE_SPEEDS = [0.25, 0.5, 1, 1.5, 2] as const;

function readUrlStandaloneSpeed(params: URLSearchParams): number {
  const raw = params.get('speed');
  if (raw === null || raw.trim() === '') return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1;
  let nearest: number = STANDALONE_SPEEDS[0];
  let minDiff = Math.abs(parsed - nearest);
  for (const candidate of STANDALONE_SPEEDS) {
    const diff = Math.abs(parsed - candidate);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = candidate;
    }
  }
  return nearest;
}

export function JouleLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(() => readUrlStandaloneSpeed(urlParams));
  const [currentA, setCurrentA] = useState<number>(() =>
    readUrlNumber(urlParams, 'I', DRUDE_CURRENT_DEFAULT, {
      min: DRUDE_CURRENT_MIN,
      max: DRUDE_CURRENT_MAX,
      step: 0.1,
    }),
  );
  const [resistanceOhm, setResistanceOhm] = useState<number>(() =>
    readUrlNumber(urlParams, 'R', DRUDE_RESISTANCE_DEFAULT, {
      min: DRUDE_RESISTANCE_MIN,
      max: DRUDE_RESISTANCE_MAX,
      step: 1,
    }),
  );
  const [showTracer, setShowTracer] = useState(() => readUrlBoolean(urlParams, 'tracer', true));
  const [showNotes, setShowNotes] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);

  const powerW = currentA * currentA * resistanceOhm;

  const handleReset = () => {
    setCurrentA(DRUDE_CURRENT_DEFAULT);
    setResistanceOhm(DRUDE_RESISTANCE_DEFAULT);
    setSpeed(1);
    setPlaying(true);
    setShowTracer(true);
    setResetSignal((n) => n + 1);
  };

  useLessonShortcuts({
    disabled: showNotes,
    onTogglePlay: () => setPlaying((v) => !v),
    onReset: handleReset,
  });

  useStageMetrics('joule', {
    current_a: currentA,
    resistance_ohm: resistanceOhm,
    power_w: Number(powerW.toFixed(2)),
    speed,
    playing,
  });

  useSceneDirector('joule', {
    getState: () => ({
      currentA,
      resistanceOhm,
      speed,
      playing,
      showTracer,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        currentA: presetNumber(DRUDE_CURRENT_MIN, DRUDE_CURRENT_MAX),
        resistanceOhm: presetNumber(DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX),
        speed: presetEnum(STANDALONE_SPEEDS), playing: presetBoolean, showTracer: presetBoolean,
      });
      if (typeof patch.currentA === 'number') setCurrentA(patch.currentA);
      if (typeof patch.resistanceOhm === 'number') setResistanceOhm(patch.resistanceOhm);
      if (typeof patch.speed === 'number') setSpeed(patch.speed);
      if (typeof patch.playing === 'boolean') setPlaying(patch.playing);
      if (typeof patch.showTracer === 'boolean') setShowTracer(patch.showTracer);
    },
    reset: handleReset,
    togglePlay: () => setPlaying((v) => !v),
    setNormalizedProgress: (progress) => {
      const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
      setCurrentA(Number((DRUDE_CURRENT_MIN + clamped * (DRUDE_CURRENT_MAX - DRUDE_CURRENT_MIN)).toFixed(1)));
    },
    getReadyStatus: () => ({ ready: true, detail: 'joule-drude-canvas2d-ready' }),
    getUrlQuery: () => buildPresetQueryString({ I: currentA, R: resistanceOhm, speed, tracer: showTracer }),
  });

  return (
    <article className="lesson-page standalone-lesson">
      <section className="joule-layout">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div className="joule-stage standalone-stage">
            <JouleDrudeCanvas
              currentA={currentA}
              resistanceOhm={resistanceOhm}
              speed={speed}
              playing={playing}
              showTracer={showTracer}
              resetSignal={resetSignal}
              randomSeed={getSceneManifest('joule')?.randomSeed ?? 42}
            />
            <div className="stage-boundary-hint" data-testid="joule-boundary-hint">
              颜色与基础振幅表示电热功率 <Formula><Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula>，非真实温度
            </div>
          </div>
        </StageFrame>

        <LessonControlBar>
          <div className="standalone-group">
            <button type="button" className="primary-action" aria-pressed={playing} onClick={() => setPlaying((v) => !v)}>
              {playing ? '暂停' : '播放'}
            </button>
            <button type="button" className="secondary-action" onClick={handleReset}>
              复位
            </button>
          </div>

          <div className="standalone-group" role="group" aria-label="播放速度">
            <span style={{ color: 'var(--pvl-control-muted)', fontSize: 16, fontWeight: 600 }}>速度</span>
            <div className="standalone-segmented">
              {STANDALONE_SPEEDS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={speed === value}
                  className={speed === value ? 'primary-action' : 'secondary-action'}
                  onClick={() => setSpeed(value)}
                >
                  {value}×
                </button>
              ))}
            </div>
          </div>

          <label className="standalone-range">
            <Var tone="current">I</Var>
            <input
              aria-label="电流"
              type="range"
              min={DRUDE_CURRENT_MIN}
              max={DRUDE_CURRENT_MAX}
              step={0.1}
              value={currentA}
              onChange={(event) => setCurrentA(Number(event.target.value))}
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
              onChange={(event) => setResistanceOhm(Number(event.target.value))}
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
              <strong>德鲁德（Drude）导电散射示意</strong>：自由电子（<Sym tone="electron" sup="−">e</Sym>）始终做无规运动（<Formula><Var tone="current">I</Var><Op>=</Op>0</Formula> 时净漂移为 0）；通电后带负电的电子在左负右正的电场中向右加速（与规定电流方向向左相反），撞击晶格正离子后向各方向散射（含反向弹回），并按示意粒子的归一化超额动能指标触发局部回弹与散射事件微光提示。
            </li>
            <li>
              <strong>电热功率可视化编码（<Formula><Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula>）</strong>：在本动画采用的固定参数简谐近似下，晶格以恒定固有频率（约 <Formula>4.14<Unit>Hz</Unit></Formula> 教学缩放频率）振动，正离子的伪彩色热度编码（冷蓝 → 鲜红，非物理黑体色温）与基础振动幅度直接编码当前<strong>总电热功率 <Formula><Var tone="heat">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula></strong>（真实晶体的多模态与非谐温度效应不在本模型范围内）；任意等 <Formula><Var tone="current" sup="2">I</Var><Var tone="resistance">R</Var></Formula> 组合视觉强度相同，便于控制变量对照。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block standalone-note-boundary">
          <h3>三、面向初中教学的简化与科学边界</h3>
          <ul>
            <li>
              <strong>速度比例与教学参数压缩</strong>：真实金属自由电子无规运动速率（受量子费米分布支配，约 <Formula>10<sup className="phys-sup">6</sup><Unit>m/s</Unit></Formula>；室温经典热速率约 <Formula>10<sup className="phys-sup">5</sup><Unit>m/s</Unit></Formula>）远大于定向漂移速度（约 <Formula>10<sup className="phys-sup">−4</sup><Unit>m/s</Unit></Formula>）；动画非同比例压缩二者差距，且将漂移上限保持在无规热速率以下以保留散射折返形态（可见电子 16–48 颗、功率切换带约 <Formula>0.15<Unit>s</Unit></Formula> 视觉平滑滞后，<Var sub="d">v</Var> 随 <Var>R</Var> 定性递增而非严格线性正比）。
            </li>
            <li>
              <strong>经典半涌现混合示意模型</strong>：真实金属导电遵循量子费米气体与声子/缺陷散射，本动画以二维倾斜硬球晶格与恒频阻尼简谐振子示意——局部回弹与散射闪光由示意粒子的归一化能量指标触发（用于标示散射事件，非金属内部真实可见电火花），宏观功率及基础色带/振幅仍由 <Formula><Var>P</Var><Op>=</Op><Var sup="2">I</Var><Var>R</Var></Formula> 独立规定以保证精确控制变量对照。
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
