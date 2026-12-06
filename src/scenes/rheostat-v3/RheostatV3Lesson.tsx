import { useEffect, useRef, useState } from 'react';
import {
  ASSEMBLY_SPEEDS,
  ASSEMBLY_STEPS,
  FOCUS_PARTS,
  PATH_CONNECTIONS,
  PATH_SPEEDS,
  V3_MODES,
  V3_WIRE_TURNS,
  WATERMARK_LINES,
  evaluateLegacyConn,
  type FocusPartId,
  type LegacyConnCode,
  type V3Mode,
} from './legacyAdapter';
import { RheostatV3Canvas, type ViewPreset } from './RheostatV3Canvas';
import { RheostatQuad2D } from './RheostatQuad2D';
import { LessonNotesModal } from '../../ui/LessonNotesModal';
import { Formula, Frac, Op, Unit, Var } from '../../ui/PhysMath';
import {
  QUALITY_PROFILES,
  type QualityMode,
  type QualityTier,
} from '../../render/qualityGovernor';
import { createLabAudioController } from '../../render/labAudio';

type EquivLinkMode = 'pair' | 'all' | 'free';
type QuadLinkMode = 'sync' | 'free';

const BTN_STYLE: React.CSSProperties = {
  minHeight: 38,
  padding: '0 15px',
  borderRadius: 10,
  border: '1px solid #355070',
  background: '#13243a',
  color: '#eef4fb',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const ACTIVE_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  borderColor: '#38bdf8',
  background: '#0ea5e9',
  color: '#041423',
};

const INFO_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  borderColor: 'rgba(92, 224, 178, 0.55)',
  color: '#5ce0b2',
};

const SELECT_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  width: 'auto',
  height: 38,
  minHeight: 38,
  padding: '0 10px',
};

const FIELD_LABEL_STYLE: React.CSSProperties = {
  color: '#94a3b8',
  whiteSpace: 'nowrap',
  flexShrink: 0,
};

export function RheostatV3Lesson() {
  const [mode, setMode] = useState<V3Mode>('structure');
  const [xray, setXray] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [viewPreset, setViewPreset] = useState<ViewPreset>('front');
  const [viewPresetSignal, setViewPresetSignal] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [qualityMode, setQualityMode] = useState<QualityMode>('auto');
  const [activeTier, setActiveTier] = useState<QualityTier>('balanced');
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

  const cycleQualityMode = () => {
    const order: readonly QualityMode[] = ['auto', 'high', 'balanced', 'safe'];
    const idx = order.indexOf(qualityMode);
    const next = order[(idx + 1) % order.length]!;
    setQualityMode(next);
    audioRef.current?.playSwitchClick();
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      audioRef.current?.setEnabled(next);
      if (next) audioRef.current?.playSwitchClick();
      return next;
    });
  };

  // Mode 1: Structure
  const [showLabels, setShowLabels] = useState(true);
  const [focusPart, setFocusPart] = useState<FocusPartId | null>(null);
  const [focusPulseSignal, setFocusPulseSignal] = useState(0);
  const [structureSliderP, setStructureSliderP] = useState(0.5);

  // Mode 2: 8-step Assembly
  const [assemblyStep, setAssemblyStep] = useState(0);
  const [assemblyPlaying, setAssemblyPlaying] = useState(false);
  const [assemblySpeed, setAssemblySpeed] = useState(0.7);
  const [showAssemblyLabels, setShowAssemblyLabels] = useState(true);

  // Mode 3: Current Path (animation progress runs natively inside Three.js rAF — 0 React re-renders per frame!)
  const [pathConn, setPathConn] = useState<LegacyConnCode>('AD');
  const [pathSliderP, setPathSliderP] = useState(0.5);
  const [pathPlaying, setPathPlaying] = useState(false);
  const [pathResetSignal, setPathResetSignal] = useState(0);
  const [pathSpeed, setPathSpeed] = useState(1.0);

  // Mode 4: Resistance Analysis
  const [analysisConn, setAnalysisConn] = useState<LegacyConnCode>('AD');
  const [analysisSliderP, setAnalysisSliderP] = useState(0.5);
  const [showAnalysisHighlight, setShowAnalysisHighlight] = useState(false);

  // Mode 5: Equiv (AD / CA / BC / DB)
  const [equivLink, setEquivLink] = useState<EquivLinkMode>('pair');
  const [equivPos, setEquivPos] = useState<[number, number, number, number]>([0.5, 0.5, 0.5, 0.5]);

  // Mode 6: Four Connections (AD / BC / AB / CD)
  const [quadLink, setQuadLink] = useState<QuadLinkMode>('sync');
  const [quadPos, setQuadPos] = useState<[number, number, number, number]>([0.5, 0.5, 0.5, 0.5]);

  // Mode 2 auto-advance timer
  useEffect(() => {
    if (mode !== 'assembly' || !assemblyPlaying) return;
    const intervalMs = Math.max(450, Math.round(1400 / assemblySpeed));
    const timer = window.setInterval(() => {
      setAssemblyStep((prev) => {
        if (prev >= ASSEMBLY_STEPS.length - 1) {
          setAssemblyPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [mode, assemblyPlaying, assemblySpeed]);

  // Spacebar play/pause shortcut for classroom demonstrations (assembly & path modes)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (showNotes || event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      if (mode === 'assembly') {
        event.preventDefault();
        setAssemblyPlaying((v) => {
          if (!v && assemblyStep >= ASSEMBLY_STEPS.length - 1) setAssemblyStep(0);
          return !v;
        });
      } else if (mode === 'path') {
        event.preventDefault();
        setPathPlaying((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, assemblyStep, showNotes]);

  const active3DConn = mode === 'analysis' ? analysisConn : pathConn;
  const active3DP = mode === 'structure' ? structureSliderP : mode === 'analysis' ? analysisSliderP : pathSliderP;
  const pathEval = evaluateLegacyConn(pathConn, pathSliderP);

  const handle3DSliderDrag = (nextP: number) => {
    audioRef.current?.playSliderStep(nextP);
    if (mode === 'structure') setStructureSliderP(nextP);
    else if (mode === 'analysis') setAnalysisSliderP(nextP);
    else if (mode === 'path') setPathSliderP(nextP);
  };

  const cycleEquivLink = () => {
    setEquivLink((prev) => (prev === 'pair' ? 'all' : prev === 'all' ? 'free' : 'pair'));
  };

  const handleEquivDrag = (idx: number, nextP: number) => {
    setEquivPos((prev) => {
      if (equivLink === 'all') return [nextP, nextP, nextP, nextP];
      if (equivLink === 'pair') {
        return idx < 2 ? [nextP, nextP, prev[2], prev[3]] : [prev[0], prev[1], nextP, nextP];
      }
      const copy: [number, number, number, number] = [...prev];
      copy[idx] = nextP;
      return copy;
    });
  };

  const handleQuadDrag = (idx: number, nextP: number) => {
    setQuadPos((prev) => {
      if (quadLink === 'sync') return [nextP, nextP, nextP, nextP];
      const copy: [number, number, number, number] = [...prev];
      copy[idx] = nextP;
      return copy;
    });
  };

  const is3DMode = mode !== 'equiv' && mode !== 'quad';

  return (
    <div
      data-testid="rheostat-v3-lesson"
      data-v3-mode={mode}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        background: '#07111f',
        color: '#eef4fb',
        fontFamily: '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
        overflow: 'hidden',
      }}
    >
      {/* Top 6-mode Navigation Bar */}
      <nav
        aria-label="滑动变阻器教学模式"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          padding: '8px 14px',
          background: 'rgba(11, 21, 36, 0.96)',
          borderBottom: '1px solid rgba(148, 163, 184, 0.18)',
          flexShrink: 0,
        }}
      >
        {V3_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            data-mode={m.id}
            aria-pressed={mode === m.id}
            style={mode === m.id ? ACTIVE_BTN_STYLE : BTN_STYLE}
            onClick={() => {
              audioRef.current?.playSwitchClick();
              setMode(m.id);
              setAssemblyPlaying(false);
              setPathPlaying(false);
            }}
          >
            {m.label}
          </button>
        ))}

        {is3DMode && (
          <div style={{ display: 'inline-flex', gap: 8, marginLeft: 8 }}>
            <button
              type="button"
              title="切换透视模式"
              aria-pressed={xray}
              style={xray ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setXray((v) => !v)}
            >
              {xray ? '👁️ 透视: 开' : '👁️ 透视: 关'}
            </button>
            <button
              type="button"
              title="切换正视与俯视视角（查看 20Ω 2A 铭牌）"
              aria-pressed={viewPreset === 'top'}
              style={viewPreset === 'top' ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => {
                setViewPreset((prev) => (prev === 'front' ? 'top' : 'front'));
                setViewPresetSignal((n) => n + 1);
              }}
            >
              {viewPreset === 'top' ? '📐 视角: 俯视' : '📐 视角: 正视'}
            </button>
            <button
              type="button"
              title="视角复位"
              style={BTN_STYLE}
              onClick={() => {
                setFocusPart(null);
                setViewPreset('front');
                setResetSignal((n) => n + 1);
              }}
            >
              🔄 复位
            </button>
            <button
              type="button"
              title="切换画质档位（自动模式在老旧教室一体机上自动降档保流畅）"
              style={BTN_STYLE}
              onClick={cycleQualityMode}
            >
              {qualityMode === 'auto'
                ? `🎨 画质: 自动(${QUALITY_PROFILES[activeTier].label})`
                : `🎨 画质: ${QUALITY_PROFILES[qualityMode].label}`}
            </button>
            <button
              type="button"
              title={soundEnabled ? '关闭实验室触感音效' : '开启实验室触感音效（课堂默认静音）'}
              aria-pressed={soundEnabled}
              style={soundEnabled ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={toggleSound}
            >
              {soundEnabled ? '🔊' : '🔇'}
            </button>
          </div>
        )}

        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={showNotes}
          style={INFO_BTN_STYLE}
          onClick={() => setShowNotes(true)}
        >
          原理说明
        </button>
      </nav>

      {/* Main Visual Stage (Persistent WebGL Context kept alive across Modes 1-6 for 0ms switching) */}
      <div style={{ position: 'relative', flex: '1 1 auto', minHeight: 0 }}>
        <div style={{ position: 'absolute', inset: 0, display: is3DMode ? 'block' : 'none' }}>
          <RheostatV3Canvas
            active={is3DMode}
            mode={mode}
            conn={active3DConn}
            sliderP={active3DP}
            xray={xray}
            showLabels={showLabels}
            focusPart={focusPart}
            focusPulseSignal={focusPulseSignal}
            resetSignal={resetSignal}
            viewPreset={viewPreset}
            viewPresetSignal={viewPresetSignal}
            assemblyStep={assemblyStep}
            showAssemblyLabels={showAssemblyLabels}
            pathPlaying={pathPlaying}
            pathSpeed={pathSpeed}
            pathResetSignal={pathResetSignal}
            onPathFinish={() => setPathPlaying(false)}
            onSliderChange={handle3DSliderDrag}
            showAnalysisHighlight={showAnalysisHighlight}
            qualityMode={qualityMode}
            onQualityTierChange={setActiveTier}
          />
        </div>
        {mode === 'equiv' && (
          <RheostatQuad2D
            variant="equiv"
            positions={equivPos}
            independentDrag
            onDragPosition={handleEquivDrag}
          />
        )}
        {mode === 'quad' && (
          <RheostatQuad2D
            variant="quad"
            positions={quadPos}
            independentDrag
            onDragPosition={handleQuadDrag}
          />
        )}

        {/* Persistent 3-line Author Watermark (ADR-045: always visible, non-interactive) */}
        <aside
          aria-label="课程水印"
          style={{
            position: 'absolute',
            right: 12,
            bottom: 8,
            textAlign: 'right',
            lineHeight: 1.35,
            fontSize: 11.5,
            color: 'rgba(226, 232, 240, 0.82)',
            background: 'transparent',
            textShadow: '0 1px 4px rgba(0, 0, 0, 0.85)',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          {WATERMARK_LINES.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </aside>
      </div>

      {/* Bottom Mode-Specific Control Bar */}
      <footer
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          padding: '10px 16px',
          background: 'rgba(11, 21, 36, 0.96)',
          borderTop: '1px solid rgba(148, 163, 184, 0.18)',
          flexShrink: 0,
          fontSize: 13.5,
        }}
      >
        {mode === 'structure' && (
          <>
            <span style={{ color: '#94a3b8' }}>标注控制:</span>
            <button
              type="button"
              style={showLabels ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowLabels((v) => !v)}
            >
              {showLabels ? '🏷️ 标注: 全部显示' : '🏷️ 标注: 全部隐藏'}
            </button>
            {FOCUS_PARTS.map((part) => (
              <button
                key={part.id}
                type="button"
                style={focusPart === part.id ? ACTIVE_BTN_STYLE : BTN_STYLE}
                onClick={() => {
                  setFocusPart(part.id);
                  setFocusPulseSignal((n) => n + 1);
                }}
              >
                {part.label}
              </button>
            ))}
          </>
        )}

        {mode === 'assembly' && (
          <>
            <button
              type="button"
              style={assemblyPlaying ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => {
                if (assemblyStep >= ASSEMBLY_STEPS.length - 1) setAssemblyStep(0);
                setAssemblyPlaying((v) => !v);
              }}
            >
              {assemblyPlaying ? '❚❚ 暂停' : '▶ 播放工序'}
            </button>
            <button
              type="button"
              style={BTN_STYLE}
              onClick={() => {
                setAssemblyPlaying(false);
                setAssemblyStep(0);
              }}
            >
              ↺ 重置
            </button>
            <button
              type="button"
              style={BTN_STYLE}
              disabled={assemblyStep <= 0}
              onClick={() => {
                setAssemblyPlaying(false);
                setAssemblyStep((s) => Math.max(0, s - 1));
              }}
            >
              ◀ 上一步
            </button>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>速度:</span>
              <select
                aria-label="组装速度"
                value={assemblySpeed}
                onChange={(e) => setAssemblySpeed(Number(e.target.value))}
                style={SELECT_STYLE}
              >
                {ASSEMBLY_SPEEDS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <input
              type="range"
              aria-label="组装进度"
              min={0}
              max={ASSEMBLY_STEPS.length - 1}
              step={1}
              value={assemblyStep}
              onChange={(e) => {
                setAssemblyPlaying(false);
                setAssemblyStep(Number(e.target.value));
              }}
              style={{ width: 140 }}
            />
            <button
              type="button"
              style={BTN_STYLE}
              disabled={assemblyStep >= ASSEMBLY_STEPS.length - 1}
              onClick={() => {
                setAssemblyPlaying(false);
                setAssemblyStep((s) => Math.min(ASSEMBLY_STEPS.length - 1, s + 1));
              }}
            >
              下一步 ▶
            </button>
            <button
              type="button"
              style={showAssemblyLabels ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowAssemblyLabels((v) => !v)}
            >
              {showAssemblyLabels ? '🏷️ 零件标签: 显示' : '🏷️ 零件标签: 隐藏'}
            </button>
          </>
        )}

        {mode === 'path' && (
          <>
            <button
              type="button"
              style={pathPlaying ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setPathPlaying((v) => !v)}
            >
              {pathPlaying ? '❚❚ 暂停' : '▶ 播放'}
            </button>
            <button
              type="button"
              style={BTN_STYLE}
              onClick={() => {
                setPathPlaying(false);
                setPathResetSignal((n) => n + 1);
              }}
            >
              ↺ 重置
            </button>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>接法:</span>
              <select
                aria-label="接法"
                value={pathConn}
                onChange={(e) => {
                  setPathConn(e.target.value as LegacyConnCode);
                  setPathPlaying(false);
                  setPathResetSignal((n) => n + 1);
                }}
                style={SELECT_STYLE}
              >
                {PATH_CONNECTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>✋ 拖动滑片P:</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(pathSliderP * 100)}
                onChange={(e) => setPathSliderP(Number(e.target.value) / 100)}
                style={{ width: 130 }}
              />
              <span style={{ whiteSpace: 'nowrap' }}>{Math.round(pathSliderP * 100)}%</span>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>调速:</span>
              <select
                aria-label="调速"
                value={pathSpeed}
                onChange={(e) => setPathSpeed(Number(e.target.value))}
                style={SELECT_STYLE}
              >
                {PATH_SPEEDS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <span style={{ color: '#38bdf8', fontWeight: 700 }}>
              圈数: {pathEval.activeTurns} / {V3_WIRE_TURNS}
            </span>
          </>
        )}

        {mode === 'analysis' && (
          <>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>接法:</span>
              <select
                aria-label="电阻变化接法"
                value={analysisConn}
                onChange={(e) => setAnalysisConn(e.target.value as LegacyConnCode)}
                style={SELECT_STYLE}
              >
                {PATH_CONNECTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={FIELD_LABEL_STYLE}>✋ 拖动滑片P:</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(analysisSliderP * 100)}
                onChange={(e) => setAnalysisSliderP(Number(e.target.value) / 100)}
                style={{ width: 160 }}
              />
              <span style={{ whiteSpace: 'nowrap' }}>{Math.round(analysisSliderP * 100)}%</span>
            </label>
            <button
              type="button"
              style={showAnalysisHighlight ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowAnalysisHighlight((v) => !v)}
            >
              {showAnalysisHighlight ? '⚪ 隐藏有效电阻及阻值' : '🔴 显示有效电阻及阻值'}
            </button>
          </>
        )}

        {mode === 'equiv' && (
          <>
            <button type="button" style={ACTIVE_BTN_STYLE} onClick={cycleEquivLink}>
              {equivLink === 'pair'
                ? '🔄 A-D/C-A与B-C/D-B成对联动'
                : equivLink === 'all'
                  ? '🔄 四种接法联动'
                  : '🖐️ 独立拖动'}
            </button>
            {equivLink === 'pair' && (
              <>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#94a3b8' }}>A-D / C-A (上联):</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(equivPos[0] * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setEquivPos(([, , b0, b1]) => [v, v, b0, b1]);
                    }}
                    style={{ width: 120 }}
                  />
                  <span>{Math.round(equivPos[0] * 100)}%</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#94a3b8' }}>B-C / D-B (下联):</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(equivPos[2] * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setEquivPos(([a0, a1]) => [a0, a1, v, v]);
                    }}
                    style={{ width: 120 }}
                  />
                  <span>{Math.round(equivPos[2] * 100)}%</span>
                </label>
              </>
            )}
            {equivLink === 'all' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8' }}>四格联动:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(equivPos[0] * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setEquivPos([v, v, v, v]);
                  }}
                  style={{ width: 160 }}
                />
                <span>{Math.round(equivPos[0] * 100)}%</span>
              </label>
            )}
            {equivLink === 'free' && (
              <>
                <span style={{ color: '#94a3b8' }}>可在画面中独立拖动任意滑片</span>
                <button type="button" style={BTN_STYLE} onClick={() => setEquivPos([0.5, 0.5, 0.5, 0.5])}>
                  全部居中 (50%)
                </button>
              </>
            )}
          </>
        )}

        {mode === 'quad' && (
          <>
            <button
              type="button"
              style={ACTIVE_BTN_STYLE}
              onClick={() => setQuadLink((v) => (v === 'sync' ? 'free' : 'sync'))}
            >
              {quadLink === 'sync' ? '🔄 四种接法联动' : '🖐️ 独立拖动'}
            </button>
            {quadLink === 'sync' ? (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8' }}>联动滑片:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(quadPos[0] * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setQuadPos([v, v, v, v]);
                  }}
                  style={{ width: 160 }}
                />
                <span>{Math.round(quadPos[0] * 100)}%</span>
              </label>
            ) : (
              <span style={{ color: '#94a3b8' }}>可在画面中独立拖动任意滑片</span>
            )}
          </>
        )}
      </footer>

      <LessonNotesModal
        open={showNotes}
        onClose={() => setShowNotes(false)}
        titleId="rheostat-notes-title"
      >
        <div className="standalone-note-block">
          <h3>一、为何“一上一下”才能变阻？滑片右移为何结果可能相反？</h3>
          <ul>
            <li>
              <strong>变阻原理（<Formula><Var tone="resistance">R</Var><Op>=</Op><Var>ρ</Var><Frac num={<Var tone="resistance">L</Var>} den={<Var>S</Var>} /></Formula>）</strong>：滑动变阻器通过改变接入电路的<strong>有效电阻丝长度 <Var tone="resistance">L</Var></strong> 来调节阻值。白瓷筒绝缘、线圈表面涂有绝缘漆（仅滑片接触轨迹刮漆导电），金属杆电阻极小可忽略。
            </li>
            <li>
              <strong>下端决定有效段</strong>：“一上一下”接入时，电流经滑片 P 在电阻丝与金属杆间切换，有效段取决于所接的下端接线柱——接左下端 A（A-D、C-A）接入 AP 段，滑片右移阻值变大；接右下端 B（B-C、D-B）接入 BP 段，滑片右移阻值变小。
            </li>
            <li>
              <strong>同下与同上的对照</strong>：同接下端 A-B 时全段电阻丝始终接入（恒为 <Formula>20<Unit>Ω</Unit></Formula>，滑片无效）；同接上端 C-D 时电流仅经低阻金属杆（变阻器自身阻值 <Formula><Op>≈</Op>0<Unit>Ω</Unit></Formula>，滑片无效）。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block">
          <h3>二、本动画依据的物理原理与视觉映射</h3>
          <ul>
            <li>
              <strong>立体拓扑与高亮编码</strong>：3D 线圈按真实前后螺旋绕制，红色高亮仅标示<strong>当前接入电路的有效电阻丝段</strong>（不代表电阻丝发热）。
            </li>
            <li>
              <strong>串联灯泡电路模型（等效 / 四种接法）</strong>：按两节干电池 <Formula><Var>U</Var><Op>=</Op>3.0<Unit>V</Unit></Formula> 串联 <Formula>2.5<Unit>V</Unit></Formula> / <Formula>0.3<Unit>A</Unit></Formula> 小灯泡（<Formula><Var sub="L">R</Var><Op>≈</Op>8.33<Unit>Ω</Unit></Formula>）与 <Formula>0–20<Unit>Ω</Unit></Formula> 变阻器，严格依欧姆定律 <Formula><Var tone="current">I</Var><Op>=</Op><Frac num={<Var>U</Var>} den={<><Var sub="L">R</Var><Op>+</Op><Var tone="resistance" sub="eff">R</Var><Op>+</Op><Var sub="rod">r</Var></>} /></Formula>、电功率 <Formula><Var tone="heat" sub="L">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var sub="L">R</Var></Formula> 与白炽钨丝可见光起辉阈值计算——当接入阻值较大（<Formula><Var tone="resistance" sub="eff">R</Var><Op>≥</Op>15<Unit>Ω</Unit></Formula>，含 A-B <Formula>20<Unit>Ω</Unit></Formula>）时仍有微弱电流，但灯丝功率低于起辉阈值，人眼表现为不亮；C-D 仅短接变阻器自身、回路仍串联灯泡故最亮（若不串用电器直接将 C-D 接电源，则会引发电源短路危险）。
            </li>
          </ul>
        </div>

        <div className="standalone-note-block standalone-note-boundary">
          <h3>三、面向初中教学的简化与科学边界</h3>
          <ul>
            <li>
              <strong>小人分速是概念隐喻（S1）</strong>：稳恒串联电路中各处电流 <Var tone="current">I</Var> 处处相等；“电流路径”模式中小人在电阻丝上慢、在金属杆上快，仅用于隐喻单位长度电阻与电势降落差异，<strong>不能推断</strong>金属杆内电流大于电阻丝，也不可将小人速度等同于电子漂移速度。
            </li>
            <li>
              <strong>连续调阻与理想参数假设</strong>：为使每匝线圈清晰可数，3D 画面采用 22 匝密绕结构，阻值按轴向连续线性近似，并忽略接触电阻、温升引起的灯丝/电阻丝阻值变化与电源内阻；<Formula>20<Unit>Ω</Unit></Formula> / <Formula>2<Unit>A</Unit></Formula> 为教学示例铭牌，真实器材以实物标注和测量为准。
            </li>
            <li>
              <strong>二维四格示意属性</strong>：“等效”与“四种接法”页面为二维同源电路示意，重在同步对比有效段与灯泡亮度，不替代三维机械结构细节。
            </li>
          </ul>
        </div>
      </LessonNotesModal>
    </div>
  );
}
