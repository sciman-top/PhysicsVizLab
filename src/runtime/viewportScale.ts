/**
 * Uniform 16:9 locked-canvas scaling helpers.
 *
 * Every classroom lesson renders inside a fixed 1920×1080 logical stage and is
 * scaled uniformly via CSS `transform: scale(...)` to fit the host viewport
 * with dark letterbox/pillarbox bars on non-16:9 or high-DPI displays.
 */

export const STAGE_LOGICAL_WIDTH = 1920;
export const STAGE_LOGICAL_HEIGHT = 1080;

/**
 * Compute uniform scale factor that fits the 1920×1080 logical canvas cleanly
 * inside the available viewport without cropping or stretching.
 */
export function computeUniformStageScale(viewportWidth: number, viewportHeight: number): number {
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : STAGE_LOGICAL_WIDTH;
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : STAGE_LOGICAL_HEIGHT;
  return Math.min(safeW / STAGE_LOGICAL_WIDTH, safeH / STAGE_LOGICAL_HEIGHT);
}

/**
 * Read the effective CSS scale currently applied to an element (typically via
 * an ancestor's `transform: scale(...)`). Returns `1` when unscaled or detached.
 */
export function getEffectiveCanvasScale(element: HTMLElement): number {
  const logicalW = element.clientWidth;
  if (logicalW <= 0) return 1;
  const rectW = element.getBoundingClientRect().width;
  if (!Number.isFinite(rectW) || rectW <= 0) return 1;
  const ratio = rectW / logicalW;
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/**
 * Map a browser viewport pointer coordinate `(clientX, clientY)` back into an
 * element's unscaled local logical pixel coordinate system (`0..clientWidth`,
 * `0..clientHeight`), remaining exact under arbitrary CSS `transform: scale()`.
 */
export function clientToLogicalPoint(
  element: HTMLElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const rect = element.getBoundingClientRect();
  const logicalW = element.clientWidth || rect.width || 1;
  const logicalH = element.clientHeight || rect.height || 1;
  const scaleX = rect.width > 0 ? logicalW / rect.width : 1;
  const scaleY = rect.height > 0 ? logicalH / rect.height : 1;
  return {
    x: (clientX - rect.left) * scaleX,
    y: (clientY - rect.top) * scaleY,
  };
}
