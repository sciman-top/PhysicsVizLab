import { describe, expect, it } from 'vitest';
import {
  createCameraMotionRig,
  createCandleInertialTilt,
  createOpticalParamDampener,
  createRailMotionSmoother,
} from './opticsMotionController';

describe('opticsMotionController — camera glide & critically-damped rail motion', () => {
  it('glides camera smoothly to target without overshoot and settles within 1.5 s', () => {
    const rig = createCameraMotionRig([0, 2.5, 76], [0, -2, 0], 35);
    expect(rig.isActive()).toBe(false);

    rig.setGoal([0, 2.5, 76], [0, -2, 0], 35, [-10.5, 8.2, 72.5], [0, -1.8, 0], 35, false);
    expect(rig.isActive()).toBe(true);

    let lastPos: readonly [number, number, number] = [0, 2.5, 76];
    for (let i = 0; i < 90; i++) {
      const out = rig.step(1 / 60);
      // Monotonic progress along X toward -10.5 with zero overshoot past -10.55
      expect(out.pos[0]).toBeGreaterThanOrEqual(-10.55);
      lastPos = out.pos;
    }
    expect(rig.isActive()).toBe(false);
    expect(lastPos[0]).toBeCloseTo(-10.5, 2);
    expect(lastPos[1]).toBeCloseTo(8.2, 2);
  });

  it('snaps camera immediately when reduced motion / immediate flag is set and cancels cleanly', () => {
    const rig = createCameraMotionRig([0, 0, 70], [0, 0, 0], 35);
    rig.setGoal([0, 0, 70], [0, 0, 0], 35, [20, 10, 40], [5, 0, 0], 14, true);
    expect(rig.isActive()).toBe(false);
    const snapped = rig.step(1 / 60);
    expect(snapped.pos).toEqual([20, 10, 40]);
    expect(snapped.fov).toBe(14);

    rig.setGoal([20, 10, 40], [5, 0, 0], 14, [0, 0, 70], [0, 0, 0], 35, false);
    expect(rig.isActive()).toBe(true);
    rig.cancel();
    expect(rig.isActive()).toBe(false);
  });

  it('keeps direct tiny drag increments 0-latency while smoothly gliding discrete preset jumps', () => {
    const init = {
      objectDistanceCm: 25,
      screenDistanceCm: 16.5,
      lensXCm: 0,
      occluderXCm: -15,
      focalLengthCm: 10,
    };
    const smoother = createRailMotionSmoother(init);

    // Fine pointer drag delta (<= 0.65 cm) tracks immediately with zero lag
    smoother.setTargets({ ...init, objectDistanceCm: 25.4 });
    expect(smoother.isAnimating()).toBe(false);
    expect(smoother.getCurrent().objectDistanceCm).toBe(25.4);

    // Discrete preset jump (25.4 -> 15.0 cm) engages critically-damped rail glide
    smoother.setTargets({ ...init, objectDistanceCm: 15.0, screenDistanceCm: 30.0 });
    expect(smoother.isAnimating()).toBe(true);
    const mid = smoother.step(1 / 60);
    expect(mid.objectDistanceCm).toBeLessThan(25.4);
    expect(mid.objectDistanceCm).toBeGreaterThan(15.0);

    for (let i = 0; i < 60; i++) {
      smoother.step(1 / 60);
    }
    expect(smoother.isAnimating()).toBe(false);
    expect(smoother.getCurrent().objectDistanceCm).toBeCloseTo(15.0, 2);
    expect(smoother.getCurrent().screenDistanceCm).toBeCloseTo(30.0, 2);
  });

  it('smoothly glides vertical coaxial alignment & Mode C/D optical parameters alongside inertial candle tilt', () => {
    const smoother = createRailMotionSmoother({
      objectDistanceCm: 25,
      screenDistanceCm: 16.5,
      lensXCm: 0,
      occluderXCm: -15,
      focalLengthCm: 10,
      lensOffsetYCm: 2.0,
      sourceOffsetYCm: -2.0,
      screenOffsetYCm: 1.8,
    });
    smoother.setTargets({
      objectDistanceCm: 25,
      screenDistanceCm: 16.5,
      lensXCm: 0,
      occluderXCm: -15,
      focalLengthCm: 10,
      lensOffsetYCm: 0,
      sourceOffsetYCm: 0,
      screenOffsetYCm: 0,
    });
    expect(smoother.isAnimating()).toBe(true);
    const midY = smoother.step(1 / 60);
    expect(midY.lensOffsetYCm).toBeGreaterThan(0);
    expect(midY.lensOffsetYCm).toBeLessThan(2.0);
    for (let i = 0; i < 60; i++) smoother.step(1 / 60);
    expect(smoother.getCurrent().lensOffsetYCm).toBeCloseTo(0, 2);

    const damp = createOpticalParamDampener({ axial: 0, glassesF: -12 });
    damp.setTargets({ axial: 0.45, glassesF: -20 });
    expect(damp.isAnimating()).toBe(true);
    for (let i = 0; i < 60; i++) damp.step(1 / 60);
    expect(damp.getCurrent().axial).toBeCloseTo(0.45, 2);

    const tilt = createCandleInertialTilt(-25);
    const leanRight = tilt.step(-26.5, 1 / 60, true);
    expect(leanRight).toBeGreaterThan(0); // dragging candle left tilts flame tip right (+X)
    for (let i = 0; i < 90; i++) tilt.step(-26.5, 1 / 60, true);
    expect(Math.abs(tilt.step(-26.5, 1 / 60, true))).toBeLessThan(0.01);
  });
});
