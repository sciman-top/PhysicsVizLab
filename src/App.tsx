import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from 'react';
import './styles.css';
import {
  SCENE_LABELS,
  STAGE_SPEC,
  type SceneId,
} from './scenes/manifest';
import {
  AVAILABLE_SCENE_IDS,
  DEFAULT_SCENE_ID,
  SCENE_REGISTRY,
  getRegisteredScene,
} from './scenes/registry';
import { getSceneDirector } from './runtime/sceneDirector';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { useWatermark } from './render/Watermark';

type ShellMode = 'render' | 'studio' | 'classroom';

function isAvailableSceneId(value: string | null): value is SceneId {
  return value !== null && (AVAILABLE_SCENE_IDS as readonly string[]).includes(value);
}

function readHashParams(): URLSearchParams {
  const raw = window.location.hash.replace(/^#\/?/, '');
  return new URLSearchParams(raw);
}

function readShellRequest() {
  const params = new URLSearchParams(window.location.search);
  const hashParams = readHashParams();
  const requestedScene = params.get('scene') ?? hashParams.get('scene');
  const rawMode = params.get('mode') ?? hashParams.get('mode');
  const renderMode = params.get('render') === '1' || params.get('mode') === 'render';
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
const STANDALONE_TITLES: Record<SceneId, string> = {
  rheostat: '滑动变阻器',
  joule: '焦耳定律',
  'dc-motor': '直流电动机',
};

// Look-Dev bench is strictly dev-only so production web & offline bundles never
// ship duplicate Three.js post-processing passes or development harnesses.
const LazyRheostatLookDev = import.meta.env.DEV && !__PVL_OFFLINE__
  ? lazy(() => import('./lookdev/RheostatLookDev').then((m) => ({ default: m.RheostatLookDev })))
  : null;

export function App() {
  if (
    LazyRheostatLookDev
    && new URLSearchParams(window.location.search).get('lookdev') === 'rheostat-v3'
  ) {
    return (
      <ErrorBoundary label="V3 Look-Dev">
        <Suspense fallback={<div className="scene-loading" role="status">正在加载 Look-Dev 样板…</div>}>
          <LazyRheostatLookDev />
        </Suspense>
      </ErrorBoundary>
    );
  }
  return <AppShell />;
}

function AppShell() {
  const request = readShellRequest();
  const [sceneId, setSceneId] = useState<SceneId>(request.initialScene);
  const [shellMode, setShellMode] = useState<'studio' | 'classroom'>(
    request.mode === 'studio' ? 'studio' : 'classroom',
  );
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [showSafeArea, setShowSafeArea] = useState(false);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotText, setSnapshotText] = useState('');
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogTopic, setCatalogTopic] = useState<string>('all');
  const watermark = useWatermark();

  const registered = getRegisteredScene(sceneId);
  const SceneComponent = registered.Component;
  const lesson = <SceneComponent />;
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const isEmbedded = isStandalone && readHashParams().get('embed') === '1';

  useEffect(() => {
    if (request.renderMode) return;
    document.title = isStandalone ? STANDALONE_TITLES[sceneId] : `${SCENE_LABELS[sceneId]} — PhysicsVizLab`;
  }, [isStandalone, request.renderMode, sceneId]);

  const selectScene = (id: SceneId) => {
    setSceneId(id);
    setSnapshotOpen(false);
    setCatalogOpen(false);
  };

  // Keep URL hash synchronized so file:// offline sessions support deep-links and history.
  useEffect(() => {
    if (request.renderMode || AVAILABLE_SCENE_IDS.length <= 1) return;
    const next = new URLSearchParams();
    next.set('scene', sceneId);
    if (shellMode === 'classroom') next.set('mode', 'classroom');
    const nextHash = `#${next.toString()}`;
    if (window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, '', nextHash);
      } catch {
        // Ignore restricted history mutations in sandboxed frames.
      }
    }
  }, [request.renderMode, sceneId, shellMode]);

  useEffect(() => {
    if (request.renderMode || AVAILABLE_SCENE_IDS.length <= 1) return;
    const onHashChange = () => {
      const hashParams = readHashParams();
      const nextScene = hashParams.get('scene');
      if (isAvailableSceneId(nextScene)) setSceneId(nextScene);
      const nextMode = hashParams.get('mode');
      if (nextMode === 'classroom' || nextMode === 'studio') setShellMode(nextMode);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [request.renderMode]);

  useEffect(() => {
    if (request.renderMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && AVAILABLE_SCENE_IDS.length > 1) {
        event.preventDefault();
        setCatalogOpen((open) => !open);
        return;
      }
      if (event.key === 'Escape' && catalogOpen) {
        event.preventDefault();
        setCatalogOpen(false);
        return;
      }
      if (shellMode !== 'classroom' || catalogOpen) return;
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
  }, [catalogOpen, request.renderMode, sceneId, shellMode]);

  const topics = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of SCENE_REGISTRY) {
      map.set(entry.catalog.topic, entry.catalog.topicLabel);
    }
    return [...map.entries()];
  }, []);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return SCENE_REGISTRY.filter((entry) => {
      if (catalogTopic !== 'all' && entry.catalog.topic !== catalogTopic) return false;
      if (!q) return true;
      const haystack = [
        entry.label,
        entry.title,
        entry.catalog.topicLabel,
        entry.catalog.chapter,
        entry.catalog.summary,
        ...entry.catalog.tags,
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [catalogQuery, catalogTopic]);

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

  const isImmersive = registered.immersive;
  const supportsShellTools = registered.supportsShellTools;
  const shellClasses = [
    'app-shell',
    isStandalone
      ? 'standalone-shell'
      : isImmersive
        ? 'immersive-shell'
        : shellMode === 'classroom'
          ? 'classroom-shell'
          : 'studio-shell',
    isEmbedded ? 'embedded-shell' : '',
    !isStandalone && shellMode === 'classroom' && controlsCollapsed ? 'controls-collapsed' : '',
    !isStandalone && shellMode === 'studio' && showSafeArea ? 'show-safe-area' : '',
  ].filter(Boolean).join(' ');

  return (
    <main className={shellClasses} data-shell-mode={isStandalone ? 'standalone' : shellMode} data-build-variant="full">
      {!isEmbedded && (
      <header className="topbar">
        {isStandalone ? (
          <h1 className="standalone-title">{STANDALONE_TITLES[sceneId]}</h1>
        ) : (
          <span className="brand">
            <span className="brand-mark" aria-hidden="true">∿</span>
            <span>PhysicsVizLab</span>
          </span>
        )}
        {!isStandalone && AVAILABLE_SCENE_IDS.length > 1 && (
          <div className="topbar-nav">
            <nav className="scene-tabs" aria-label="动画场景">
              {AVAILABLE_SCENE_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={sceneId === id ? 'active' : ''}
                  aria-pressed={sceneId === id}
                  onClick={() => selectScene(id)}
                >
                  {SCENE_LABELS[id]}
                </button>
              ))}
            </nav>
            <button
              type="button"
              className="shell-btn catalog-trigger"
              aria-expanded={catalogOpen}
              title="浏览全部动画目录 (Ctrl+K)"
              onClick={() => setCatalogOpen((open) => !open)}
            >
              目录
            </button>
          </div>
        )}
        <div className="topbar-actions">
          {!isStandalone && supportsShellTools && (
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
          )}
          {!isStandalone && supportsShellTools && shellMode === 'classroom' && (
            <button
              type="button"
              className="shell-btn"
              aria-pressed={controlsCollapsed}
              onClick={() => setControlsCollapsed((value) => !value)}
            >
              {controlsCollapsed ? '展开控制' : '收起控制'}
            </button>
          )}
          {!isStandalone && (
            <button type="button" className="shell-btn" onClick={toggleFullscreen}>
              全屏
            </button>
          )}
          {!isStandalone && supportsShellTools && shellMode !== 'classroom' && (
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
          {!isStandalone && supportsShellTools && (
            <label className="switch-row watermark-toggle">
              <input type="checkbox" checked={watermark.visible} onChange={watermark.toggle} />
              <span>水印</span>
            </label>
          )}
        </div>
      </header>
      )}

      {catalogOpen && AVAILABLE_SCENE_IDS.length > 1 && (
        <div
          className="catalog-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="动画目录与快速检索"
          onClick={(event) => {
            if (event.target === event.currentTarget) setCatalogOpen(false);
          }}
        >
          <section className="catalog-modal">
            <header className="catalog-header">
              <div>
                <h2>动画目录</h2>
                <p>按专题筛选或输入关键词快速切换（快捷键 Ctrl+K）</p>
              </div>
              <button type="button" className="shell-btn" onClick={() => setCatalogOpen(false)}>
                关闭
              </button>
            </header>
            <div className="catalog-toolbar">
              <input
                type="search"
                className="catalog-search"
                placeholder="搜索动画名称、章节或知识点…"
                aria-label="搜索动画"
                value={catalogQuery}
                onChange={(event) => setCatalogQuery(event.target.value)}
                autoFocus
              />
              <div className="catalog-topics" role="group" aria-label="按专题筛选">
                <button
                  type="button"
                  className={catalogTopic === 'all' ? 'active' : ''}
                  onClick={() => setCatalogTopic('all')}
                >
                  全部 ({SCENE_REGISTRY.length})
                </button>
                {topics.map(([topic, label]) => (
                  <button
                    key={topic}
                    type="button"
                    className={catalogTopic === topic ? 'active' : ''}
                    onClick={() => setCatalogTopic(topic)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="catalog-grid">
              {filteredCatalog.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className={sceneId === entry.id ? 'catalog-card active' : 'catalog-card'}
                  onClick={() => selectScene(entry.id)}
                >
                  <div className="catalog-card-top">
                    <span className="catalog-badge">{entry.catalog.topicLabel} · {entry.catalog.chapter}</span>
                    <span className="catalog-engine">{entry.catalog.renderEngine.toUpperCase()}</span>
                  </div>
                  <strong>{entry.label}</strong>
                  <p>{entry.catalog.summary}</p>
                </button>
              ))}
              {filteredCatalog.length === 0 && (
                <p className="catalog-empty">未找到匹配的动画，请尝试其他关键词。</p>
              )}
            </div>
          </section>
        </div>
      )}

      <div id="main-content" className={isImmersive ? 'shell-content immersive-content' : 'shell-content standard-content'} tabIndex={-1}>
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

        <ErrorBoundary key={sceneId} label={SCENE_LABELS[sceneId]}>
          <Suspense fallback={<div className="scene-loading" role="status">正在装载场景…</div>}>
            {lesson}
          </Suspense>
        </ErrorBoundary>
      </div>
    </main>
  );
}
