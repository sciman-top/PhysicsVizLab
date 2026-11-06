import { useEffect, useState } from 'react';
import { MotorCanvas } from '../render/MotorCanvas';
import type { MotorMode } from '../domain/dc-motor';

const DURATION_SECONDS = 12;
const MODE_LABELS: Record<MotorMode, string> = {
  basic: '无换向器',
  manual_swap: '手动换接',
  commutator: '有换向器',
};

export function MotorLesson() {
  const [timeSeconds, setTimeSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [mode, setMode] = useState<MotorMode>('commutator');
  const [reverseMagnetic, setReverseMagnetic] = useState(false);
  const [reversePower, setReversePower] = useState(false);
  const [manualSwap, setManualSwap] = useState(false);
  const [showB, setShowB] = useState(true);
  const [showI, setShowI] = useState(true);
  const [showF, setShowF] = useState(true);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setTimeSeconds((value) => {
        const next = Math.min(DURATION_SECONDS, value + 0.05 * speed);
        if (next >= DURATION_SECONDS) setPlaying(false);
        return next;
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [playing, speed]);

  const reset = () => {
    setPlaying(false);
    setTimeSeconds(0);
    setManualSwap(false);
  };

  return (
    <article className="lesson-page">
      <header className="lesson-hero">
        <div>
          <p className="eyebrow">初中物理 · 电动机</p>
          <h1>直流电动机：电流在磁场中受到力</h1>
          <p>用同一套状态观察磁场 B、电流 I、安培力 F 与转动方向，再比较自动换向和手动换接。</p>
        </div>
        <div className="hero-question">
          <span>本课核心问题</span>
          <strong>为什么线圈能连续转动？改变磁场或电源方向后，转向会怎样变化？</strong>
        </div>
      </header>

      <section className="lesson-grid motor-layout">
        <div className="visual-card">
          <MotorCanvas
            timeSeconds={timeSeconds}
            mode={mode}
            reverseMagnetic={reverseMagnetic}
            reversePower={reversePower}
            manualSwap={manualSwap}
            showB={showB}
            showI={showI}
            showF={showF}
          />
          <div className="motor-caption">
            <span>2.5D 解释图 · 方向箭头是教学示意</span>
            <span>t = {timeSeconds.toFixed(2)} s</span>
          </div>
        </div>

        <aside className="control-card" aria-labelledby="motor-controls-title">
          <p className="eyebrow">实验控制</p>
          <h2 id="motor-controls-title">拆开观察 B / I / F</h2>
          <div className="motor-actions">
            <button type="button" className="primary-action" onClick={() => setPlaying((value) => !value)}>{playing ? '暂停' : '运行'}</button>
            <button type="button" className="secondary-action" onClick={() => setTimeSeconds((value) => Math.min(DURATION_SECONDS, value + 0.25))}>单步 +0.25 s</button>
            <button type="button" className="secondary-action" onClick={reset}>复位</button>
          </div>

          <label className="field range-field">
            <span>教学时间 <output>{timeSeconds.toFixed(2)} s</output></span>
            <input aria-label="电动机教学时间" type="range" min="0" max={DURATION_SECONDS} step="0.01" value={timeSeconds} onChange={(event) => { setPlaying(false); setTimeSeconds(Number(event.target.value)); }} />
          </label>
          <label className="field">
            <span>播放速度</span>
            <select aria-label="电动机播放速度" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
              <option value="0.5">0.5×</option>
              <option value="1">1×</option>
              <option value="2">2×</option>
            </select>
          </label>

          <fieldset className="motor-fieldset">
            <legend>换向模式</legend>
            <div className="choice-row">
              {(Object.keys(MODE_LABELS) as MotorMode[]).map((value) => (
                <button key={value} type="button" className={mode === value ? 'choice selected' : 'choice'} aria-pressed={mode === value} onClick={() => { setMode(value); setTimeSeconds(0); setPlaying(false); }}>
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
            <label><input type="checkbox" checked={reverseMagnetic} onChange={(event) => { setReverseMagnetic(event.target.checked); setTimeSeconds(0); }} />反转磁极</label>
            <label><input type="checkbox" checked={reversePower} onChange={(event) => { setReversePower(event.target.checked); setTimeSeconds(0); }} />反转电源</label>
          </div>

          <details className="assumption-note" open>
            <summary>模型边界</summary>
            <p>这是教学用转动近似：线圈受力、反电动势、粘滞摩擦和库仑摩擦由确定性状态模型计算。无换向器会在某一姿态停转；手动换接只响应按钮；有换向器在中性区短暂断流。</p>
          </details>
        </aside>
      </section>

      <footer className="lesson-footer">
        当前模式：{MODE_LABELS[mode]} · {reverseMagnetic ? '磁场反向' : '磁场正常'} · {reversePower ? '电源反向' : '电源正常'}
        <span>截图按钮只导出当前 2D 画面；媒体逐帧导出由 T07 制作链负责。</span>
      </footer>
    </article>
  );
}
