/**
 * Teaching clock — the single, shared transport for every scene.
 *
 * docs/02 and docs/06 require the teaching clock to be one contract owned by
 * the integration layer, and docs/01 F05 requires that pause / resume / seek
 * rebuild the same state at the same teaching instant. Before this module each
 * scene wrote its own loop:
 *
 *   - RheostatLesson: `requestAnimationFrame` + `setPathProgress` (wall clock)
 *   - MotorLesson:     `setInterval(50ms)` + `+0.05 * speed` (frame drift)
 *   - JouleLesson:     raw slider value only, no transport at all
 *
 * All three were wall-clock driven, so the same `t` produced different states
 * depending on machine load, and none of them could be asserted against
 * `stateAt(t)`.
 *
 * The rule enforced here: **the clock owns `t`; scenes are pure functions of
 * `t`.** Advancing is `t += elapsedWallSeconds * speed`, clamped to the
 * duration, and `stateAt` is evaluated from `t` alone — never from how many
 * frames happened to fire.
 */

export type TeachingClockOptions = {
  /** Total teaching duration in seconds (> 0). */
  durationSeconds: number;
  /** Optional starting position, clamped into [0, duration]. */
  initialTimeSeconds?: number;
  /** Playback speed multiplier (> 0). */
  speed?: number;
};

export type TeachingClockState = {
  t: number;
  durationSeconds: number;
  playing: boolean;
  speed: number;
  /** True only at the exact end of the timeline. */
  atEnd: boolean;
};

export const DEFAULT_TEACHING_SPEED = 1;

/**
 * Round to microsecond resolution so a rebuild from a serialised `t` is
 * bit-identical instead of accumulating float noise across seeks.
 */
export function quantizeTime(t: number): number {
  return Math.round(t * 1e6) / 1e6;
}

export function clampTime(t: number, durationSeconds: number): number {
  if (!Number.isFinite(t)) throw new RangeError('t must be finite');
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new RangeError('durationSeconds must be positive');
  }
  return quantizeTime(Math.min(durationSeconds, Math.max(0, t)));
}

export function createTeachingClock({
  durationSeconds,
  initialTimeSeconds = 0,
  speed = DEFAULT_TEACHING_SPEED,
}: TeachingClockOptions): TeachingClockState {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new RangeError('durationSeconds must be positive');
  }
  if (!Number.isFinite(speed) || speed <= 0) throw new RangeError('speed must be positive');
  const t = clampTime(initialTimeSeconds, durationSeconds);
  return { t, durationSeconds, playing: false, speed, atEnd: t >= durationSeconds };
}

/** Advance by a wall-clock delta. Pure: returns a new state. */
export function advanceClock(
  state: TeachingClockState,
  elapsedSeconds: number,
  speed?: number,
): TeachingClockState {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('elapsedSeconds must be non-negative');
  }
  const nextSpeed = speed ?? state.speed;
  if (!Number.isFinite(nextSpeed) || nextSpeed <= 0) throw new RangeError('speed must be positive');
  if (!state.playing) return { ...state, speed: nextSpeed };
  const t = clampTime(state.t + elapsedSeconds * nextSpeed, state.durationSeconds);
  return {
    ...state,
    t,
    speed: nextSpeed,
    atEnd: t >= state.durationSeconds,
    // Reaching the end stops the transport, matching every existing scene.
    playing: t < state.durationSeconds,
  };
}

export function playClock(state: TeachingClockState, restartIfAtEnd = true): TeachingClockState {
  if (state.atEnd) {
    if (!restartIfAtEnd) return state;
    return { ...state, t: 0, atEnd: false, playing: true };
  }
  return { ...state, playing: true };
}

export function pauseClock(state: TeachingClockState): TeachingClockState {
  return { ...state, playing: false };
}

export function toggleClock(state: TeachingClockState, restartIfAtEnd = true): TeachingClockState {
  return state.playing ? pauseClock(state) : playClock(state, restartIfAtEnd);
}

export function seekClock(state: TeachingClockState, t: number): TeachingClockState {
  const next = clampTime(t, state.durationSeconds);
  return { ...state, t: next, atEnd: next >= state.durationSeconds, playing: false };
}

export function resetClock(state: TeachingClockState): TeachingClockState {
  return { ...state, t: 0, atEnd: false, playing: false };
}

/** Single-step by a fixed teaching delta (docs/01 F05 「单步」). */
export function stepClock(state: TeachingClockState, deltaSeconds: number): TeachingClockState {
  if (!Number.isFinite(deltaSeconds)) throw new RangeError('deltaSeconds must be finite');
  return seekClock(state, state.t + deltaSeconds);
}

export function setClockSpeed(state: TeachingClockState, speed: number): TeachingClockState {
  if (!Number.isFinite(speed) || speed <= 0) throw new RangeError('speed must be positive');
  return { ...state, speed };
}

/**
 * Normalised progress in [0, 1]; scenes that predate the clock use this to map
 * teaching time onto their 0–1 progress controls.
 */
export function clockProgress(state: TeachingClockState): number {
  return state.durationSeconds === 0 ? 0 : state.t / state.durationSeconds;
}

/**
 * Determinism contract from docs/01 F05 / F10: the same teaching instant must
 * rebuild the same state. `stateAt` receives an already-quantised `t`.
 */
export function stateAt<State>(
  state: TeachingClockState,
  evaluate: (t: number) => State,
): State {
  return evaluate(state.t);
}
