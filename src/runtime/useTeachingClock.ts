import { useCallback, useEffect, useRef, useState } from 'react';
import {
  advanceClock,
  clockProgress,
  createTeachingClock,
  pauseClock,
  playClock,
  resetClock,
  seekClock,
  setClockSpeed,
  stepClock,
  type TeachingClockOptions,
  type TeachingClockState,
} from './teachingClock';

export type TeachingClockApi = {
  state: TeachingClockState;
  /** 0–1 progress, convenience for legacy 0–1 scene controls. */
  progress: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  reset: () => void;
  seek: (t: number) => void;
  step: (deltaSeconds: number) => void;
  setSpeed: (speed: number) => void;
};

/**
 * Drive a TeachingClockState from requestAnimationFrame.
 *
 * The frame loop only feeds a wall-clock *delta* into `advanceClock`; it never
 * increments a counter, so a dropped frame changes how often we re-render but
 * not the teaching instant reached. That is what makes `stateAt(t)` assertable
 * (docs/01 F05) and keeps recorded exports reproducible (F10).
 */
export function useTeachingClock(options: TeachingClockOptions): TeachingClockApi {
  const { durationSeconds, initialTimeSeconds, speed } = options;
  const [state, setState] = useState<TeachingClockState>(() =>
    createTeachingClock({ durationSeconds, initialTimeSeconds, speed }),
  );
  const frameRef = useRef<number>(0);

  useEffect(() => {
    if (!state.playing) return;
    // The previous version seeded the wall clock on every start and clamped
    // negative deltas to 0. Tab throttling or a long task therefore *lost* time
    // (the teaching instant fell behind the wall clock), which is exactly what
    // the "elapsed delta, never a frame counter" rule was meant to prevent.
    // Seeding from `null` on each run lets the first frame report 0 while a
    // non-monotonic timestamp (two different frame clocks) is treated as "no
    // progress" instead of jumping backwards.
    let last: number | null = null;
    const tick = (now: number) => {
      if (last !== null && now > last) {
        const elapsed = (now - last) / 1000;
        setState((current) => advanceClock(current, elapsed));
      }
      last = now;
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [state.playing]);

  const play = useCallback(() => setState((current) => playClock(current)), []);
  const pause = useCallback(() => setState((current) => pauseClock(current)), []);
  const toggle = useCallback(() => setState((current) => (current.playing ? pauseClock(current) : playClock(current))), []);
  const reset = useCallback(() => setState((current) => resetClock(current)), []);
  const seek = useCallback((t: number) => setState((current) => seekClock(current, t)), []);
  const step = useCallback((deltaSeconds: number) => setState((current) => stepClock(current, deltaSeconds)), []);
  const setSpeed = useCallback((next: number) => setState((current) => setClockSpeed(current, next)), []);

  return {
    state,
    progress: clockProgress(state),
    play,
    pause,
    toggle,
    reset,
    seek,
    step,
    setSpeed,
  };
}
