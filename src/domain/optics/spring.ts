/**
 * Critically damped analytical spring stepper for tactile classroom interactions
 * (magnetic landmark snap, lens/screen slide inertia).
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

export interface SpringState {
  readonly value: number;
  readonly velocity: number;
}

export const MAX_SPRING_DT_SEC = 0.1;

/**
 * Exact analytical solution of x'' + 2ω x' + ω² (x - target) = 0.
 * Clamps large dt (e.g. tab backgrounding) to MAX_SPRING_DT_SEC so it never diverges
 * and guarantees zero overshoot when starting from rest.
 */
export function stepCriticallyDampedSpring(
  state: SpringState,
  target: number,
  omegaRadPerSec: number,
  dtSec: number,
): SpringState {
  const safeStateValue = Number.isFinite(state.value) ? state.value : 0;
  const safeStateVelocity = Number.isFinite(state.velocity) ? state.velocity : 0;

  if (!Number.isFinite(target)) {
    return { value: safeStateValue, velocity: 0 };
  }
  if (!Number.isFinite(omegaRadPerSec) || omegaRadPerSec <= 0) {
    return { value: target, velocity: 0 };
  }
  const hasFiniteValue = Number.isFinite(state.value);
  const startValue = hasFiniteValue ? state.value : target;
  const startVelocity = hasFiniteValue ? safeStateVelocity : 0;

  const dt =
    dtSec === Number.POSITIVE_INFINITY
      ? MAX_SPRING_DT_SEC
      : Math.min(Math.max(Number.isFinite(dtSec) ? dtSec : 0, 0), MAX_SPRING_DT_SEC);
  if (dt === 0) {
    return { value: startValue, velocity: startVelocity };
  }

  // Short-circuit extreme stiffness (e^-40 < 5e-18) to avoid Infinity * 0 = NaN
  const decayArg = omegaRadPerSec * dt;
  if (decayArg >= 40) {
    return { value: target, velocity: 0 };
  }

  const d0 = startValue - target;
  const v0 = startVelocity;
  const expTerm = Math.exp(-decayArg);
  const c1 = d0;
  const c2 = v0 + omegaRadPerSec * d0;

  const value = target + (c1 + c2 * dt) * expTerm;
  const velocity = (v0 - omegaRadPerSec * c2 * dt) * expTerm;

  if (!Number.isFinite(value) || !Number.isFinite(velocity)) {
    return { value: target, velocity: 0 };
  }
  return { value, velocity };
}
