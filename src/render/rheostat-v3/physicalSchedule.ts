import { Vector3 } from 'three';
import v3Spec from '../../../assets/models/rheostat/rheostat.source.json';
import { smoothstep } from '../../domain/dynamics';
import { evaluateLegacyConn, getConnAdapter, type LegacyConnCode } from './legacyAdapter';
import {
  FULL_HELIX_ARC_LEN,
  TERMINAL_BRIDGE_LEN,
  type TerminalId,
  sampleTerminalBridge,
  v3ContinuousContactU,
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
  /** Continuous speed blend in [0, 1] (0 = resistor slow, 1 = conductor fast). */
  speedRatio: number;
  totalDuration: number;
  finished: boolean;
};

/** Half-window (s) around segment junctions for C1 orientation & gait blending. */
const CORNER_BLEND_HALF_S = 0.075;

/**
 * Smooth C1 raised plateau function in [0, 1]:
 *   - ramps from 0 -> 1 over [0, shoulder] with zero derivative at both ends
 *   - holds 1 over [shoulder, 1 - shoulder]
 *   - ramps from 1 -> 0 over [1 - shoulder, 1] with zero derivative at both ends
 */
function smoothPlateau(u: number, shoulder = 0.18): { val: number; deriv: number } {
  if (u <= 0 || u >= 1) return { val: 0, deriv: 0 };
  if (u < shoulder) {
    const t = u / shoulder;
    return { val: t * t * (3 - 2 * t), deriv: (6 * t * (1 - t)) / shoulder };
  }
  if (u > 1 - shoulder) {
    const t = (1 - u) / shoulder;
    return { val: t * t * (3 - 2 * t), deriv: -(6 * t * (1 - t)) / shoulder };
  }
  return { val: 1, deriv: 0 };
}

function blendUnitVec(a: Vector3, b: Vector3, t: number): Vector3 {
  const out = a.clone().lerp(b, t);
  if (out.lengthSq() < 1e-6) {
    return (t < 0.5 ? a : b).clone().normalize();
  }
  return out.normalize();
}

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
  const adapter = getConnAdapter(code);
  return { inTerm: adapter.inTerm, outTerm: adapter.outTerm };
}

/**
 * Physical arc-length & velocity scheduled 5-stage current path:
 * - Conductors (external cyan leads, slider wiper arm/bridge, upper chrome rod): V_CONDUCTOR_SPEED
 * - Resistance coil turns: V_RESISTOR_SPEED (2.5x slower)
 * - Gait phase strictly integrated from true 3D Euclidean arc length -> zero foot-sliding!
 */
type CompiledSchedule = {
  code: LegacyConnCode;
  sliderP: number;
  leads: Record<TerminalId, Pick<ExternalLeadEntry, 'curve'>>;
  segments: PathSegment[];
  totalDuration: number;
};

let cachedSchedule: CompiledSchedule | null = null;

function getCompiledSchedule(
  code: LegacyConnCode,
  sliderP: number,
  leads: Record<TerminalId, Pick<ExternalLeadEntry, 'curve'>>,
): CompiledSchedule {
  if (
    cachedSchedule
    && cachedSchedule.code === code
    && cachedSchedule.sliderP === sliderP
    && cachedSchedule.leads === leads
  ) {
    return cachedSchedule;
  }
  const { state } = evaluateLegacyConn(code, sliderP);
  const { inTerm, outTerm } = getConnTerminals(code);
  const contactU = v3ContinuousContactU(sliderP);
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
  // Smooth curved rod-bypass half-width (gives gentle C1 S-curve + full clearance around knob)
  const detourHalfX = 0.94;
  // Front-of-knob clearance Z (knob front edge = +0.34)
  const knobClearZ = 0.42;

  const pushRod = (x0: number, x1: number, redRange: [number, number] | null, bypassSlider = false) => {
    const dirX = Math.sign(x1 - x0) || 1;
    if (bypassSlider) {
      const enterX = sx - dirX * detourHalfX;
      const exitX = sx + dirX * detourHalfX;
      const crossesSlider = dirX > 0 ? (x0 < enterX && x1 > exitX) : (x0 > enterX && x1 < exitX);
      if (crossesSlider) {
        pushRod(x0, enterX, redRange, false);
        // Arc-length-parameterized C1 smooth curved detour around Slider_Carriage/Collar
        // (constant true 3D speed V_CONDUCTOR_SPEED + gentle tangent curvature, zero 90° snap!)
        const spanX = exitX - enterX;
        const shoulder = 0.22;
        const samples = 48;
        const cumArc = new Float64Array(samples + 1);
        let prevX = enterX;
        let prevZ = 0;
        for (let k = 1; k <= samples; k += 1) {
          const u = k / samples;
          const cx = enterX + spanX * u;
          const cz = knobClearZ * smoothPlateau(u, shoulder).val;
          cumArc[k] = cumArc[k - 1]! + Math.hypot(cx - prevX, cz - prevZ);
          prevX = cx;
          prevZ = cz;
        }
        const totalArc = Math.max(Math.abs(spanX), cumArc[samples]!);
        const arcToParamU = (frac: number): number => {
          const targetS = Math.max(0, Math.min(1, frac)) * totalArc;
          let lo = 0;
          let hi = samples;
          while (lo < hi - 1) {
            const mid = (lo + hi) >> 1;
            if (cumArc[mid]! <= targetS) lo = mid;
            else hi = mid;
          }
          const s0 = cumArc[lo]!;
          const s1 = cumArc[hi]!;
          const local = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
          return (lo + local) / samples;
        };
        segments.push({
          length: totalArc,
          speed: V_CONDUCTOR_SPEED,
          isFast: true,
          sample: (arcFrac) => {
            const u = arcToParamU(arcFrac);
            const p = smoothPlateau(u, shoulder);
            const pos = new Vector3(enterX + spanX * u, rodTopY, knobClearZ * p.val);
            const fwd = new Vector3(spanX, 0, knobClearZ * p.deriv).normalize();
            return {
              pos,
              fwd,
              up: worldUp,
              redRange,
            };
          },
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

  /**
   * Smooth outer-surface circumferential contact transfer between the continuous
   * helix point at `u = contactU` and the front slider contact `(sx, 0, armFrontSurfZ)`,
   * keeping continuous slider travel spatially seamless at all p in [0, 1].
   */
  const pushContactBridge = (toSlider: boolean, redRange: [number, number] | null) => {
    const rCoilSurf = v3Spec.wireRadius + wireSurfR;
    const rawPhi = (contactU * v3Spec.turns * Math.PI * 2) % (Math.PI * 2);
    const phiCoil = rawPhi < 0 ? rawPhi + Math.PI * 2 : rawPhi;
    const phiFront = Math.PI * 0.5;
    let deltaPhi = phiFront - phiCoil;
    while (deltaPhi > Math.PI) deltaPhi -= Math.PI * 2;
    while (deltaPhi < -Math.PI) deltaPhi += Math.PI * 2;

    const rMid = (rCoilSurf + armFrontSurfZ) * 0.5;
    const arcLen = Math.hypot(Math.abs(deltaPhi) * rMid, armFrontSurfZ - rCoilSurf);
    if (arcLen < 0.02) return;

    const phiStart = toSlider ? phiCoil : phiCoil + deltaPhi;
    const phiSpan = toSlider ? deltaPhi : -deltaPhi;
    const rStart = toSlider ? rCoilSurf : armFrontSurfZ;
    const rSpan = toSlider ? armFrontSurfZ - rCoilSurf : rCoilSurf - armFrontSurfZ;

    segments.push({
      length: arcLen,
      speed: V_CONDUCTOR_SPEED,
      isFast: true,
      sample: (localU) => {
        const phi = phiStart + phiSpan * localU;
        const r = rStart + rSpan * localU;
        const cosP = Math.cos(phi);
        const sinP = Math.sin(phi);
        const pos = new Vector3(sx, -cosP * r, sinP * r);
        const up = new Vector3(0, -cosP, sinP).normalize();
        const dy = sinP * r * phiSpan - cosP * rSpan;
        const dz = cosP * r * phiSpan + sinP * rSpan;
        const fwd = new Vector3(0, dy, dz);
        if (fwd.lengthSq() < 1e-6) fwd.set(0, toSlider ? 1 : -1, 0);
        else fwd.normalize();
        return { pos, fwd, up, redRange };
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
      pushContactBridge(true, finalRed);
      pushSliderClimbUp(rodSideX, finalRed);
      pushRod(rodSideX, rodTermX, finalRed, false);
      pushLeadOut(outTerm, finalRed);
    } else {
      pushLeadIn(inTerm);
      pushRod(rodTermX, rodSideX, null, false);
      pushSliderClimbDown(rodSideX);
      pushContactBridge(false, null);
      pushCoil(contactU, coilStartU);
      pushTerminalBridge(lowerSide, false, finalRed);
      pushLeadOut(outTerm, finalRed);
    }
  }

  let totalDuration = 0;
  for (const seg of segments) {
    totalDuration += seg.length / seg.speed;
  }

  cachedSchedule = { code, sliderP, leads, segments, totalDuration };
  return cachedSchedule;
}

export function evaluateRunnerPoseByTime(
  code: LegacyConnCode,
  sliderP: number,
  pathTime: number,
  leads: Record<TerminalId, Pick<ExternalLeadEntry, 'curve'>>,
): RunnerPose {
  const { segments, totalDuration } = getCompiledSchedule(code, sliderP, leads);
  const clampedTime = Math.max(0, Math.min(totalDuration, pathTime));
  let tAcc = 0;
  let phaseAcc = 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    const segDur = seg.length / seg.speed;
    const cycleLen = seg.isFast ? STRIDE_CYCLE_CONDUCTOR : STRIDE_CYCLE_RESISTOR;
    const isLast = i === segments.length - 1;

    if (clampedTime <= tAcc + segDur || isLast) {
      const localTime = Math.max(0, clampedTime - tAcc);
      const localU = segDur > 1e-6 ? Math.max(0, Math.min(1, localTime / segDur)) : 1;
      const localArc = localU * seg.length;
      const gaitPhase = phaseAcc + (localArc / cycleLen) * Math.PI * 2;
      const sample = seg.sample(localU);
      let fwd = sample.fwd;
      let up = sample.up;
      let speedRatio = seg.isFast ? 1 : 0;

      // Smooth C1 orientation & gait transition near segment junctions (eliminates 90° snaps)
      const halfWindow = Math.min(CORNER_BLEND_HALF_S, segDur * 0.45);
      if (i > 0 && localTime < halfWindow && halfWindow > 1e-5) {
        const prevSeg = segments[i - 1]!;
        const prevEnd = prevSeg.sample(1);
        const w = 0.5 * (1 - smoothstep(0, halfWindow, localTime));
        fwd = blendUnitVec(fwd, prevEnd.fwd, w);
        up = blendUnitVec(up, prevEnd.up, w);
        speedRatio = speedRatio * (1 - w) + (prevSeg.isFast ? 1 : 0) * w;
      } else if (i < segments.length - 1 && segDur - localTime < halfWindow && halfWindow > 1e-5) {
        const nextSeg = segments[i + 1]!;
        const nextStart = nextSeg.sample(0);
        const w = 0.5 * (1 - smoothstep(0, halfWindow, segDur - localTime));
        fwd = blendUnitVec(fwd, nextStart.fwd, w);
        up = blendUnitVec(up, nextStart.up, w);
        speedRatio = speedRatio * (1 - w) + (nextSeg.isFast ? 1 : 0) * w;
      }

      return {
        pos: sample.pos,
        fwd,
        up,
        redRange: sample.redRange,
        gaitPhase,
        isFast: seg.isFast,
        speedRatio,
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
    speedRatio: 1,
    totalDuration,
    finished: false,
  };
}
