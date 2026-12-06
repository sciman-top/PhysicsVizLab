import { describe, expect, it } from 'vitest';
import { CubicBezierCurve3, Vector3 } from 'three';
import { v3ContinuousContactU, v3FrontMidlineU, v3HelixSample } from './helixMath';
import { computeLegSoleMinY } from './chibiRunner';
import {
  evaluateRunnerPoseByTime,
  getConnTerminals,
  V_CONDUCTOR_SPEED,
  V_RESISTOR_SPEED,
} from './physicalSchedule';
import { evaluateLegacyConn, getConnAdapter, type LegacyConnCode } from './legacyAdapter';
import v3Spec from '../../../assets/models/candidates/rheostat-v3/rheostat-v3.source.json';

function makeMockLeads() {
  const abTermX = v3Spec.length / 2 + 0.14;
  const mk = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => ({
    curve: new CubicBezierCurve3(
      new Vector3(x0, y0, z0),
      new Vector3((x0 + x1) * 0.4, (y0 + y1) * 0.4, (z0 + z1) * 0.4),
      new Vector3((x0 + x1) * 0.7, (y0 + y1) * 0.7, (z0 + z1) * 0.7),
      new Vector3(x1, y1, z1),
    ),
  });
  return {
    A: mk(-abTermX, -1.24, 1.48, -9.2, -3.5, 3.6),
    B: mk(abTermX, -1.24, 1.48, 9.2, -3.5, 3.6),
    C: mk(-4.12, 1.78, 0, -9.6, 4.2, -0.9),
    D: mk(4.12, 1.78, 0, 9.6, 4.2, -0.9),
  };
}

describe('V3 helix geometry & front-upward winding', () => {
  it('climbs upward (+Y) at the front midline contact point (+Z)', () => {
    const contactU = v3FrontMidlineU(11);
    const s = v3HelixSample(contactU, 1);
    expect(Math.abs(s.pos.y)).toBeLessThan(1e-5);
    expect(s.pos.z).toBeGreaterThan(1.2);
    expect(s.up.z).toBeCloseTo(1, 5);
    expect(s.fwd.y).toBeGreaterThan(0.95);
  });

  it('keeps 3D contact geometry, slider X position, active segment, and resistance readout strictly synchronized across 0%, 3%, 50%, 100%', () => {
    const samples = [0, 0.03, 0.25, 0.5, 0.75, 1];
    let prevU = -1;
    let prevR = -1;
    for (const p of samples) {
      const contactU = v3ContinuousContactU(p);
      const sliderX = (contactU - 0.5) * v3Spec.length;
      const { state } = evaluateLegacyConn('AD', p);
      expect(contactU).toBeCloseTo(p, 8);
      expect(sliderX).toBeCloseTo((p - 0.5) * v3Spec.length, 8);
      expect(state.effectiveResistanceOhm).toBeCloseTo(contactU * 20, 8);
      expect(contactU).toBeGreaterThan(prevU);
      expect(state.effectiveResistanceOhm).toBeGreaterThan(prevR);
      prevU = contactU;
      prevR = state.effectiveResistanceOhm;
    }
    // Regression guard: 0% and 3% must move both 3D slider geometry and resistance readout together
    expect(v3ContinuousContactU(0.03) - v3ContinuousContactU(0)).toBeCloseTo(0.03, 8);
  });
});

describe('chibi runner ground-contact kinematics', () => {
  it('places upright sole precisely at local Y ≈ 0', () => {
    expect(computeLegSoleMinY(0, 0)).toBeCloseTo(-0.0025, 3);
  });

  it('always computes finite contact height so shifting by -minY pins stance sole to Y = 0', () => {
    for (let deg = 0; deg < 360; deg += 15) {
      const phase = (deg * Math.PI) / 180;
      const lHip = -Math.sin(phase) * 0.92;
      const rHip = Math.sin(phase) * 0.92;
      const lKnee = 0.12 + 1.08 * Math.pow(Math.max(0, Math.cos(phase)), 1.3);
      const rKnee = 0.12 + 1.08 * Math.pow(Math.max(0, -Math.cos(phase)), 1.3);
      // Knees must strictly bend backward (positive X rotation)
      expect(lKnee).toBeGreaterThan(0);
      expect(rKnee).toBeGreaterThan(0);
      const lowest = Math.min(computeLegSoleMinY(lHip, lKnee), computeLegSoleMinY(rHip, rKnee));
      expect(lowest - lowest).toBe(0);
    }
  });
});

describe('physical arc-length & velocity schedule (zero foot-sliding)', () => {
  const leads = makeMockLeads();
  const codes: LegacyConnCode[] = ['AD', 'CA', 'BC', 'DB', 'AB', 'DC'];

  it.each(codes)('%s: strictly increases gaitPhase without discontinuity across the full run', (code) => {
    const start = evaluateRunnerPoseByTime(code, 0.5, 0, leads);
    expect(start.totalDuration).toBeGreaterThan(0.5);
    expect(start.finished).toBe(false);

    let prevPhase = start.gaitPhase;
    const steps = 60;
    for (let i = 1; i <= steps; i += 1) {
      const t = (start.totalDuration * i) / steps;
      const cur = evaluateRunnerPoseByTime(code, 0.5, t, leads);
      expect(cur.gaitPhase).toBeGreaterThan(prevPhase);
      prevPhase = cur.gaitPhase;
    }

    const end = evaluateRunnerPoseByTime(code, 0.5, start.totalDuration + 0.01, leads);
    expect(end.finished).toBe(true);
  });

  it('moves 2.5x faster on conductors (rod/leads) than on resistance wire regardless of slider position', () => {
    expect(V_CONDUCTOR_SPEED / V_RESISTOR_SPEED).toBeCloseTo(2.5, 4);

    // Measure actual 3D linear speed on DC metal rod vs AD resistance coil at small sliderP (0.15)
    const dt = 0.02;
    const rodStart = evaluateRunnerPoseByTime('DC', 0.5, 0.85, leads);
    const rodNext = evaluateRunnerPoseByTime('DC', 0.5, 0.85 + dt, leads);
    const rodSpeed = rodNext.pos.distanceTo(rodStart.pos) / dt;
    expect(rodSpeed).toBeCloseTo(V_CONDUCTOR_SPEED, 1);

    const coilStart = evaluateRunnerPoseByTime('AD', 0.15, 1.2, leads);
    const coilNext = evaluateRunnerPoseByTime('AD', 0.15, 1.2 + dt, leads);
    const coilSpeed = coilNext.pos.distanceTo(coilStart.pos) / dt;
    expect(coilSpeed).toBeCloseTo(V_RESISTOR_SPEED, 1);
  });

  it.each(codes)('%s: maintains spatial continuity without A/B terminal teleport or slider-knob clipping across 0%, 3%, 50%, 100%', (code) => {
    const adapter = getConnAdapter(code);
    expect(getConnTerminals(code)).toEqual({ inTerm: adapter.inTerm, outTerm: adapter.outTerm });

    for (const p of [0, 0.03, 0.5, 1]) {
      const start = evaluateRunnerPoseByTime(code, p, 0, leads);
      const contactU = v3ContinuousContactU(p);
      const sx = (contactU - 0.5) * v3Spec.length;
      const dt = 0.02;
      let prev = start.pos;
      for (let t = dt; t <= start.totalDuration; t += dt) {
        const cur = evaluateRunnerPoseByTime(code, p, t, leads);
        const stepDist = cur.pos.distanceTo(prev);
        // Max possible physical displacement in dt=0.02s at V_CONDUCTOR_SPEED=10.5 is 0.21 (+ tiny corner tolerance)
        expect(stepDist).toBeLessThan(0.35);
        // Must never pass inside the solid Slider_Carriage / Slider_Rod_Collar core (|x-sx|<0.42, |z|<0.32)
        const insideKnobCore = Math.abs(cur.pos.x - sx) < 0.42 && Math.abs(cur.pos.z) < 0.32 && cur.pos.y > 1.75;
        expect(insideKnobCore).toBe(false);
        prev = cur.pos;
      }
    }
  });

  it('blends orientation and speedRatio smoothly across segment junctions without 90° single-frame snaps', () => {
    // DC detour around slider knob must enter and exit tangentially (smooth C1 curve, no 90° jump)
    const dcStart = evaluateRunnerPoseByTime('DC', 0.5, 0, leads);
    const dt = 0.01;
    let maxFwdJumpRad = 0;
    let prevFwd = dcStart.fwd.clone().normalize();
    for (let t = dt; t <= dcStart.totalDuration; t += dt) {
      const cur = evaluateRunnerPoseByTime('DC', 0.5, t, leads);
      const curFwd = cur.fwd.clone().normalize();
      const dot = Math.max(-1, Math.min(1, prevFwd.dot(curFwd)));
      const angle = Math.acos(dot);
      if (angle > maxFwdJumpRad) maxFwdJumpRad = angle;
      expect(cur.speedRatio).toBeGreaterThanOrEqual(0);
      expect(cur.speedRatio).toBeLessThanOrEqual(1);
      prevFwd = curFwd;
    }
    // Previously an abrupt 90° (1.57 rad) single-frame snap; smooth curve & corner blend keeps it far lower
    expect(maxFwdJumpRad).toBeLessThan(0.65);
  });
});
