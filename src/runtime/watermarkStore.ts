import { AUTHOR_WATERMARK_LINES } from '../design/attribution';

/**
 * Watermark visibility as a tiny external store.
 *
 * The toggle lives in the app shell but the watermark is *burned into the film
 * frame* (inside the 16:9 stage), so two separate `useState` copies would drift.
 * `useSyncExternalStore` keeps every subscriber on one value without adding a
 * state library — the project deliberately keeps dependencies at three.
 *
 * The three lines are user-authored content sourced from `src/design/attribution.json`.
 * docs/01 is explicit: the third line keeps the author's original quote glyphs
 * and **no agent may rewrite these lines**. Treat `WATERMARK_LINES` as an opaque literal.
 */
export const WATERMARK_LINES = AUTHOR_WATERMARK_LINES;

const STORAGE_KEY = 'physicsvizlab.watermark.visible';

function readStored(): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    // Default is visible: only an explicit "false" hides it.
    return localStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    // Private mode / blocked storage must not break the render.
    return true;
  }
}

let visible = readStored();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeWatermark(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getWatermarkVisible(): boolean {
  return visible;
}

export function setWatermarkVisible(next: boolean): void {
  if (next === visible) return;
  visible = next;
  try {
    localStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    // Ignore storage failures; the in-memory value still drives the render.
  }
  emit();
}

export function toggleWatermark(): void {
  setWatermarkVisible(!visible);
}
