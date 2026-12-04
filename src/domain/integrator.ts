/**
 * Deterministic numerical ODE integrators for future physics scenes (ADR-043).
 *
 * Pure domain primitives (zero external dependencies):
 *   - `integrateRK4`: classic 4th-order Runge-Kutta for smooth continuous
 *     dynamical systems (oscillators, LC circuits, damped pendulums).
 *   - `integrateSemiImplicitEuler`: symplectic (velocity-first) Euler that
 *     preserves long-term energy bounds in conservative mechanical systems.
 */

export type OdeDerivative<S extends readonly number[]> = (t: number, state: S) => { [K in keyof S]: number };

export function integrateRK4<S extends readonly number[]>(
  initialState: S,
  t0: number,
  t1: number,
  stepSize: number,
  derivative: OdeDerivative<S>,
): { [K in keyof S]: number } {
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) {
    throw new RangeError(`integrateRK4 requires finite t1 >= t0, got [${t0}, ${t1}]`);
  }
  if (!Number.isFinite(stepSize) || stepSize <= 0) {
    throw new RangeError(`integrateRK4 requires positive stepSize, got ${stepSize}`);
  }
  let state = [...initialState] as number[];
  const dim = state.length;
  const duration = t1 - t0;
  const wholeSteps = Math.floor(duration / stepSize);

  const advance = (t: number, h: number) => {
    const k1 = derivative(t, state as unknown as S);
    const s2 = new Array<number>(dim);
    for (let i = 0; i < dim; i += 1) s2[i] = state[i]! + 0.5 * h * k1[i]!;
    const k2 = derivative(t + 0.5 * h, s2 as unknown as S);

    const s3 = new Array<number>(dim);
    for (let i = 0; i < dim; i += 1) s3[i] = state[i]! + 0.5 * h * k2[i]!;
    const k3 = derivative(t + 0.5 * h, s3 as unknown as S);

    const s4 = new Array<number>(dim);
    for (let i = 0; i < dim; i += 1) s4[i] = state[i]! + h * k3[i]!;
    const k4 = derivative(t + h, s4 as unknown as S);

    const next = new Array<number>(dim);
    for (let i = 0; i < dim; i += 1) {
      next[i] = state[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
    }
    state = next;
  };

  let t = t0;
  for (let step = 0; step < wholeSteps; step += 1) {
    advance(t, stepSize);
    t = t0 + (step + 1) * stepSize;
  }
  const remainder = t1 - t;
  if (remainder > Number.EPSILON) {
    advance(t, remainder);
  }
  return state as unknown as { [K in keyof S]: number };
}

export function integrateSemiImplicitEuler(
  initial: { position: number; velocity: number },
  t0: number,
  t1: number,
  stepSize: number,
  acceleration: (t: number, position: number, velocity: number) => number,
): { position: number; velocity: number } {
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) {
    throw new RangeError(`integrateSemiImplicitEuler requires finite t1 >= t0, got [${t0}, ${t1}]`);
  }
  if (!Number.isFinite(stepSize) || stepSize <= 0) {
    throw new RangeError(`integrateSemiImplicitEuler requires positive stepSize, got ${stepSize}`);
  }
  let { position, velocity } = initial;
  const duration = t1 - t0;
  const wholeSteps = Math.floor(duration / stepSize);
  let t = t0;

  const advance = (time: number, h: number) => {
    const acc = acceleration(time, position, velocity);
    velocity += acc * h;
    position += velocity * h;
  };

  for (let step = 0; step < wholeSteps; step += 1) {
    advance(t, stepSize);
    t = t0 + (step + 1) * stepSize;
  }
  const remainder = t1 - t;
  if (remainder > Number.EPSILON) {
    advance(t, remainder);
  }
  return { position, velocity };
}
