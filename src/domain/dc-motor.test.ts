import { describe, expect, it } from 'vitest';
import { evaluateMotor, motorCurrentDirection } from './dc-motor';

describe('evaluateMotor', () => {
  it('rebuilds the same deterministic state', () => {
    expect(evaluateMotor({ timeSeconds: 1.5 })).toEqual(evaluateMotor({ timeSeconds: 1.5 }));
  });

  it('keeps manual swap under explicit user control', () => {
    const normal = evaluateMotor({ timeSeconds: 0.2, mode: 'manual_swap' });
    const swapped = evaluateMotor({ timeSeconds: 0.2, mode: 'manual_swap', manualSwap: true });
    expect(normal.currentDirection).toBe(-swapped.currentDirection as -1 | 0 | 1);
  });

  it('reverses torque when magnetic field or power is reversed', () => {
    const normal = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator' });
    const magnetic = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator', reverseMagnetic: true });
    const power = evaluateMotor({ timeSeconds: 0.8, mode: 'commutator', reversePower: true });
    expect(Math.sign(normal.omega)).toBe(-Math.sign(magnetic.omega));
    expect(Math.sign(normal.omega)).toBe(-Math.sign(power.omega));
  });

  it('models the commutator dead zone and current direction', () => {
    expect(motorCurrentDirection(0, { mode: 'commutator' })).toBe(0);
    expect(motorCurrentDirection(Math.PI / 2, { mode: 'commutator' })).toBe(-1);
    expect(motorCurrentDirection(Math.PI / 2, { mode: 'commutator', reversePower: true })).toBe(1);
  });

  it('rejects negative time', () => {
    expect(() => evaluateMotor({ timeSeconds: -1 })).toThrow(RangeError);
  });

  it('does not integrate past a sub-step timeline instant', () => {
    const tiny = evaluateMotor({ timeSeconds: 0.0001 });
    const fullStep = evaluateMotor({ timeSeconds: 1 / 240 });
    expect(tiny.theta).not.toBe(fullStep.theta);
    expect(tiny.timeSeconds).toBe(0.0001);
  });
});

/**
 * What the delivered shot must actually show.
 *
 * The shot is titled "换向与持续转动" and runs 12 s. A filmstrip of the animatic
 * made the failure obvious: across the whole shot the rotor advanced 1.28 rad
 * (0.20 of a turn), so it never once reached a commutator gap — the single event
 * the shot exists to explain. Nothing failed, because every existing test only
 * checked *direction* and *determinism*, never "does this shot do its job".
 *
 * These are behavioural assertions on the model at the delivered duration, which
 * is the level at which the defect lived.
 */
describe('evaluateMotor — the 12 s shot must actually demonstrate commutation', () => {
  const SHOT_SECONDS = 12;

  it('turns the rotor through several revolutions within the shot', () => {
    // `theta` is normalised to (-pi, pi], so `end.theta - start.theta` measures
    // the *phase difference*, not rotation: 8 revolutions and 0.3 revolutions can
    // produce the same delta. Rotation has to be accumulated step by step.
    let total = 0;
    let previous = evaluateMotor({ timeSeconds: 0, mode: 'commutator' }).theta;
    for (let t = 1 / 60; t <= SHOT_SECONDS + 1e-9; t += 1 / 60) {
      const theta = evaluateMotor({ timeSeconds: t, mode: 'commutator' }).theta;
      let delta = theta - previous;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      total += delta;
      previous = theta;
    }
    expect(Math.abs(total)).toBeGreaterThan(4 * Math.PI);
  });

  it('crosses at least one commutator dead zone, so commutation is visible', () => {
    let crossings = 0;
    let previous = evaluateMotor({ timeSeconds: 0, mode: 'commutator' }).currentDirection;
    for (let t = 0; t <= SHOT_SECONDS; t += 1 / 60) {
      const current = evaluateMotor({ timeSeconds: t, mode: 'commutator' }).currentDirection;
      if (current === 0 && previous !== 0) crossings += 1;
      previous = current;
    }
    expect(crossings).toBeGreaterThanOrEqual(2);
  });

  it('keeps driving instead of stalling — angular speed must not decay to zero', () => {
    const mid = evaluateMotor({ timeSeconds: SHOT_SECONDS / 2, mode: 'commutator' });
    const end = evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' });
    expect(Math.abs(mid.omega)).toBeGreaterThan(0.3);
    expect(Math.abs(end.omega)).toBeGreaterThanOrEqual(Math.abs(mid.omega) * 0.9);
    expect(Math.sign(end.omega)).toBe(Math.sign(mid.omega));
  });

  it('remains a pure function of t while doing so', () => {
    expect(evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' }))
      .toEqual(evaluateMotor({ timeSeconds: SHOT_SECONDS, mode: 'commutator' }));
  });
});
