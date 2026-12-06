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
  /** Signed normalized armature current I(theta, omega) = polarity - (K_EMF/K_DRIVE)*B*omega*sin(theta). */
  armatureCurrent: number;
  /** Magnitude |armatureCurrent| (0 in dead zone, <1 under forward back-EMF, >1 during reverse braking). */
  effectiveCurrentRatio: number;
  /** Visual commutation-gap event indicator in [0, 1] (illustrative only; no inductance model). */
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

export type MotorLiveOptions = Omit<MotorOptions, 'timeSeconds'> & {
  /**
   * When true in `manual_swap` mode (original legacy pedagogy), the animation
   * automatically swaps the external leads each time the coil crosses vertical
   * equilibrium (`sin(theta)` sign flip) with zero dead-zone, demonstrating
   * why half-turn polarity reversal sustains rotation before introducing a commutator.
   */
  autoSwapOnCross?: boolean;
};

type ResolvedMotorOptions = Required<MotorOptions> & {
  autoSwapOnCross: boolean;
};

const PI2 = Math.PI * 2;
const STEP_SECONDS = 1 / 240;
const MAX_LIVE_DT = 0.25;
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
type MotorDynamicsProfile = {
  readonly kDrive: number;
  readonly kEmf: number;
  readonly viscousDamping: number;
  readonly coulombFriction: number;
  readonly mode: 'media' | 'live';
};

/**
 * Frozen media-track dynamics (ADR-051 / ADR-052 intentional track isolation):
 * shares the same equation structure as `LIVE_DYNAMICS` while keeping separate
 * teaching constants to preserve byte-identical 12 s film trajectories
 * (`evaluateMotor`) and approved storyboard/release hashes. The two profiles
 * preserve shared qualitative teaching laws rather than identical trajectories.
 */
const MEDIA_DYNAMICS: MotorDynamicsProfile = {
  kDrive: 1.2,
  kEmf: 0.02,
  viscousDamping: 0.01,
  coulombFriction: 0.4,
  mode: 'media',
};

/**
 * Classroom 3D live-simulation dynamics: unified low-friction bearing model
 * (`0.22 => ±6.3°`, inside the `±6.9°` commutator gap) eliminating the former
 * ±19.5° non-gap static stall band so +15° starts accelerate cleanly and
 * mid-run reversals brake/reverse reliably outside the open-circuit commutator
 * gap (stopping to zero strictly inside the insulating gap remains a legitimate
 * single-coil dead point, as documented in the lesson notes).
 */
const LIVE_DYNAMICS: MotorDynamicsProfile = {
  kDrive: 2.0,
  kEmf: 0.16,
  viscousDamping: 0.5,
  coulombFriction: 0.22,
  mode: 'live',
};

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

function currentDirection(theta: number, options: ResolvedMotorOptions): -1 | 0 | 1 {
  const powerDirection = options.reversePower ? -1 : 1;
  if (options.mode === 'commutator') {
    const sine = Math.sin(theta);
    if (Math.abs(sine) < COMMUTATOR_DEAD_ZONE) return 0;
    return direction(-Math.sign(sine) * powerDirection);
  }
  if (options.mode === 'manual_swap') {
    if (options.autoSwapOnCross) {
      const sine = Math.sin(theta);
      return direction((sine === 0 ? 1 : -Math.sign(sine)) * powerDirection);
    }
    return options.manualSwap ? (powerDirection === 1 ? -1 : 1) : powerDirection;
  }
  return powerDirection;
}

/**
 * Single signed electromechanical armature current approximation:
 *   I(theta, omega) = polarity - (K_EMF / K_DRIVE) * B * omega * sin(theta)
 * Returns 0 when the circuit is open (commutator dead zone).
 * Under forward spin back-EMF reduces |I| below 1; during reverse braking
 * back-EMF aids the reversed supply so |I| exceeds 1, keeping current,
 * Ampere force, and electromagnetic torque strictly consistent.
 */
function computeArmatureCurrent(
  theta: number,
  omega: number,
  polarity: -1 | 0 | 1,
  magneticDirection: -1 | 1,
  profile: MotorDynamicsProfile,
): number {
  if (polarity === 0) return 0;
  return polarity - (profile.kEmf / profile.kDrive) * magneticDirection * omega * Math.sin(theta);
}

/**
 * Torque actually applied at `(theta, omega)` for the given supply polarity:
 * electromagnetic torque + viscous and Coulomb friction. `snapshot` reports
 * this same value so the on-screen τ readout agrees with its own model (docs/05 G8).
 */
function appliedTorque(
  theta: number,
  omega: number,
  current: -1 | 0 | 1,
  options: ResolvedMotorOptions,
  profile: MotorDynamicsProfile,
): number {
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  let torque: number;
  if (profile.mode === 'media') {
    const driveTorque = profile.kDrive * Math.sin(theta) * magneticDirection * current;
    const emfTorque = current === 0 ? 0 : -profile.kEmf * omega * Math.sin(theta) ** 2;
    const viscousTorque = -profile.viscousDamping * omega;
    torque = driveTorque + emfTorque + viscousTorque;
  } else {
    const armatureCurrent = computeArmatureCurrent(theta, omega, current, magneticDirection, profile);
    const emTorque = profile.kDrive * Math.sin(theta) * magneticDirection * armatureCurrent;
    const viscousTorque = -profile.viscousDamping * omega;
    torque = emTorque + viscousTorque;
  }

  if (Math.abs(omega) < 0.0001) {
    if (Math.abs(torque) <= profile.coulombFriction) torque = 0;
    else torque -= Math.sign(torque) * profile.coulombFriction;
  } else {
    torque -= Math.sign(omega) * profile.coulombFriction;
  }
  return torque;
}

const _rkState = { a: 0, b: 0 };

function step(
  state: { theta: number; omega: number },
  options: ResolvedMotorOptions,
  profile: MotorDynamicsProfile,
  deltaSeconds = STEP_SECONDS,
): void {
  const current = currentDirection(state.theta, options);
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const driveTorque = profile.kDrive * Math.sin(state.theta) * magneticDirection * current;

  // Exact static Coulomb stick: if at rest and drive cannot overcome static friction, hold stationary
  if (Math.abs(state.omega) < 0.0001 && Math.abs(driveTorque) <= profile.coulombFriction) {
    state.omega = 0;
    return;
  }

  const prevOmega = state.omega;
  _rkState.a = state.theta;
  _rkState.b = state.omega;
  stepRK4Pair(_rkState, deltaSeconds, (th, om, out) => {
    const cur = currentDirection(th, options);
    out[0] = om;
    out[1] = appliedTorque(th, om, cur, options, profile);
  });

  const nextOmega = _rkState.b;
  // Coulomb friction must be compared against the drive torque *in the
  // direction the rotor is already turning*.
  const driveAlongRotation = Math.sign(prevOmega) === 0 ? Math.abs(driveTorque) : Math.sign(prevOmega) * driveTorque;
  const stopped = prevOmega !== 0 && Math.sign(nextOmega) !== Math.sign(prevOmega) && driveAlongRotation <= profile.coulombFriction;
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

function snapshot(
  state: { theta: number; omega: number },
  options: ResolvedMotorOptions,
  profile: MotorDynamicsProfile,
): MotorState {
  const polarity = currentDirection(state.theta, options);
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const leverArmFactor = Math.abs(Math.sin(state.theta));
  if (profile.mode === 'media') {
    const effectiveCurrentRatio = polarity === 0
      ? 0
      : Math.max(0.24, Math.min(1, 1 - 0.045 * Math.abs(state.omega) * leverArmFactor));
    return {
      timeSeconds: 0,
      mode: options.mode,
      theta: state.theta,
      omega: state.omega,
      currentDirection: polarity,
      magneticDirection,
      forceDirection: direction(-(magneticDirection * polarity)),
      torque: appliedTorque(state.theta, state.omega, polarity, options, profile),
      leverArmFactor,
      armatureCurrent: polarity * effectiveCurrentRatio,
      effectiveCurrentRatio,
      commutationSpark: computeCommutationSpark(state.theta, state.omega, options.mode),
      currentActive: polarity !== 0,
      reverseMagnetic: options.reverseMagnetic,
      reversePower: options.reversePower,
      manualSwap: options.manualSwap,
    };
  }
  const armatureCurrent = computeArmatureCurrent(state.theta, state.omega, polarity, magneticDirection, profile);
  const effectiveCurrent = Math.abs(armatureCurrent) < 1e-6 ? 0 : armatureCurrent;
  const signedCurrentDir = direction(effectiveCurrent);
  return {
    timeSeconds: 0,
    mode: options.mode,
    theta: state.theta,
    omega: state.omega,
    currentDirection: signedCurrentDir,
    magneticDirection,
    forceDirection: direction(-(magneticDirection * effectiveCurrent)),
    torque: appliedTorque(state.theta, state.omega, polarity, options, profile),
    leverArmFactor,
    armatureCurrent: effectiveCurrent,
    effectiveCurrentRatio: Math.abs(effectiveCurrent),
    commutationSpark: computeCommutationSpark(state.theta, state.omega, options.mode),
    currentActive: signedCurrentDir !== 0,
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
  const options: ResolvedMotorOptions = {
    timeSeconds,
    mode,
    reverseMagnetic,
    reversePower,
    manualSwap,
    autoSwapOnCross: false,
  };
  const state = { theta: -Math.PI / 2, omega: 0 };
  const wholeSteps = Math.floor(timeSeconds / STEP_SECONDS);
  for (let index = 0; index < wholeSteps; index += 1) step(state, options, MEDIA_DYNAMICS);
  const remainder = timeSeconds - wholeSteps * STEP_SECONDS;
  if (remainder > Number.EPSILON) step(state, options, MEDIA_DYNAMICS, remainder);
  const result = snapshot(state, options, MEDIA_DYNAMICS);
  result.timeSeconds = timeSeconds;
  return result;
}

export function createMotorSimState(): MotorSimState {
  return { timeSeconds: 0, theta: -Math.PI / 2, omega: 0 };
}

function resolveLiveOptions(options: MotorLiveOptions = {}): ResolvedMotorOptions {
  return {
    timeSeconds: 0,
    mode: options.mode ?? 'commutator',
    reverseMagnetic: options.reverseMagnetic ?? false,
    reversePower: options.reversePower ?? false,
    manualSwap: options.manualSwap ?? false,
    autoSwapOnCross: options.autoSwapOnCross ?? false,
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
  const result = snapshot(sim, resolved, LIVE_DYNAMICS);
  result.timeSeconds = sim.timeSeconds;
  return result;
}

/**
 * Advance a live classroom motor state continuously by `deltaSeconds` using the
 * classroom live-dynamics profile (`LIVE_DYNAMICS`), preserving inertia across
 * mid-run manual commutation or magnetic/supply reversals without perturbing
 * the frozen 12 s media-track `evaluateMotor` trajectory.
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
    for (let index = 0; index < wholeSteps; index += 1) step(sim, resolved, LIVE_DYNAMICS);
    const remainder = clampedDt - wholeSteps * STEP_SECONDS;
    if (remainder > Number.EPSILON) step(sim, resolved, LIVE_DYNAMICS, remainder);
    sim.timeSeconds += clampedDt;
  }
  const result = snapshot(sim, resolved, LIVE_DYNAMICS);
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
    autoSwapOnCross: false,
  });
}

/**
 * Snap-to-landmark stepping for classroom `步进` / `步退` controls.
 *
 * Aligns any arbitrary paused angle onto the exact `stepDeg` (default 15°) grid,
 * mathematically guaranteeing exact stops at vertical equilibrium (`0°`, `±180°`)
 * and peak-torque horizontal planes (`±90°`) without ever skipping over them.
 */
export function snapStepMotorAngle(theta: number, dir: -1 | 1, stepDeg = 15): number {
  const stepRad = (stepDeg * Math.PI) / 180;
  const eps = 1e-3; // ~0.057 deg tolerance for already sitting on a landmark
  const gridPos = theta / stepRad;
  const nextGrid = dir > 0
    ? Math.floor(gridPos + eps) + 1
    : Math.ceil(gridPos - eps) - 1;
  const snapped = normalizeAngle(nextGrid * stepRad);
  return Math.abs(snapped) < 1e-9 ? 0 : snapped;
}
