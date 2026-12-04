import { useCallback, useMemo, useState, type ComponentType } from 'react';
import {
  calculateRheostat,
  type RheostatConnection,
  type RheostatState,
} from '../domain/rheostat';
import { evaluateRheostatCircuit } from '../domain/rheostat-circuit';
import type { RheostatStageProps } from '../render/RheostatLiteCanvas';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import { useTeachingClock } from '../runtime/useTeachingClock';
import { StageFrame } from '../ui/StageFrame';
import { useWatermark } from '../render/Watermark';
import { RHEOSTAT_DURATION_SECONDS, RHEOSTAT_INPUTS, SHOT_SPECS, rheostatManifest } from './manifest';
import { WireDiagram } from './WireDiagram';

type LessonStage = 'observe' | 'compare' | 'challenge';
type Prediction = RheostatState['rightwardEffect'];

const CONNECTIONS = RHEOSTAT_INPUTS.connection.options as RheostatConnection[];
const COMPARE_CONNECTIONS: RheostatConnection[] = ['A+C', 'B+C', 'A+B', 'C+D'];
const EFFECT_LABELS: Record<Prediction, string> = {
  increase: '变大',
  decrease: '变小',
  unchanged: '不变',
};

function percentLabel(progress: number): string {
  const clamped = Math.min(1, Math.max(0, progress));
  if (clamped >= 0.995) return '100%';
  if (clamped <= 0.005) return '0%';
  return `${Math.round(clamped * 100)}%`;
}

const R_MAX = RHEOSTAT_INPUTS.nominalResistance.default;
const TRACE_DURATION_SECONDS = RHEOSTAT_DURATION_SECONDS;

function StateFacts({ state }: { state: RheostatState }) {
  return (
    <dl className="state-facts" aria-live="polite">
      <div><dt>有效段</dt><dd>{state.activeSegment}</dd></div>
      <div><dt>理想阻值</dt><dd>{state.effectiveResistanceOhm.toFixed(2)} Ω</dd></div>
      <div><dt>向右移动</dt><dd>{EFFECT_LABELS[state.rightwardEffect]}</dd></div>
    </dl>
  );
}

function ObserveStage({
  connection,
  sliderP,
  setConnection,
  setSliderP,
  VisualStage,
  isLite,
}: {
  connection: RheostatConnection;
  sliderP: number;
  setConnection: (connection: RheostatConnection) => void;
  setSliderP: (value: number) => void;
  VisualStage: ComponentType<RheostatStageProps>;
  isLite: boolean;
}) {
  const state = calculateRheostat(connection, sliderP, R_MAX);
  const circuit = evaluateRheostatCircuit(connection, sliderP, R_MAX);
  const [prediction, setPrediction] = useState<Prediction | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [powered, setPowered] = useState(Boolean(SHOT_SPECS.rheostat.setup.powered));
  const [renderStatus, setRenderStatus] = useState(isLite ? '2D LITE READY · 无 3D 引擎' : 'WebGL2 检测中');
  const [trackerMode, setTrackerMode] = useState<'point' | 'person'>('person');
  const [xray, setXray] = useState(false);
  const onRenderStatus = useCallback((status: string) => setRenderStatus(status), []);
  const trace = useTeachingClock({ durationSeconds: TRACE_DURATION_SECONDS });
  const watermark = useWatermark();
  const pathProgress = trace.progress;

  useStageMetrics('rheostat', {
    path_progress: pathProgress,
    effective_resistance_ohm: state.effectiveResistanceOhm,
    active_segment: state.activeSegment,
    connection,
    slider_p: sliderP,
  });

  useSceneDirector('rheostat', {
    getState: () => ({
      connection,
      sliderP,
      pathProgress,
      powered,
      trackerMode,
      xray,
    }),
    applyState: (patch) => {
      const nextConnection = (patch.connection as RheostatConnection | undefined) ?? connection;
      const nextSliderP = typeof patch.sliderP === 'number' ? patch.sliderP : sliderP;
      const nextState = calculateRheostat(nextConnection, nextSliderP, R_MAX);
      if (patch.connection !== undefined) {
        setConnection(nextConnection);
        setPrediction(null);
        setRevealed(false);
      }
      if (typeof patch.sliderP === 'number') {
        setSliderP(nextSliderP);
        setPrediction(null);
        setRevealed(false);
      }
      if (patch.powered !== undefined) setPowered(Boolean(patch.powered));
      if (patch.trackerMode === 'point' || patch.trackerMode === 'person') setTrackerMode(patch.trackerMode);
      if (patch.xray !== undefined) setXray(Boolean(patch.xray));
      if (typeof patch.pathProgress === 'number') {
        if (nextState.activeSegment === 'NONE' && patch.pathProgress > 0) {
          throw new Error('Declared pathProgress parameter cannot be applied when activeSegment is NONE');
        }
        trace.seek(patch.pathProgress * TRACE_DURATION_SECONDS);
      } else if (patch.connection !== undefined || patch.sliderP !== undefined) {
        trace.reset();
      }
    },
    reset: () => {
      const setup = SHOT_SPECS.rheostat.setup;
      setConnection(
        (setup.connection as RheostatConnection | undefined)
          ?? (RHEOSTAT_INPUTS.connection.default as RheostatConnection),
      );
      setSliderP(typeof setup.sliderP === 'number' ? setup.sliderP : RHEOSTAT_INPUTS.sliderPosition.default);
      setPowered(Boolean(setup.powered));
      setTrackerMode('person');
      setXray(false);
      setPrediction(null);
      setRevealed(false);
      trace.reset();
    },
    setNormalizedProgress: (progress) => {
      trace.seek(progress * TRACE_DURATION_SECONDS);
    },
    getReadyStatus: () => {
      if (isLite) return { ready: true, detail: 'canvas2d-lite-ready' };
      const panel = typeof document !== 'undefined' ? document.querySelector('[data-testid="webgl-panel"]') : null;
      const evidence = panel?.getAttribute('data-render-evidence');
      if (evidence === 'drawn') return { ready: true, detail: renderStatus };
      if (evidence === 'error' || evidence === 'blank') {
        return { ready: false, error: renderStatus || `WebGL evidence=${evidence}`, detail: evidence };
      }
      return { ready: false, detail: renderStatus };
    },
    togglePlay: () => {
      if (state.activeSegment !== 'NONE') trace.toggle();
    },
    stepClock: (deltaSeconds) => {
      if (state.activeSegment !== 'NONE') trace.step(deltaSeconds);
    },
  });

  const chooseConnection = (next: RheostatConnection) => {
    setConnection(next);
    setPrediction(null);
    setRevealed(false);
    trace.reset();
  };
  const moveSlider = (value: number) => {
    setSliderP(value);
    setPrediction(null);
    setRevealed(false);
    trace.reset();
  };

  return (
    <div className="lesson-grid">
      <section className="visual-card" aria-labelledby="model-title">
        <StageFrame watermark={watermark.visible}>
          <div className="rheostat-stage">
            <div className="rheostat-frame">
              <VisualStage
                sliderP={sliderP}
                activeSegment={state.activeSegment}
                pathProgress={pathProgress}
                trackerMode={trackerMode}
                xray={xray}
                onStatus={onRenderStatus}
              />
              <p
                className="stage-caption"
                data-path-progress={pathProgress.toFixed(4)}
                data-effective-resistance-ohm={state.effectiveResistanceOhm.toFixed(4)}
                data-active-segment={state.activeSegment}
                data-connection={connection}
                data-slider-p={sliderP.toFixed(4)}
              >
                <span>连续螺旋 · {connection} · P={sliderP.toFixed(2)} · 路径 {percentLabel(pathProgress)} · {state.effectiveResistanceOhm.toFixed(2)} Ω</span>
                <span>红色 = 被选择的有效段，不代表发热</span>
                <span>
                  {connection === 'C+D'
                    ? 'C+D：直通金属杆'
                    : connection === 'A+B'
                      ? '滑片不起作用：全段始终接入'
                      : `有效段 ${state.activeSegment} · 向右：${EFFECT_LABELS[state.rightwardEffect]}`}
                </span>
                {powered && circuit.shortCircuit && (
                  <span className="stage-warning">C+D：直通金属杆 · 短接警示：不是正常调阻状态</span>
                )}
              </p>
            </div>
          </div>
        </StageFrame>
        <div className="stage-tools">
          <div className="section-heading">
            <div>
              <p className="eyebrow">观察与追踪</p>
              <h2 id="model-title">有效电阻丝究竟在哪？</h2>
            </div>
            <span className={renderStatus.includes('READY') ? 'status-chip ready' : 'status-chip'} data-testid="render-status">
              {renderStatus}
            </span>
          </div>
          <div className="path-controls">
            <button
              type="button"
              className="secondary-action"
              disabled={state.activeSegment === 'NONE'}
              onClick={trace.toggle}
            >
              {trace.state.playing ? '暂停路径' : trace.state.atEnd ? '重新追踪' : '播放路径'}
            </button>
            <label className="field compact-field">
              <span>追踪进度 <output>{percentLabel(pathProgress)}</output></span>
              <input
                aria-label="路径追踪进度"
                type="range"
                min="0"
                max="1"
                step="0.001"
                value={pathProgress}
                disabled={state.activeSegment === 'NONE'}
                onChange={(event) => trace.seek(Number(event.target.value) * TRACE_DURATION_SECONDS)}
              />
            </label>
            <label className="field compact-field">
              <span>追踪标记</span>
              <select aria-label="追踪标记" value={trackerMode} onChange={(event) => setTrackerMode(event.target.value as 'point' | 'person')}>
                <option value="point">光点</option>
                <option value="person">小人</option>
              </select>
            </label>
            <label className="switch-row xray-toggle">
              <input type="checkbox" checked={xray} onChange={(event) => setXray(event.target.checked)} />
              <span>透视显影</span>
            </label>
          </div>
          <WireDiagram connection={connection} sliderP={sliderP} rMaxOhm={R_MAX} />
        </div>
      </section>

      <aside className="control-card" aria-labelledby="experiment-title">
        <p className="eyebrow">实验控制</p>
        <h2 id="experiment-title">先预测，再验证</h2>

        <label className="field">
          <span>接线端子</span>
          <select value={connection} onChange={(event) => chooseConnection(event.target.value as RheostatConnection)}>
            {CONNECTIONS.map((value) => <option key={value}>{value}</option>)}
          </select>
        </label>

        <label className="field range-field">
          <span>滑片位置 P <output>{sliderP.toFixed(2)}</output></span>
          <input
            aria-label="滑片位置"
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={sliderP}
            onChange={(event) => moveSlider(Number(event.target.value))}
          />
          <span className="range-hints"><span>A 端</span><span>B 端</span></span>
        </label>

        <fieldset className="prediction-box">
          <legend>若把滑片向右移动，理想阻值会怎样？</legend>
          <div className="choice-row">
            {(Object.keys(EFFECT_LABELS) as Prediction[]).map((value) => (
              <button
                key={value}
                type="button"
                className={prediction === value ? 'choice selected' : 'choice'}
                aria-pressed={prediction === value}
                onClick={() => {
                  setPrediction(value);
                  setRevealed(false);
                }}
              >
                {EFFECT_LABELS[value]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="primary-action"
            disabled={prediction === null}
            onClick={() => setRevealed(true)}
          >
            验证我的预测
          </button>
          {revealed && (
            <div className={prediction === state.rightwardEffect ? 'feedback correct' : 'feedback revise'} role="status">
              <strong>{prediction === state.rightwardEffect ? '预测正确' : '再追踪一遍路径'}</strong>
              <span>
                {connection} 的有效段是 {state.activeSegment}；滑片向右时，理想阻值
                {EFFECT_LABELS[state.rightwardEffect]}。
              </span>
            </div>
          )}
        </fieldset>

        <StateFacts state={state} />

        <div className="power-panel">
          <label className="switch-row">
            <input type="checkbox" checked={powered} onChange={(event) => setPowered(event.target.checked)} />
            <span>显示“接通教学电源”后的电流</span>
          </label>
          {powered && (
            <div className={circuit.shortCircuit || circuit.overCurrent ? 'power-readout danger' : 'power-readout'} aria-live="polite">
              <strong>
                {circuit.shortCircuit
                  ? 'C+D：直通金属杆'
                  : circuit.overCurrent
                    ? `电流过大警示：I ≈ ${circuit.currentA?.toFixed(3) ?? '—'} A`
                    : `I ≈ ${circuit.currentA?.toFixed(3) ?? '—'} A`}
              </strong>
              <span>路径：{circuit.path.join(' → ')}</span>
              <small>
                示例 U={circuit.supplyVoltageV} V，Rmax={R_MAX} Ω，额定电流按 {circuit.nominalCurrentA} A 教学示例，金属杆按 {circuit.rodResistanceOhm} Ω 近似；不保证真实器材额定安全。
              </small>
            </div>
          )}
        </div>

        <details className="assumption-note">
          <summary>这个模型的边界</summary>
          {rheostatManifest.assumptions.map((item) => (
            <p key={item}>{item}</p>
          ))}
          {rheostatManifest.nonInferences.map((item) => (
            <p key={item}>{item}</p>
          ))}
        </details>
      </aside>
    </div>
  );
}

function CompareStage({ sliderP, setSliderP }: { sliderP: number; setSliderP: (value: number) => void }) {
  const [showVerdict, setShowVerdict] = useState(false);
  const states = COMPARE_CONNECTIONS.map((connection) => calculateRheostat(connection, sliderP, R_MAX));

  return (
    <section className="lesson-section" aria-labelledby="compare-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">同一滑片位置</p>
          <h2 id="compare-title">为什么向右移动，结果不同？</h2>
        </div>
        <button type="button" className="secondary-action" onClick={() => setShowVerdict((value) => !value)}>
          {showVerdict ? '隐藏结论' : '显示结论'}
        </button>
      </div>
      <p className="section-intro">四格共用 P={sliderP.toFixed(2)}。先看红色段，再判断它是在变长、变短，还是不经过线圈。</p>
      <div className="compare-grid">
        {states.map((state) => (
          <article key={state.connection} className="compare-card">
            <header><strong>{state.connection}</strong><span>{state.effectiveResistanceOhm.toFixed(2)} Ω</span></header>
            <WireDiagram connection={state.connection} sliderP={sliderP} rMaxOhm={R_MAX} compact />
            <p className={state.rightwardEffect === 'unchanged' ? 'verdict neutral' : 'verdict'}>
              {state.activeSegment === 'NONE'
                ? '滑片不起作用：没有电阻丝经过'
                : state.connection === 'A+B'
                  ? '滑片不起作用：全段始终接入'
                  : `向右：${EFFECT_LABELS[state.rightwardEffect]}`}
            </p>
            {showVerdict && (
              <p className="verdict-note">
                {state.connection === 'C+D'
                  ? '仅表示端子 C、D 之间金属杆直通；接电源时是短接警示，不是正常调阻。'
                  : state.connection === 'A+B'
                    ? '两格用于说明“滑片无效”的对照。'
                    : `P 到 ${state.activeSegment[0]} 端的电阻丝在${state.rightwardEffect === 'increase' ? '变长' : '变短'}，`
                      + `所以理想阻值${EFFECT_LABELS[state.rightwardEffect]}。`}
              </p>
            )}
          </article>
        ))}
      </div>
      <label className="field compare-slider">
        <span>同步移动四格滑片 P <output>{sliderP.toFixed(2)}</output></span>
        <input aria-label="同步滑片位置" type="range" min="0" max="1" step="0.01" value={sliderP} onChange={(event) => setSliderP(Number(event.target.value))} />
      </label>
      <p className="section-footnote">
        四格取代表接法：A+D 与 A+C 物理等效（同为 AP 段），B+D 与 B+C 物理等效（同为 BP 段）；
        六种接法的完整覆盖由“观察与追踪”的接法切换承载。
      </p>
    </section>
  );
}

function ChallengeStage({ connection, sliderP }: { connection: RheostatConnection; sliderP: number }) {
  const [answer, setAnswer] = useState<'left' | 'right' | null>(null);
  const [checked, setChecked] = useState(false);
  const state = calculateRheostat(connection, sliderP, R_MAX);
  const expected: 'left' | 'right' | null = state.activeSegment === 'AP'
    ? 'right'
    : state.activeSegment === 'BP'
      ? 'left'
      : null;
  const correct = answer === expected;

  return (
    <section className="lesson-section challenge" aria-labelledby="challenge-title">
      <div>
        <p className="eyebrow">迁移挑战</p>
        <h2 id="challenge-title">闭合开关前，怎样把接入阻值调到最大？</h2>
        <p>当前接法是 <strong>{connection}</strong>。将滑片移到哪一端，接入电阻丝路径最长？</p>
      </div>
      {expected === null ? (
        <div className="feedback revise">
          <strong>这条接法不提供可调电阻。</strong>
          <span>请回到“观察与追踪”选择 A+C 或 B+C 后再挑战。</span>
        </div>
      ) : (
        <div className="challenge-actions">
          <button type="button" className={answer === 'left' ? 'choice selected' : 'choice'} onClick={() => { setAnswer('left'); setChecked(false); }}>移到 A 端</button>
          <button type="button" className={answer === 'right' ? 'choice selected' : 'choice'} onClick={() => { setAnswer('right'); setChecked(false); }}>移到 B 端</button>
          <button type="button" className="primary-action" disabled={!answer} onClick={() => setChecked(true)}>检查答案</button>
        </div>
      )}
      {checked && expected !== null && (
        <div className={correct ? 'feedback correct' : 'feedback revise'} role="status">
          <strong>{correct ? '判断正确' : '再想一次有效段'}</strong>
          <span>
            {connection} 的有效段是 {state.activeSegment}。把滑片移到
            {expected === 'right' ? '远离' : '靠近'}所接电阻丝端的位置，接入的电阻丝最长。
          </span>
        </div>
      )}
    </section>
  );
}

export function RheostatLessonCore({
  VisualStage,
  isLite = false,
}: {
  VisualStage: ComponentType<RheostatStageProps>;
  isLite?: boolean;
}) {
  const [stage, setStage] = useState<LessonStage>('observe');
  const setup = SHOT_SPECS.rheostat.setup;
  const [connection, setConnection] = useState<RheostatConnection>(
    (setup.connection as RheostatConnection | undefined)
      ?? (RHEOSTAT_INPUTS.connection.default as RheostatConnection),
  );
  const [sliderP, setSliderP] = useState(
    typeof setup.sliderP === 'number' ? setup.sliderP : RHEOSTAT_INPUTS.sliderPosition.default,
  );
  const state = useMemo(() => calculateRheostat(connection, sliderP, R_MAX), [connection, sliderP]);

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电学</p>
          <h1>{rheostatManifest.title}</h1>
          <p>从一个真实问题出发，追踪有效电阻丝，再比较六种接法。</p>
        </div>
        <div className="hero-question">
          <span>本课核心问题</span>
          <strong>为什么同一个方向移动滑片，阻值可能变大、变小或不变？</strong>
        </div>
      </header>

      <nav className="lesson-steps" aria-label="教学步骤">
        <button type="button" className={stage === 'observe' ? 'active' : ''} aria-current={stage === 'observe' ? 'step' : undefined} onClick={() => setStage('observe')}>
          <span>01</span> 观察与追踪
        </button>
        <button type="button" className={stage === 'compare' ? 'active' : ''} aria-current={stage === 'compare' ? 'step' : undefined} onClick={() => setStage('compare')}>
          <span>02</span> 四格比较
        </button>
        <button type="button" className={stage === 'challenge' ? 'active' : ''} aria-current={stage === 'challenge' ? 'step' : undefined} onClick={() => setStage('challenge')}>
          <span>03</span> 迁移挑战
        </button>
      </nav>

      {stage === 'observe' && (
        <ObserveStage
          connection={connection}
          sliderP={sliderP}
          setConnection={setConnection}
          setSliderP={setSliderP}
          VisualStage={VisualStage}
          isLite={isLite}
        />
      )}
      {stage === 'compare' && <CompareStage sliderP={sliderP} setSliderP={setSliderP} />}
      {stage === 'challenge' && <ChallengeStage connection={connection} sliderP={sliderP} />}

      <footer className="lesson-footer">
        当前状态：{connection} · P={sliderP.toFixed(2)} · {state.effectiveResistanceOhm.toFixed(2)} Ω
        <span>
          {isLite
            ? `2D 轻量示意版（无 3D 引擎）· 教学示例 Rmax=${R_MAX} Ω`
            : `教学示例 Rmax=${R_MAX} Ω（取自场景合同）；真实器材参数以铭牌和测量为准。`}
        </span>
      </footer>
    </article>
  );
}
