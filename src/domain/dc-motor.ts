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
  currentActive: boolean;
  reverseMagnetic: boolean;
  reversePower: boolean;
  manualSwap: boolean;
};

const PI2 = Math.PI * 2;
const STEP_SECONDS = 1 / 240;
const K_DRIVE = 0.025;
const K_EMF = 0.08;
const VISCOUS_DAMPING = 0.002;
const COULOMB_FRICTION = 0.0005;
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

function step(state: { theta: number; omega: number }, options: Required<MotorOptions>, deltaSeconds = STEP_SECONDS): void {
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const current = currentDirection(state.theta, options);
  const driveTorque = K_DRIVE * Math.sin(state.theta) * magneticDirection * current;
  const emfTorque = current === 0 ? 0 : -K_EMF * state.omega * Math.sin(state.theta) ** 2;
  const viscousTorque = -VISCOUS_DAMPING * state.omega;
  let torque = driveTorque + emfTorque + viscousTorque;

  if (Math.abs(state.omega) < 0.0001) {
    if (Math.abs(torque) <= COULOMB_FRICTION) torque = 0;
    else torque -= Math.sign(torque) * COULOMB_FRICTION;
  } else {
    torque -= Math.sign(state.omega) * COULOMB_FRICTION;
  }

  const nextOmega = state.omega + torque * deltaSeconds;
  const stopped = state.omega !== 0 && Math.sign(nextOmega) !== Math.sign(state.omega) && Math.abs(driveTorque) <= COULOMB_FRICTION;
  state.omega = stopped ? 0 : nextOmega;
  if (state.omega !== 0 || torque !== 0) state.theta = normalizeAngle(state.theta + state.omega * deltaSeconds);

}

function snapshot(state: { theta: number; omega: number }, options: Required<MotorOptions>): MotorState {
  const current = currentDirection(state.theta, options);
  const magneticDirection: -1 | 1 = options.reverseMagnetic ? 1 : -1;
  const driveTorque = K_DRIVE * Math.sin(state.theta) * magneticDirection * current;
  return {
    timeSeconds: 0,
    mode: options.mode,
    theta: state.theta,
    omega: state.omega,
    currentDirection: current,
    magneticDirection,
    forceDirection: direction(-(magneticDirection * current)),
    torque: driveTorque - K_EMF * state.omega * Math.sin(state.theta) ** 2 - VISCOUS_DAMPING * state.omega,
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
