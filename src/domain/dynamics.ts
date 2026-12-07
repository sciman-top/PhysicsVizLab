/**
 * Lightweight, zero-dependency, zero-GC numerical dynamics primitives for
 * PhysicsVizLab domain & real-time classroom simulations.
 *
 * Pure domain module (zero DOM / Canvas / React / Three.js imports).
 *
 * References & foundations:
 *  - 4th-order Runge-Kutta (RK4) ODE integrator (cf. Erik Neumann, myPhysicsLab)
 *  - Second-Order Spring-Damper Dynamics (f, zeta, r) with pole-zero stability
 *    clamp (cf. t3ssel8r procedural motion formulation)
 *  - Exact exponential 1st-order physical relaxation (thermal / RC inertia)
 *  - Fixed-timestep accumulator with spiral-of-death guard & state interpolation
 *    (cf. Glenn Fiedler, "Fix Your Timestep!")
 */

const PI = Math.PI;
const TWO_PI = Math.PI * 2;

export type RK4PairState = {
  a: number;
  b: number;
};

export type RK4PairDeriv = (a: number, b: number, out: [number, number]) => void;

const _k1: [number, number] = [0, 0];
const _k2: [number, number] = [0, 0];
const _k3: [number, number] = [0, 0];
const _k4: [number, number] = [0, 0];

/**
 * Allocation-free 4th-order Runge-Kutta step for a coupled 2-variable ODE
 * `da/dt = f1(a, b)`, `db/dt = f2(a, b)` (e.g. angle + angular velocity).
 */
export function stepRK4Pair(state: RK4PairState, dt: number, deriv: RK4PairDeriv): void {
  if (!Number.isFinite(dt) || dt <= 0) return;
  const a0 = state.a;
  const b0 = state.b;
  const halfDt = dt * 0.5;

  deriv(a0, b0, _k1);
  deriv(a0 + halfDt * _k1[0], b0 + halfDt * _k1[1], _k2);
  deriv(a0 + halfDt * _k2[0], b0 + halfDt * _k2[1], _k3);
  deriv(a0 + dt * _k3[0], b0 + dt * _k3[1], _k4);

  const sixthDt = dt / 6;
  state.a = a0 + sixthDt * (_k1[0] + 2 * _k2[0] + 2 * _k3[0] + _k4[0]);
  state.b = b0 + sixthDt * (_k1[1] + 2 * _k2[1] + 2 * _k3[1] + _k4[1]);
}

/**
 * Analytical exact step for 1st-order physical relaxation:
 *   tau * dy/dt + y = target
 * Unconditionally stable for any `dt >= 0`, never overshoots.
 * Suitable for incandescent filament thermal rise/decay, RC charging, or
 * smooth parameter following.
 */
export function stepFirstOrderRelaxation(
  current: number,
  target: number,
  tauSeconds: number,
  dt: number,
): number {
  if (!Number.isFinite(dt) || dt <= 0) return current;
  if (!Number.isFinite(tauSeconds) || tauSeconds <= 1e-6) return target;
  const alpha = 1 - Math.exp(-dt / tauSeconds);
  return current + (target - current) * alpha;
}

/**
 * Asymmetric 1st-order thermal relaxation (e.g. tungsten filament heats faster
 * under Joule power than it cools radiatively).
 */
export function stepThermalRelaxation(
  current: number,
  target: number,
  tauRiseSeconds: number,
  tauFallSeconds: number,
  dt: number,
): number {
  const tau = target >= current ? tauRiseSeconds : tauFallSeconds;
  return stepFirstOrderRelaxation(current, target, tau, dt);
}

/**
 * Smooth Hermite C1 step between `edge0` and `edge1`.
 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export type SecondOrderConfig = {
  /** Natural frequency in Hz (> 0): higher = snappier response. */
  f: number;
  /** Damping ratio (>= 0): < 1 underdamped spring, 1 critical, > 1 overdamped. */
  zeta: number;
  /** Initial velocity response: 0 standard, < 0 anticipation, > 0 overshoot/snappy. */
  r: number;
};

export type SecondOrderVec3State = {
  k1: number;
  k2: number;
  k3: number;
  xp: [number, number, number];
  y: [number, number, number];
  yd: [number, number, number];
};

/**
 * Creates a t3ssel8r second-order spring-damper tracker for 3D vectors
 * (camera targets, smooth 3D positions, procedural secondary motion).
 */
export function createSecondOrderVec3(
  config: SecondOrderConfig,
  x0: number,
  y0: number,
  z0: number,
): SecondOrderVec3State {
  const f = Math.max(0.05, config.f);
  const zeta = Math.max(0, config.zeta);
  const r = config.r;
  return {
    k1: zeta / (PI * f),
    k2: 1 / (TWO_PI * f * TWO_PI * f),
    k3: (r * zeta) / (TWO_PI * f),
    xp: [x0, y0, z0],
    y: [x0, y0, z0],
    yd: [0, 0, 0],
  };
}

/**
 * Resets a second-order 3D tracker immediately to a stationary point.
 */
export function resetSecondOrderVec3(
  state: SecondOrderVec3State,
  x: number,
  y: number,
  z: number,
): void {
  state.xp[0] = x;
  state.xp[1] = y;
  state.xp[2] = z;
  state.y[0] = x;
  state.y[1] = y;
  state.y[2] = z;
  state.yd[0] = 0;
  state.yd[1] = 0;
  state.yd[2] = 0;
}

/**
 * Advances the second-order 3D spring-damper tracker toward `(tx, ty, tz)`
 * using t3ssel8r's unconditionally stable pole-zero clamped semi-implicit step.
 */
export function stepSecondOrderVec3(
  state: SecondOrderVec3State,
  dt: number,
  tx: number,
  ty: number,
  tz: number,
): readonly [number, number, number] {
  if (!Number.isFinite(dt) || dt <= 0) return state.y;
  const clampedDt = Math.min(dt, 0.1);
  // Guard against finite-difference velocity spikes when the target teleports on tiny dt
  const safeInvDt = 1 / Math.max(clampedDt, 1 / 240);

  const xd0 = (tx - state.xp[0]) * safeInvDt;
  const xd1 = (ty - state.xp[1]) * safeInvDt;
  const xd2 = (tz - state.xp[2]) * safeInvDt;
  state.xp[0] = tx;
  state.xp[1] = ty;
  state.xp[2] = tz;

  const k1 = state.k1;
  const k2Stable = Math.max(
    state.k2,
    clampedDt * clampedDt * 0.5 + clampedDt * k1 * 0.5,
    clampedDt * k1,
  );
  const invK2 = 1 / k2Stable;
  const k3 = state.k3;

  state.y[0] += clampedDt * state.yd[0];
  state.y[1] += clampedDt * state.yd[1];
  state.y[2] += clampedDt * state.yd[2];

  state.yd[0] += clampedDt * (tx + k3 * xd0 - state.y[0] - k1 * state.yd[0]) * invK2;
  state.yd[1] += clampedDt * (ty + k3 * xd1 - state.y[1] - k1 * state.yd[1]) * invK2;
  state.yd[2] += clampedDt * (tz + k3 * xd2 - state.y[2] - k1 * state.yd[2]) * invK2;

  return state.y;
}

export type FixedTimestepAccumulator = {
  fixedDt: number;
  maxFrameDt: number;
  accumulator: number;
};

/**
 * Clamp a wall-clock frame interval against abnormal stalls (tab switch / GC pause)
 * BEFORE multiplying by playback speed, so high playback rates (e.g. 2× / 2.5×)
 * remain consistent across 60 / 30 / 20 FPS displays without double-clamping.
 */
export function scaleFrameDelta(
  realDeltaSeconds: number,
  speedMultiplier: number,
  maxRealFrameDt = 0.05,
): number {
  if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds <= 0) return 0;
  if (!Number.isFinite(speedMultiplier) || speedMultiplier <= 0) return 0;
  const clampedReal = Math.min(realDeltaSeconds, Math.max(0.001, maxRealFrameDt));
  return clampedReal * speedMultiplier;
}

/**
 * Creates a Glenn Fiedler fixed-timestep accumulator with spiral-of-death guard.
 */
export function createFixedTimestepAccumulator(
  fixedDt: number,
  maxFrameDt = 0.05,
): FixedTimestepAccumulator {
  if (!Number.isFinite(fixedDt) || fixedDt <= 0) {
    throw new RangeError('fixedDt must be positive');
  }
  return {
    fixedDt,
    maxFrameDt: Math.max(fixedDt, maxFrameDt),
    accumulator: 0,
  };
}

/**
 * Consumes `frameDt` in exact `fixedDt` slices, invoking `onStep(fixedDt)` for
 * each slice, and returns the residual interpolation factor `alpha in [0, 1)`.
 */
export function consumeFixedTimestep(
  acc: FixedTimestepAccumulator,
  frameDt: number,
  onStep: (fixedDt: number) => void,
): number {
  if (Number.isFinite(frameDt) && frameDt > 0) {
    acc.accumulator += Math.min(frameDt, acc.maxFrameDt);
    while (acc.accumulator >= acc.fixedDt - 1e-12) {
      onStep(acc.fixedDt);
      acc.accumulator -= acc.fixedDt;
      if (acc.accumulator < 0) acc.accumulator = 0;
    }
  }
  return Math.max(0, Math.min(1, acc.accumulator / acc.fixedDt));
}

/**
 * Shortest-arc angular interpolation across the -π / +π branch cut.
 */
export function lerpAngle(fromRad: number, toRad: number, alpha: number): number {
  let delta = toRad - fromRad;
  while (delta > PI) delta -= TWO_PI;
  while (delta < -PI) delta += TWO_PI;
  let res = fromRad + delta * alpha;
  while (res < -PI) res += TWO_PI;
  while (res >= PI) res -= TWO_PI;
  return res;
}

/**
 * Deterministic bisection zero-crossing locator on `[a, b]` where `fn(a)` and `fn(b)`
 * have opposite signs. Used for exact physical event location (focal/critical transitions,
 * boundary contact, or threshold crossings) without fixed-step overshooting.
 */
export function bisectZeroCrossing(
  fn: (x: number) => number,
  a: number,
  b: number,
  iterations = 24,
): number {
  let lo = a;
  let hi = b;
  let fLo = fn(lo);
  if (fLo === 0) return lo;
  const fHi = fn(hi);
  if (fHi === 0) return hi;
  if (Math.sign(fLo) === Math.sign(fHi)) return 0.5 * (lo + hi);

  const steps = Math.max(1, Math.min(52, Math.floor(iterations)));
  for (let i = 0; i < steps; i += 1) {
    const mid = 0.5 * (lo + hi);
    const fMid = fn(mid);
    if (fMid === 0) return mid;
    if (Math.sign(fMid) === Math.sign(fLo)) {
      lo = mid;
      fLo = fMid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}
