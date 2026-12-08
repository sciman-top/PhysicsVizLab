import { useEffect, useRef, type ReactNode } from 'react';
import { ATTRIBUTION_AUTHOR, ATTRIBUTION_LICENSES } from '../design/attribution';

type LessonNotesModalProps = {
  open: boolean;
  onClose: () => void;
  titleId: string;
  title?: string;
  children: ReactNode;
};

/**
 * On-demand classroom modal for physical principles & scientific boundaries
 * (ADR-047 complementing ADR-045 minimal 16:9 stage).
 */
export function LessonNotesModal({
  open,
  onClose,
  titleId,
  title = '原理与模型说明',
  children,
}: LessonNotesModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, [open]);

  if (!open) return null;

  const bundledLicenseText = typeof document !== 'undefined'
    ? document.getElementById('pvl-license-bundle')?.textContent?.trim() || ''
    : '';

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
                <summary style={{ cursor: 'pointer', color: '#93c5fd', fontSize: '0.94rem', fontWeight: 600 }}>
                  查看完整随包许可文本与第三方声明（MIT / CC BY-NC-SA 4.0 / Third-Party Notices）
                </summary>
                <pre
                  data-testid="bundled-license-fulltext"
                  style={{
                    marginTop: 8,
                    padding: '10px 12px',
                    maxHeight: 220,
                    overflow: 'auto',
                    background: 'rgba(4, 10, 20, 0.72)',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    borderRadius: 8,
                    fontSize: '0.78rem',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    color: '#cbd5e1',
                    userSelect: 'text',
                    WebkitUserSelect: 'text',
                  }}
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
