import { Raycaster, Vector2, type Camera } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export type ThreePointerDragCallbacks = {
  /**
   * Called on primary-button pointerdown. Return `true` to claim the gesture
   * (disables `controls`, captures pointer, and starts drag) or `false` to pass
   * through to OrbitControls.
   */
  onPick: (raycaster: Raycaster, event: PointerEvent) => boolean;
  /** Called on pointermove while a drag is active. */
  onMove: (raycaster: Raycaster, event: PointerEvent) => void;
  /** Called when an active drag ends, cancels, or loses pointer capture / window focus. */
  onEnd?: (cancelled: boolean, event?: PointerEvent) => void;
  /** Optional hover check called on pointermove when idle (`buttons === 0`). */
  onHover?: (raycaster: Raycaster, event: PointerEvent) => boolean;
  /** Optional hook called when primary pointerdown does not claim a draggable target. */
  onMiss?: (event: PointerEvent) => void;
  /** Cursor style while dragging (defaults to `'grabbing'`, or `null` to leave cursor untouched). */
  dragCursor?: string | null;
  /** Cursor style when hovering a draggable target (defaults to `'grab'`). */
  hoverCursor?: string | null;
  /** Optional custom client-to-NDC mapping (e.g. for single-renderer split scissor viewports). */
  mapClientToNdc?: (event: PointerEvent, rect: DOMRect, out: Vector2) => void;
};

export type ThreePointerDragController = {
  readonly isDragging: () => boolean;
  readonly reset: (cancelled?: boolean) => void;
  readonly dispose: () => void;
};

/**
 * Shared 3D raycast-drag state machine for Three.js + OrbitControls canvases.
 *
 * Encapsulates:
 * - Capture-phase pointer interception so drags preempt OrbitControls cleanly
 * - Primary-button + single-pointer (`pointerId`) locking against multi-touch interference
 * - Guaranteed `controls.enabled = true` recovery on `pointerup`, `pointercancel`,
 *   `lostpointercapture`, and `window.blur`
 */
export function createThreePointerDragController(
  canvas: HTMLCanvasElement,
  camera: Camera,
  controls: OrbitControls,
  callbacks: ThreePointerDragCallbacks,
): ThreePointerDragController {
  const raycaster = new Raycaster();
  const pointerNdc = new Vector2();
  let dragging = false;
  let activePointerId: number | null = null;
  let lastCursor: string | null = null;

  const dragCursor = callbacks.dragCursor === undefined ? 'grabbing' : callbacks.dragCursor;
  const hoverCursor = callbacks.hoverCursor === undefined ? 'grab' : callbacks.hoverCursor;

  const setCursor = (next: string | null) => {
    if (next === null || lastCursor === next) return;
    lastCursor = next;
    canvas.style.cursor = next;
  };

  const updateRaycaster = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (callbacks.mapClientToNdc) {
      callbacks.mapClientToNdc(ev, rect, pointerNdc);
    } else {
      pointerNdc.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    }
    raycaster.setFromCamera(pointerNdc, camera);
  };

  const reset = (cancelled = true, pointerId?: number, ev?: PointerEvent) => {
    if (!dragging) return;
    const pid = pointerId ?? activePointerId;
    dragging = false;
    activePointerId = null;
    controls.enabled = true;
    if (dragCursor !== null || hoverCursor !== null) {
      setCursor('default');
    }
    if (pid !== null && canvas.hasPointerCapture?.(pid)) {
      try {
        canvas.releasePointerCapture(pid);
      } catch {
        // Ignore already-released pointer capture
      }
    }
    callbacks.onEnd?.(cancelled, ev);
  };

  const onDragStart = (ev: Event) => {
    ev.preventDefault();
  };

  const onPointerDown = (ev: PointerEvent) => {
    if (ev.button !== 0 || !ev.isPrimary || activePointerId !== null) return;
    if (typeof window !== 'undefined') {
      window.getSelection?.()?.removeAllRanges();
    }
    updateRaycaster(ev);
    if (!callbacks.onPick(raycaster, ev)) {
      callbacks.onMiss?.(ev);
      return;
    }
    ev.stopImmediatePropagation();
    ev.preventDefault();
    dragging = true;
    activePointerId = ev.pointerId;
    controls.enabled = false;
    if (dragCursor !== null) setCursor(dragCursor);
    try {
      canvas.setPointerCapture?.(ev.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures
    }
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (dragging) {
      if (activePointerId !== null && ev.pointerId !== activePointerId) return;
      ev.stopPropagation();
      updateRaycaster(ev);
      callbacks.onMove(raycaster, ev);
      return;
    }
    if (callbacks.onHover && ev.buttons === 0) {
      updateRaycaster(ev);
      setCursor(callbacks.onHover(raycaster, ev) ? hoverCursor : 'default');
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    if (!dragging) return;
    if (activePointerId !== null && ev.pointerId !== activePointerId) return;
    ev.stopPropagation();
    reset(ev.type === 'pointercancel', ev.pointerId, ev);
    if (callbacks.onHover) {
      updateRaycaster(ev);
      setCursor(callbacks.onHover(raycaster, ev) ? hoverCursor : 'default');
    }
  };

  const onLostCaptureOrBlur = () => {
    reset(true);
  };

  const win = typeof window !== 'undefined' ? window : null;
  canvas.addEventListener('dragstart', onDragStart);
  canvas.addEventListener('pointerdown', onPointerDown, true);
  canvas.addEventListener('pointermove', onPointerMove, true);
  canvas.addEventListener('pointerup', onPointerUp, true);
  canvas.addEventListener('pointercancel', onPointerUp, true);
  canvas.addEventListener('lostpointercapture', onLostCaptureOrBlur);
  win?.addEventListener('blur', onLostCaptureOrBlur);

  return {
    isDragging: () => dragging,
    reset: (cancelled = true) => reset(cancelled),
    dispose: () => {
      reset(true);
      canvas.removeEventListener('dragstart', onDragStart);
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointermove', onPointerMove, true);
      canvas.removeEventListener('pointerup', onPointerUp, true);
      canvas.removeEventListener('pointercancel', onPointerUp, true);
      canvas.removeEventListener('lostpointercapture', onLostCaptureOrBlur);
      win?.removeEventListener('blur', onLostCaptureOrBlur);
    },
  };
}
