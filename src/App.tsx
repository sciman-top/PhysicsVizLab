import { lazy, Suspense, useState, type CSSProperties } from 'react';
import './styles.css';
import {
  SCENE_IDS,
  SCENE_LABELS,
  STAGE_SPEC,
  type SceneId,
} from './scenes/manifest';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useWatermark } from './render/Watermark';

const RheostatLesson = lazy(() => import('./scenes/RheostatLesson').then((module) => ({ default: module.RheostatLesson })));
const JouleLesson = lazy(() => import('./scenes/JouleLesson').then((module) => ({ default: module.JouleLesson })));
const MotorLesson = lazy(() => import('./scenes/MotorLesson').then((module) => ({ default: module.MotorLesson })));

function isSceneId(value: string | null): value is SceneId {
  return value !== null && (SCENE_IDS as readonly string[]).includes(value);
}

function readRenderRequest() {
  const params = new URLSearchParams(window.location.search);
  const requestedScene = params.get('scene');
  const renderMode = params.get('render') === '1';
  const requestedWidth = Number(params.get('captureWidth') ?? STAGE_SPEC.width);
  const requestedHeight = Number(params.get('captureHeight') ?? STAGE_SPEC.height);
  const validSize = Number.isFinite(requestedWidth)
    && Number.isFinite(requestedHeight)
    && requestedWidth >= 320
    && requestedHeight >= 180
    && Math.abs(requestedWidth / requestedHeight - 16 / 9) <= 0.02;

  return {
    renderMode,
    initialScene: isSceneId(requestedScene) ? requestedScene : 'rheostat',
    invalidScene: renderMode && !isSceneId(requestedScene),
    width: validSize ? requestedWidth : STAGE_SPEC.width,
    height: validSize ? requestedHeight : STAGE_SPEC.height,
  };
}

/**
 * Studio shell.
 *
 * The shell is a *preview harness around the film*, not the product. Two
 * conventions follow from that and are load-bearing:
 *
 *   1. Scene switching, the watermark toggle and the error fallback live here,
 *      outside the 16:9 stage. Nothing in this file may appear in the film.
 *   2. Full screen and keyboard transport were removed in 0.4. They existed to
 *      serve classroom projection, which the project no longer treats as a goal;
 *      keeping them cost a component, a hook, an e2e test and CSS for zero
 *      animation value.
 */
export function App() {
  const request = readRenderRequest();
  const [sceneId, setSceneId] = useState<SceneId>(request.initialScene);
  const watermark = useWatermark();
  const lesson = sceneId === 'rheostat'
    ? <RheostatLesson />
    : sceneId === 'joule'
      ? <JouleLesson />
      : <MotorLesson />;

  if (request.renderMode) {
    const stageStyle = {
      '--stage-width': `${request.width}px`,
      '--stage-height': `${request.height}px`,
    } as CSSProperties;
    if (request.invalidScene) {
      return (
        <main className="render-root" style={stageStyle} data-testid="render-root">
          <p className="scene-error" role="alert">Unknown scene in render request.</p>
        </main>
      );
    }
    return (
      <main className="render-root" style={stageStyle} data-testid="render-root">
        <ErrorBoundary label={SCENE_LABELS[sceneId]}>
          <Suspense fallback={<div className="scene-loading" role="status">正在准备动画舞台…</div>}>
            {lesson}
          </Suspense>
        </ErrorBoundary>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">∿</span>
          <span>PhysicsVizLab</span>
        </span>
        <nav className="scene-tabs" aria-label="动画场景">
          {SCENE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              className={sceneId === id ? 'active' : ''}
              aria-pressed={sceneId === id}
              onClick={() => setSceneId(id)}
            >
              {SCENE_LABELS[id]}
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <label className="switch-row watermark-toggle">
            <input type="checkbox" checked={watermark.visible} onChange={watermark.toggle} />
            <span>水印</span>
          </label>
          <span className="release-badge">动画工作台</span>
        </div>
      </header>

      <div id="main-content" tabIndex={-1}>
        <ErrorBoundary key={sceneId} label={SCENE_LABELS[sceneId]}>
          <Suspense fallback={<div className="scene-loading" role="status">正在装载场景…</div>}>
            {lesson}
          </Suspense>
        </ErrorBoundary>
      </div>
    </main>
  );
}
