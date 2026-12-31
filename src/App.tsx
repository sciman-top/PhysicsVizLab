import { Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import './styles.css';
import { SCENE_LABELS, type SceneId } from './scenes/manifest';
import {
  AVAILABLE_SCENE_IDS,
  DEFAULT_SCENE_ID,
  SCENE_REGISTRY,
  getRegisteredScene,
} from './scenes/registry';
import { getSceneDirector } from './runtime/sceneDirector';
import { computeUniformStageScale } from './runtime/viewportScale';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { StandaloneTopbarProvider } from './ui/StandaloneTopbarContext';
import { useWatermark } from './render/Watermark';

function isAvailableSceneId(value: string | null): value is SceneId {
  return value !== null && (AVAILABLE_SCENE_IDS as readonly string[]).includes(value);
}

function readHashParams(): URLSearchParams {
  const raw = window.location.hash.replace(/^#\/?/, '');
  return new URLSearchParams(raw);
}

type ClassroomTheme = 'dark' | 'classroom-light';

function readInitialTheme(): ClassroomTheme {
  if (typeof window === 'undefined') return 'dark';
  const params = new URLSearchParams(window.location.search);
  const hashParams = readHashParams();
  const raw = (params.get('theme') ?? hashParams.get('theme') ?? '').trim().toLowerCase();
  return raw === 'light' || raw === 'classroom-light' ? 'classroom-light' : 'dark';
}

function readInitialScene(): SceneId {
  const params = new URLSearchParams(window.location.search);
  const hashParams = readHashParams();
  const requestedScene = params.get('scene') ?? hashParams.get('scene');
  return isAvailableSceneId(requestedScene) ? requestedScene : DEFAULT_SCENE_ID;
}

/**
 * Unified single-track interactive lesson shell (ADR-056):
 * - Multi-scene Web mode (`dist/` / `pnpm dev`): unified topbar, Ctrl+K catalog
 *   search, fullscreen, state snapshot inspector, and toggleable watermark.
 * - Standalone offline HTML (`deliverables/PhysicsVizLab合集/<专题>/<中文名>.html`):
 *   minimal 16:9 lesson shell; `#embed=1` hides the header when hosted inside
 *   the collection's `index.html` iframe.
 */
export function App() {
  const [sceneId, setSceneId] = useState<SceneId>(readInitialScene);
  const [theme, setTheme] = useState<ClassroomTheme>(readInitialTheme);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [snapshotText, setSnapshotText] = useState('');
  const [snapshotStatus, setSnapshotStatus] = useState<string | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogTopic, setCatalogTopic] = useState<string>('all');
  const [hideOuterTopbar, setHideOuterTopbar] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? Boolean(
          document.fullscreenElement
          || (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement,
        )
      : false,
  );
  const [stageScale, setStageScale] = useState<number>(() =>
    typeof window !== 'undefined'
      ? computeUniformStageScale(window.innerWidth, window.innerHeight)
      : 1,
  );
  const watermark = useWatermark();

  useEffect(() => {
    const updateScale = () => {
      const w = window.visualViewport?.width ?? window.innerWidth;
      const h = window.visualViewport?.height ?? window.innerHeight;
      setStageScale(computeUniformStageScale(w, h));
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    window.visualViewport?.addEventListener('resize', updateScale);
    return () => {
      window.removeEventListener('resize', updateScale);
      window.visualViewport?.removeEventListener('resize', updateScale);
    };
  }, []);

  const registered = getRegisteredScene(sceneId);
  const SceneComponent = registered.Component;
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const standaloneTitle = registered.catalog.label ?? registered.label;
  const isEmbedded = isStandalone && readHashParams().get('embed') === '1';

  useEffect(() => {
    document.title = isStandalone ? standaloneTitle : `${SCENE_LABELS[sceneId]} — PhysicsVizLab`;
  }, [isStandalone, sceneId, standaloneTitle]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (theme === 'classroom-light') {
      document.documentElement.dataset.theme = 'classroom-light';
    } else {
      delete document.documentElement.dataset.theme;
    }
  }, [theme]);

  const selectScene = (id: SceneId) => {
    if (id !== sceneId && AVAILABLE_SCENE_IDS.length > 1) {
      // Clear stale scene-specific query/hash parameters when switching scenes manually.
      const nextHash = `#scene=${encodeURIComponent(id)}`;
      if (window.location.hash !== nextHash) {
        try {
          window.history.replaceState(null, '', nextHash);
        } catch {
          // Ignore restricted history mutations in sandboxed frames.
        }
      }
    }
    setSceneId(id);
    setSnapshotOpen(false);
    setCatalogOpen(false);
  };

  // Keep URL hash synchronized so offline & web sessions support deep-links and history.
  useEffect(() => {
    if (AVAILABLE_SCENE_IDS.length <= 1) return;
    const current = readHashParams();
    const currentScene = current.get('scene');
    const next = currentScene === null || currentScene === sceneId ? current : new URLSearchParams();
    next.set('scene', sceneId);
    const nextHash = `#${next.toString()}`;
    if (window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, '', nextHash);
      } catch {
        // Ignore restricted history mutations in sandboxed frames.
      }
    }
  }, [sceneId]);

  useEffect(() => {
    if (AVAILABLE_SCENE_IDS.length <= 1) return;
    const onHashChange = () => {
      const nextScene = readHashParams().get('scene');
      if (isAvailableSceneId(nextScene)) setSceneId(nextScene);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const syncFullscreen = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  useEffect(() => {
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
      if (catalogOpen || snapshotOpen) {
        // Prevent lesson shortcuts (Space / Arrow / R) from firing behind the catalog modal.
        const target = event.target as HTMLElement | null;
        if (!target || !['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) {
          if (
            event.code === 'Space'
            || event.code === 'ArrowLeft'
            || event.code === 'ArrowRight'
            || event.key.toLowerCase() === 'r'
          ) {
            event.stopImmediatePropagation();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [catalogOpen, snapshotOpen]);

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

  const toggleFullscreen = useCallback(async () => {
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
  }, []);

  const refreshSnapshotPanel = () => {
    try {
      setSnapshotText(getSceneDirector().exportSnapshot(sceneId));
      setSnapshotStatus(null);
    } catch (error) {
      setSnapshotStatus(error instanceof Error ? error.message : String(error));
    }
    setSnapshotOpen(true);
  };

  const toggleSnapshotPanel = () => {
    if (snapshotOpen) {
      setSnapshotOpen(false);
      return;
    }
    refreshSnapshotPanel();
  };

  const applySnapshot = () => {
    try {
      getSceneDirector().importSnapshot(sceneId, snapshotText);
      setSnapshotStatus('已应用参数预设');
    } catch (error) {
      setSnapshotStatus(`导入失败：${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const isImmersive = registered.immersive;
  const shellClasses = [
    'app-shell',
    'pvl-fixed-canvas',
    isStandalone
      ? 'standalone-shell'
      : isImmersive
        ? 'immersive-shell'
        : 'standalone-shell web-collection-shell',
    isEmbedded ? 'embedded-shell' : '',
  ].filter(Boolean).join(' ');

  const viewportStyle = {
    '--pvl-stage-scale': stageScale.toFixed(6),
  } as CSSProperties;

  const standaloneTopbarValue = useMemo(
    () => ({
      isStandalone,
      isEmbedded,
      title: standaloneTitle,
      isFullscreen,
      toggleFullscreen,
      setHideOuterTopbar,
    }),
    [isStandalone, isEmbedded, standaloneTitle, isFullscreen, toggleFullscreen],
  );

  return (
    <>
      <div
        className="pvl-viewport-stage"
        data-testid="viewport-stage"
        data-stage-scale={stageScale.toFixed(4)}
        style={viewportStyle}
      >
        <main className={shellClasses} data-shell-mode={isStandalone ? 'standalone' : 'collection'} data-build-variant="full">
          {!isEmbedded && !(isStandalone && hideOuterTopbar) && (
            <header className="topbar">
              {isStandalone ? (
                <h1 className="standalone-title">{standaloneTitle}</h1>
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
                <button
                  type="button"
                  className={isFullscreen ? 'shell-btn active' : 'shell-btn'}
                  aria-pressed={isFullscreen}
                  onClick={toggleFullscreen}
                >
                  {isFullscreen ? '退出全屏' : '全屏'}
                </button>
                {!isStandalone && (
                  <>
                    <button
                      type="button"
                      className={theme === 'classroom-light' ? 'shell-btn active' : 'shell-btn'}
                      aria-pressed={theme === 'classroom-light'}
                      data-testid="theme-toggle"
                      title="切换暗色实验棚 / 明亮教室高对比外观"
                      onClick={() => setTheme((cur) => (cur === 'classroom-light' ? 'dark' : 'classroom-light'))}
                    >
                      {theme === 'classroom-light' ? '暗色主题' : '明亮教室'}
                    </button>
                    <button
                      type="button"
                      className={snapshotOpen ? 'shell-btn active' : 'shell-btn'}
                      aria-expanded={snapshotOpen}
                      onClick={toggleSnapshotPanel}
                    >
                      参数预设
                    </button>
                    <label className="switch-row watermark-toggle">
                      <input type="checkbox" checked={watermark.visible} onChange={watermark.toggle} />
                      <span>水印</span>
                    </label>
                  </>
                )}
              </div>
            </header>
          )}

          <div id="main-content" className={isImmersive ? 'shell-content immersive-content' : 'shell-content standard-content'} tabIndex={-1}>
            {snapshotOpen && (
              <section className="snapshot-panel" aria-label="可序列化参数预设">
                <div className="snapshot-header">
                  <strong>场景参数预设（{SCENE_LABELS[sceneId]}，不含动态进度与相机位置）</strong>
                  <div className="snapshot-actions">
                    <button type="button" className="secondary-action" onClick={refreshSnapshotPanel}>刷新当前参数</button>
                    <button type="button" className="secondary-action" onClick={applySnapshot}>导入并应用</button>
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
              <StandaloneTopbarProvider value={standaloneTopbarValue}>
                <Suspense fallback={<div className="scene-loading" role="status">正在装载场景…</div>}>
                  <SceneComponent />
                </Suspense>
              </StandaloneTopbarProvider>
            </ErrorBoundary>
          </div>
        </main>
      </div>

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
    </>
  );
}
