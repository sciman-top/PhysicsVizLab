/**
 * Re-entrancy-safe single-rAF scheduler for on-demand WebGL / Canvas2D scenes.
 *
 * Prevents the exponential 2^N rAF storm caused when a render tick calls
 * `controls.update()` (which synchronously fires OrbitControls `'change'` ->
 * `requestFrame()`) and then schedules another frame at the end of the tick.
 *
 * Guarantees at most ONE active `requestAnimationFrame` callback is queued
 * at any instant.
 */
export type SafeFrameLoop = {
  /** Requests at least one frame to run; safe to call re-entrantly inside `onTick`. */
  requestFrame: () => void;
  /** Stops the loop permanently and cancels any pending animation frame. */
  dispose: () => void;
  /** True when a frame callback is currently queued. */
  isScheduled: () => boolean;
};

type ScheduleFns = {
  raf?: (cb: (now: number) => void) => number;
  caf?: (id: number) => void;
};

/**
 * Creates a safe single-rAF loop.
 * `onTick(now)` returns `true` if another frame should be scheduled immediately
 * (e.g. active animation, camera damping, or dragging), or `false` to sleep.
 */
export function createSafeFrameLoop(
  onTick: (now: number) => boolean,
  fns: ScheduleFns = {},
): SafeFrameLoop {
  const raf = fns.raf ?? ((cb) => requestAnimationFrame(cb));
  const caf = fns.caf ?? ((id) => cancelAnimationFrame(id));

  let rafId = 0;
  let disposed = false;
  let inTick = false;
  let dirtyDuringTick = false;

  const scheduleSingle = () => {
    if (disposed || rafId !== 0) return;
    rafId = raf(tick);
  };

  const tick = (now: number) => {
    rafId = 0;
    if (disposed) return;
    inTick = true;
    dirtyDuringTick = false;

    let keepGoing: boolean;
    try {
      keepGoing = onTick(now);
    } finally {
      inTick = false;
    }

    if (!disposed && (keepGoing || dirtyDuringTick)) {
      scheduleSingle();
    }
  };

  const requestFrame = () => {
    if (disposed) return;
    if (inTick) {
      dirtyDuringTick = true;
      return;
    }
    scheduleSingle();
  };

  const dispose = () => {
    disposed = true;
    if (rafId !== 0) {
      caf(rafId);
      rafId = 0;
    }
  };

  return {
    requestFrame,
    dispose,
    isScheduled: () => rafId !== 0,
  };
}
