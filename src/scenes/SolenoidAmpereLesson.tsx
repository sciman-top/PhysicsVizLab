import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  SOLENOID_CASES,
  computeRightHandPose,
  computeSolenoidPhysicsState,
  type CoreMode,
  type HandGripMode,
  type SolenoidCaseId,
} from '../domain/solenoidAmpere';
import {
  SolenoidAmpere3DCanvas,
  type SolenoidCameraCommandType,
  type SolenoidStageMode,
} from '../render/SolenoidAmpere3DCanvas';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlEnum,
} from '../runtime/urlPresets';
import { LessonControlBar, useQualityMode } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Sym, Var } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { useMergedStandaloneTopbar } from '../ui/StandaloneTopbarContext';
import { useLessonShortcuts } from '../ui/useLessonShortcuts';
import { presetBoolean, presetEnum, validatePreset } from './presetValidation';

const STAGE_MODES = ['winding', 'single', 'compare-winding', 'compare-current'] as const;
const CASE_IDS_STR = ['1', '2', '3', '4'] as const;
const CORE_MODES = ['hollow', 'iron', 'iron-xray'] as const;
const GRIP_MODES = ['default', 'alternate'] as const;

const STAGE_LABELS: Record<SolenoidStageMode, string> = {
  winding: '① 绕线过程',
  single: '② 安培定则',
  'compare-winding': '③ 同电流对比',
  'compare-current': '④ 同绕法对比',
};

const CORE_LABELS: Record<CoreMode, string> = {
  hollow: '铁芯：空心',
  iron: '铁芯：实心',
  'iron-xray': '铁芯：透视',
};

// Shared look of the bottom-left in-stage scientific boundary notes (classroom back-row floor: 17px)
const STAGE_NOTE_STYLE: CSSProperties = {
  padding: '8px 14px',
  borderRadius: 10,
  background: 'var(--pvl-pill-bg)',
  color: 'var(--pvl-pill-text)',
  fontSize: 17,
  fontWeight: 600,
  lineHeight: 1.4,
  letterSpacing: '0.01em',
  pointerEvents: 'none',
  maxWidth: 820,
};

export function SolenoidAmpereLesson() {
  const urlParams = useMemo(() => readMergedUrlParams(), []);
  const initialStage = useMemo(() => readUrlEnum(urlParams, 'stage', STAGE_MODES, 'single'), [urlParams]);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const watermark = useWatermark();

  const [stage, setStage] = useState<SolenoidStageMode>(initialStage);
  const [caseId, setCaseId] = useState<SolenoidCaseId>(() => {
    const raw = readUrlEnum(urlParams, 'case', CASE_IDS_STR, '1');
    return Number(raw) as SolenoidCaseId;
  });
  const [comparePairIndex, setComparePairIndex] = useState<0 | 1>(() =>
    readUrlEnum(urlParams, 'pair', ['0', '1'] as const, '0') === '1' ? 1 : 0,
  );

  // Manual teacher-controlled winding progress (NEVER auto-plays on load)
  const [windingProgressA, setWindingProgressA] = useState(0);
  const [windingProgressB, setWindingProgressB] = useState(0);
  const progressARef = useRef(0);
  const progressBRef = useRef(0);
  const [windingPlaying, setWindingPlaying] = useState<'none' | 'A' | 'B' | 'both'>('none');

  // Independent layer toggles (clean initial state: only +/- terminals & lead in/out arrows, zero auto-play)
  const [showHand, setShowHand] = useState(() => readUrlBoolean(urlParams, 'hand', false));
  const [handTranslucent, setHandTranslucent] = useState(() => readUrlBoolean(urlParams, 'handXray', false));
  const [handGrip, setHandGrip] = useState<HandGripMode>(() =>
    readUrlEnum(urlParams, 'grip', GRIP_MODES, 'default'),
  );
  const [showCurrentArrows, setShowCurrentArrows] = useState(
    () =>
      readUrlBoolean(urlParams, 'current', false) ||
      (initialStage !== 'winding' && readUrlBoolean(urlParams, 'play', false)),
  );
  const [wireTranslucent, setWireTranslucent] = useState(() => readUrlBoolean(urlParams, 'wireXray', false));
  const [currentSpeed, setCurrentSpeed] = useState<0.25 | 0.5 | 1 | 1.5 | 2 | 3>(0.5);
  const [currentReplaySeq, setCurrentReplaySeq] = useState(0);
  const [showPoles, setShowPoles] = useState(() => readUrlBoolean(urlParams, 'poles', false));
  const [showTerminals, setShowTerminals] = useState(() => readUrlBoolean(urlParams, 'terminals', true));
  const [showFieldLines, setShowFieldLines] = useState(() => readUrlBoolean(urlParams, 'lines', false));
  const [showCompasses, setShowCompasses] = useState(() => readUrlBoolean(urlParams, 'compass', false));
  const [coreMode, setCoreMode] = useState<CoreMode>(() =>
    readUrlEnum(urlParams, 'core', CORE_MODES, 'hollow'),
  );
  const [playingFlow, setPlayingFlow] = useState(
    () => initialStage !== 'winding' && readUrlBoolean(urlParams, 'play', false),
  );
  const [showNotes, setShowNotes] = useState(false);

  const { qualityMode, setActiveTier, cycleQualityMode, qualityLabel } = useQualityMode('auto');
  const mergedTopbar = useMergedStandaloneTopbar();
  const [renderStatus, setRenderStatus] = useState<{ ready: boolean; error?: string }>({ ready: false });
  const [cameraCommand, setCameraCommand] = useState<{ id: number; type: SolenoidCameraCommandType } | null>(null);
  const camSeqRef = useRef(0);

  const issueCameraCommand = (type: SolenoidCameraCommandType) => {
    camSeqRef.current += 1;
    setCameraCommand({ id: camSeqRef.current, type });
  };

  // Smooth manual-triggered winding animation loop (stops automatically at 1.0, slows down on Turn 1)
  useEffect(() => {
    if (stage !== 'winding' || windingPlaying === 'none') return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      let finishedA = windingPlaying === 'B';
      let finishedB = windingPlaying === 'A';
      if (windingPlaying === 'A' || windingPlaying === 'both') {
        const prev = progressARef.current;
        const speed = prev < 0.18 ? 0.085 : 0.18;
        const next = Math.min(1, prev + dt * speed);
        progressARef.current = next;
        setWindingProgressA(next);
        if (next >= 1) finishedA = true;
      }
      if (windingPlaying === 'B' || windingPlaying === 'both') {
        const prev = progressBRef.current;
        const speed = prev < 0.18 ? 0.085 : 0.18;
        const next = Math.min(1, prev + dt * speed);
        progressBRef.current = next;
        setWindingProgressB(next);
        if (next >= 1) finishedB = true;
      }

      if (finishedA && finishedB) {
        setWindingPlaying('none');
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [stage, windingPlaying]);

  const togglePlayWinding = (target: 'A' | 'B' | 'both') => {
    if (windingPlaying === target) {
      setWindingPlaying('none');
      return;
    }
    if (target === 'A' && progressARef.current >= 0.999) {
      progressARef.current = 0;
      setWindingProgressA(0);
    } else if (target === 'B' && progressBRef.current >= 0.999) {
      progressBRef.current = 0;
      setWindingProgressB(0);
    } else if (target === 'both') {
      if (progressARef.current >= 0.999 || progressBRef.current >= 0.999) {
        progressARef.current = 0;
        progressBRef.current = 0;
        setWindingProgressA(0);
        setWindingProgressB(0);
      }
    }
    setWindingPlaying(target);
  };

  const resetView = () => {
    issueCameraCommand('reset');
    setWindingPlaying('none');
    if (stage === 'winding') {
      progressARef.current = 0;
      progressBRef.current = 0;
      setWindingProgressA(0);
      setWindingProgressB(0);
    } else {
      setPlayingFlow(false);
      setShowCurrentArrows(false);
      setWireTranslucent(false);
      setCurrentSpeed(0.5);
      setShowHand(false);
      setHandTranslucent(false);
      setHandGrip('default');
      setShowPoles(false);
      setShowFieldLines(false);
      setShowCompasses(false);
      setCoreMode('hollow');
      setShowTerminals(true);
    }
  };

  const togglePlayFlow = () => {
    if (stage === 'winding') return;
    if (playingFlow) {
      setPlayingFlow(false);
      return;
    }
    if (!showCurrentArrows) {
      setShowCurrentArrows(true);
      setCurrentReplaySeq((n) => n + 1);
    }
    setPlayingFlow(true);
  };

  const replayFlow = () => {
    if (stage === 'winding') return;
    setShowCurrentArrows(true);
    setCurrentReplaySeq((n) => n + 1);
    setPlayingFlow(true);
  };

  const toggleCurrentArrows = () => {
    setShowCurrentArrows((prev) => {
      const next = !prev;
      if (!next) {
        setPlayingFlow(false);
      }
      return next;
    });
  };

  const cycleCoreMode = () => {
    setCoreMode((prev) => (prev === 'hollow' ? 'iron' : prev === 'iron' ? 'iron-xray' : 'hollow'));
  };

  const switchStage = (next: SolenoidStageMode) => {
    setWindingPlaying('none');
    setPlayingFlow(false);
    setStage(next);
    issueCameraCommand('reset');
  };

  useLessonShortcuts({
    disabled: showNotes,
    onTogglePlay: () => {
      if (stage !== 'winding') togglePlayFlow();
    },
    onReset: resetView,
  });

  useStageMetrics('solenoid-ampere', {
    stage,
    case_id: caseId,
    show_hand: showHand,
    hand_grip: handGrip,
    core_mode: coreMode,
    show_field_lines: showFieldLines,
    show_compasses: showCompasses,
    show_poles: showPoles,
  });

  useSceneDirector('solenoid-ampere', {
    getState: () => ({
      stage,
      caseId: String(caseId),
      comparePairIndex,
      showCurrentArrows,
      wireTranslucent,
      currentSpeed,
      playingFlow,
      showHand,
      handTranslucent,
      handGrip,
      coreMode,
      showTerminals,
      showFieldLines,
      showCompasses,
      showPoles,
    }),
    applyState: (patch) => {
      validatePreset(patch, {
        stage: presetEnum(STAGE_MODES),
        caseId: presetEnum(CASE_IDS_STR),
        comparePairIndex: presetEnum([0, 1] as const),
        showCurrentArrows: presetBoolean,
        wireTranslucent: presetBoolean,
        currentSpeed: presetEnum([0.25, 0.5, 1, 1.5, 2, 3] as const),
        playingFlow: presetBoolean,
        showHand: presetBoolean,
        handTranslucent: presetBoolean,
        handGrip: presetEnum(GRIP_MODES),
        coreMode: presetEnum(CORE_MODES),
        showTerminals: presetBoolean,
        showFieldLines: presetBoolean,
        showCompasses: presetBoolean,
        showPoles: presetBoolean,
      });
      const effectiveStage: SolenoidStageMode =
        typeof patch.stage === 'string' ? (patch.stage as SolenoidStageMode) : stage;
      if (typeof patch.stage === 'string' && patch.stage !== stage) {
        switchStage(effectiveStage);
      }
      if (typeof patch.caseId === 'string') setCaseId(Number(patch.caseId) as SolenoidCaseId);
      if (patch.comparePairIndex === 0 || patch.comparePairIndex === 1) {
        setComparePairIndex(patch.comparePairIndex);
      }
      const nextShowCurrent =
        typeof patch.showCurrentArrows === 'boolean' ? patch.showCurrentArrows : showCurrentArrows;
      if (typeof patch.showCurrentArrows === 'boolean') setShowCurrentArrows(patch.showCurrentArrows);
      if (typeof patch.wireTranslucent === 'boolean') setWireTranslucent(patch.wireTranslucent);
      if (typeof patch.currentSpeed === 'number') {
        setCurrentSpeed(patch.currentSpeed as 0.25 | 0.5 | 1 | 1.5 | 2 | 3);
      }
      if (effectiveStage === 'winding' || !nextShowCurrent) {
        setPlayingFlow(false);
      } else if (typeof patch.playingFlow === 'boolean') {
        setPlayingFlow(patch.playingFlow);
      }
      if (typeof patch.handTranslucent === 'boolean') setHandTranslucent(patch.handTranslucent);
      if (typeof patch.showTerminals === 'boolean') setShowTerminals(patch.showTerminals);
      if (typeof patch.showHand === 'boolean') setShowHand(patch.showHand);
      if (typeof patch.handGrip === 'string') setHandGrip(patch.handGrip as HandGripMode);
      if (typeof patch.coreMode === 'string') setCoreMode(patch.coreMode as CoreMode);
      if (typeof patch.showFieldLines === 'boolean') setShowFieldLines(patch.showFieldLines);
      if (typeof patch.showCompasses === 'boolean') setShowCompasses(patch.showCompasses);
      if (typeof patch.showPoles === 'boolean') setShowPoles(patch.showPoles);
    },
    reset: resetView,
    togglePlay: togglePlayFlow,
    setNormalizedProgress: () => {},
    getReadyStatus: () => ({ ...renderStatus, detail: `solenoid-ampere-3d-${stage}-case${caseId}` }),
    getUrlQuery: () => buildPresetQueryString({
      stage, case: caseId, pair: comparePairIndex, hand: showHand, handXray: handTranslucent,
      grip: handGrip, current: showCurrentArrows, wireXray: wireTranslucent, poles: showPoles,
      terminals: showTerminals, lines: showFieldLines, compass: showCompasses, core: coreMode, play: playingFlow,
    }),
  });

  const activeCase = SOLENOID_CASES[caseId];
  const activePhysics = computeSolenoidPhysicsState(activeCase.winding, activeCase.currentDir);
  const activePose = computeRightHandPose(activePhysics.northSignX, handGrip);

  const isCompareStage = stage === 'compare-winding' || stage === 'compare-current';
  const gripButtonLabel = isCompareStage
    ? handGrip === 'default'
      ? '手掌朝前 ⇄'
      : '手背朝前 ⇄'
    : activePose.armSide === 'below'
      ? '下方握 ⇄'
      : '上方握 ⇄';
  const gripButtonTitle = isCompareStage
    ? '切换握法（手掌朝前/手背朝前），证明拇指所指 N 极不变'
    : '切换下方握/上方握，证明拇指所指 N 极不变';

  return (
    <article className="lesson-page standalone-lesson" style={{ gap: 8 }}>
      {/* Top stage navigation bar: aligns with RheostatLesson & ConvexLensLesson so bottom bar stays single-row */}
      <nav
        aria-label="通电螺线管教学阶段"
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 12px',
          borderRadius: 12,
          border: '1px solid var(--pvl-bar-border)',
          background: 'var(--pvl-bar-bg)',
          flexShrink: 0,
        }}
      >
        <div className="standalone-group" role="group" aria-label="教学阶段">
          {mergedTopbar.merged && (
            <h1 className="standalone-title" style={{ marginRight: 4 }}>
              {mergedTopbar.title}
            </h1>
          )}
          {STAGE_MODES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={stage === m}
              className={stage === m ? 'primary-action' : 'secondary-action'}
              style={{ minWidth: 98, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15.5 }}
              onClick={() => switchStage(m)}
            >
              {STAGE_LABELS[m]}
            </button>
          ))}
        </div>

        <div className="standalone-group" role="group" aria-label="组合选择">
          <select
            aria-label="选择绕线与电流组合"
            disabled={stage === 'winding'}
            value={stage === 'single' ? String(caseId) : String(comparePairIndex)}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (stage === 'single') setCaseId(v as SolenoidCaseId);
              else setComparePairIndex(v as 0 | 1);
            }}
            className="secondary-action"
            style={{
              width: 256,
              minHeight: 40,
              height: 40,
              padding: '0 10px',
              fontSize: 15,
              fontWeight: 600,
              cursor: stage === 'winding' ? 'not-allowed' : 'pointer',
              background: stage === 'winding' ? 'var(--pvl-disabled-bg)' : 'var(--pvl-control-bg)',
              color: stage === 'winding' ? 'var(--pvl-disabled-text)' : 'var(--pvl-control-text)',
              border: stage === 'winding' ? '1px dashed var(--pvl-disabled-border)' : '1px solid var(--pvl-control-border)',
              borderRadius: 8,
            }}
          >
            {stage === 'winding' ? (
              <option value="0">手动绕线对比（A vs B）</option>
            ) : stage === 'single' ? (
              ([1, 2, 3, 4] as const).map((id) => (
                <option key={id} value={id}>
                  {SOLENOID_CASES[id].label}
                </option>
              ))
            ) : stage === 'compare-winding' ? (
              <>
                <option value={0}>组合 1 / 2（左正右负 · A vs B）</option>
                <option value={1}>组合 3 / 4（左负右正 · A vs B）</option>
              </>
            ) : (
              <>
                <option value={0}>组合 1 / 3（绕法 A · 电流相反）</option>
                <option value={1}>组合 2 / 4（绕法 B · 电流相反）</option>
              </>
            )}
          </select>
        </div>

        <div className="standalone-group" role="group" aria-label="视角与工具">
          <button
            type="button"
            className="secondary-action"
            style={{ minWidth: 60, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15.5 }}
            onClick={resetView}
          >
            复位
          </button>
          <button
            type="button"
            className="secondary-action"
            style={{ minWidth: 60, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15.5 }}
            onClick={() => issueCameraCommand('back180')}
            title="转到螺线管背面观察：正面电流的上下方向看起来反转，但 N、S 极所在的端不变（再点一次转回正面）"
          >
            背面
          </button>
          <button
            type="button"
            className="secondary-action"
            style={{ minWidth: 60, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15.5 }}
            onClick={() => issueCameraCommand('top')}
            title="俯视：从正上方读出三枚小磁针的 N 极指向"
          >
            俯视
          </button>
          <span className="standalone-divider" aria-hidden="true" />
          <button
            type="button"
            className="standalone-info-btn"
            style={{ minWidth: 84, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15.5 }}
            onClick={() => setShowNotes(true)}
          >
            原理说明
          </button>
          <button
            type="button"
            className="secondary-action"
            style={{ minWidth: 118, minHeight: 40, height: 40, padding: '0 12px', fontSize: 15 }}
            onClick={cycleQualityMode}
            title="切换渲染画质档位"
          >
            {qualityLabel}
          </button>
          {mergedTopbar.merged && mergedTopbar.toggleTheme && (
            <button
              type="button"
              className="secondary-action"
              aria-pressed={mergedTopbar.isLightTheme}
              data-testid="theme-toggle"
              title="切换暗色实验棚 / 明亮教室高对比外观"
              style={{
                minWidth: 82,
                minHeight: 40,
                height: 40,
                fontSize: 15.5,
                borderColor: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-border)' : undefined,
                background: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-bg)' : undefined,
                color: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-text)' : undefined,
              }}
              onClick={mergedTopbar.toggleTheme}
            >
              {mergedTopbar.isLightTheme ? '暗色主题' : '明亮教室'}
            </button>
          )}
          {mergedTopbar.merged && mergedTopbar.toggleFullscreen && (
            <button
              type="button"
              className="secondary-action"
              aria-pressed={mergedTopbar.isFullscreen}
              style={{
                minWidth: 68,
                minHeight: 40,
                height: 40,
                fontSize: 15.5,
                borderColor: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-border)' : undefined,
                background: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-bg)' : undefined,
                color: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-text)' : undefined,
              }}
              onClick={mergedTopbar.toggleFullscreen}
            >
              {mergedTopbar.isFullscreen ? '退出全屏' : '全屏'}
            </button>
          )}
        </div>
      </nav>

      <section className="lesson-grid motor-layout">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div
            className="motor-stage"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              overflow: 'hidden',
              gridTemplateRows: 'minmax(0, 1fr)',
            }}
          >
            <SolenoidAmpere3DCanvas
              stage={stage}
              caseId={caseId}
              comparePairIndex={comparePairIndex}
              windingProgressA={windingProgressA}
              windingProgressB={windingProgressB}
              windingSolo="both"
              showHand={showHand}
              handTranslucent={handTranslucent}
              handGrip={handGrip}
              showCurrentArrows={showCurrentArrows}
              wireTranslucent={wireTranslucent}
              currentSpeed={currentSpeed}
              currentReplaySeq={currentReplaySeq}
              showPoles={showPoles}
              showTerminals={showTerminals}
              showFieldLines={showFieldLines}
              showCompasses={showCompasses}
              coreMode={coreMode}
              playingFlow={playingFlow}
              qualityMode={qualityMode}
              cameraCommand={cameraCommand}
              onQualityTierChange={setActiveTier}
              onRenderStatusChange={setRenderStatus}
            />

            {/* Bottom-left in-stage scientific boundary notes, stacked so they never overlap:
                the turn-by-turn current tracking wave while it plays, and the magnetic field
                visualisation whenever field lines are shown (the field itself is static). */}
            {stage !== 'winding' && ((playingFlow && showCurrentArrows) || showFieldLines) && (
              <div
                style={{
                  position: 'absolute',
                  left: 18,
                  bottom: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 6,
                  pointerEvents: 'none',
                  zIndex: 6,
                }}
              >
                {playingFlow && showCurrentArrows && (
                  <div
                    role="note"
                    style={{ ...STAGE_NOTE_STYLE, border: '1px solid rgba(250, 204, 21, 0.34)' }}
                  >
                    逐圈路径追踪示意（非真实电流爬行速度；稳恒电路各处电流同时建立且大小相等）
                  </div>
                )}
                {showFieldLines && (
                  <div
                    role="note"
                    data-testid="solenoid-boundary-hint"
                    style={{ ...STAGE_NOTE_STYLE, border: '1px solid rgba(148, 197, 255, 0.34)' }}
                  >
                    磁感线为假想闭合曲线 · 光点仅示方向，稳恒磁场本身不流动 · 轴线上的直线为示意截断（端部淡出，端点非物理起止点）· 疏密与亮度为定性参考
                  </div>
                )}
              </div>
            )}

            {/* Stage 1 winding controls live cleanly in the bottom LessonControlBar (no stage occlusion, no dim fieldset) */}
          </div>
        </StageFrame>

        <LessonControlBar className="standalone-bar motor-bar">
          {stage === 'winding' ? (
            <div
              className="standalone-group standalone-group-boxed"
              role="group"
              aria-label="绕线演示控制"
              style={{ justifyContent: 'center', gap: 10, padding: '4px 12px' }}
            >
              <button
                type="button"
                aria-pressed={windingPlaying === 'A'}
                className={windingPlaying === 'A' ? 'primary-action' : 'secondary-action'}
                style={{ minWidth: 104 }}
                onClick={() => togglePlayWinding('A')}
              >
                {windingPlaying === 'A' ? '暂停 A' : windingProgressA >= 0.999 ? '重绕 A' : '绕 A'}
              </button>
              <button
                type="button"
                aria-pressed={windingPlaying === 'B'}
                className={windingPlaying === 'B' ? 'primary-action' : 'secondary-action'}
                style={{ minWidth: 104 }}
                onClick={() => togglePlayWinding('B')}
              >
                {windingPlaying === 'B' ? '暂停 B' : windingProgressB >= 0.999 ? '重绕 B' : '绕 B'}
              </button>
              <span className="standalone-divider" aria-hidden="true" />
              <button
                type="button"
                aria-pressed={windingPlaying === 'both'}
                className={windingPlaying === 'both' ? 'primary-action' : 'secondary-action'}
                style={{ minWidth: 112 }}
                onClick={() => togglePlayWinding('both')}
              >
                {windingPlaying === 'both'
                  ? '暂停'
                  : windingProgressA >= 0.999 && windingProgressB >= 0.999
                    ? '重绕'
                    : '一起绕'}
              </button>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                flexWrap: 'nowrap',
                gap: 8,
                width: '100%',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {/* Single-row fixed-slot 4 functional groups */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'nowrap',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  width: '100%',
                }}
              >
              {/* Group 1: Playback Controls */}
              <div
                className="standalone-group"
                role="group"
                aria-label="播放控制"
                style={{
                  padding: '3px 6px',
                  borderRadius: 10,
                  background: 'var(--pvl-group-bg)',
                  border: '1px solid var(--pvl-group-border)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={playingFlow}
                  className={playingFlow ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 60 }}
                  onClick={togglePlayFlow}
                  title="播放或暂停电流绕向逐圈路径追踪（快捷键 Space）"
                >
                  {playingFlow ? '暂停' : '播放'}
                </button>
                <button
                  type="button"
                  className="secondary-action"
                  style={{ minWidth: 56 }}
                  onClick={replayFlow}
                  title="从正极重新逐圈演示绕向路径追踪"
                >
                  重播
                </button>
                <button
                  type="button"
                  aria-label="切换路径追踪演示倍速"
                  className="secondary-action"
                  style={{ minWidth: 96, fontVariantNumeric: 'tabular-nums' }}
                  onClick={() => {
                    const order = [0.25, 0.5, 1, 1.5, 2, 3] as const;
                    const idx = order.indexOf(currentSpeed);
                    setCurrentSpeed(order[(idx + 1) % order.length]!);
                  }}
                  title="点击循环切换路径追踪演示倍速（0.25× → 0.5× → 1× → 1.5× → 2× → 3×；仅调节动画节奏，不改变电流大小）"
                >
                  倍速 {currentSpeed}×
                </button>
              </div>

              <div
                aria-hidden="true"
                style={{ width: 2, height: 22, borderRadius: 2, background: 'rgba(148, 197, 255, 0.42)', margin: '0 2px' }}
              />

              {/* Group 2: Current & Wire */}
              <div
                className="standalone-group"
                role="group"
                aria-label="电流与导线控制"
                style={{
                  padding: '3px 6px',
                  borderRadius: 10,
                  background: 'var(--pvl-group-bg)',
                  border: '1px solid var(--pvl-group-border)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={showCurrentArrows}
                  className={showCurrentArrows ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 56 }}
                  onClick={toggleCurrentArrows}
                  title="显示或隐藏线圈上的电流虚线与正面箭头"
                >
                  电流
                </button>
                <button
                  type="button"
                  aria-pressed={wireTranslucent}
                  className={wireTranslucent ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 88 }}
                  onClick={() => setWireTranslucent((v) => !v)}
                  title="开启后铜导线变为半透明，金色电流直接在导线内部流动"
                >
                  {wireTranslucent ? '导线半透 ⇄' : '导线实心 ⇄'}
                </button>
              </div>

              <div
                aria-hidden="true"
                style={{ width: 2, height: 22, borderRadius: 2, background: 'rgba(148, 197, 255, 0.42)', margin: '0 2px' }}
              />

              {/* Group 3: Right Hand (swapped: 手实心/手半透 before 下方握/上方握) */}
              <div
                className="standalone-group"
                role="group"
                aria-label="右手控制"
                style={{
                  padding: '3px 6px',
                  borderRadius: 10,
                  background: 'var(--pvl-group-bg)',
                  border: '1px solid var(--pvl-group-border)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={showHand}
                  className={showHand ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 56 }}
                  onClick={() => setShowHand((v) => !v)}
                >
                  右手
                </button>
                <button
                  type="button"
                  aria-pressed={showHand && handTranslucent}
                  className={showHand && handTranslucent ? 'primary-action' : 'secondary-action'}
                  disabled={!showHand}
                  style={{ minWidth: 78 }}
                  onClick={() => setHandTranslucent((v) => !v)}
                >
                  {handTranslucent ? '手半透 ⇄' : '手实心 ⇄'}
                </button>
                <button
                  type="button"
                  aria-pressed={showHand && handGrip === 'alternate'}
                  className={showHand && handGrip === 'alternate' ? 'primary-action' : 'secondary-action'}
                  disabled={!showHand}
                  style={{ minWidth: isCompareStage ? 92 : 80 }}
                  onClick={() => setHandGrip((g) => (g === 'default' ? 'alternate' : 'default'))}
                  title={gripButtonTitle}
                >
                  {gripButtonLabel}
                </button>
              </div>

              <div
                aria-hidden="true"
                style={{ width: 2, height: 22, borderRadius: 2, background: 'rgba(148, 197, 255, 0.42)', margin: '0 2px' }}
              />

              {/* Group 4: Magnetic Field & Core */}
              <div
                className="standalone-group"
                role="group"
                aria-label="磁场与铁芯控制"
                style={{
                  padding: '3px 6px',
                  borderRadius: 10,
                  background: 'var(--pvl-group-bg)',
                  border: '1px solid var(--pvl-group-border)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={showTerminals}
                  className={showTerminals ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 64 }}
                  onClick={() => setShowTerminals((v) => !v)}
                >
                  正负极
                </button>
                <button
                  type="button"
                  aria-pressed={showPoles}
                  className={showPoles ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 62 }}
                  onClick={() => setShowPoles((v) => !v)}
                >
                  N/S极
                </button>
                <button
                  type="button"
                  aria-pressed={showFieldLines}
                  className={showFieldLines ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 64 }}
                  onClick={() => setShowFieldLines((v) => !v)}
                >
                  磁感线
                </button>
                <button
                  type="button"
                  aria-pressed={showCompasses}
                  className={showCompasses ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 64 }}
                  onClick={() => setShowCompasses((v) => !v)}
                >
                  小磁针
                </button>
                <button
                  type="button"
                  aria-pressed={coreMode !== 'hollow'}
                  className={coreMode !== 'hollow' ? 'primary-action' : 'secondary-action'}
                  style={{ minWidth: 96 }}
                  onClick={cycleCoreMode}
                  title="点击循环切换：铁芯：空心 → 铁芯：实心 → 铁芯：透视"
                >
                  {CORE_LABELS[coreMode]}
                </button>
              </div>
              </div>
            </div>
          )}
        </LessonControlBar>
      </section>

      <LessonNotesModal
        open={showNotes}
        titleId="solenoid-ampere-notes-title"
        title="通电螺线管与安培定则 · 教学说明与科学边界"
        onClose={() => setShowNotes(false)}
      >
        <p>
          <strong>安培定则：</strong>右手握住螺线管，让四指指向螺线管中<strong>电流的方向</strong>，则拇指所指的那端就是螺线管的 <strong>N 极</strong>。
        </p>
        <ul>
          <li>
            <strong>四种组合规律：</strong>保持电源正负极不变、改变绕线方式（A ↔ B），正面电流方向反转，N、S 极互换；保持绕线方式不变、对调电源正负极，N、S 极也互换；两者同时改变，磁极保持不变（情况 1 与 4 相同，情况 2 与 3 相同）。
          </li>
          <li>
            <strong>三维空间不变性：</strong>将螺线管旋转 180° 从背面观察，或切换“下方握 ↔ 上方握”，只要用真实右手让四指顺着线圈电流方向弯曲，拇指始终指向同一端（N 极）。
          </li>
          <li>
            <strong>空心与铁芯：</strong>插入实心软铁芯后会被磁化并叠加覆盖铁芯全长的等效均匀磁化面电流，使磁感线沿铁芯内部汇聚、从两端区域向外发散、磁性显著增强，但不会改变正常工作下的磁极方向；在空心或铁芯透视状态下可观察到磁感线外部 <Sym>N → S</Sym>、内部 <Sym>S → N</Sym> 的闭合规律。
          </li>
          <li>
            <strong>小磁针对比：</strong>左右两端与正上方共三枚小磁针均受同源局部磁场驱动（理想化忽略地磁场），可直观对比“轴线两端小磁针 N 极与螺线管 N 极同向、侧面外部小磁针 N 极与螺线管 N 极反向”的规律。
          </li>
          <li>
            <strong>科学边界说明：</strong>
            ① 播放时的“逐圈追踪”动画及倍速选项仅用于帮助观察三维导线前后面绕向，不改变电流大小 <Var>I</Var>，也不代表真实电路中电流慢速逐圈建立（稳恒直流回路各处电流几乎瞬间同时建立且大小处处相等）；箭头表示物理学约定的传统电流方向，而非自由电子实际漂移方向；
            ② 磁场按初中教材的<strong>理想密绕螺线管模型</strong>（轴对称等效圆环电流的 Biot-Savart + RK4 数值积分）求解；画面为看清绕向仅绘制 6.5 匝疏绕，求解时忽略由疏绕螺距与单层轴向净电流引起的匝间漏磁及环向磁场偏斜，磁感线疏密与光点仅作教学定性可视化（稳恒磁场本身不流动，光点仅示方向；轴线上的直线为示意截断、端部淡出，端点并非物理起止点）；
            ③ 真实软铁芯的磁场增强倍数远大于 2.6 倍（常达数十至数百倍），本课采用约 2.6 倍教学尺幅压缩与全长均匀磁化面电流一阶近似以便空心/铁芯同屏对比，不模拟具体软铁牌号的非线性 <Var>B</Var>–<Var>H</Var> 磁化曲线、端面退磁衰减、磁滞、剩磁或磁饱和；
            ④ 小磁针摆动采用按当地磁场强度缩放固有频率的定性欠阻尼响应（线性角差近似，避免 180° 不稳定平衡死锁），非真实刚体磁力矩标定仿真；
            ⑤ 画面省略外部直流电源与开关以聚焦核心绕向关系，半透明右手、修长教学手部比例、半透明铁芯与指背红色箭头均为空间透视与引导辅助。
          </li>
        </ul>
      </LessonNotesModal>
    </article>
  );
}
