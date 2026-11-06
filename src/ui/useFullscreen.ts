import { useCallback, useEffect, useState } from 'react';

/**
 * Fullscreen transport for the classroom player (PRD F07, P0).
 *
 * docs/00 requires the teacher to drive the lesson from a touch screen and a
 * presentation pen; a browser chrome bar eating 80 px of a 1080p projector is
 * a real classroom problem, so full screen must be one obvious control.
 *
 * Implemented with the vendor-neutral Fullscreen API plus the WebKit fallback
 * that older classroom installs still report. Failures are surfaced instead of
 * swallowed: a projector that silently refuses to go full screen is worse than
 * an explicit message.
 */
export type FullscreenApi = {
  supported: boolean;
  active: boolean;
  error: string | null;
  toggle: () => Promise<void>;
};

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function useFullscreen(): FullscreenApi {
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = typeof document !== 'undefined' && Boolean(
    document.fullscreenEnabled
    || (document as FullscreenDocument).webkitFullscreenEnabled
    || document.createElement('div').requestFullscreen,
  );

  useEffect(() => {
    const onChange = () => {
      const doc = document as FullscreenDocument;
      setActive(Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  const toggle = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const isActive = Boolean(document.fullscreenElement ?? doc.webkitFullscreenElement);
    try {
      if (isActive) {
        if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
        else await document.exitFullscreen();
      } else {
        const target = document.documentElement as FullscreenElement;
        if (target.webkitRequestFullscreen) await target.webkitRequestFullscreen();
        else await target.requestFullscreen();
      }
      setError(null);
    } catch (cause) {
      // Browsers reject full screen when the gesture is not trusted or when the
      // document is inside a restricted frame. Say so on screen.
      setError(cause instanceof Error ? `无法进入全屏：${cause.message}` : '无法进入全屏');
    }
  }, []);

  return { supported, active, error, toggle };
}
