import { useEffect, useRef } from 'react';

export type LessonShortcutHandlers = {
  disabled?: boolean;
  onTogglePlay?: () => void;
  onStepForward?: () => void;
  onStepBackward?: () => void;
  onReset?: () => void;
};

/**
 * Shared classroom keyboard shortcut hook (P1-3).
 *
 * Stores handlers in a ref so the window keydown listener stays stably bound across
 * high-frequency state updates without tear-down/re-attach churn.
 * Ignores key events while a modal is open or when focus sits inside a native
 * interactive control so Space / Arrow keys never double-fire button clicks.
 */
export function useLessonShortcuts({
  disabled = false,
  onTogglePlay,
  onStepForward,
  onStepBackward,
  onReset,
}: LessonShortcutHandlers): void {
  const handlersRef = useRef({ onTogglePlay, onStepForward, onStepBackward, onReset });
  useEffect(() => {
    handlersRef.current = { onTogglePlay, onStepForward, onStepBackward, onReset };
  });

  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTextControl = Boolean(
        target
        && (['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
          || target.isContentEditable
          || target.getAttribute('role') === 'textbox'),
      );
      if (isTextControl) return;
      const isButton = Boolean(target && target.tagName === 'BUTTON');
      const h = handlersRef.current;
      if (!isButton && event.code === 'Space' && h.onTogglePlay) {
        event.preventDefault();
        h.onTogglePlay();
      } else if (!isButton && event.code === 'ArrowRight' && h.onStepForward) {
        event.preventDefault();
        h.onStepForward();
      } else if (!isButton && event.code === 'ArrowLeft' && h.onStepBackward) {
        event.preventDefault();
        h.onStepBackward();
      } else if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey && h.onReset) {
        event.preventDefault();
        h.onReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled]);
}
