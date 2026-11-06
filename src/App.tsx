import { lazy, Suspense, useState } from 'react';
import './styles.css';

type SceneId = 'rheostat' | 'joule' | 'motor';

const RheostatLesson = lazy(() => import('./scenes/RheostatLesson').then((module) => ({ default: module.RheostatLesson })));
const JouleLesson = lazy(() => import('./scenes/JouleLesson').then((module) => ({ default: module.JouleLesson })));
const MotorLesson = lazy(() => import('./scenes/MotorLesson').then((module) => ({ default: module.MotorLesson })));

export function App() {
  const [sceneId, setSceneId] = useState<SceneId>('rheostat');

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
        <span className="release-badge">课堂原型 · 离线</span>
      </header>

      <div id="main-content" tabIndex={-1}>
        <Suspense fallback={<div className="scene-loading" role="status">正在装载离线教学场景…</div>}>
          {sceneId === 'rheostat' ? <RheostatLesson /> : sceneId === 'joule' ? <JouleLesson /> : <MotorLesson />}
        </Suspense>
      </div>
    </main>
  );
}
