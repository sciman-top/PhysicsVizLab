import { Vector3 } from 'three';
import v3Spec from '../../../assets/models/candidates/rheostat-v3/rheostat-v3.source.json';
import { evaluateLegacyConn, type LegacyConnCode } from './legacyAdapter';
import {
  FULL_HELIX_ARC_LEN,
  TERMINAL_BRIDGE_LEN,
  type TerminalId,
  sampleTerminalBridge,
  v3FrontContactU,
  v3HelixSample,
} from './helixMath';
import { type ExternalLeadEntry, sampleExternalLeadSurface } from './externalLeads';

export const V_RESISTOR_SPEED = 4.2;   // 电阻丝线速度（慢，直观体现电阻阻碍大）
export const V_CONDUCTOR_SPEED = 10.5; // 外接导线/滑片/金属杆线速度（2.5x 快，体现良导体畅通）
const STRIDE_CYCLE_RESISTOR = 0.876;
const STRIDE_CYCLE_CONDUCTOR = 1.04;

export type RunnerPose = {
  pos: Vector3;
  fwd: Vector3;
  up: Vector3;
  redRange: [number, number] | null;
  gaitPhase: number;
  isFast: boolean;
  totalDuration: number;
  finished: boolean;
};

type PathSegment = {
  length: number;
  speed: number;
  isFast: boolean;
  sample: (localU: number) => {
    pos: Vector3;
    fwd: Vector3;
    up: Vector3;
    redRange: [number, number] | null;
  };
};

export function getConnTerminals(code: LegacyConnCode): { inTerm: TerminalId; outTerm: TerminalId } {
  const inTerm = code[0] as TerminalId;
  const outTerm = code[1] as TerminalId;
  return { inTerm, outTerm };
}

/**
 * Physical arc-length & velocity scheduled 5-stage current path:
 * - Conductors (external cyan leads, slider wiper arm/bridge, upper chrome rod): V_CONDUCTOR_SPEED
 * - Resistance coil turns: V_RESISTOR_SPEED (2.5x slower)
 * - Gait phase strictly integrated from true 3D Euclidean arc length -> zero foot-sliding!
 */
export function evaluateRunnerPoseByTime(
  code: LegacyConnCode,
  sliderP: number,
  pathTime: number,
  leads: Record<TerminalId, Pick<ExternalLeadEntry, 'curve'>>,
): RunnerPose {
  const { state } = evaluateLegacyConn(code, sliderP);
  const { inTerm, outTerm } = getConnTerminals(code);
  const contactU = v3FrontContactU(sliderP);
  const sx = (contactU - 0.5) * v3Spec.length;

  const wireSurfR = v3Spec.wireThickness;
  const armFrontSurfZ = v3Spec.wireRadius + v3Spec.wireThickness + 0.055 + 0.0375;
  const shoulderTopY = v3Spec.rodHeight + 0.08 + 0.05;
  const rodTopY = v3Spec.rodHeight + v3Spec.rodRadius;
  const worldUp = new Vector3(0, 1, 0);
  const frontNormal = new Vector3(0, 0, 1);

  const leadArcLen = (term: TerminalId) => leads[term].curve.getLength() * 0.72;
  const segments: PathSegment[] = [];

  const pushLeadIn = (term: TerminalId) => {
    segments.push({
      length: leadArcLen(term),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({ ...sampleExternalLeadSurface(leads[term], u, true), redRange: null }),
    });
  };

  const pushLeadOut = (term: TerminalId, finalRed: [number, number] | null) => {
    segments.push({
      length: leadArcLen(term),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({ ...sampleExternalLeadSurface(leads[term], u, false), redRange: finalRed }),
    });
  };

  const pushTerminalBridge = (side: 'A' | 'B', toCoil: boolean, redRange: [number, number] | null) => {
    segments.push({
      length: TERMINAL_BRIDGE_LEN,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({ ...sampleTerminalBridge(side, u, toCoil), redRange }),
    });
  };

  // Horizontal clearance half-width around Slider_Carriage/Yoke/Collar (knob half-width = 0.43)
  const knobClearHalfX = 0.48;
  // Front-of-knob clearance Z (knob front edge = +0.34)
  const knobClearZ = 0.40;

  const pushRod = (x0: number, x1: number, redRange: [number, number] | null, bypassSlider = false) => {
    const dirX = Math.sign(x1 - x0) || 1;
    if (bypassSlider) {
      const enterX = sx - dirX * knobClearHalfX;
      const exitX = sx + dirX * knobClearHalfX;
      const crossesSlider = dirX > 0 ? (x0 < enterX && x1 > exitX) : (x0 > enterX && x1 < exitX);
      if (crossesSlider) {
        pushRod(x0, enterX, redRange, false);
        // Clean 3-segment front-side detour around Slider_Carriage/Collar at exact constant speed
        segments.push({
          length: knobClearZ,
          speed: V_CONDUCTOR_SPEED,
          isFast: true,
          sample: (u) => ({
            pos: new Vector3(enterX, rodTopY, knobClearZ * u),
            fwd: new Vector3(0, 0, 1),
            up: worldUp,
            redRange,
          }),
        });
        segments.push({
          length: Math.abs(exitX - enterX),
          speed: V_CONDUCTOR_SPEED,
          isFast: true,
          sample: (u) => ({
            pos: new Vector3(enterX + (exitX - enterX) * u, rodTopY, knobClearZ),
            fwd: new Vector3(dirX, 0, 0),
            up: worldUp,
            redRange,
          }),
        });
        segments.push({
          length: knobClearZ,
          speed: V_CONDUCTOR_SPEED,
          isFast: true,
          sample: (u) => ({
            pos: new Vector3(exitX, rodTopY, knobClearZ * (1 - u)),
            fwd: new Vector3(0, 0, -1),
            up: worldUp,
            redRange,
          }),
        });
        pushRod(exitX, x1, redRange, false);
        return;
      }
    }
    const len = Math.max(0.05, Math.abs(x1 - x0));
    segments.push({
      length: len,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(x0 + (x1 - x0) * u, rodTopY, 0),
        fwd: new Vector3(dirX, 0, 0),
        up: worldUp,
        redRange,
      }),
    });
  };

  const pushCoil = (uStart: number, uEnd: number) => {
    const span = Math.abs(uEnd - uStart);
    if (span < 1e-5) return;
    const dirSign: 1 | -1 = uEnd >= uStart ? 1 : -1;
    segments.push({
      length: span * FULL_HELIX_ARC_LEN,
      speed: V_RESISTOR_SPEED,
      isFast: false,
      sample: (localU) => {
        const u = uStart + (uEnd - uStart) * localU;
        const h = v3HelixSample(u, dirSign);
        return {
          pos: h.pos.clone().addScaledVector(h.up, wireSurfR),
          fwd: h.fwd,
          up: h.up,
          redRange: [uStart, u],
        };
      },
    });
  };

  const pushSliderClimbUp = (rodSideX: number, finalRed: [number, number] | null) => {
    segments.push({
      length: shoulderTopY,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(sx, u * shoulderTopY, armFrontSurfZ),
        fwd: new Vector3(0, 1, 0),
        up: frontNormal,
        redRange: finalRed,
      }),
    });
    const shoulderRun = Math.max(0.1, armFrontSurfZ - knobClearZ);
    segments.push({
      length: shoulderRun,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(sx, shoulderTopY, armFrontSurfZ - shoulderRun * u),
        fwd: new Vector3(0, 0, -1),
        up: worldUp,
        redRange: finalRed,
      }),
    });
    // L-shaped clearance path strictly outside Slider_Carriage/Collar (z = knobClearZ, then x = rodSideX)
    const dx = rodSideX - sx;
    const sideDir = Math.sign(dx) || 1;
    segments.push({
      length: Math.max(0.05, Math.abs(dx)),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(sx + dx * u, shoulderTopY, knobClearZ),
        fwd: new Vector3(sideDir, 0, 0),
        up: worldUp,
        redRange: finalRed,
      }),
    });
    const dy = rodTopY - shoulderTopY;
    const backLen = Math.hypot(dy, knobClearZ);
    const backFwd = new Vector3(0, dy, -knobClearZ).normalize();
    segments.push({
      length: Math.max(0.05, backLen),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(rodSideX, shoulderTopY + dy * u, knobClearZ * (1 - u)),
        fwd: backFwd,
        up: worldUp,
        redRange: finalRed,
      }),
    });
  };

  const pushSliderClimbDown = (rodSideX: number) => {
    const dy = shoulderTopY - rodTopY;
    const fwdLen = Math.hypot(dy, knobClearZ);
    const fwdDir = new Vector3(0, dy, knobClearZ).normalize();
    segments.push({
      length: Math.max(0.05, fwdLen),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(rodSideX, rodTopY + dy * u, knobClearZ * u),
        fwd: fwdDir,
        up: worldUp,
        redRange: null,
      }),
    });
    const dx = sx - rodSideX;
    const sideDir = Math.sign(dx) || 1;
    segments.push({
      length: Math.max(0.05, Math.abs(dx)),
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(rodSideX + dx * u, shoulderTopY, knobClearZ),
        fwd: new Vector3(sideDir, 0, 0),
        up: worldUp,
        redRange: null,
      }),
    });
    const shoulderRun = Math.max(0.1, armFrontSurfZ - knobClearZ);
    segments.push({
      length: shoulderRun,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(sx, shoulderTopY, knobClearZ + shoulderRun * u),
        fwd: new Vector3(0, 0, 1),
        up: worldUp,
        redRange: null,
      }),
    });
    segments.push({
      length: shoulderTopY,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (u) => ({
        pos: new Vector3(sx, shoulderTopY * (1 - u), armFrontSurfZ),
        fwd: new Vector3(0, -1, 0),
        up: frontNormal,
        redRange: null,
      }),
    });
  };

  if (state.activeSegment === 'NONE') {
    const startX = inTerm === 'D' ? 4.12 : -4.12;
    const endX = outTerm === 'C' ? -4.12 : 4.12;
    pushLeadIn(inTerm);
    pushRod(startX, endX, null, true);
    pushLeadOut(outTerm, null);
  } else if (state.activeSegment === 'AB') {
    pushLeadIn(inTerm);
    pushTerminalBridge('A', true, null);
    pushCoil(0, 1);
    pushTerminalBridge('B', false, [0, 1]);
    pushLeadOut(outTerm, [0, 1]);
  } else {
    const isLowerIn = inTerm === 'A' || inTerm === 'B';
    const lowerSide: 'A' | 'B' = inTerm === 'A' || outTerm === 'A' ? 'A' : 'B';
    const coilStartU = lowerSide === 'A' ? 0 : 1;
    const rodTerm: TerminalId = isLowerIn ? outTerm : inTerm;
    const rodTermX = rodTerm === 'D' ? 4.12 : -4.12;
    const rodSideX = sx + (rodTerm === 'D' ? knobClearHalfX : -knobClearHalfX);
    const finalRed: [number, number] = [coilStartU, contactU];

    if (isLowerIn) {
      pushLeadIn(inTerm);
      pushTerminalBridge(lowerSide, true, null);
      pushCoil(coilStartU, contactU);
      pushSliderClimbUp(rodSideX, finalRed);
      pushRod(rodSideX, rodTermX, finalRed, false);
      pushLeadOut(outTerm, finalRed);
    } else {
      pushLeadIn(inTerm);
      pushRod(rodTermX, rodSideX, null, false);
      pushSliderClimbDown(rodSideX);
      pushCoil(contactU, coilStartU);
      pushTerminalBridge(lowerSide, false, finalRed);
      pushLeadOut(outTerm, finalRed);
    }
  }

  let totalDuration = 0;
  for (const seg of segments) {
    totalDuration += seg.length / seg.speed;
  }

  const clampedTime = Math.max(0, Math.min(totalDuration, pathTime));
  let tAcc = 0;
  let phaseAcc = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const segDur = seg.length / seg.speed;
    const cycleLen = seg.isFast ? STRIDE_CYCLE_CONDUCTOR : STRIDE_CYCLE_RESISTOR;
    const isLast = i === segments.length - 1;

    if (clampedTime <= tAcc + segDur || isLast) {
      const localU = segDur > 1e-6 ? Math.max(0, Math.min(1, (clampedTime - tAcc) / segDur)) : 1;
      const localArc = localU * seg.length;
      const gaitPhase = phaseAcc + (localArc / cycleLen) * Math.PI * 2;
      const sample = seg.sample(localU);
      return {
        ...sample,
        gaitPhase,
        isFast: seg.isFast,
        totalDuration,
        finished: pathTime >= totalDuration,
      };
    }

    tAcc += segDur;
    phaseAcc += (seg.length / cycleLen) * Math.PI * 2;
  }

  const fallback = segments[0]!.sample(0);
  return {
    ...fallback,
    gaitPhase: 0,
    isFast: true,
    totalDuration,
    finished: false,
  };
}
