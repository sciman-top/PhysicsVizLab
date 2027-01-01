import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ATTRIBUTION_AUTHOR, ATTRIBUTION_LICENSES } from '../design/attribution';
import { getSceneDirector } from '../runtime/sceneDirector';

type LessonNotesModalProps = {
  open: boolean;
  onClose: () => void;
  titleId: string;
  title?: string;
  sceneId?: string;
  children: ReactNode;
};

export function buildDirectPresetUrl(options: {
  href: string;
  isStandalone: boolean;
  sceneId: string;
  query: string;
  theme?: 'dark' | 'classroom-light';
}): { url: string; query: string; preview: string } {
  const base = options.href.split(/[?#]/)[0] ?? options.href;
  const params = new URLSearchParams(options.query);
  if (options.theme === 'classroom-light' && !params.has('theme')) {
    params.set('theme', 'classroom-light');
  }
  const effectiveQuery = params.toString();
  if (options.isStandalone) {
    return {
      url: effectiveQuery ? `${base}?${effectiveQuery}` : base,
      query: effectiveQuery,
      preview: effectiveQuery ? `?${effectiveQuery}` : '',
    };
  }
  const hash = effectiveQuery
    ? `scene=${encodeURIComponent(options.sceneId)}&${effectiveQuery}`
    : `scene=${encodeURIComponent(options.sceneId)}`;
  return {
    url: `${base}#${hash}`,
    query: effectiveQuery,
    preview: `#${hash}`,
  };
}

/**
 * On-demand classroom modal for physical principles & scientific boundaries
 * (ADR-047 complementing ADR-045 minimal 16:9 stage).
 */
export function LessonNotesModal({
  open,
  onClose,
  titleId,
  title = '原理与模型说明',
  sceneId,
  children,
}: LessonNotesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      setCopyFeedback(null);
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [open]);

  if (!open) return null;

  const bundledLicenseText = typeof document !== 'undefined'
    ? document.getElementById('pvl-license-bundle')?.textContent?.trim() || ''
    : '';

  const director = getSceneDirector();
  // Prefer explicit sceneId; otherwise pick the most recently registered mounted scene
  // so overlapping Suspense mount/unmount transitions never pick a stale departing scene.
  const registeredScenes = director.listScenes();
  const activeSceneId = sceneId ?? registeredScenes[registeredScenes.length - 1] ?? null;
  const currentQuery = activeSceneId ? director.getUrlQuery(activeSceneId) : null;

  const isStandalone = typeof __PVL_ONLY_SCENE__ !== 'undefined' && __PVL_ONLY_SCENE__ !== null;
  const activeTheme: 'dark' | 'classroom-light' =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'classroom-light'
      ? 'classroom-light'
      : 'dark';

  const presetLinkInfo =
    typeof window !== 'undefined' && activeSceneId && currentQuery !== null
      ? buildDirectPresetUrl({
          href: window.location.href,
          isStandalone,
          sceneId: activeSceneId,
          query: currentQuery,
          theme: activeTheme,
        })
      : null;

  const copyPresetText = async (text: string, label: string) => {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        // Fall through to in-dialog execCommand fallback (common under file:// or embedded webviews).
      }
    }
    if (!copied) {
      const prevActive = document.activeElement;
      const container = dialogRef.current ?? document.body;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.opacity = '0';
      ta.style.pointerEvents = 'none';
      container.appendChild(ta);
      try {
        ta.focus({ preventScroll: true });
        ta.select();
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        ta.remove();
        if (prevActive instanceof HTMLElement && prevActive.isConnected) {
          prevActive.focus({ preventScroll: true });
        }
      }
    }
    if (copied) {
      setCopyFeedback(`已复制${label}，可直接粘贴至 PPT / WPS 超链接或启动器参数`);
    } else {
      setCopyFeedback(`复制受限，请手动复制：${text}`);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="standalone-modal-backdrop"
      style={{ width: '100vw', maxWidth: '100vw', height: '100dvh', maxHeight: '100dvh', margin: 0, border: 0, color: 'inherit', boxSizing: 'border-box' }}
      aria-modal="true"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="standalone-modal">
        <header className="standalone-modal-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="standalone-modal-close" onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="standalone-modal-body">
          {children}
          <div className="standalone-note-block" data-testid="lesson-classroom-tips">
            <h3>课堂快捷键与 PPT 直达</h3>
            <ul>
              <li>
                <strong>通用快捷键</strong>：<code>Space</code> 播放/暂停 · <code>←</code> / <code>→</code> 单步调节 · <code>R</code> 复位当前视图 · <code>Esc</code> 关闭弹窗。
              </li>
              {presetLinkInfo && (
                <li>
                  <strong>PPT / WPS 分页直达当前实验状态</strong>：
                  <div className="preset-copy-row">
                    <button
                      type="button"
                      className="secondary-action preset-copy-btn"
                      data-testid="copy-preset-link"
                      onClick={() => void copyPresetText(presetLinkInfo.url, '当前状态链接')}
                    >
                      复制当前状态链接
                    </button>
                    {presetLinkInfo.query && (
                      <button
                        type="button"
                        className="secondary-action preset-copy-btn"
                        data-testid="copy-preset-query"
                        onClick={() => void copyPresetText(presetLinkInfo.query, '启动器参数')}
                      >
                        仅复制参数串
                      </button>
                    )}
                    {presetLinkInfo.preview && <code className="preset-query-preview">{presetLinkInfo.preview}</code>}
                  </div>
                  {copyFeedback && (
                    <p className="preset-copy-feedback" role="status">
                      {copyFeedback}
                    </p>
                  )}
                </li>
              )}
            </ul>
          </div>
          <div className="standalone-note-block" data-testid="lesson-attribution-note">
            <h3>作者与许可说明</h3>
            <ul>
              <li>
                <strong>作者</strong>：{ATTRIBUTION_AUTHOR.displayName}（公众号：{ATTRIBUTION_AUTHOR.wechatOfficialAccount} · {ATTRIBUTION_AUTHOR.qqGroup}）。
              </li>
              <li>
                <strong>双层授权边界</strong>：本动画程序逻辑与工程代码采用 <strong>{ATTRIBUTION_LICENSES.codeName}</strong>；原创 3D 模型、贴图、中文教学说明文案、画面内容与教学动画作品采用 <strong>{ATTRIBUTION_LICENSES.contentName}</strong>（署名-非商业性使用-相同方式共享 4.0）。
              </li>
              <li>
                <strong>使用与署名建议</strong>：一线教师与学生非商业教学使用完全免费，推荐保留画面右下角署名与器材/画布内原有作者标识；商业出版、付费课程打包等商业情境请通过公众号联系作者另行授权。
              </li>
            </ul>
            {bundledLicenseText && (
              <details style={{ marginTop: 10 }}>
                <summary className="bundled-license-summary">
                  查看完整随包许可文本与第三方声明（MIT / CC BY-NC-SA 4.0 / Third-Party Notices）
                </summary>
                <pre
                  data-testid="bundled-license-fulltext"
                  className="bundled-license-fulltext"
                >
                  {bundledLicenseText}
                </pre>
              </details>
            )}
          </div>
        </div>
      </section>
    </dialog>
  );
}
