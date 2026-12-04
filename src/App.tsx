import { Suspense, useEffect, useState, type CSSProperties } from 'react';
import './styles.css';
import {
  SCENE_LABELS,
  STAGE_SPEC,
  type SceneId,
} from './scenes/manifest';
import {
  AVAILABLE_SCENE_IDS,
  DEFAULT_SCENE_ID,
  IS_LITE_BUILD,
  getRegisteredScene,
} from './scenes/registry';
import { getSceneDirector } from './runtime/sceneDirector';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useWatermark } from './render/Watermark';

type ShellMode = 'render' | 'studio' | 'classroom';

function isAvailableSceneId(value: string | null): value is SceneId {
  return value !== null && (AVAILABLE_SCENE_IDS as readonly string[]).includes(value);
}

function readShellRequest() {
  const params = new URLSearchParams(window.location.search);
  const requestedScene = params.get('scene');
  const rawMode = params.get('mode');
  const renderMode = params.get('render') === '1' || rawMode === 'render';
  const mode: ShellMode = renderMode
    ? 'render'
    : rawMode === 'classroom'
      ? 'classroom'
      : 'studio';
  const requestedWidth = Number(params.get('captureWidth') ?? STAGE_SPEC.width);
  const requestedHeight = Number(params.get('captureHeight') ?? STAGE_SPEC.height);
  const validSize = Number.isFinite(requestedWidth)
    && Number.isFinite(requestedHeight)
    && requestedWidth >= 320
    && requestedHeight >= 180
    && Math.abs(requestedWidth / requestedHeight - 16 / 9) <= 0.02;

  return {
    mode,
    renderMode,
    initialScene: isAvailableSceneId(requestedScene) ? requestedScene : DEFAULT_SCENE_ID,
    invalidScene: renderMode && !isAvailableSceneId(requestedScene),
    width: validSize ? requestedWidth : STAGE_SPEC.width,
    height: validSize ? requestedHeight : STAGE_SPEC.height,
  };
}

/**
 * One-core, three-shells entry (ADR-043):
 *   1. `?render=1` / `?mode=render` — pure 16:9 Canonical Stage for automated
 *      keyframes, Animatics and final media; zero chrome enters the stage.
 *   2. `?mode=studio` (default) — animation workbench with snapshot export/import
 *      (docs/10) and optional 8% safe-area inspection toggle.
 *   3. `?mode=classroom` — independent classroom presentation shell (ADR-042):
 *      stage-focused layout, collapsible control drawer, fullscreen and keyboard
 *      playback shortcuts (`Space`, `ArrowLeft`/`ArrowRight`).
 */
export function App() {
  const request = readShellRequest();
  const [sceneId, setSceneId] = useState<SceneId>(request.initialScene);
  const [shellMode, setShellMode] = useState<'studio' | 'classroom'>(
    request.mode === 'classroom' ? 'classroom' : 'studio',
  );
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [showSafeArea, setShowSafeArea] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotText, setSnapshotText] = useState('');
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const watermark = useWatermark();

  const registered = getRegisteredScene(sceneId);
  const SceneComponent = registered.Component;
  const lesson = <SceneComponent />;

  useEffect(() => {
    if (request.renderMode || shellMode !== 'classroom') return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      const director = getSceneDirector();
      if (event.code === 'Space') {
        if (director.togglePlay(sceneId)) event.preventDefault();
      } else if (event.code === 'ArrowRight') {
        if (director.stepClock(sceneId, 0.25)) event.preventDefault();
      } else if (event.code === 'ArrowLeft') {
        if (director.stepClock(sceneId, -0.25)) event.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [request.renderMode, sceneId, shellMode]);

  const toggleFullscreen = async () => {
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> };
    const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else if (root.requestFullscreen) {
        await root.requestFullscreen();
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by embedded preview frames; ignore gracefully.
    }
  };

  const openSnapshotPanel = () => {
    try {
      setSnapshotText(getSceneDirector().exportSnapshot(sceneId));
      setSnapshotStatus(null);
    } catch (error) {
      setSnapshotStatus(error instanceof Error ? error.message : String(error));
    }
    setSnapshotOpen(true);
  };

  const applySnapshot = () => {
    try {
      getSceneDirector().importSnapshot(sceneId, snapshotText);
      setSnapshotStatus('已恢复状态快照');
    } catch (error) {
      setSnapshotStatus(`导入失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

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

  const shellClasses = [
    'app-shell',
    shellMode === 'classroom' ? 'classroom-shell' : 'studio-shell',
    shellMode === 'classroom' && controlsCollapsed ? 'controls-collapsed' : '',
    shellMode === 'studio' && showSafeArea ? 'show-safe-area' : '',
  ].filter(Boolean).join(' ');

  return (
    <main className={shellClasses} data-shell-mode={shellMode} data-build-variant={IS_LITE_BUILD ? 'lite-2d' : 'full'}>
      <header className="topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">∿</span>
          <span>PhysicsVizLab</span>
        </span>
        {AVAILABLE_SCENE_IDS.length > 1 && (
          <nav className="scene-tabs" aria-label="动画场景">
            {AVAILABLE_SCENE_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className={sceneId === id ? 'active' : ''}
                aria-pressed={sceneId === id}
                onClick={() => {
                  setSceneId(id);
                  setSnapshotOpen(false);
                }}
              >
                {SCENE_LABELS[id]}
              </button>
            ))}
          </nav>
        )}
        <div className="topbar-actions">
          <button
            type="button"
            className="shell-btn"
            aria-pressed={shellMode === 'classroom'}
            onClick={() => {
              setShellMode((mode) => (mode === 'classroom' ? 'studio' : 'classroom'));
              setControlsCollapsed(false);
            }}
          >
            {shellMode === 'classroom' ? '返回工作台' : '课堂模式'}
          </button>
          {shellMode === 'classroom' ? (
            <>
              <button
                type="button"
                className="shell-btn"
                aria-pressed={controlsCollapsed}
                onClick={() => setControlsCollapsed((value) => !value)}
              >
                {controlsCollapsed ? '展开控制' : '收起控制'}
              </button>
              <button type="button" className="shell-btn" onClick={toggleFullscreen}>
                全屏演示
              </button>
            </>
          ) : (
            <>
              <label className="switch-row watermark-toggle">
                <input
                  type="checkbox"
                  checked={showSafeArea}
                  onChange={(event) => setShowSafeArea(event.target.checked)}
                />
                <span>安全框</span>
              </label>
              <button type="button" className="shell-btn" onClick={openSnapshotPanel}>
                状态快照
              </button>
            </>
          )}
          <label className="switch-row watermark-toggle">
            <input type="checkbox" checked={watermark.visible} onChange={watermark.toggle} />
            <span>水印</span>
          </label>
          <span className="release-badge">
            {IS_LITE_BUILD ? '轻量无3D版' : shellMode === 'classroom' ? '课堂交互轨' : '动画工作台'}
          </span>
        </div>
      </header>

      {snapshotOpen && (
        <section className="snapshot-panel" aria-label="可序列化状态快照">
          <div className="snapshot-header">
            <strong>可序列化场景状态（{SCENE_LABELS[sceneId]}）</strong>
            <div className="snapshot-actions">
              <button type="button" className="secondary-action" onClick={openSnapshotPanel}>刷新当前状态</button>
              <button type="button" className="secondary-action" onClick={applySnapshot}>导入并恢复</button>
              <button type="button" className="secondary-action" onClick={() => setSnapshotOpen(false)}>关闭</button>
            </div>
          </div>
          <textarea
            aria-label="场景状态 JSON"
            value={snapshotText}
            onChange={(event) => setSnapshotText(event.target.value)}
            rows={7}
          />
          {snapshotStatus && <p className="snapshot-status" role="status">{snapshotStatus}</p>}
        </section>
      )}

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
