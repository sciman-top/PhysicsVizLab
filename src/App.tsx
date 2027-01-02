import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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

const WEB_THEME_STORAGE_KEY = 'pvl_web_theme_v1';

function parseExplicitTheme(raw: string | null): ClassroomTheme | null {
  if (raw === null) return null;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'light' || normalized === 'classroom-light' ? 'classroom-light' : 'dark';
}

function readInitialTheme(): ClassroomTheme {
  if (typeof window === 'undefined') return 'dark';
  const params = new URLSearchParams(window.location.search);
  const hashParams = readHashParams();
  const explicit = parseExplicitTheme(params.get('theme') ?? hashParams.get('theme'));
  if (explicit !== null) return explicit;
  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const isEmbedded = isStandalone && hashParams.get('embed') === '1';
  if (!isEmbedded) {
    try {
      const saved = window.localStorage.getItem(WEB_THEME_STORAGE_KEY);
      if (saved === 'classroom-light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage access failures in sandboxed / private contexts.
    }
  }
  return 'dark';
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
  const [videoToast, setVideoToast] = useState<string | null>(null);
  const videoToastTimerRef = useRef<number | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const catalogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreCatalogFocusRef = useRef(false);
  const closeCatalog = useCallback((restoreFocus: boolean) => {
    shouldRestoreCatalogFocusRef.current = restoreFocus;
    setCatalogOpen(false);
  }, []);
  useEffect(() => {
    if (!catalogOpen && shouldRestoreCatalogFocusRef.current) {
      shouldRestoreCatalogFocusRef.current = false;
      catalogTriggerRef.current?.focus();
    }
  }, [catalogOpen]);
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
  const isStageOnly =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('stageOnly') === '1' ||
      readHashParams().get('stageOnly') === '1');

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

  // Accept live theme updates from the offline catalog host iframe shell without reloading the lesson.
  useEffect(() => {
    if (!isEmbedded) return;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      const data = event.data as { type?: unknown; theme?: unknown } | null;
      if (!data || typeof data !== 'object' || data.type !== 'pvl-theme') return;
      if (data.theme === 'dark' || data.theme === 'classroom-light') {
        setTheme(data.theme);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isEmbedded]);

  const selectScene = (id: SceneId) => {
    if (id !== sceneId && AVAILABLE_SCENE_IDS.length > 1) {
      // Clear stale scene-specific query/hash parameters when switching scenes manually,
      // keeping any explicit URL theme parameter synchronized with the current theme state.
      const searchParams = new URLSearchParams(window.location.search);
      const hadSearchTheme = searchParams.has('theme');
      const hadHashTheme = readHashParams().has('theme');
      const nextSearch = hadSearchTheme ? `?theme=${encodeURIComponent(theme)}` : '';
      const nextHashParams = new URLSearchParams();
      nextHashParams.set('scene', id);
      if (!hadSearchTheme && hadHashTheme) {
        nextHashParams.set('theme', theme);
      }
      const nextHash = `#${nextHashParams.toString()}`;
      const nextUrl = `${window.location.pathname}${nextSearch}${nextHash}`;
      if (window.location.search !== nextSearch || window.location.hash !== nextHash) {
        try {
          window.history.replaceState(null, '', nextUrl);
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
      const hashParams = readHashParams();
      const nextScene = hashParams.get('scene');
      if (isAvailableSceneId(nextScene)) {
        setSceneId(nextScene);
        setSnapshotOpen(false);
        setCatalogOpen(false);
      }
      const nextHashTheme = parseExplicitTheme(hashParams.get('theme'));
      if (nextHashTheme !== null) {
        setTheme(nextHashTheme);
      }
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
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        const showToast = (msg: string) => {
          setVideoToast(msg);
          if (videoToastTimerRef.current !== null) window.clearTimeout(videoToastTimerRef.current);
          videoToastTimerRef.current = window.setTimeout(() => setVideoToast(null), 2600);
        };
        let payload = '';
        try {
          payload = getSceneDirector().exportVideoSnapshot(sceneId);
        } catch {
          showToast('视频快照导出失败：场景尚未就绪');
          return;
        }
        const copyFallback = (text: string): boolean => {
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
          } catch {
            return false;
          }
        };
        const writeClip = async () => {
          let copied: boolean;
          if (navigator.clipboard?.writeText) {
            try {
              await navigator.clipboard.writeText(payload);
              copied = true;
            } catch {
              copied = copyFallback(payload);
            }
          } else {
            copied = copyFallback(payload);
          }
          if (copied) {
            showToast('已复制视频分镜快照（含相机位姿）');
          } else {
            setSnapshotText(payload);
            setSnapshotStatus('当前离线环境受浏览器剪贴板限制，请按 Ctrl+C 复制下方视频分镜快照');
            setSnapshotOpen(true);
            showToast('已打开快照面板（请按 Ctrl+C 复制）');
          }
        };
        void writeClip();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && AVAILABLE_SCENE_IDS.length > 1) {
        event.preventDefault();
        if (catalogOpen) {
          closeCatalog(true);
        } else {
          setCatalogOpen(true);
        }
        return;
      }
      if (event.key === 'Escape' && catalogOpen) {
        event.preventDefault();
        closeCatalog(true);
        return;
      }
      if (catalogOpen || snapshotOpen) {
        // Prevent lesson shortcuts (Space / Arrow / R) from firing behind the catalog or snapshot panel.
        // Leave Space / Arrow untouched on focused <button> elements (useLessonShortcuts already ignores buttons)
        // so native activation and React button keydown handlers keep working normally.
        const target = event.target as HTMLElement | null;
        const isTextInput = Boolean(
          target
          && (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
            || target.isContentEditable
            || target.getAttribute('role') === 'textbox'),
        );
        const isButton = Boolean(target && target.tagName === 'BUTTON');
        if (!isTextInput) {
          const isResetKey = event.key.toLowerCase() === 'r';
          const isTransportKey =
            event.code === 'Space'
            || event.code === 'ArrowLeft'
            || event.code === 'ArrowRight';
          if (isResetKey || (!isButton && isTransportKey)) {
            event.stopImmediatePropagation();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (videoToastTimerRef.current !== null) window.clearTimeout(videoToastTimerRef.current);
    };
  }, [catalogOpen, snapshotOpen, closeCatalog, sceneId]);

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
    isStageOnly ? 'stage-only-shell' : '',
  ].filter(Boolean).join(' ');

  const viewportStyle = {
    '--pvl-stage-scale': stageScale.toFixed(6),
  } as CSSProperties;

  const toggleTheme = useCallback(() => {
    setTheme((cur) => {
      const next: ClassroomTheme = cur === 'classroom-light' ? 'dark' : 'classroom-light';
      if (!isEmbedded) {
        try {
          window.localStorage.setItem(WEB_THEME_STORAGE_KEY, next);
        } catch {
          // Ignore restricted storage in sandboxed contexts.
        }
        // Keep any explicit URL ?theme= / #theme= parameter in sync so reloads never revert.
        try {
          const searchParams = new URLSearchParams(window.location.search);
          const hashParams = readHashParams();
          let urlChanged = false;
          if (searchParams.has('theme')) {
            searchParams.set('theme', next);
            urlChanged = true;
          }
          if (hashParams.has('theme')) {
            hashParams.set('theme', next);
            urlChanged = true;
          }
          if (urlChanged) {
            const nextSearch = searchParams.toString() ? `?${searchParams.toString()}` : '';
            const nextHash = hashParams.toString() ? `#${hashParams.toString()}` : '';
            window.history.replaceState(null, '', `${window.location.pathname}${nextSearch}${nextHash}`);
          }
        } catch {
          // Ignore restricted history mutations in sandboxed frames.
        }
      }
      return next;
    });
  }, [isEmbedded]);

  const standaloneTopbarValue = useMemo(
    () => ({
      isStandalone,
      isEmbedded,
      title: standaloneTitle,
      isFullscreen,
      toggleFullscreen,
      isLightTheme: theme === 'classroom-light',
      toggleTheme,
      setHideOuterTopbar,
    }),
    [isStandalone, isEmbedded, standaloneTitle, isFullscreen, toggleFullscreen, theme, toggleTheme],
  );

  return (
    <>
      <div
        className="pvl-viewport-stage"
        data-testid="viewport-stage"
        data-stage-scale={stageScale.toFixed(4)}
        style={viewportStyle}
      >
        <main className={shellClasses} data-shell-mode={isStandalone ? 'standalone' : 'collection'} data-build-variant="full" data-stage-only={isStageOnly ? '1' : undefined}>
          {!isStageOnly && !isEmbedded && !(isStandalone && hideOuterTopbar) && (
            <header className="topbar" data-video-chrome="hide">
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
                    ref={catalogTriggerRef}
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
                  className={theme === 'classroom-light' ? 'shell-btn active' : 'shell-btn'}
                  aria-pressed={theme === 'classroom-light'}
                  data-testid="theme-toggle"
                  title="切换暗色实验棚 / 明亮教室高对比外观"
                  onClick={toggleTheme}
                >
                  {theme === 'classroom-light' ? '暗色主题' : '明亮教室'}
                </button>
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
            if (event.target === event.currentTarget) closeCatalog(true);
          }}
        >
          <section className="catalog-modal">
            <header className="catalog-header">
              <div>
                <h2>动画目录</h2>
                <p>按专题筛选或输入关键词快速切换（快捷键 Ctrl+K）</p>
              </div>
              <button type="button" className="shell-btn" onClick={() => closeCatalog(true)}>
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

      {videoToast && (
        <div className="pvl-video-toast" role="status" aria-live="polite" data-video-chrome="hide">
          {videoToast}
        </div>
      )}
    </>
  );
}
