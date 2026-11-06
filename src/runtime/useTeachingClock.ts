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
  const lastRef = useRef<number>(0);

  useEffect(() => {
    if (!state.playing) return;
    lastRef.current = performance.now();
    const tick = (now: number) => {
      // rAF timestamps and performance.now() can originate from different
      // frame clocks in throttled/background tabs. Clamp the delta so a
      // non-negative frame timestamp can never turn into a negative elapsed
      // interval and trip the strict teaching-clock contract.
      const elapsed = Math.max(0, (now - lastRef.current) / 1000);
      lastRef.current = now;
      setState((current) => advanceClock(current, elapsed));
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
