import { lazy, Suspense, useState } from 'react';
import './styles.css';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useFullscreen } from './ui/useFullscreen';
import { useWatermark, Watermark } from './ui/Watermark';

type SceneId = 'rheostat' | 'joule' | 'motor';

const SCENE_LABELS: Record<SceneId, string> = {
  rheostat: '滑动变阻器',
  joule: '焦耳热',
  motor: '直流电动机',
};

const RheostatLesson = lazy(() => import('./scenes/RheostatLesson').then((module) => ({ default: module.RheostatLesson })));
const JouleLesson = lazy(() => import('./scenes/JouleLesson').then((module) => ({ default: module.JouleLesson })));
const MotorLesson = lazy(() => import('./scenes/MotorLesson').then((module) => ({ default: module.MotorLesson })));

export function App() {
  const [sceneId, setSceneId] = useState<SceneId>('rheostat');
  const fullscreen = useFullscreen();
  const watermark = useWatermark();

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#main-content" aria-label="跳到主要内容">
          <span className="brand-mark" aria-hidden="true">∿</span>
          <span>PhysicsVizLab</span>
        </a>
        <nav className="scene-tabs" aria-label="教学场景">
          <button
            type="button"
            className={sceneId === 'rheostat' ? 'active' : ''}
            aria-pressed={sceneId === 'rheostat'}
            onClick={() => setSceneId('rheostat')}
          >
            滑动变阻器
          </button>
          <button
            type="button"
            className={sceneId === 'joule' ? 'active' : ''}
            aria-pressed={sceneId === 'joule'}
            onClick={() => setSceneId('joule')}
          >
            焦耳热
          </button>
          <button
            type="button"
            className={sceneId === 'motor' ? 'active' : ''}
            aria-pressed={sceneId === 'motor'}
            onClick={() => setSceneId('motor')}
          >
            直流电动机
          </button>
        </nav>
        <div className="topbar-actions">
          {/* PRD F07: full screen is a P0 classroom control, not a nicety. */}
          {fullscreen.supported && (
            <button
              type="button"
              className="secondary-action projector-action"
              onClick={() => { void fullscreen.toggle(); }}
              aria-pressed={fullscreen.active}
              title="全屏（快捷键 F）"
            >
              {fullscreen.active ? '退出全屏' : '全屏'}
            </button>
          )}
          {/* docs/01: watermark is a configuration item, shown by default. */}
          <label className="switch-row watermark-toggle">
            <input type="checkbox" checked={watermark.visible} onChange={watermark.toggle} />
            <span>水印</span>
          </label>
          <span className="release-badge">课堂原型 · 离线</span>
        </div>
      </header>

      {fullscreen.error && (
        <p className="fullscreen-error" role="alert">{fullscreen.error}</p>
      )}

      <div id="main-content" tabIndex={-1}>
        {/* Keyed by scene so a crashed scene does not take the tab bar down
            with it, and switching scenes clears a previous failure. */}
        <ErrorBoundary key={sceneId} label={SCENE_LABELS[sceneId]}>
          <Suspense fallback={<div className="scene-loading" role="status">正在装载离线教学场景…</div>}>
            {sceneId === 'rheostat' ? <RheostatLesson /> : sceneId === 'joule' ? <JouleLesson /> : <MotorLesson />}
          </Suspense>
        </ErrorBoundary>
      </div>

      <Watermark visible={watermark.visible} />
    </main>
  );
}
