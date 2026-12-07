import { describe, expect, it } from 'vitest';
import dcMotorSpec from '../../assets/models/dc-motor/dc-motor.source.json';
import { createMotorSimState, stepMotorSimState } from '../domain/dc-motor';
import {
  minClearanceToObstacles3D,
  minPolylineBendCos,
} from './clearance3d';
import {
  computeSafeFlexWirePath,
  DEFAULT_DC_MOTOR_SOLID_OBSTACLES,
  DEFAULT_DC_MOTOR_WIRE_OBSTACLES,
} from './motor3dVisuals';

describe('computeSafeFlexWirePath — 360° obstacle avoidance & smoothness', () => {
  const pointCount = 31;
  const buf = new Float32Array(pointCount * 3);
  const leadR = dcMotorSpec.leadAxisOffset;
  const wireR = DEFAULT_DC_MOTOR_WIRE_OBSTACLES.wireRadius;
  const powerTermL = dcMotorSpec.powerTerminalThree.left as [number, number, number];
  const powerTermR = dcMotorSpec.powerTerminalThree.right as [number, number, number];

  it('maintains strict positive clearance (> 0.025) and silky curvature (cos > 0.92) across all 360° (0.5° step, 4x subsampled)', () => {
    let worstClearance = Number.POSITIVE_INFINITY;
    let worstCase = '';
    let worstBendCos = 1;

    for (const termSign of [-1, 1] as const) {
      const p0 = termSign === -1 ? powerTermL : powerTermR;
      for (let step = 0; step < 720; step += 1) {
        const rad = (step * 0.5 * Math.PI) / 180;
        const tx = leadR * Math.sin(rad);
        const ty = leadR * Math.cos(rad);
        computeSafeFlexWirePath(p0[0], p0[1], p0[2], tx, ty, termSign, buf, pointCount);

        // Endpoints must stay strictly pinned
        expect(buf[0]).toBeCloseTo(p0[0], 6);
        expect(buf[1]).toBeCloseTo(p0[1], 6);
        expect(buf[2]).toBeCloseTo(p0[2], 6);
        const last = (pointCount - 1) * 3;
        expect(buf[last]).toBeCloseTo(tx, 6);
        expect(buf[last + 1]).toBeCloseTo(ty, 6);
        expect(buf[last + 2]).toBeCloseTo(DEFAULT_DC_MOTOR_WIRE_OBSTACLES.leadZ, 6);

        const bendCos = minPolylineBendCos(buf, pointCount);
        if (bendCos < worstBendCos) worstBendCos = bendCos;

        // Dense 4x sub-sampling along every polyline segment
        for (let i = 0; i < pointCount - 1; i += 1) {
          const a = i * 3;
          const b = (i + 1) * 3;
          for (let sub = 0; sub < 4; sub += 1) {
            const f = sub / 4;
            const x = buf[a]! + (buf[b]! - buf[a]!) * f;
            const y = buf[a + 1]! + (buf[b + 1]! - buf[a + 1]!) * f;
            const z = buf[a + 2]! + (buf[b + 2]! - buf[a + 2]!) * f;
            const c = minClearanceToObstacles3D(x, y, z, wireR, DEFAULT_DC_MOTOR_SOLID_OBSTACLES);
            if (c < worstClearance) {
              worstClearance = c;
              worstCase = `term=${termSign} deg=${(step * 0.5).toFixed(1)} seg=${i}+${f} pt=(${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)})`;
            }
          }
        }
      }
    }

    expect(worstClearance, `Worst clearance at ${worstCase}`).toBeGreaterThan(0.025);
    expect(worstBendCos).toBeGreaterThan(0.92);
  });

  it('stays collision-free and smooth throughout live basic & manual_swap motion simulations', () => {
    for (const mode of ['basic', 'manual_swap'] as const) {
      const sim = createMotorSimState();
      let prevRightMidX: number | null = null;
      let maxOscJumpNearZero = 0;

      for (let frame = 0; frame < 360; frame += 1) {
        const state = stepMotorSimState(sim, 1 / 60, {
          mode,
          reverseMagnetic: false,
          reversePower: false,
          autoSwapOnCross: true,
        });
        const theta = state.theta;
        const swap = mode === 'manual_swap' && Math.sin(theta) > 0;
        const redX = leadR * Math.sin(theta);
        const redY = leadR * Math.cos(theta);
        const targetLeftX = swap ? -redX : redX;
        const targetLeftY = swap ? -redY : redY;
        const targetRightX = swap ? redX : -redX;
        const targetRightY = swap ? redY : -redY;

        for (const [termSign, p0, tx, ty] of [
          [-1, powerTermL, targetLeftX, targetLeftY],
          [1, powerTermR, targetRightX, targetRightY],
        ] as const) {
          computeSafeFlexWirePath(p0[0], p0[1], p0[2], tx, ty, termSign, buf, pointCount);
          for (let i = 0; i < pointCount; i += 1) {
            const c = minClearanceToObstacles3D(
              buf[i * 3]!,
              buf[i * 3 + 1]!,
              buf[i * 3 + 2]!,
              wireR,
              DEFAULT_DC_MOTOR_SOLID_OBSTACLES,
            );
            expect(c).toBeGreaterThan(0.025);
          }
          if (mode === 'basic' && termSign === 1) {
            const midX = buf[Math.floor(pointCount / 2) * 3]!;
            if (prevRightMidX !== null && Math.abs(theta) < 0.35) {
              maxOscJumpNearZero = Math.max(maxOscJumpNearZero, Math.abs(midX - prevRightMidX));
            }
            prevRightMidX = midX;
          }
        }
      }

      if (mode === 'basic') {
        expect(maxOscJumpNearZero).toBeLessThan(0.08);
      }
    }
  });
});
