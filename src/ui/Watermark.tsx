import { useCallback, useEffect, useState } from 'react';

/**
 * Classroom watermark (docs/01「水印」).
 *
 * The three lines below are user-authored content. docs/01 is explicit: the
 * third line keeps the author's original quote glyphs and **no agent may
 * rewrite these lines**. Treat `WATERMARK_LINES` as an opaque literal.
 *
 * Requirements encoded here:
 *   - shown by default, bottom-right, toggleable;
 *   - a configuration item, never baked into image/GLB assets;
 *   - the preference is shared across topics and survives reloads.
 */
export const WATERMARK_LINES = [
  '广州番禺王耀强',
  '公众号:sciman逸居',
  '初中物理教研”Q群:323728546',
] as const;

const STORAGE_KEY = 'physicsvizlab.watermark.visible';

function readStoredVisibility(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    // Default is visible: only an explicit "false" hides it.
    return stored === null ? true : stored !== 'false';
  } catch {
    // Private-mode / blocked storage must not break the lesson.
    return true;
  }
}

export type WatermarkApi = {
  visible: boolean;
  toggle: () => void;
};

export function useWatermark(): WatermarkApi {
  const [visible, setVisible] = useState<boolean>(readStoredVisibility);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, String(visible));
    } catch {
      // Ignore storage failures; the in-memory preference still works.
    }
  }, [visible]);

  const toggle = useCallback(() => setVisible((current) => !current), []);
  return { visible, toggle };
}

export function Watermark({ visible, lines = WATERMARK_LINES }: { visible: boolean; lines?: readonly string[] }) {
  if (!visible) return null;
  return (
    <aside className="watermark" data-testid="watermark" aria-label="课程水印">
      {lines.map((line) => <span key={line}>{line}</span>)}
    </aside>
  );
}
