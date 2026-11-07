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
