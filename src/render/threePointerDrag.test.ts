import { PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describe, expect, it, vi } from 'vitest';
import { createThreePointerDragController } from './threePointerDrag';

function createFakeCanvas() {
  const listeners = new Map<string, Set<(ev: unknown) => void>>();
  let capturedId: number | null = null;
  const canvas = {
    style: { cursor: '' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 500 }),
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: (ev: unknown) => void) => {
      listeners.get(type)?.delete(fn);
    },
    setPointerCapture: vi.fn((pid: number) => {
      capturedId = pid;
    }),
    hasPointerCapture: vi.fn((pid: number) => capturedId === pid),
    releasePointerCapture: vi.fn((pid: number) => {
      if (capturedId === pid) capturedId = null;
    }),
  } as unknown as HTMLCanvasElement;

  const dispatch = (type: string, ev: Record<string, unknown>) => {
    for (const fn of listeners.get(type) ?? []) {
      fn(ev);
    }
  };

  return { canvas, listeners, dispatch };
}

describe('createThreePointerDragController', () => {
  it('claims primary drag, isolates secondary touch pointers, and restores controls on release/blur', () => {
    const { canvas, listeners, dispatch } = createFakeCanvas();
    const camera = new PerspectiveCamera(35, 2, 0.1, 100);
    camera.position.set(0, 0, 10);
    const controls = { enabled: true } as unknown as OrbitControls;

    const onPick = vi.fn(() => true);
    const onMove = vi.fn();
    const onEnd = vi.fn();
    const onHover = vi.fn(() => true);

    const ctrl = createThreePointerDragController(canvas, camera, controls, {
      onPick,
      onMove,
      onEnd,
      onHover,
    });

    // Hover when idle updates cursor
    dispatch('pointermove', { clientX: 500, clientY: 250, buttons: 0 });
    expect(onHover).toHaveBeenCalledTimes(1);
    expect(canvas.style.cursor).toBe('grab');

    // Right-click does not claim drag
    dispatch('pointerdown', { button: 2, isPrimary: true, pointerId: 1, clientX: 500, clientY: 250 });
    expect(ctrl.isDragging()).toBe(false);
    expect(controls.enabled).toBe(true);

    // Primary pointerdown starts drag and disables OrbitControls
    const stopImmediatePropagation = vi.fn();
    const preventDefault = vi.fn();
    dispatch('pointerdown', {
      button: 0,
      isPrimary: true,
      pointerId: 10,
      clientX: 500,
      clientY: 250,
      stopImmediatePropagation,
      preventDefault,
    });
    expect(ctrl.isDragging()).toBe(true);
    expect(controls.enabled).toBe(false);
    expect(stopImmediatePropagation).toHaveBeenCalledTimes(1);
    expect(canvas.style.cursor).toBe('grabbing');

    // Secondary finger pointermove / pointerup is ignored while primary pointer is active
    dispatch('pointermove', { pointerId: 11, clientX: 600, clientY: 250, stopPropagation: vi.fn() });
    dispatch('pointerup', { type: 'pointerup', pointerId: 11, clientX: 600, clientY: 250, stopPropagation: vi.fn() });
    expect(onMove).toHaveBeenCalledTimes(0);
    expect(ctrl.isDragging()).toBe(true);
    expect(controls.enabled).toBe(false);

    // Primary pointermove drives onMove
    dispatch('pointermove', { pointerId: 10, clientX: 540, clientY: 250, stopPropagation: vi.fn() });
    expect(onMove).toHaveBeenCalledTimes(1);

    // Primary pointerup ends drag and restores OrbitControls
    dispatch('pointerup', { type: 'pointerup', pointerId: 10, clientX: 540, clientY: 250, stopPropagation: vi.fn() });
    expect(ctrl.isDragging()).toBe(false);
    expect(controls.enabled).toBe(true);
    expect(onEnd).toHaveBeenCalledWith(false, expect.anything());

    // Start another drag and verify lostpointercapture recovers cleanly
    dispatch('pointerdown', {
      button: 0,
      isPrimary: true,
      pointerId: 12,
      clientX: 500,
      clientY: 250,
      stopImmediatePropagation: vi.fn(),
      preventDefault: vi.fn(),
    });
    expect(ctrl.isDragging()).toBe(true);
    dispatch('lostpointercapture', {});
    expect(ctrl.isDragging()).toBe(false);
    expect(controls.enabled).toBe(true);
    expect(onEnd).toHaveBeenLastCalledWith(true, undefined);

    ctrl.dispose();
    expect(Array.from(listeners.values()).every((set) => set.size === 0)).toBe(true);
  });
});
