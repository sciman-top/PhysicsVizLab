import { useState } from 'react';
import {
  evaluateConvexLens,
  findFocalBoundaryCm,
  snapOpticalDistance,
} from '../domain/solvers/optics2d';
import { ConvexLensCanvas } from '../render/ConvexLensCanvas';
import { useWatermark } from '../render/Watermark';
import { useSceneDirector } from '../runtime/useSceneDirector';
import { useStageMetrics } from '../runtime/useStageMetrics';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlNumber,
} from '../runtime/urlPresets';
import { ExperimentDataRecorder } from '../ui/ExperimentDataRecorder';
import { LessonControlBar } from '../ui/LessonControlBar';
import { LessonNotesModal } from '../ui/LessonNotesModal';
import { Formula, Frac, Op, Sym, Unit, Var } from '../ui/PhysMath';
import { StageFrame } from '../ui/StageFrame';
import { convexLensManifest } from './manifest';

const FOCAL_OPTIONS = [8, 10, 12] as const;
const OPTICS_DATA_COLUMNS = [
  { key: 'f', label: '焦距 f (cm)' },
  { key: 'u', label: '物距 u (cm)' },
  { key: 'v', label: '像距 v (cm)' },
  { key: 'nature', label: '成像性质' },
] as const;

export function ConvexLensLesson() {
  const urlParams = readMergedUrlParams();
  const [focalLengthCm, setFocalLengthCm] = useState<number>(() =>
    readUrlNumber(urlParams, 'f', 10, { min: 8, max: 12, step: 2 }),
  );
  const [objectDistanceCm, setObjectDistanceCm] = useState<number>(() =>
    readUrlNumber(urlParams, 'u', 25, { min: 4, max: 42, step: 0.5 }),
  );
  const [screenDistanceCm, setScreenDistanceCm] = useState<number>(() =>
    readUrlNumber(urlParams, 'v', 16.5, { min: 6, max: 44, step: 0.5 }),
  );
  const [showPrincipalRays, setShowPrincipalRays] = useState(() => readUrlBoolean(urlParams, 'rays', true));
  const [showLightCone, setShowLightCone] = useState(() => readUrlBoolean(urlParams, 'cone', true));
  const [showNotes, setShowNotes] = useState(false);
  const watermark = useWatermark();

  const state = evaluateConvexLens({
    focalLengthCm,
    objectDistanceCm,
    objectHeightCm: 4.2,
    screenDistanceCm,
    lensHalfApertureCm: 7.4,
    benchMinXCm: -46,
    benchMaxXCm: 46,
  });

  useStageMetrics('convex-lens', {
    focal_length_cm: state.focalLengthCm,
    object_distance_cm: state.objectDistanceCm,
    screen_distance_cm: state.screenDistanceCm,
    regime: state.regime,
    screen_sharpness: Number(state.screenSharpness.toFixed(3)),
  });

  useSceneDirector('convex-lens', {
    getState: () => ({
      focalLengthCm,
      objectDistanceCm,
      screenDistanceCm,
      showPrincipalRays,
      showLightCone,
    }),
    applyState: (patch) => {
      if (typeof patch.focalLengthCm === 'number') setFocalLengthCm(patch.focalLengthCm);
      if (typeof patch.objectDistanceCm === 'number') setObjectDistanceCm(patch.objectDistanceCm);
      if (typeof patch.screenDistanceCm === 'number') setScreenDistanceCm(patch.screenDistanceCm);
      if (typeof patch.showPrincipalRays === 'boolean') setShowPrincipalRays(patch.showPrincipalRays);
      if (typeof patch.showLightCone === 'boolean') setShowLightCone(patch.showLightCone);
    },
    reset: () => {
      setFocalLengthCm(10);
      setObjectDistanceCm(25);
      setScreenDistanceCm(16.5);
      setShowPrincipalRays(true);
      setShowLightCone(true);
    },
    setNormalizedProgress: (progress) => {
      // Sweeps object distance u smoothly from 34 cm (u > 2f) down to 6 cm (u < f)
      const u = 34 - progress * 28;
      setObjectDistanceCm(Number(u.toFixed(1)));
    },
    getReadyStatus: () => ({ ready: true, detail: 'optics-canvas2d-ready' }),
  });

  const handleAutoFocus = () => {
    if (state.imageType === 'real' && state.imageDistanceCm !== null) {
      const clamped = Math.max(6, Math.min(44, state.imageDistanceCm));
      setScreenDistanceCm(Math.round(clamped * 2) / 2);
    }
  };

  const applyPreset = (ratioToF: number) => {
    const u = Math.max(4, Math.min(42, Math.round(focalLengthCm * ratioToF * 2) / 2));
    setObjectDistanceCm(u);
    if (u > focalLengthCm + 0.3) {
      const exactV = (u * focalLengthCm) / (u - focalLengthCm);
      setScreenDistanceCm(Math.max(6, Math.min(44, Math.round(exactV * 2) / 2)));
    }
  };

  const focalBoundary = findFocalBoundaryCm(focalLengthCm, 2, 42);
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;

  return (
    <article className="lesson-page standalone-lesson">
      <section className="joule-layout">
        <StageFrame watermark={isStandalone || watermark.visible}>
          <div className="joule-stage standalone-stage">
            <ConvexLensCanvas
              focalLengthCm={focalLengthCm}
              objectDistanceCm={objectDistanceCm}
              screenDistanceCm={screenDistanceCm}
              showPrincipalRays={showPrincipalRays}
              showLightCone={showLightCone}
              onChangeObjectDistance={setObjectDistanceCm}
              onChangeScreenDistance={setScreenDistanceCm}
            />
            <div className="stage-boundary-hint" data-testid="convex-lens-boundary-hint">
              理想薄透镜公式{' '}
              <Formula>
                <Frac num="1" den={<Var>u</Var>} />
                <Op>+</Op>
                <Frac num="1" den={<Var>v</Var>} />
                <Op>=</Op>
                <Frac num="1" den={<Var>f</Var>} />
              </Formula>
              （临界点 <Formula><Var>u</Var><Op>=</Op><Var>f</Var><Op>=</Op><span>{focalBoundary.toFixed(0)}</span><Unit>cm</Unit></Formula>，可直拖蜡烛与光屏）
            </div>
          </div>
        </StageFrame>

        <LessonControlBar ariaLabel="凸透镜实验控制">
          <div className="standalone-group">
            <button type="button" className="secondary-action" onClick={() => applyPreset(2.8)}>
              照相机
            </button>
            <button type="button" className="secondary-action" onClick={() => applyPreset(2.0)}>
              测焦距
            </button>
            <button type="button" className="secondary-action" onClick={() => applyPreset(1.45)}>
              投影仪
            </button>
            <button type="button" className="secondary-action" onClick={() => applyPreset(1.0)}>
              焦点
            </button>
            <button type="button" className="secondary-action" onClick={() => applyPreset(0.65)}>
              放大镜
            </button>
          </div>

          <label className="standalone-select">
            <span>焦距</span>
            <select
              aria-label="透镜焦距"
              value={focalLengthCm}
              onChange={(event) => setFocalLengthCm(Number(event.target.value))}
            >
              {FOCAL_OPTIONS.map((fVal) => (
                <option key={fVal} value={fVal}>{fVal} cm</option>
              ))}
            </select>
          </label>

          <label className="standalone-range">
            <Var>u</Var>
            <input
              aria-label="物距"
              type="range"
              min={4}
              max={42}
              step={0.5}
              value={objectDistanceCm}
              onChange={(event) =>
                setObjectDistanceCm(
                  Math.round(snapOpticalDistance(Number(event.target.value), focalLengthCm, 0.45) * 2) / 2,
                )
              }
            />
            <output>{objectDistanceCm.toFixed(1)}<Unit>cm</Unit></output>
          </label>

          <label className="standalone-range">
            <Var sub="屏">v</Var>
            <input
              aria-label="光屏位置"
              type="range"
              min={6}
              max={44}
              step={0.5}
              value={screenDistanceCm}
              onChange={(event) => setScreenDistanceCm(Number(event.target.value))}
            />
            <output>{screenDistanceCm.toFixed(1)}<Unit>cm</Unit></output>
          </label>

          <div className="standalone-group">
            <button
              type="button"
              className="primary-action"
              disabled={state.imageType !== 'real'}
              onClick={handleAutoFocus}
            >
              自动对焦
            </button>
          </div>

          <div className="standalone-group standalone-toggles">
            <label>
              <input
                type="checkbox"
                checked={showPrincipalRays}
                onChange={(event) => setShowPrincipalRays(event.target.checked)}
              />
              主光路
            </label>
            <label>
              <input
                type="checkbox"
                checked={showLightCone}
                onChange={(event) => setShowLightCone(event.target.checked)}
              />
              光束锥
            </label>
            <ExperimentDataRecorder
              title="凸透镜成像规律实验记录表"
              filePrefix="凸透镜成像"
              columns={OPTICS_DATA_COLUMNS}
              captureRow={() => ({
                f: focalLengthCm.toFixed(0),
                u: objectDistanceCm.toFixed(1),
                v: state.imageDistanceCm === null ? '∞ (不成像)' : state.imageDistanceCm.toFixed(1),
                nature: state.regimeLabel,
              })}
              presetQuery={buildPresetQueryString({
                ...(isStandalone ? {} : { scene: 'convex-lens' }),
                f: focalLengthCm,
                u: objectDistanceCm.toFixed(1),
                v: screenDistanceCm.toFixed(1),
                rays: showPrincipalRays,
                cone: showLightCone,
              })}
            />
            <button
              type="button"
              className="secondary-action"
              onClick={() => setShowNotes(true)}
            >
              原理说明
            </button>
          </div>
        </LessonControlBar>

        <LessonNotesModal
          open={showNotes}
          titleId="convex-lens-notes-title"
          title={`${convexLensManifest.catalog?.label ?? '凸透镜成像'} · 原理与模型说明`}
          onClose={() => setShowNotes(false)}
        >
          <section className="notes-section">
            <h3>核心物理规律（薄透镜公式）</h3>
            <p>
              在近轴理想薄凸透镜近似下，物距 <Formula><Var>u</Var></Formula>、像距 <Formula><Var>v</Var></Formula> 与焦距 <Formula><Var>f</Var></Formula> 满足：
              {' '}
              <Formula>
                <Frac num="1" den={<Var>u</Var>} />
                <Op>+</Op>
                <Frac num="1" den={<Var>v</Var>} />
                <Op>=</Op>
                <Frac num="1" den={<Var>f</Var>} />
              </Formula>
              ，线性放大率为{' '}
              <Formula>
                <Var>m</Var><Op>=</Op><Sym>|</Sym><Frac num={<Var>v</Var>} den={<Var>u</Var>} /><Sym>|</Sym>
              </Formula>
              。
            </p>
            <ul>
              <li><Formula><Var>u</Var><Op>&gt;</Op><span>2</span><Var>f</Var></Formula>：成倒立、缩小的实像（<Formula><Var>f</Var><Op>&lt;</Op><Var>v</Var><Op>&lt;</Op><span>2</span><Var>f</Var></Formula>），对应照相机。</li>
              <li><Formula><Var>u</Var><Op>=</Op><span>2</span><Var>f</Var></Formula>：成倒立、等大的实像（<Formula><Var>v</Var><Op>=</Op><span>2</span><Var>f</Var></Formula>），是放大与缩小的分界点。</li>
              <li><Formula><Var>f</Var><Op>&lt;</Op><Var>u</Var><Op>&lt;</Op><span>2</span><Var>f</Var></Formula>：成倒立、放大的实像（<Formula><Var>v</Var><Op>&gt;</Op><span>2</span><Var>f</Var></Formula>），对应投影仪。</li>
              <li><Formula><Var>u</Var><Op>=</Op><Var>f</Var></Formula>：折射后出射平行光，不成像，是实像与虚像的分界点。</li>
              <li><Formula><Var>u</Var><Op>&lt;</Op><Var>f</Var></Formula>：在物体同侧成正立、放大的虚像，光屏不能承接，须从右侧透过透镜观察（放大镜）。</li>
            </ul>
          </section>

          <section className="notes-section">
            <h3>简化边界与不能推断项</h3>
            <ul>
              {convexLensManifest.assumptions.map((item) => <li key={item}>{item}</li>)}
              {convexLensManifest.nonInferences.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </section>
        </LessonNotesModal>
      </section>
    </article>
  );
}
