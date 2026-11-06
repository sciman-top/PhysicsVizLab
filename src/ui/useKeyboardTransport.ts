import { useEffect } from 'react';

/**
 * Keyboard transport for classroom playback (docs/04 a11y: "核心教学操作
 * （播放/暂停/单步/接法/滑片/全屏/复位）必须键盘可达，采用常见映射
 * （Tab 聚焦、方向键调值、空格播放暂停）").
 *
 * Space toggles play/pause, ArrowRight/ArrowLeft step the teaching clock.
 * The handler deliberately ignores events that originate from a form control
 * (range slider, select, button), otherwise pressing Space on a focused slider
 * would both move the slider and toggle playback — the double action was the
 * reason this was left out, so it is guarded explicitly rather than by hoping.
 */
const FORM_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A']);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (FORM_TAGS.has(target.tagName)) return true;
  return target.isContentEditable;
}

export type KeyboardTransport = {
  /** Teaching step in seconds for ArrowLeft / ArrowRight. */
  stepSeconds?: number;
  onTogglePlay: () => void;
  onStep: (deltaSeconds: number) => void;
  /** Optional F11-like shortcut key ('f'). */
  onFullscreen?: () => void;
};

export function useKeyboardTransport({
  stepSeconds = 0.5,
  onTogglePlay,
  onStep,
  onFullscreen,
}: KeyboardTransport): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isEditableTarget(event.target)) return;

      if (event.code === 'Space' || event.key === ' ') {
        event.preventDefault();
        onTogglePlay();
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onStep(stepSeconds);
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onStep(-stepSeconds);
        return;
      }
      if (onFullscreen && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        onFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onTogglePlay, onStep, onFullscreen, stepSeconds]);
}
