import { useEffect, type ReactNode } from 'react';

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
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="standalone-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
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
        <div className="standalone-modal-body">{children}</div>
      </section>
    </div>
  );
}
