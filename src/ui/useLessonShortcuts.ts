import { useEffect } from 'react';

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
  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) return;
      if (event.code === 'Space' && onTogglePlay) {
        event.preventDefault();
        onTogglePlay();
      } else if (event.code === 'ArrowRight' && onStepForward) {
        event.preventDefault();
        onStepForward();
      } else if (event.code === 'ArrowLeft' && onStepBackward) {
        event.preventDefault();
        onStepBackward();
      } else if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey && onReset) {
        event.preventDefault();
        onReset();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled, onReset, onStepBackward, onStepForward, onTogglePlay]);
}
