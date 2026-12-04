import { describe, expect, it } from 'vitest';
import { integrateRK4, integrateSemiImplicitEuler } from './integrator';

describe('deterministic numerical integrators', () => {
  it('integrates a harmonic oscillator accurately with RK4 and preserves energy', () => {
    // x'' = -w^2 x with w = 2, x(0) = 1, v(0) = 0 -> x(t) = cos(2t), v(t) = -2 sin(2t)
    const omega = 2;
    const tEnd = Math.PI; // 1 full period
    const [x, v] = integrateRK4<[number, number]>(
      [1, 0],
      0,
      tEnd,
      1 / 120,
      (_t, [pos, vel]) => [vel, -(omega ** 2) * pos],
    );
    expect(x).toBeCloseTo(1, 5);
    expect(v).toBeCloseTo(0, 5);
    const energy = 0.5 * (v ** 2 + (omega ** 2) * (x ** 2));
    expect(energy).toBeCloseTo(2, 5);
  });

  it('rebuilds bit-identical results across repeated RK4 evaluations', () => {
    const deriv = (_t: number, [x, v]: readonly [number, number]): [number, number] => [v, -x - 0.15 * v];
    const first = integrateRK4<[number, number]>([1, 0], 0, 4.37, 1 / 240, deriv);
    const second = integrateRK4<[number, number]>([1, 0], 0, 4.37, 1 / 240, deriv);
    expect(first).toEqual(second);
  });

  it('bounds mechanical energy drift over many periods with semi-implicit Euler', () => {
    const omega = 1;
    const tEnd = 20 * Math.PI; // 10 full periods
    const result = integrateSemiImplicitEuler(
      { position: 1, velocity: 0 },
      0,
      tEnd,
      1 / 240,
      (_t, x) => -(omega ** 2) * x,
    );
    const initialEnergy = 0.5;
    const finalEnergy = 0.5 * (result.velocity ** 2 + result.position ** 2);
    expect(Math.abs(finalEnergy - initialEnergy)).toBeLessThan(1e-3);
  });

  it('rejects invalid time bounds or non-positive step sizes', () => {
    expect(() => integrateRK4([0], 2, 1, 0.01, () => [0])).toThrow(RangeError);
    expect(() => integrateRK4([0], 0, 1, 0, () => [0])).toThrow(RangeError);
    expect(() => integrateSemiImplicitEuler({ position: 0, velocity: 0 }, 2, 1, 0.01, () => 0)).toThrow(RangeError);
  });
});
