import { useEffect, useMemo, useState } from 'react';
import {
  ASSEMBLY_SPEEDS,
  ASSEMBLY_STEPS,
  FOCUS_PARTS,
  PATH_CONNECTIONS,
  PATH_SPEEDS,
  V3_MODES,
  V3_WIRE_TURNS,
  evaluateLegacyConn,
  type FocusPartId,
  type LegacyConnCode,
  type V3Mode,
} from '../render/rheostat-v3/legacyAdapter';
import { RheostatV3Canvas } from '../render/rheostat-v3/RheostatV3Canvas';
import { RheostatQuad2D } from '../render/rheostat-v3/RheostatQuad2D';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { useQualityMode } from '../ui/LessonControlBar';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { Formula, Frac, Op, Unit, Var } from '../ui/PhysMath';
import { useWatermark, Watermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlEnum,
  readUrlNumber,
} from '../runtime/urlPresets';
import { presetBoolean, presetEnum, presetNumber, presetPositions, validatePreset } from './presetValidation';

type EquivLinkMode = 'pair' | 'all' | 'free';
type QuadLinkMode = 'sync' | 'free';

const BTN_STYLE: React.CSSProperties = {
  minHeight: 42,
  padding: '0 16px',
  borderRadius: 10,
  border: '1px solid var(--pvl-control-border)',
  background: 'var(--pvl-control-bg)',
  color: 'var(--pvl-control-text)',
  fontSize: 17,
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  touchAction: 'manipulation',
};

const ACTIVE_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  borderColor: '#38bdf8',
  background: '#0ea5e9',
  color: '#041423',
};

const INFO_BTN_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  borderColor: 'var(--accent)',
  color: 'var(--accent)',
};

const SELECT_STYLE: React.CSSProperties = {
  ...BTN_STYLE,
  width: 'auto',
  height: 42,
  minHeight: 42,
  padding: '0 12px',
};

const FIELD_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--pvl-control-muted)',
  fontSize: 16,
  fontWeight: 600,
  whiteSpace: 'nowrap',
  flexShrink: 0,
};

const ALL_V3_MODES = V3_MODES.map((m) => m.id);
const ALL_LEGACY_CONNS = PATH_CONNECTIONS.map((c) => c.code);

export function RheostatLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const initialMode = useMemo(() => readUrlEnum(urlParams, 'mode', ALL_V3_MODES, 'structure'), [urlParams]);
  const initialConn = useMemo(() => readUrlEnum(urlParams, 'conn', ALL_LEGACY_CONNS, 'AD'), [urlParams]);
  const initialP = useMemo(() => readUrlNumber(urlParams, 'p', 0.5, { min: 0, max: 1, step: 0.01 }), [urlParams]);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();
  const mergedTopbar = useMergedStandaloneTopbar();
  const [mode, setMode] = useState<V3Mode>(initialMode);
  const [xray, setXray] = useState(() => readUrlBoolean(urlParams, 'xray', false));
  const [resetSignal, setResetSignal] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');

  // Mode 1: Structure
  const [showLabels, setShowLabels] = useState(true);
  const [focusPart, setFocusPart] = useState<FocusPartId | null>(null);
  const [focusPulseSignal, setFocusPulseSignal] = useState(0);
  const [structureSliderP, setStructureSliderP] = useState(initialP);

  // Mode 2: 8-step Assembly
  const [assemblyStep, setAssemblyStep] = useState(() =>
    readUrlNumber(urlParams, 'step', 0, { min: 0, max: ASSEMBLY_STEPS.length - 1, step: 1 }),
  );
  const [assemblyPlaying, setAssemblyPlaying] = useState(false);
  const [assemblySpeed, setAssemblySpeed] = useState(0.7);
  const [showAssemblyLabels, setShowAssemblyLabels] = useState(true);

  // Mode 3: Current Path (animation progress runs natively inside Three.js rAF — 0 React re-renders per frame!)
  const [pathConn, setPathConn] = useState<LegacyConnCode>(initialConn);
  const [pathSliderP, setPathSliderP] = useState(initialP);
  const [pathPlaying, setPathPlaying] = useState(false);
  const [pathResetSignal, setPathResetSignal] = useState(0);
  const [pathSpeed, setPathSpeed] = useState(1.0);

  // Mode 4: Resistance Analysis
  const [analysisConn, setAnalysisConn] = useState<LegacyConnCode>(initialConn);
  const [analysisSliderP, setAnalysisSliderP] = useState(initialP);
  const [showAnalysisHighlight, setShowAnalysisHighlight] = useState(false);

  // Mode 5: Equiv (AD / CA / BC / DB)
  const [equivLink, setEquivLink] = useState<EquivLinkMode>(() =>
    readUrlEnum(urlParams, 'link', ['pair', 'all', 'free'] as const, 'pair'),
  );
  const [equivPos, setEquivPos] = useState<[number, number, number, number]>([0.5, 0.5, 0.5, 0.5]);

  // Mode 6: Four Connections (AD / BC / AB / CD)
  const [quadLink, setQuadLink] = useState<QuadLinkMode>(() =>
    readUrlEnum(urlParams, 'link', ['sync', 'free'] as const, 'sync'),
  );
  const [quadPos, setQuadPos] = useState<[number, number, number, number]>([0.5, 0.5, 0.5, 0.5]);

  // Mode 2 auto-advance timer
  useEffect(() => {
    if (mode !== 'assembly' || !assemblyPlaying) return;
    if (assemblyStep >= ASSEMBLY_STEPS.length - 1) return;
    const intervalMs = Math.max(450, Math.round(1400 / assemblySpeed));
    const timer = window.setTimeout(() => {
      const nextStep = Math.min(ASSEMBLY_STEPS.length - 1, assemblyStep + 1);
      setAssemblyStep(nextStep);
      if (nextStep >= ASSEMBLY_STEPS.length - 1) {
        setAssemblyPlaying(false);
      }
    }, intervalMs);
    return () => window.clearTimeout(timer);
  }, [mode, assemblyPlaying, assemblySpeed, assemblyStep]);

  useLessonShortcuts({
    disabled: showNotes,
    onTogglePlay: () => {
      if (mode === 'assembly') {
        if (!assemblyPlaying && assemblyStep >= ASSEMBLY_STEPS.length - 1) {
          setAssemblyStep(0);
        }
        setAssemblyPlaying((v) => !v);
      } else if (mode === 'path') {
        setPathPlaying((v) => !v);
      }
    },
    onReset: () => {
      setFocusPart(null);
      setResetSignal((n) => n + 1);
    },
  });

  const active3DConn = mode === 'analysis' ? analysisConn : pathConn;
  const active3DP = mode === 'structure' ? structureSliderP : mode === 'analysis' ? analysisSliderP : pathSliderP;
  const pathEval = evaluateLegacyConn(pathConn, pathSliderP);
  const is2DMode = mode === 'equiv' || mode === 'quad';
  const active2DPositions = mode === 'equiv' ? equivPos : quadPos;
  useStageMetrics(
    'rheostat',
    is2DMode
      ? { mode, link_mode: mode === 'equiv' ? equivLink : quadLink, slider_p: Number(active2DPositions[0].toFixed(3)), quad_positions: active2DPositions.map((v) => v.toFixed(2)).join(','), xray }
      : { mode, connection: active3DConn, slider_p: Number(active3DP.toFixed(3)), effective_resistance_ohm: Number(evaluateLegacyConn(active3DConn, active3DP).state.effectiveResistanceOhm.toFixed(2)), xray },
  );

  useSceneDirector('rheostat', {
    getState: () => ({
      mode,
      xray,
      structureSliderP,
      pathConn,
      pathSliderP,
      analysisConn,
      analysisSliderP,
      assemblyStep,
      equivLink, equivPos, quadLink, quadPos,
      assemblySpeed, assemblyPlaying, pathSpeed, pathPlaying,
      showLabels, showAssemblyLabels, showAnalysisHighlight,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        mode: presetEnum(ALL_V3_MODES), xray: presetBoolean,
        structureSliderP: presetNumber(0, 1), pathSliderP: presetNumber(0, 1), analysisSliderP: presetNumber(0, 1),
        pathConn: presetEnum(ALL_LEGACY_CONNS), analysisConn: presetEnum(ALL_LEGACY_CONNS),
        assemblyStep: presetNumber(0, ASSEMBLY_STEPS.length - 1, true),
        equivLink: presetEnum(['pair', 'all', 'free']), quadLink: presetEnum(['sync', 'free']),
        equivPos: presetPositions, quadPos: presetPositions,
        assemblySpeed: presetEnum(ASSEMBLY_SPEEDS.map((s) => s.value)), pathSpeed: presetEnum(PATH_SPEEDS.map((s) => s.value)),
        assemblyPlaying: presetBoolean, pathPlaying: presetBoolean, showLabels: presetBoolean,
        showAssemblyLabels: presetBoolean, showAnalysisHighlight: presetBoolean,
      });
      if (typeof patch.mode === 'string') {
        setMode(patch.mode as V3Mode);
        if (patch.mode !== mode) {
          if (typeof patch.assemblyPlaying !== 'boolean') setAssemblyPlaying(false);
          if (typeof patch.pathPlaying !== 'boolean') setPathPlaying(false);
        }
      }
      if (typeof patch.xray === 'boolean') setXray(patch.xray);
      if (typeof patch.structureSliderP === 'number') setStructureSliderP(patch.structureSliderP);
      if (typeof patch.pathConn === 'string') {
        setPathConn(patch.pathConn as LegacyConnCode);
        if (patch.pathConn !== pathConn) {
          if (typeof patch.pathPlaying !== 'boolean') setPathPlaying(false);
          setPathResetSignal((n) => n + 1);
        }
      }
      if (typeof patch.pathSliderP === 'number') setPathSliderP(patch.pathSliderP);
      if (typeof patch.analysisConn === 'string') setAnalysisConn(patch.analysisConn as LegacyConnCode);
      if (typeof patch.analysisSliderP === 'number') setAnalysisSliderP(patch.analysisSliderP);
      if (typeof patch.assemblyStep === 'number') setAssemblyStep(patch.assemblyStep);
      if (typeof patch.equivLink === 'string') setEquivLink(patch.equivLink as EquivLinkMode);
      if (typeof patch.quadLink === 'string') setQuadLink(patch.quadLink as QuadLinkMode);
      if (Array.isArray(patch.equivPos)) setEquivPos([...patch.equivPos] as [number, number, number, number]);
      if (Array.isArray(patch.quadPos)) setQuadPos([...patch.quadPos] as [number, number, number, number]);
      if (typeof patch.assemblySpeed === 'number') setAssemblySpeed(patch.assemblySpeed);
      if (typeof patch.pathSpeed === 'number') setPathSpeed(patch.pathSpeed);
      const nextAssemblyStep = typeof patch.assemblyStep === 'number' ? patch.assemblyStep : assemblyStep;
      if (typeof patch.assemblyPlaying === 'boolean') {
        setAssemblyPlaying(patch.assemblyPlaying && nextAssemblyStep < ASSEMBLY_STEPS.length - 1);
      } else if (nextAssemblyStep >= ASSEMBLY_STEPS.length - 1) {
        setAssemblyPlaying(false);
      }
      if (typeof patch.pathPlaying === 'boolean') setPathPlaying(patch.pathPlaying);
      if (typeof patch.showLabels === 'boolean') setShowLabels(patch.showLabels);
      if (typeof patch.showAssemblyLabels === 'boolean') setShowAssemblyLabels(patch.showAssemblyLabels);
      if (typeof patch.showAnalysisHighlight === 'boolean') setShowAnalysisHighlight(patch.showAnalysisHighlight);
    },
    reset: () => {
      setMode('structure');
      setXray(false);
      setFocusPart(null);
      setShowLabels(true);
      setStructureSliderP(0.5);
      setAssemblyStep(0);
      setAssemblyPlaying(false);
      setAssemblySpeed(0.7);
      setShowAssemblyLabels(true);
      setPathConn('AD');
      setPathSliderP(0.5);
      setPathPlaying(false);
      setPathSpeed(1.0);
      setPathResetSignal((n) => n + 1);
      setAnalysisConn('AD');
      setAnalysisSliderP(0.5);
      setShowAnalysisHighlight(false);
      setEquivLink('pair');
      setEquivPos([0.5, 0.5, 0.5, 0.5]);
      setQuadLink('sync');
      setQuadPos([0.5, 0.5, 0.5, 0.5]);
      setResetSignal((n) => n + 1);
    },
    setNormalizedProgress: (progress) => {
      setStructureSliderP(progress);
      setPathSliderP(progress);
      setAnalysisSliderP(progress);
    },
    getReadyStatus: () => ({ ready: true, detail: `rheostat-${mode}` }),
    getUrlQuery: () =>
      mode === 'assembly' ? buildPresetQueryString({ mode, step: assemblyStep, xray })
        : mode === 'equiv' ? buildPresetQueryString({ mode, link: equivLink })
          : mode === 'quad' ? buildPresetQueryString({ mode, link: quadLink })
            : buildPresetQueryString({ mode, conn: mode === 'analysis' ? analysisConn : pathConn, p: Number((mode === 'structure' ? structureSliderP : mode === 'analysis' ? analysisSliderP : pathSliderP).toFixed(2)), xray }),
  });

  const handle3DSliderDrag = (nextP: number) => {
    if (mode === 'structure') setStructureSliderP(nextP);
    else if (mode === 'analysis') setAnalysisSliderP(nextP);
    else if (mode === 'path') setPathSliderP(nextP);
  };

  const selectEquivLink = (next: EquivLinkMode) => {
    setEquivLink(next);
    if (next === 'pair') setEquivPos(([a, , b]) => [a, a, b, b]);
    else if (next === 'all') setEquivPos(([a]) => [a, a, a, a]);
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
        background: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif',
        overflow: 'hidden',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {/* Top 6-mode Navigation Bar: left mode tabs & rightmost notes button stay fixed across all modes */}
      <nav aria-label="滑动变阻器教学模式" data-video-chrome="hide"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 14px',
          background: 'var(--pvl-bar-bg)',
          borderBottom: '1px solid var(--pvl-bar-border)',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8 }}>
          {mergedTopbar.merged && (
            <h1 className="standalone-title" style={{ marginRight: 6 }}>
              {mergedTopbar.title}
            </h1>
          )}
          {V3_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              data-mode={m.id}
              aria-pressed={mode === m.id}
              style={mode === m.id ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => {
                setMode(m.id);
                setAssemblyPlaying(false);
                setPathPlaying(false);
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
          {is3DMode && (
            <>
              <button
                type="button"
                aria-pressed={xray}
                style={xray ? ACTIVE_BTN_STYLE : BTN_STYLE}
                onClick={() => setXray((v) => !v)}
              >
                {xray ? '透视: 开' : '透视: 关'}
              </button>
              <button
                type="button"
                style={BTN_STYLE}
                title="复位 3D 视角与部件聚焦高亮"
                onClick={() => {
                  setFocusPart(null);
                  setResetSignal((n) => n + 1);
                }}
              >
                视角复位
              </button>
            </>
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

          {is3DMode && (
            <button
              type="button"
              style={BTN_STYLE}
              onClick={cycleQualityMode}
            >
              {qualityLabel}
            </button>
          )}

          {mergedTopbar.merged && mergedTopbar.toggleTheme && (
            <button
              type="button"
              aria-pressed={mergedTopbar.isLightTheme}
              data-testid="theme-toggle"
              style={mergedTopbar.isLightTheme ? ACTIVE_BTN_STYLE : BTN_STYLE}
              title="切换暗色实验棚 / 明亮教室高对比外观"
              onClick={mergedTopbar.toggleTheme}
            >
              {mergedTopbar.isLightTheme ? '暗色主题' : '明亮教室'}
            </button>
          )}

          {mergedTopbar.merged && mergedTopbar.toggleFullscreen && (
            <button
              type="button"
              aria-pressed={mergedTopbar.isFullscreen}
              style={mergedTopbar.isFullscreen ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={mergedTopbar.toggleFullscreen}
            >
              {mergedTopbar.isFullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </nav>

      {/* Main Visual Stage (Persistent WebGL Context kept alive across Modes 1-6 for 0ms switching) */}
      <div style={{ position: 'relative', flex: '1 1 auto', minHeight: 0, isolation: 'isolate' }}>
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
        {mode === 'path' && (
          <div className="stage-boundary-hint rheostat-path-hint" data-testid="rheostat-path-hint">
            路径向导速度仅示意阻碍差异，不表示电流大小（串联各处电流相等）
          </div>
        )}

        {/* Shared persistent 3-line Author Watermark (SSOT via Watermark.tsx) */}
        <Watermark visible={isStandalone || watermark.visible} />
      </div>

      {/* Bottom Mode-Specific Control Bar */}
      <footer aria-label="滑动变阻器控制栏" data-video-chrome="hide"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          padding: '10px 16px',
          background: 'var(--pvl-bar-bg)',
          borderTop: '1px solid var(--pvl-bar-border)',
          flexShrink: 0,
          fontSize: 16,
        }}
      >
        {mode === 'structure' && (
          <>
            <button
              type="button"
              aria-pressed={showLabels}
              style={showLabels ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowLabels((v) => !v)}
            >
              标注
            </button>
            {FOCUS_PARTS.map((part) => (
              <button
                key={part.id}
                type="button"
                aria-pressed={focusPart === part.id}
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
              aria-pressed={assemblyPlaying}
              style={assemblyPlaying ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => {
                if (!assemblyPlaying && assemblyStep >= ASSEMBLY_STEPS.length - 1) setAssemblyStep(0);
                setAssemblyPlaying((v) => !v);
              }}
            >
              {assemblyPlaying ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              style={BTN_STYLE}
              onClick={() => {
                setAssemblyPlaying(false);
                setAssemblyStep(0);
              }}
            >
              重置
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
              上一步
            </button>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} role="group" aria-label="组装速度">
              <span style={FIELD_LABEL_STYLE}>速度：</span>
              <div className="standalone-segmented">
                {ASSEMBLY_SPEEDS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    aria-pressed={assemblySpeed === s.value}
                    className={assemblySpeed === s.value ? 'primary-action' : 'secondary-action'}
                    onClick={() => setAssemblySpeed(s.value)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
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
              style={{ width: 200, height: 36 }}
            />
            <output
              aria-label="当前组装步数"
              style={{ minWidth: 44, textAlign: 'center', fontSize: 16, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--pvl-control-text)' }}
            >
              {assemblyStep + 1}/{ASSEMBLY_STEPS.length}
            </output>
            <button
              type="button"
              style={BTN_STYLE}
              disabled={assemblyStep >= ASSEMBLY_STEPS.length - 1}
              onClick={() => {
                setAssemblyPlaying(false);
                setAssemblyStep((s) => Math.min(ASSEMBLY_STEPS.length - 1, s + 1));
              }}
            >
              下一步
            </button>
            <button
              type="button"
              aria-pressed={showAssemblyLabels}
              style={showAssemblyLabels ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowAssemblyLabels((v) => !v)}
            >
              零件标签
            </button>
          </>
        )}

        {mode === 'path' && (
          <>
            <button
              type="button"
              aria-pressed={pathPlaying}
              style={pathPlaying ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setPathPlaying((v) => !v)}
            >
              {pathPlaying ? '暂停' : '播放'}
            </button>
            <button
              type="button"
              style={BTN_STYLE}
              onClick={() => {
                setPathPlaying(false);
                setPathResetSignal((n) => n + 1);
              }}
            >
              重置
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
              <span style={FIELD_LABEL_STYLE}>滑片 P：</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(pathSliderP * 100)}
                onChange={(e) => setPathSliderP(Number(e.target.value) / 100)}
                style={{ width: 200 }}
              />
              <span style={{ whiteSpace: 'nowrap' }}>{Math.round(pathSliderP * 100)}%</span>
            </label>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} role="group" aria-label="调速">
              <span style={FIELD_LABEL_STYLE}>调速：</span>
              <div className="standalone-segmented">
                {PATH_SPEEDS.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    aria-pressed={pathSpeed === s.value}
                    className={pathSpeed === s.value ? 'primary-action' : 'secondary-action'}
                    onClick={() => setPathSpeed(s.value)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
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
              <span style={FIELD_LABEL_STYLE}>滑片 P：</span>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(analysisSliderP * 100)}
                onChange={(e) => setAnalysisSliderP(Number(e.target.value) / 100)}
                style={{ width: 220 }}
              />
              <span style={{ whiteSpace: 'nowrap' }}>{Math.round(analysisSliderP * 100)}%</span>
            </label>
            <button
              type="button"
              aria-pressed={showAnalysisHighlight}
              style={showAnalysisHighlight ? ACTIVE_BTN_STYLE : BTN_STYLE}
              onClick={() => setShowAnalysisHighlight((v) => !v)}
            >
              {showAnalysisHighlight ? '隐藏有效电阻' : '显示有效电阻'}
            </button>
          </>
        )}

        {mode === 'equiv' && (
          <>
            <div className="standalone-segmented" role="group" aria-label="等效接法联动模式">
              {([['pair', '成对联动'], ['all', '四格联动'], ['free', '独立拖动']] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={equivLink === id} className={equivLink === id ? 'primary-action' : 'secondary-action'} onClick={() => selectEquivLink(id)}>
                  {label}
                </button>
              ))}
            </div>
            {equivLink === 'pair' && (
              <>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: 'var(--pvl-control-muted)' }}>A-D / A-C（上联）：</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(equivPos[0] * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setEquivPos(([, , b0, b1]) => [v, v, b0, b1]);
                    }}
                    style={{ width: 175 }}
                  />
                  <span>{Math.round(equivPos[0] * 100)}%</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: 'var(--pvl-control-muted)' }}>B-C / B-D（下联）：</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(equivPos[2] * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      setEquivPos(([a0, a1]) => [a0, a1, v, v]);
                    }}
                    style={{ width: 175 }}
                  />
                  <span>{Math.round(equivPos[2] * 100)}%</span>
                </label>
              </>
            )}
            {equivLink === 'all' && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: 'var(--pvl-control-muted)' }}>四格联动：</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(equivPos[0] * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setEquivPos([v, v, v, v]);
                  }}
                  style={{ width: 220 }}
                />
                <span>{Math.round(equivPos[0] * 100)}%</span>
              </label>
            )}
            {equivLink === 'free' && (
              <>
                <span style={{ color: 'var(--pvl-control-muted)' }}>可在画面中独立拖动任意滑片</span>
                <button type="button" style={BTN_STYLE} onClick={() => setEquivPos([0.5, 0.5, 0.5, 0.5])}>
                  全部居中 (50%)
                </button>
              </>
            )}
          </>
        )}

        {mode === 'quad' && (
          <>
            <div className="standalone-segmented" role="group" aria-label="四种接法联动模式">
              {([['sync', '四格联动'], ['free', '独立拖动']] as const).map(([id, label]) => (
                <button key={id} type="button" aria-pressed={quadLink === id} className={quadLink === id ? 'primary-action' : 'secondary-action'} onClick={() => { setQuadLink(id); if (id === 'sync') setQuadPos(([a]) => [a, a, a, a]); }}>
                  {label}
                </button>
              ))}
            </div>
            {quadLink === 'sync' ? (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: 'var(--pvl-control-muted)' }}>联动滑片：</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(quadPos[0] * 100)}
                  onChange={(e) => {
                    const v = Number(e.target.value) / 100;
                    setQuadPos([v, v, v, v]);
                  }}
                  style={{ width: 220 }}
                />
                <span>{Math.round(quadPos[0] * 100)}%</span>
              </label>
            ) : (
              <>
                <span style={{ color: 'var(--pvl-control-muted)' }}>可在画面中独立拖动任意滑片</span>
                <button type="button" style={BTN_STYLE} onClick={() => setQuadPos([0.5, 0.5, 0.5, 0.5])}>
                  全部居中 (50%)
                </button>
              </>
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
              <strong>下端决定有效段</strong>：“一上一下”接入时，电流经滑片 P 在电阻丝与金属杆间切换，有效段取决于所接的下端接线柱——接左下端 A（A-D、A-C）接入 AP 段，滑片右移阻值变大；接右下端 B（B-C、B-D）接入 BP 段，滑片右移阻值变小。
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
              <strong>立体拓扑、连续调阻与统一供电方向</strong>：3D 线圈按真实前后螺旋绕制，红色高亮仅标示<strong>当前接入电路的有效电阻丝段</strong>（不代表电阻丝发热）；滑片位置、有效段长度、路径转接与阻值读数统一按连续位置同步计算；3D 路径与 2D 实物回路共用同一电源接入端/流出端约定，确保各接法电流流向跨视图一致。
            </li>
            <li>
              <strong>串联灯泡电路模型（等效 / 四种接法）</strong>：按两节干电池 <Formula><Var>U</Var><Op>=</Op>3.0<Unit>V</Unit></Formula> 串联定值近似小灯泡（<Formula><Var sub="L">R</Var><Op>≈</Op>8.33<Unit>Ω</Unit></Formula>，额定参考 <Formula>2.5<Unit>V</Unit></Formula> / <Formula>0.3<Unit>A</Unit></Formula>）与 <Formula>0–20<Unit>Ω</Unit></Formula> 变阻器，底层按简化串联电路计算 <Formula><Var tone="current">I</Var><Op>=</Op><Frac num={<Var>U</Var>} den={<><Var sub="L">R</Var><Op>+</Op><Var tone="resistance" sub="eff">R</Var><Op>+</Op><Var sub="rod">r</Var></>} /></Formula> 与电功率 <Formula><Var tone="heat" sub="L">P</Var><Op>=</Op><Var tone="current" sup="2">I</Var><Var sub="L">R</Var></Formula>；画面亮度为<strong>定性亮度编码</strong>（相对最大功率 13% 以下截断置暗以示意高阻值下灯泡不亮的现象，并非经特定灯泡热平衡标定的物理起辉规律）。C-D 仅短接变阻器自身、回路仍串联灯泡故最亮（严禁不串用电器直接将 C-D 跨接电源，否则引发电源短路危险）。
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
              <strong>连续调阻近似与理想参数假设</strong>：为使每匝线圈清晰可数，3D 画面采用 22 匝结构，滑片接触区、有效段与阻值统一采用轴向连续调阻教学近似（不宣称还原逐匝微观接触过程），并忽略接触电阻、灯丝/电阻丝阻值随温度的变化与电源内阻；<Formula>20<Unit>Ω</Unit></Formula> / <Formula>2<Unit>A</Unit></Formula> 为教学示例铭牌，真实器材以实物标注和测量为准。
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
