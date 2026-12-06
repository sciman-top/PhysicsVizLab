import { stepRK4Pair } from './dynamics';

export type MotorMode = 'basic' | 'manual_swap' | 'commutator';

export type MotorOptions = {
  timeSeconds?: number;
  mode?: MotorMode;
  reverseMagnetic?: boolean;
  reversePower?: boolean;
  manualSwap?: boolean;
};

export type MotorState = {
  timeSeconds: number;
  mode: MotorMode;
  theta: number;
  omega: number;
  currentDirection: -1 | 0 | 1;
  magneticDirection: -1 | 1;
  forceDirection: -1 | 0 | 1;
  torque: number;
  /** Normalized torque lever arm |sin(theta)| in [0, 1] (0 at vertical equilibrium). */
  leverArmFactor: number;
  /** Normalized armature current magnitude in [0, 1], reflecting back-EMF drop at speed. */
  effectiveCurrentRatio: number;
  /** Inductive brush-gap commutation spark intensity in [0, 1] (0 outside commutator gap edge). */
  commutationSpark: number;
  currentActive: boolean;
  reverseMagnetic: boolean;
  reversePower: boolean;
  manualSwap: boolean;
};

export type MotorSimState = {
  timeSeconds: number;
  theta: number;
  omega: number;
};

export type MotorLiveOptions = Omit<MotorOptions, 'timeSeconds'>;

const PI2 = Math.PI * 2;
const STEP_SECONDS = 1 / 240;
const MAX_LIVE_DT = 0.05;
/**
 * Drive torque per radian of `sin(theta)`, and the back-EMF damping coefficient.
 *
 * These were `K_DRIVE = 0.025` / `K_EMF = 0.08`, which produced a rotor that
 * turned **1.28 rad (0.20 of a turn) in the whole 12 s shot** while its angular
 * speed decayed from 0 to 0.178 rad/s. The shot is titled “换向与持续转动”, so it
 * showed neither: the rotor never reached a commutator gap, and commutation — the
 * one event the shot exists to explain — never happened on screen.
 *
 * A filmstrip of the animatic is what surfaced this; no test had asked "does the
 * shot do its job", only "is the sign right" and "is it deterministic".
 *
 * The values below are chosen so the 12 s shot turns ~4 revolutions with a
 * visibly steady speed, which puts several commutations on screen:
 *
 *   terminal speed  ω = K_DRIVE/K_EMF = 0.30/0.02 = 15 rad/s ≈ 2.4 rev/s
 *   per shot        4 revolutions over 12 s at that terminal speed — see
 *                     dc-motor.test.ts for the assertion that it actually happens
 *
 * Still a *teaching* model, not a calibrated machine: docs/03 requires the
 * approximation to be declared, and the on-screen caption already says
 * “运动采用近似转动模型”. What matters is that the qualitative behaviour the
 * lesson claims — sustained rotation with periodic commutation — is what the
 * frames actually show.
 */
const K_DRIVE = 1.2;
const K_EMF = 0.02;
const VISCOUS_DAMPING = 0.01;
/**
 * Coulomb friction, and why it is 0.4 rather than 0.002.
 *
 * docs/03 and the workbench's own "模型边界" text both say **无换向器会在某一姿态
 * 停转**. With 0.002 that sentence was false: measured 2026-11-08, the basic
 * (no-commutator) mode crosses zero angular speed 5 times in the 12 s shot,
 * oscillates between −1.48 and +1.53 rad/s, and is still moving at
 * ω = −1.28 rad/s on the last frame. At 60 s it is still swinging. It never
 * rests, so the one thing the mode exists to show never appears on screen.
 *
 * The old behaviour test could not catch this: it asserted only
 * `|basic rotation| < commutated / 4`, and a slow oscillation satisfies that
 * while never stopping.
 *
 * Raising friction to 0.4 makes the claim literally true — the rotor comes to
 * rest at 3.30 s and stays at θ = 0.018 rad through the end of the shot — while
 * the commutated machine still turns 4.2 revolutions with periodic commutation,
 * which is what the other mode has to show. The value is a *teaching* constant
 * chosen so both claims are visible inside 12 s, not a calibrated machine
 * (docs/03 requires the approximation to be declared; the on-screen caption says
 * 运动采用近似转动模型).
 */
const COULOMB_FRICTION = 0.4;
const COMMUTATOR_DEAD_ZONE = 0.12;

function normalizeAngle(angle: number): number {
  let result = angle;
  while (result < -Math.PI) result += PI2;
  while (result >= Math.PI) result -= PI2;
  return result;
}

function direction(value: number): -1 | 0 | 1 {
  return value < 0 ? -1 : value > 0 ? 1 : 0;
}

function currentDirection(theta: number, options: Required<MotorOptions>): -1 | 0 | 1 {
  const powerDirection = options.reversePower ? -1 : 1;
  if (options.mode === 'commutator') {
    const sine = Math.sin(theta);
    if (Math.abs(sine) < COMMUTATOR_DEAD_ZONE) return 0;
    return direction(-Math.sign(sine) * powerDirection);
  }
  if (options.mode === 'manual_swap') return options.manualSwap ? (powerDirection === 1 ? -1 : 1) : powerDirection;
  return powerDirection;
}

/**
 * Torque actually applied at `(theta, omega)` for the given current direction:
 * drive + back-EMF + viscous, then Coulomb friction exactly as `step` applies
 * it. `snapshot` reports this same value, so the on-screen τ readout is the
 * torque that drives the rotor — not a different formula (docs/05 G8: a readout
 * that disagrees with its own model is a blocking defect).
 */
function appliedTorque(
  theta: number,
  omega: number,
  current: -1 | 0 | 1,
  options: Required<MotorOptions>,
): number {
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const driveTorque = K_DRIVE * Math.sin(theta) * magneticDirection * current;
  const emfTorque = current === 0 ? 0 : -K_EMF * omega * Math.sin(theta) ** 2;
  const viscousTorque = -VISCOUS_DAMPING * omega;
  let torque = driveTorque + emfTorque + viscousTorque;

  if (Math.abs(omega) < 0.0001) {
    if (Math.abs(torque) <= COULOMB_FRICTION) torque = 0;
    else torque -= Math.sign(torque) * COULOMB_FRICTION;
  } else {
    torque -= Math.sign(omega) * COULOMB_FRICTION;
  }
  return torque;
}

const _rkState = { a: 0, b: 0 };

function step(state: { theta: number; omega: number }, options: Required<MotorOptions>, deltaSeconds = STEP_SECONDS): void {
  const current = currentDirection(state.theta, options);
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const driveTorque = K_DRIVE * Math.sin(state.theta) * magneticDirection * current;

  // Exact static Coulomb stick: if at rest and drive cannot overcome static friction, hold stationary
  if (Math.abs(state.omega) < 0.0001 && Math.abs(driveTorque) <= COULOMB_FRICTION) {
    state.omega = 0;
    return;
  }

  const prevOmega = state.omega;
  _rkState.a = state.theta;
  _rkState.b = state.omega;
  stepRK4Pair(_rkState, deltaSeconds, (th, om, out) => {
    const cur = currentDirection(th, options);
    out[0] = om;
    out[1] = appliedTorque(th, om, cur, options);
  });

  const nextOmega = _rkState.b;
  // Coulomb friction must be compared against the drive torque *in the
  // direction the rotor is already turning*.
  const driveAlongRotation = Math.sign(prevOmega) === 0 ? Math.abs(driveTorque) : Math.sign(prevOmega) * driveTorque;
  const stopped = prevOmega !== 0 && Math.sign(nextOmega) !== Math.sign(prevOmega) && driveAlongRotation <= COULOMB_FRICTION;
  if (stopped) {
    state.omega = 0;
    return;
  }
  state.omega = nextOmega;
  if (state.omega !== 0) state.theta = normalizeAngle(_rkState.a);
}

function computeCommutationSpark(theta: number, omega: number, mode: MotorMode): number {
  if (mode !== 'commutator') return 0;
  const absOmega = Math.abs(omega);
  if (absOmega < 0.45) return 0;
  const absSin = Math.abs(Math.sin(theta));
  const distFromEdge = Math.abs(absSin - COMMUTATOR_DEAD_ZONE);
  const halfWidth = 0.095;
  if (distFromEdge >= halfWidth) return 0;
  const bell = Math.cos((distFromEdge / halfWidth) * (Math.PI * 0.5));
  const speedScale = Math.min(1, (absOmega - 0.45) / 4.2);
  return bell * bell * speedScale;
}

function snapshot(state: { theta: number; omega: number }, options: Required<MotorOptions>): MotorState {
  const current = currentDirection(state.theta, options);
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const leverArmFactor = Math.abs(Math.sin(state.theta));
  const effectiveCurrentRatio = current === 0
    ? 0
    : Math.max(0.24, Math.min(1, 1 - 0.045 * Math.abs(state.omega) * leverArmFactor));
  return {
    timeSeconds: 0,
    mode: options.mode,
    theta: state.theta,
    omega: state.omega,
    currentDirection: current,
    magneticDirection,
    forceDirection: direction(-(magneticDirection * current)),
    torque: appliedTorque(state.theta, state.omega, current, options),
    leverArmFactor,
    effectiveCurrentRatio,
    commutationSpark: computeCommutationSpark(state.theta, state.omega, options.mode),
    currentActive: current !== 0,
    reverseMagnetic: options.reverseMagnetic,
    reversePower: options.reversePower,
    manualSwap: options.manualSwap,
  };
}

export function evaluateMotor({
  timeSeconds = 0,
  mode = 'commutator',
  reverseMagnetic = false,
  reversePower = false,
  manualSwap = false,
}: MotorOptions = {}): MotorState {
  if (!Number.isFinite(timeSeconds) || timeSeconds < 0) throw new RangeError('timeSeconds must be non-negative');
  const options: Required<MotorOptions> = { timeSeconds, mode, reverseMagnetic, reversePower, manualSwap };
  const state = { theta: -Math.PI / 2, omega: 0 };
  const wholeSteps = Math.floor(timeSeconds / STEP_SECONDS);
  for (let index = 0; index < wholeSteps; index += 1) step(state, options);
  const remainder = timeSeconds - wholeSteps * STEP_SECONDS;
  if (remainder > Number.EPSILON) step(state, options, remainder);
  const result = snapshot(state, options);
  result.timeSeconds = timeSeconds;
  return result;
}

export function createMotorSimState(): MotorSimState {
  return { timeSeconds: 0, theta: -Math.PI / 2, omega: 0 };
}

function resolveLiveOptions(options: MotorLiveOptions = {}): Required<MotorOptions> {
  return {
    timeSeconds: 0,
    mode: options.mode ?? 'commutator',
    reverseMagnetic: options.reverseMagnetic ?? false,
    reversePower: options.reversePower ?? false,
    manualSwap: options.manualSwap ?? false,
  };
}

/**
 * Snapshot instantaneous B/I/F and torque for a live simulation state without
 * advancing time (used when toggling switches or polarity while paused).
 */
export function snapshotMotorSimState(
  sim: MotorSimState,
  options: MotorLiveOptions = {},
): MotorState {
  const resolved = resolveLiveOptions(options);
  const result = snapshot(sim, resolved);
  result.timeSeconds = sim.timeSeconds;
  return result;
}

/**
 * Advance a live classroom motor state continuously by `deltaSeconds` using the
 * exact same fixed-substep dynamics as `evaluateMotor`, preserving inertia across
 * mid-run manual commutation or magnetic/supply reversals.
 */
export function stepMotorSimState(
  sim: MotorSimState,
  deltaSeconds: number,
  options: MotorLiveOptions = {},
): MotorState {
  const resolved = resolveLiveOptions(options);
  if (Number.isFinite(deltaSeconds) && deltaSeconds > 0) {
    const clampedDt = Math.min(deltaSeconds, MAX_LIVE_DT);
    const wholeSteps = Math.floor(clampedDt / STEP_SECONDS);
    for (let index = 0; index < wholeSteps; index += 1) step(sim, resolved);
    const remainder = clampedDt - wholeSteps * STEP_SECONDS;
    if (remainder > Number.EPSILON) step(sim, resolved, remainder);
    sim.timeSeconds += clampedDt;
  }
  const result = snapshot(sim, resolved);
  result.timeSeconds = sim.timeSeconds;
  return result;
}

export function motorCurrentDirection(theta: number, options: Omit<MotorOptions, 'timeSeconds'> = {}): -1 | 0 | 1 {
  if (!Number.isFinite(theta)) throw new RangeError('theta must be finite');
  return currentDirection(theta, {
    timeSeconds: 0,
    mode: options.mode ?? 'commutator',
    reverseMagnetic: options.reverseMagnetic ?? false,
    reversePower: options.reversePower ?? false,
    manualSwap: options.manualSwap ?? false,
  });
}
