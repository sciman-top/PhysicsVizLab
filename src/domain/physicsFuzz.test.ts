/**
 * Deterministic Property-Based & PhET-style Fuzz Physics Invariant Suite (ADR-056).
 *
 * Zero external dependencies: uses a seeded PRNG (`mulberry32`) so failures are
 * 100% reproducible across machines and CI runs. Rather than checking only a handful
 * of hand-picked golden points, these tests fuzz hundreds of random parameter sets,
 * rapid interactive drags, pauses, mode switches, and multi-FPS schedules to enforce:
 *   1. Physical conservation & algebraic identities (Ohm's law, power balance, 1/u + 1/v = 1/f, RK4 energy)
 *   2. Monotonicity & control-variable scaling laws (R(p), Q = I^2 R t, brightness(R))
 *   3. Physical symmetries (simultaneous B & I reversal preserves motor torque direction; lens object-image reciprocity)
 *   4. Singularity & fuzz resilience (u == f, zero current, rapid toggles: zero NaN/Infinity/drift)
 *   5. Frame-rate invariance across 20 / 30 / 60 / 120 FPS interactive loops
 */

import { describe, expect, it } from 'vitest';
import {
  createMotorSimState,
  evaluateMotor,
  stepMotorSimState,
  type MotorMode,
} from './dc-motor';
import {
  createFixedTimestepAccumulator,
  consumeFixedTimestep,
  createSecondOrderVec3,
  scaleFrameDelta,
  stepRK4Pair,
  stepSecondOrderVec3,
  stepThermalRelaxation,
} from './dynamics';
import {
  createDrudeWorld,
  DRUDE_CURRENT_MAX,
  DRUDE_RESISTANCE_MAX,
  DRUDE_RESISTANCE_MIN,
  stepDrudeWorld,
  syncDrudeVisualParams,
} from './joule-drude';
import {
  evaluateRheostatBulbCircuit,
  evaluateRheostatCircuit,
} from './rheostat-circuit';
import {
  calculateRheostat,
  RHEOSTAT_CONNECTIONS,
  rheostatTopology,
} from './rheostat';
import { evaluateConvexLens } from './optics/optics2d';
import {
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  evaluateHumanEyeABCD,
} from './optics/humanEyeEngine';
import {
  BENCHMARK_BICONVEX_NBK7,
  traceRayThroughThickLens,
  WAVELENGTH_C_UM,
  WAVELENGTH_D_UM,
  WAVELENGTH_F_UM,
} from './optics/snellThickLens';
import { evaluateMagneticField, type MagneticSceneId } from './magneticField';
import { evaluateSolenoidMagneticField } from './solenoidAmpere';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

describe('Property-based & PhET-style fuzz invariants across all physics kernels', () => {
  it('rheostat & bulb circuit: satisfies Ohm law, power balance, bounds, and topology monotonicity over 240 fuzz trials', () => {
    const rng = mulberry32(0x50564c01);

    for (let trial = 0; trial < 240; trial += 1) {
      const conn = RHEOSTAT_CONNECTIONS[trial % RHEOSTAT_CONNECTIONS.length]!;
      const p1 = range(rng, 0, 1);
      const p2 = Math.min(1, p1 + range(rng, 0.001, 0.4));
      const rMax = range(rng, 5, 100);
      const supplyV = range(rng, 1.5, 12);
      const bulbR = range(rng, 2, 30);

      const s1 = calculateRheostat(conn, p1, rMax);
      const s2 = calculateRheostat(conn, p2, rMax);
      const topo = rheostatTopology(conn);

      // Bounds & finiteness
      expect(Number.isFinite(s1.effectiveResistanceOhm)).toBe(true);
      expect(s1.effectiveResistanceOhm).toBeGreaterThanOrEqual(0);
      expect(s1.effectiveResistanceOhm).toBeLessThanOrEqual(rMax + 1e-12);

      // Monotonicity by topology
      if (topo.rightwardEffect === 'increase') {
        expect(s2.effectiveResistanceOhm).toBeGreaterThanOrEqual(s1.effectiveResistanceOhm - 1e-12);
      } else if (topo.rightwardEffect === 'decrease') {
        expect(s2.effectiveResistanceOhm).toBeLessThanOrEqual(s1.effectiveResistanceOhm + 1e-12);
      } else {
        expect(s2.effectiveResistanceOhm).toBeCloseTo(s1.effectiveResistanceOhm, 10);
      }

      // Direct circuit Ohm's law & power identity P = U * I = I^2 * R_total (except C+D short)
      const c1 = evaluateRheostatCircuit(conn, p1, rMax, 0.025, supplyV);
      if (c1.shortCircuit) {
        expect(c1.currentA).toBeNull();
      } else {
        expect(c1.currentA).not.toBeNull();
        expect(c1.currentA! * c1.totalResistanceOhm).toBeCloseTo(supplyV, 8);
      }

      // Classroom bulb series circuit voltage/power identities & brightness monotonicity
      const b1 = evaluateRheostatBulbCircuit(conn, p1, rMax, supplyV, bulbR);
      const b2 = evaluateRheostatBulbCircuit(conn, p2, rMax, supplyV, bulbR);
      expect(b1.currentA * b1.totalResistanceOhm).toBeCloseTo(supplyV, 8);
      expect(b1.bulbVoltageV).toBeCloseTo(b1.currentA * b1.bulbResistanceOhm, 8);
      expect(b1.bulbPowerW).toBeCloseTo(b1.bulbVoltageV * b1.currentA, 8);
      expect(b1.brightness).toBeGreaterThanOrEqual(0);
      expect(b1.brightness).toBeLessThanOrEqual(1);

      if (b2.totalResistanceOhm > b1.totalResistanceOhm + 1e-9) {
        expect(b2.currentA).toBeLessThan(b1.currentA);
        expect(b2.bulbPowerW).toBeLessThan(b1.bulbPowerW);
        expect(b2.brightness).toBeLessThanOrEqual(b1.brightness + 1e-12);
      }
    }
  });

  it('joule-drude: survives 180-step interactive fuzz without NaN or lattice drift', () => {
    const rng = mulberry32(0x50564c02);

    // Interactive Drude particle world: random rapid parameter drags + pauses + zero-current transitions
    const world = createDrudeWorld(1337, { currentA: 1.5, resistanceOhm: 2 });
    const initialIonAnchors = world.ions.map((ion) => ({ x: ion.baseX, y: ion.baseY }));

    for (let step = 0; step < 180; step += 1) {
      const currentA = step % 15 === 0 ? 0 : range(rng, 0, DRUDE_CURRENT_MAX);
      const resistanceOhm = range(rng, DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX);
      const dt = step % 9 === 0 ? 0 : range(rng, 0.004, 0.05);

      syncDrudeVisualParams(world, { currentA, resistanceOhm });
      stepDrudeWorld(world, dt, { currentA, resistanceOhm });

      for (const e of world.electrons) {
        expect(Number.isFinite(e.x)).toBe(true);
        expect(Number.isFinite(e.y)).toBe(true);
        expect(Number.isFinite(e.vx)).toBe(true);
        expect(Number.isFinite(e.vy)).toBe(true);
      }
      for (const ion of world.ions) {
        expect(Number.isFinite(ion.ux)).toBe(true);
        expect(Number.isFinite(ion.uy)).toBe(true);
        expect(Number.isFinite(ion.flash)).toBe(true);
      }
    }

    // Lattice equilibrium anchors must never drift over interactive history
    expect(world.ions.length).toBe(initialIonAnchors.length);
    for (let i = 0; i < world.ions.length; i += 1) {
      expect(world.ions[i]!.baseX).toBeCloseTo(initialIonAnchors[i]!.x, 10);
      expect(world.ions[i]!.baseY).toBeCloseTo(initialIonAnchors[i]!.y, 10);
    }
  });

  it('dc-motor: enforces B&I double-reversal symmetry, torque-lever consistency, and interactive fuzz stability', () => {
    const rng = mulberry32(0x50564c03);
    const modes: readonly MotorMode[] = ['basic', 'manual_swap', 'commutator'];

    // Symmetry: flipping BOTH magnetic poles and power polarity preserves exact angle, velocity & torque
    for (let trial = 0; trial < 90; trial += 1) {
      const mode = modes[trial % modes.length]!;
      const t = range(rng, 0.05, 6.0);
      const normal = evaluateMotor({ timeSeconds: t, mode, reverseMagnetic: false, reversePower: false });
      const doubleFlipped = evaluateMotor({ timeSeconds: t, mode, reverseMagnetic: true, reversePower: true });

      expect(doubleFlipped.theta).toBeCloseTo(normal.theta, 6);
      expect(doubleFlipped.omega).toBeCloseTo(normal.omega, 6);
      expect(doubleFlipped.torque).toBeCloseTo(normal.torque, 6);
      expect(doubleFlipped.forceDirection).toBe(normal.forceDirection);
      expect(normal.leverArmFactor).toBeGreaterThanOrEqual(0);
      expect(normal.leverArmFactor).toBeLessThanOrEqual(1);
    }

    // Interactive fuzz: random mode switches, reversals, and variable frame dt
    const sim = createMotorSimState();
    for (let step = 0; step < 180; step += 1) {
      const mode = modes[Math.floor(rng() * modes.length)]!;
      const reverseMagnetic = rng() > 0.5;
      const reversePower = rng() > 0.5;
      const dt = step % 12 === 0 ? 0 : range(rng, 0.005, 0.04);
      const snap = stepMotorSimState(sim, dt, {
        mode,
        reverseMagnetic,
        reversePower,
        autoSwapOnCross: mode === 'manual_swap',
      });
      expect(Number.isFinite(snap.theta)).toBe(true);
      expect(Number.isFinite(snap.omega)).toBe(true);
      expect(Number.isFinite(snap.torque)).toBe(true);
      expect(Number.isFinite(snap.armatureCurrent)).toBe(true);
      expect(snap.commutationSpark).toBeGreaterThanOrEqual(0);
      expect(snap.commutationSpark).toBeLessThanOrEqual(1);
    }
  });

  it('optics2d: obeys exact Gaussian 1/u + 1/v = 1/f, object-image reciprocity, and singularity safety over 250 fuzz trials', () => {
    const rng = mulberry32(0x50564c04);

    for (let trial = 0; trial < 250; trial += 1) {
      const f = range(rng, 5, 25);
      // Explicitly hit focal singularity and 2f landmarks on periodic trials
      const u =
        trial % 25 === 0
          ? f
          : trial % 25 === 1
            ? 2 * f
            : range(rng, Math.max(1.5, 0.25 * f), 4.5 * f);
      const ho = range(rng, 1.5, 6.0);
      const screenX = range(rng, 5, 65);
      const halfAp = range(rng, 3.0, 8.0);

      const state = evaluateConvexLens({
        focalLengthCm: f,
        objectDistanceCm: u,
        objectHeightCm: ho,
        screenDistanceCm: screenX,
        lensHalfApertureCm: halfAp,
        benchMinXCm: -50,
        benchMaxXCm: 70,
      });

      // Every traced ray coordinate must stay strictly finite (even at exact u === f singularity)
      for (const ray of [...state.principalRays, ...state.coneRays]) {
        for (const pt of [...ray.incident, ...ray.refracted, ...(ray.virtualExtension ?? [])]) {
          expect(Number.isFinite(pt.x)).toBe(true);
          expect(Number.isFinite(pt.y)).toBe(true);
        }
      }
      expect(Number.isFinite(state.screenBlurRadiusCm)).toBe(true);
      expect(state.screenSharpness).toBeGreaterThanOrEqual(0);
      expect(state.screenSharpness).toBeLessThanOrEqual(1);

      if (state.imageType === 'none') {
        expect(state.imageDistanceCm).toBeNull();
        expect(state.imageHeightCm).toBeNull();
        expect(state.magnification).toBeNull();
      } else {
        const v = state.imageDistanceCm!;
        const hi = state.imageHeightCm!;
        const m = state.magnification!;

        // Exact Gaussian thin-lens equation: 1/u + 1/v = 1/f
        expect(1 / u + 1 / v).toBeCloseTo(1 / f, 9);
        expect(m).toBeCloseTo(Math.abs(v / u), 9);
        expect(Math.abs(hi)).toBeCloseTo(ho * m, 9);

        if (state.imageType === 'real') {
          expect(v).toBeGreaterThan(0);
          expect(hi).toBeLessThan(0); // inverted real image

          // Optical reversibility (reciprocity): placing object at u' = v produces v' = u and m * m' = 1
          if (v > f + 0.35 && v < 150) {
            const reversed = evaluateConvexLens({
              focalLengthCm: f,
              objectDistanceCm: v,
              objectHeightCm: ho,
              screenDistanceCm: u,
              lensHalfApertureCm: halfAp,
              benchMinXCm: -50,
              benchMaxXCm: 160,
            });
            expect(reversed.imageType).toBe('real');
            expect(reversed.imageDistanceCm!).toBeCloseTo(u, 6);
            expect(m * reversed.magnification!).toBeCloseTo(1, 6);
            // Screen at exact conjugate image plane achieves razor-sharp focus
            expect(reversed.screenBlurRadiusCm).toBeCloseTo(0, 6);
            expect(reversed.screenSharpness).toBeCloseTo(1, 6);
          }
        } else {
          expect(v).toBeLessThan(0);
          expect(hi).toBeGreaterThan(0); // upright virtual image
          expect(m).toBeGreaterThan(1); // convex lens virtual image is always magnified
        }
      }
    }
  });

  it('dynamics: preserves RK4 harmonic energy, thermal relaxation bounds, and 20/30/60/120 FPS invariance', () => {
    const rng = mulberry32(0x50564c05);

    // 1. RK4 simple harmonic oscillator energy conservation: E = 0.5 * (v^2 + w^2 * x^2)
    const omega = 2 * Math.PI * 1.25;
    const osc = { a: 1.0, b: 0.0 };
    const e0 = 0.5 * (osc.b * osc.b + omega * omega * osc.a * osc.a);
    for (let step = 0; step < 600; step += 1) {
      stepRK4Pair(osc, 1 / 240, (x, v, out) => {
        out[0] = v;
        out[1] = -omega * omega * x;
      });
    }
    const eFinal = 0.5 * (osc.b * osc.b + omega * omega * osc.a * osc.a);
    expect(Math.abs(eFinal - e0) / e0).toBeLessThan(1e-6);

    // 2. Thermal relaxation monotonicity & bounds under random asymmetric time constants
    for (let trial = 0; trial < 80; trial += 1) {
      const current = range(rng, 0, 1);
      const target = range(rng, 0, 1);
      const dt = range(rng, 0.001, 0.25);
      const rise = range(rng, 0.01, 0.2);
      const fall = range(rng, 0.02, 0.4);
      const next = stepThermalRelaxation(current, target, rise, fall, dt);
      const tau = target >= current ? rise : fall;
      const analytic = target + (current - target) * Math.exp(-dt / tau);
      expect(next).toBeCloseTo(analytic, 12);
      expect(next).toBeGreaterThanOrEqual(Math.min(current, target) - 1e-12);
      expect(next).toBeLessThanOrEqual(Math.max(current, target) + 1e-12);
    }

    // 3. Cross-FPS invariance (20 / 30 / 60 / 120 FPS) for fixed-timestep accumulator + SecondOrderVec3
    const fpsSchedules = [20, 30, 60, 120];
    const settledX: number[] = [];
    for (const fps of fpsSchedules) {
      const acc = createFixedTimestepAccumulator(1 / 120, 12);
      const cam = createSecondOrderVec3({ f: 2.2, zeta: 1.0, r: 0.0 }, 0, 0, 0);
      const rawDt = 1 / fps;
      for (let frame = 0; frame < fps * 2; frame += 1) {
        const scaled = scaleFrameDelta(rawDt, 1.0);
        consumeFixedTimestep(acc, scaled, (stepDt) => {
          stepSecondOrderVec3(cam, stepDt, 5.0, -2.0, 3.0);
        });
      }
      expect(Number.isFinite(cam.y[0])).toBe(true);
      expect(cam.y[0]).toBeCloseTo(5.0, 2);
      expect(cam.y[1]).toBeCloseTo(-2.0, 2);
      expect(cam.y[2]).toBeCloseTo(3.0, 2);
      settledX.push(cam.y[0]);
    }
    // All four frame rates converge to the exact same settled position within 1e-3
    for (const x of settledX) {
      expect(Math.abs(x - settledX[0]!)).toBeLessThan(1e-3);
    }
  });

  it('magneticField & solenoidAmpere: finite 3D field vectors and exact polarity-flip antisymmetry over fuzz trials', () => {
    const rng = mulberry32(0x50564c06);
    const scenes: readonly MagneticSceneId[] = ['bar', 'horseshoe', 'earth'];
    for (let trial = 0; trial < 90; trial += 1) {
      const scene = scenes[trial % scenes.length]!;
      const pos = { x: range(rng, -4, 4), y: range(rng, -3, 3), z: range(rng, -3, 3) };
      const b = evaluateMagneticField(scene, pos);
      expect(Number.isFinite(b.x)).toBe(true);
      expect(Number.isFinite(b.y)).toBe(true);
      expect(Number.isFinite(b.z)).toBe(true);
    }

    for (let trial = 0; trial < 60; trial += 1) {
      const pos = { x: range(rng, -3.5, 3.5), y: range(rng, -2.5, 2.5), z: range(rng, -2.5, 2.5) };
      const withIron = trial % 2 === 1;
      const bPos = evaluateSolenoidMagneticField(pos, 1, 1, undefined, withIron);
      const bNeg = evaluateSolenoidMagneticField(pos, -1, 1, undefined, withIron);
      expect(bPos.x).toBeCloseTo(-bNeg.x, 9);
      expect(bPos.y).toBeCloseTo(-bNeg.y, 9);
      expect(bPos.z).toBeCloseTo(-bNeg.z, 9);
    }
  });

  it('humanEyeEngine & snellThickLens: pole-free ABCD blur bounds and finite 3D Snell tracing over fuzz trials', () => {
    const rng = mulberry32(0x50564c07);
    for (let trial = 0; trial < 120; trial += 1) {
      const eyeX = range(rng, 10, 45);
      // Periodically hit vergence poles (object at eye H, object at glasses plane, infinity)
      const objX =
        trial % 20 === 0
          ? eyeX
          : trial % 20 === 1
            ? Number.NEGATIVE_INFINITY
            : range(rng, -120, eyeX + 12);
      const res = evaluateHumanEyeABCD({
        objectCoordXCm: objX,
        eyePrincipalPlaneXCm: eyeX,
        eyeFocalLengthCm: range(rng, EYE_F_MIN_CM, EYE_F_MAX_CM),
        axialElongationCm: range(rng, -0.15, 0.25),
        glassesFocalLengthCm: trial % 3 === 0 ? null : range(rng, -40, 40) || -20,
      });
      expect(Number.isFinite(res.retinalBlurRadiusCm)).toBe(true);
      expect(res.retinalBlurRadiusCm).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(res.systemMatrix[0][0])).toBe(true);
      expect(Number.isFinite(res.systemMatrix[1][1])).toBe(true);
    }

    const wavelengths = [WAVELENGTH_F_UM, WAVELENGTH_D_UM, WAVELENGTH_C_UM];
    for (let trial = 0; trial < 90; trial += 1) {
      const oy = range(rng, -3.5, 3.5);
      const oz = range(rng, -2.0, 2.0);
      const dy = range(rng, -0.25, 0.25);
      const dz = range(rng, -0.15, 0.15);
      const traced = traceRayThroughThickLens(
        { ox: -15, oy, oz, dx: 1, dy, dz },
        BENCHMARK_BICONVEX_NBK7,
        wavelengths[trial % wavelengths.length]!,
      );
      if (traced.hit && traced.exitRay) {
        expect(Number.isFinite(traced.exitRay.ox)).toBe(true);
        expect(Number.isFinite(traced.exitRay.oy)).toBe(true);
        expect(Number.isFinite(traced.exitRay.dx)).toBe(true);
        expect(Number.isFinite(traced.exitRay.dy)).toBe(true);
      }
    }
  });
});
