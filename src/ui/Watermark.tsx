import { useSyncExternalStore } from 'react';
import {
  getWatermarkVisible,
  setWatermarkVisible,
  subscribeWatermark,
  toggleWatermark,
  WATERMARK_LINES,
} from './watermarkStore';

export type WatermarkApi = {
  visible: boolean;
  toggle: () => void;
};

/** Shared watermark preference (docs/01): default visible, toggleable, one value per app. */
export function useWatermark(): WatermarkApi {
  const renderOnly = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('render') === '1';
  const storedVisible = useSyncExternalStore(subscribeWatermark, getWatermarkVisible, getWatermarkVisible);
  return {
    // Production capture must not inherit a hidden localStorage preference;
    // the render-only URL is the canonical film boundary and always includes
    // the authored watermark.
    visible: renderOnly || storedVisible,
    toggle: toggleWatermark,
  };
}

export { setWatermarkVisible, WATERMARK_LINES };

/**
 * The three-line watermark. Rendered **inside** the stage frame so it is part of
 * the delivered picture rather than an overlay that disappears on capture.
 */
export function Watermark({ visible, lines = WATERMARK_LINES }: { visible: boolean; lines?: readonly string[] }) {
  if (!visible) return null;
  return (
    <aside className="watermark" data-testid="watermark" aria-label="课程水印">
      {lines.map((line) => <span key={line}>{line}</span>)}
    </aside>
  );
}
