import { describe, expect, it } from 'vitest';
import {
  DRUDE_ION_NATURAL_OMEGA,
  DRUDE_MAX_CHANNEL_HEIGHT,
  DRUDE_MAX_ELECTRON_COUNT,
  DRUDE_RESISTANCE_MAX,
  DRUDE_RESISTANCE_MIN,
  activeElectronsForChannelHeight,
  channelHeightForResistance,
  createDrudeWorld,
  electronThermalSpeed,
  heatLevelForPower,
  stepDrudeWorld,
  syncDrudeVisualParams,
} from './joule-drude';

function advanceSeconds(
  world: ReturnType<typeof createDrudeWorld>,
  seconds: number,
  params: { currentA: number; resistanceOhm: number },
) {
  const stepDt = 1 / 60;
  const steps = Math.round(seconds / stepDt);
  for (let i = 0; i < steps; i += 1) {
    stepDrudeWorld(world, stepDt, params);
  }
}

describe('joule-drude — cylindrical cross-section geometry & determinism', () => {
  it('scales conductor diameter strictly as D ∝ 1/√R so cylindrical area S ∝ 1/R', () => {
    expect(channelHeightForResistance(1)).toBeCloseTo(DRUDE_MAX_CHANNEL_HEIGHT);
    // R×4 => area S/4 => cylindrical diameter D/2
    expect(channelHeightForResistance(4)).toBeCloseTo(DRUDE_MAX_CHANNEL_HEIGHT / 2);
    // R×9 => area S/9 => cylindrical diameter D/3
    expect(channelHeightForResistance(9)).toBeCloseTo(DRUDE_MAX_CHANNEL_HEIGHT / 3);
    expect(channelHeightForResistance(10)).toBeLessThan(channelHeightForResistance(4));
    expect(channelHeightForResistance(10)).toBeGreaterThan(250);
    // +Infinity clamps to max resistance (thinnest wire); -Infinity / NaN clamp to min resistance
    expect(channelHeightForResistance(Number.POSITIVE_INFINITY)).toBeCloseTo(
      channelHeightForResistance(DRUDE_RESISTANCE_MAX),
      6,
    );
    expect(channelHeightForResistance(Number.NEGATIVE_INFINITY)).toBeCloseTo(
      channelHeightForResistance(DRUDE_RESISTANCE_MIN),
      6,
    );
    expect(channelHeightForResistance(Number.NaN)).toBeCloseTo(
      channelHeightForResistance(DRUDE_RESISTANCE_MIN),
      6,
    );
  });

  it('initialises the tilted close-packed lattice and electrons deterministically for a seed', () => {
    const a = createDrudeWorld(42, { currentA: 1.5, resistanceOhm: 1 });
    const b = createDrudeWorld(42, { currentA: 1.5, resistanceOhm: 1 });
    expect(a.ions.filter((ion) => ion.active).length).toBeGreaterThanOrEqual(60);
    expect(a.electrons).toHaveLength(DRUDE_MAX_ELECTRON_COUNT);
    expect(a.electrons[0]).toEqual(b.electrons[0]);
    expect(a.ions[0]).toEqual(b.ions[0]);
  });

  it('retains active ions inside even the narrowest R = 10 Ω wire and never overlaps neighbours', () => {
    const world = createDrudeWorld(42, { currentA: 5, resistanceOhm: 10 });
    advanceSeconds(world, 5, { currentA: 5, resistanceOhm: 10 });
    const activeIons = world.ions.filter((ion) => ion.active);
    expect(activeIons.length).toBeGreaterThanOrEqual(14);

    const minDiameter = world.ionRadius * 2;
    for (let i = 0; i < activeIons.length; i += 1) {
      const a = activeIons[i]!;
      const ax = a.baseX + a.ux;
      const ay = a.baseY + a.uy;
      for (let j = i + 1; j < activeIons.length; j += 1) {
        const b = activeIons[j]!;
        const dist = Math.hypot(ax - (b.baseX + b.ux), ay - (b.baseY + b.uy));
        expect(dist).toBeGreaterThan(minDiameter);
      }
    }
  });

  it('keeps all active electrons bounded inside the variable conductor walls', () => {
    const world = createDrudeWorld(7, { currentA: 3, resistanceOhm: 1 });
    advanceSeconds(world, 2, { currentA: 3, resistanceOhm: 1 });
    // Narrow sharply to R = 10 Ω
    advanceSeconds(world, 3, { currentA: 3, resistanceOhm: 10 });
    for (let i = 0; i < world.activeElectronCount; i += 1) {
      const e = world.electrons[i]!;
      expect(Number.isFinite(e.x)).toBe(true);
      expect(Number.isFinite(e.y)).toBe(true);
      expect(e.y).toBeGreaterThanOrEqual(world.innerTop);
      expect(e.y).toBeLessThanOrEqual(world.innerBottom);
    }
  });
});

describe('joule-drude — Joule power law P = I²R & real-collision Drude transport', () => {
  it('maps equal Joule power P = I²R to identical targetHeatLevel regardless of (I, R) split', () => {
    const a = createDrudeWorld(42, { currentA: 2, resistanceOhm: 2 });
    const b = createDrudeWorld(42, { currentA: 1, resistanceOhm: 8 });
    expect(a.powerW).toBeCloseTo(8);
    expect(b.powerW).toBeCloseTo(8);
    expect(a.heatLevel).toBeCloseTo(b.heatLevel, 6);
  });

  it('shows doubling I produces a strictly larger heat jump than doubling R (I² vs R)', () => {
    const base = heatLevelForPower(1 * 1 * 2); // 2 W
    const doubleR = heatLevelForPower(1 * 1 * 4); // 4 W
    const doubleI = heatLevelForPower(2 * 2 * 2); // 8 W
    expect(doubleR - base).toBeGreaterThan(0.05);
    expect(doubleI - base).toBeGreaterThan((doubleR - base) * 2);
  });

  it('tracks P = I²R promptly (< 0.8 s) without multi-second lag when sliding I up or down', () => {
    const world = createDrudeWorld(42, { currentA: 4.5, resistanceOhm: 8 });
    expect(world.heatLevel).toBeGreaterThan(0.9);

    advanceSeconds(world, 0.8, { currentA: 0, resistanceOhm: 8 });
    expect(world.powerW).toBe(0);
    expect(world.targetHeatLevel).toBe(0);
    expect(world.heatLevel).toBeLessThan(0.05);
  });

  it('produces isotropic thermal motion with near-zero drift and zero power at I = 0 A', () => {
    const world = createDrudeWorld(42, { currentA: 0, resistanceOhm: 4 });
    advanceSeconds(world, 6, { currentA: 0, resistanceOhm: 4 });

    expect(world.powerW).toBe(0);
    expect(world.heatLevel).toBe(0);
    expect(world.collisionCount).toBeGreaterThan(20);
    expect(world.sparks).toHaveLength(0);
    expect(world.ions.every((ion) => ion.flash === 0)).toBe(true);
    expect(Math.abs(world.meanDriftVx)).toBeLessThan(45);
  });

  it('vibrates harmonic lattice ions at a constant natural frequency while scaling amplitude with P = I²R', () => {
    const cold = createDrudeWorld(42, { currentA: 0, resistanceOhm: 2 });
    const hot = createDrudeWorld(42, { currentA: 4, resistanceOhm: 8 });
    const coldPhase0 = cold.ions[0]!.phase;
    const hotPhase0 = hot.ions[0]!.phase;

    stepDrudeWorld(cold, 1 / 60, { currentA: 0, resistanceOhm: 2 });
    stepDrudeWorld(hot, 1 / 60, { currentA: 4, resistanceOhm: 8 });

    const wrapDelta = (a: number, b: number) => (a - b + Math.PI * 2) % (Math.PI * 2);
    const coldDelta = wrapDelta(cold.ions[0]!.phase, coldPhase0);
    const hotDelta = wrapDelta(hot.ions[0]!.phase, hotPhase0);
    expect(coldDelta).toBeCloseTo(DRUDE_ION_NATURAL_OMEGA / 60, 5);
    expect(hotDelta).toBeCloseTo(coldDelta, 5);
  });

  it('produces real excess-energy impact flashes and sparks under electric acceleration', () => {
    const world = createDrudeWorld(42, { currentA: 3, resistanceOhm: 4 });
    let sawSpark = false;
    let sawFlash = false;
    for (let i = 0; i < 240; i += 1) {
      stepDrudeWorld(world, 1 / 60, { currentA: 3, resistanceOhm: 4 });
      if (world.sparks.length > 0) sawSpark = true;
      if (world.ions.some((ion) => ion.flash > 0.1)) sawFlash = true;
    }
    expect(sawSpark).toBe(true);
    expect(sawFlash).toBe(true);
  });

  it('produces net rightward drift while still exhibiting backward rebounds at moderate current', () => {
    const world = createDrudeWorld(42, { currentA: 1.5, resistanceOhm: 2 });
    let leftwardSamples = 0;
    let totalSamples = 0;
    const steps = 6 * 60;
    for (let i = 0; i < steps; i += 1) {
      stepDrudeWorld(world, 1 / 60, { currentA: 1.5, resistanceOhm: 2 });
      for (let eIdx = 0; eIdx < world.activeElectronCount; eIdx += 1) {
        if (world.electrons[eIdx]!.vx < 0) leftwardSamples += 1;
        totalSamples += 1;
      }
    }

    expect(world.meanDriftVx).toBeGreaterThan(25);
    expect(leftwardSamples / totalSamples).toBeGreaterThan(0.18);
    expect(world.collisionCount).toBeGreaterThan(50);
  });

  it('increases drift speed, power and heatLevel when wire narrows (R increases at constant I = n e S v_d)', () => {
    const thick = createDrudeWorld(42, { currentA: 2, resistanceOhm: 1 });
    const thin = createDrudeWorld(42, { currentA: 2, resistanceOhm: 9 });
    expect(thin.channelHeight).toBeLessThan(thick.channelHeight * 0.4);
    expect(activeElectronsForChannelHeight(thin.channelHeight)).toBeLessThan(
      activeElectronsForChannelHeight(thick.channelHeight),
    );

    advanceSeconds(thick, 6, { currentA: 2, resistanceOhm: 1 });
    advanceSeconds(thin, 6, { currentA: 2, resistanceOhm: 9 });

    // Constant I through a narrower cross-section S => higher drift velocity v_d = I / (n e S)
    expect(thin.meanDriftVx).toBeGreaterThan(thick.meanDriftVx * 1.4);
    expect(thin.heatLevel).toBeGreaterThan(thick.heatLevel + 0.35);
  });

  it('never collapses electrons into straight horizontal lanes even after 120 s in thick or thin wire', () => {
    for (const resistanceOhm of [1, 10]) {
      const world = createDrudeWorld(42, { currentA: 2.0, resistanceOhm });
      advanceSeconds(world, 115, { currentA: 2.0, resistanceOhm });
      const collisionsBefore = world.collisionCount;

      let absVySum = 0;
      let leftwardCount = 0;
      let sampleCount = 0;
      const steps = 5 * 60;
      for (let i = 0; i < steps; i += 1) {
        stepDrudeWorld(world, 1 / 60, { currentA: 2.0, resistanceOhm });
        for (let eIdx = 0; eIdx < world.activeElectronCount; eIdx += 1) {
          const e = world.electrons[eIdx]!;
          absVySum += Math.abs(e.vy);
          if (e.vx < 0) leftwardCount += 1;
          sampleCount += 1;
        }
      }

      expect(world.collisionCount - collisionsBefore).toBeGreaterThan(25);
      expect(absVySum / sampleCount).toBeGreaterThan(70);
      expect(leftwardCount / sampleCount).toBeGreaterThan(0.10);
    }
  });

  it('keeps ion vibration amplitude and speed strictly coupled to P = I²R with zero freezing', () => {
    const cold = createDrudeWorld(42, { currentA: 0, resistanceOhm: 2 });
    advanceSeconds(cold, 2, { currentA: 0, resistanceOhm: 2 });
    const coldActive = cold.ions.filter((ion) => ion.active);
    const coldRmsDisp = Math.sqrt(
      coldActive.reduce((s, ion) => s + ion.ux * ion.ux + ion.uy * ion.uy, 0) / coldActive.length,
    );

    const hot = createDrudeWorld(42, { currentA: 4.5, resistanceOhm: 8 });
    advanceSeconds(hot, 60, { currentA: 4.5, resistanceOhm: 8 });
    const hotActive = hot.ions.filter((ion) => ion.active);

    let totalMotion = 0;
    let rmsSum = 0;
    const sampleSteps = 30;
    for (let s = 0; s < sampleSteps; s += 1) {
      const prev = hotActive.map((ion) => ({ x: ion.ux, y: ion.uy }));
      stepDrudeWorld(hot, 1 / 60, { currentA: 4.5, resistanceOhm: 8 });
      let stepMotion = 0;
      let dispSq = 0;
      for (let i = 0; i < hotActive.length; i += 1) {
        const ion = hotActive[i]!;
        stepMotion += Math.hypot(ion.ux - prev[i]!.x, ion.uy - prev[i]!.y);
        dispSq += ion.ux * ion.ux + ion.uy * ion.uy;
      }
      totalMotion += stepMotion / hotActive.length;
      rmsSum += Math.sqrt(dispSq / hotActive.length);
    }

    expect(hot.heatLevel).toBeGreaterThan(0.9);
    expect(rmsSum / sampleSteps).toBeGreaterThan(coldRmsDisp * 6);
    expect(totalMotion).toBeGreaterThan(50);
  });

  it('synchronizes power, heatLevel, diameter and electron bounds immediately when adjusted while paused', () => {
    const world = createDrudeWorld(42, { currentA: 5, resistanceOhm: 10 });
    advanceSeconds(world, 2, { currentA: 5, resistanceOhm: 10 });
    expect(world.heatLevel).toBeGreaterThan(0.95);
    expect(world.channelHeight).toBeLessThan(300);

    // Simulate paused slider drag to (I = 0 A, R = 1 Ω)
    syncDrudeVisualParams(world, { currentA: 0, resistanceOhm: 1 });
    expect(world.powerW).toBe(0);
    expect(world.heatLevel).toBe(0);
    expect(world.channelHeight).toBeCloseTo(DRUDE_MAX_CHANNEL_HEIGHT, 1);
    expect(world.activeElectronCount).toBe(DRUDE_MAX_ELECTRON_COUNT);
    for (let i = 0; i < world.activeElectronCount; i += 1) {
      const e = world.electrons[i]!;
      expect(e.y).toBeGreaterThanOrEqual(world.innerTop);
      expect(e.y).toBeLessThanOrEqual(world.innerBottom);
    }
  });

  it('propagates elastic acoustic-phonon recoil from an impacted ion to its nearest lattice neighbors', () => {
    const world = createDrudeWorld(42, { currentA: 0, resistanceOhm: 1 });
    const targetIdx = world.ions.findIndex(
      (ion) => ion.active && ion.neighbors.filter((nIdx) => world.ions[nIdx]!.active).length >= 4,
    );
    expect(targetIdx).toBeGreaterThanOrEqual(0);
    for (const ion of world.ions) {
      ion.impUx = 0;
      ion.impUy = 0;
      ion.impVx = 0;
      ion.impVy = 0;
    }
    // Park all electrons stationary near the top-left wall so zero electron collisions occur during the phonon pulse test
    for (const e of world.electrons) {
      e.x = 12;
      e.y = world.innerTop + 12;
      e.vx = 0;
      e.vy = 0;
    }
    const center = world.ions[targetIdx]!;
    center.impVx = 240;

    stepDrudeWorld(world, 0.04, { currentA: 0, resistanceOhm: 1 });

    expect(world.collisionCount).toBe(0);
    const activeNeighbors = center.neighbors.map((idx) => world.ions[idx]!).filter((n) => n.active);
    const maxNeighborRecoil = Math.max(
      ...activeNeighbors.map((n) => Math.hypot(n.impUx, n.impUy)),
    );
    expect(maxNeighborRecoil).toBeGreaterThan(0.05);
  });

  it('keeps lattice neighbor adjacency and subsequent dynamics strictly invariant across 50 syncDrudeVisualParams calls', () => {
    const baseline = createDrudeWorld(42, { currentA: 3, resistanceOhm: 4 });
    const synced = createDrudeWorld(42, { currentA: 3, resistanceOhm: 4 });
    const initialTotalNeighbors = baseline.ions.reduce((sum, ion) => sum + ion.neighbors.length, 0);

    for (let i = 0; i < 50; i += 1) {
      syncDrudeVisualParams(synced, { currentA: 3, resistanceOhm: 4 });
    }
    const afterTotalNeighbors = synced.ions.reduce((sum, ion) => sum + ion.neighbors.length, 0);
    expect(afterTotalNeighbors).toBe(initialTotalNeighbors);
    for (let i = 0; i < baseline.ions.length; i += 1) {
      expect(synced.ions[i]!.neighbors).toEqual(baseline.ions[i]!.neighbors);
    }

    advanceSeconds(baseline, 2, { currentA: 3, resistanceOhm: 4 });
    advanceSeconds(synced, 2, { currentA: 3, resistanceOhm: 4 });
    expect(synced.collisionCount).toBe(baseline.collisionCount);
    expect(synced.meanDriftVx).toBeCloseTo(baseline.meanDriftVx, 8);
    expect(synced.ions[0]!.ux).toBeCloseTo(baseline.ions[0]!.ux, 8);
    expect(synced.electrons[0]!.x).toBeCloseTo(baseline.electrons[0]!.x, 8);
  });

  it('keeps mean drift strictly below random thermal speed with visible rebounds even at max power (5 A, 10 Ω)', () => {
    const world = createDrudeWorld(42, { currentA: 5, resistanceOhm: 10 });
    advanceSeconds(world, 3, { currentA: 5, resistanceOhm: 10 });

    let absVySum = 0;
    let leftwardCount = 0;
    let totalSamples = 0;
    for (let i = 0; i < 180; i += 1) {
      stepDrudeWorld(world, 1 / 60, { currentA: 5, resistanceOhm: 10 });
      for (let eIdx = 0; eIdx < world.activeElectronCount; eIdx += 1) {
        const e = world.electrons[eIdx]!;
        absVySum += Math.abs(e.vy);
        if (e.vx < 0) leftwardCount += 1;
        totalSamples += 1;
      }
    }

    const thermal = electronThermalSpeed(world.heatLevel);
    expect(world.meanDriftVx).toBeGreaterThan(60);
    expect(world.meanDriftVx).toBeLessThan(thermal);
    expect(absVySum / totalSamples).toBeGreaterThan(80);
    expect(leftwardCount / totalSamples).toBeGreaterThan(0.08);
  });

  it('preserves 2x playback time progression across 60 / 30 / 20 FPS without double-clamping', () => {
    const params = { currentA: 2, resistanceOhm: 4 };
    const results: number[] = [];
    for (const fps of [60, 30, 20]) {
      const world = createDrudeWorld(42, { currentA: 0, resistanceOhm: 4 });
      const frames = fps * 1; // 1 s wall-clock at 2x = 2 s model time
      for (let i = 0; i < frames; i += 1) {
        stepDrudeWorld(world, Math.min(1 / fps, 0.05) * 2, params);
      }
      // At 2 s model time (tau = 0.15 s), heatLevel is essentially converged and ion phase advances identically
      results.push(world.ions[0]!.phase);
    }
    const angDiff = (a: number, b: number) => {
      let d = Math.abs(a - b) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      return d;
    };
    expect(angDiff(results[0]!, results[1]!)).toBeLessThan(1e-4);
    expect(angDiff(results[0]!, results[2]!)).toBeLessThan(1e-4);
  });

  it('shows qualitative upward drift trend with R across a 5-seed average (10–30 s window) while staying below thermal speed', () => {
    const seeds = [1, 7, 42, 123, 2026];
    const measureEnsembleMean = (currentA: number, resistanceOhm: number) => {
      let ensembleSum = 0;
      let thermal = 0;
      for (const seed of seeds) {
        const world = createDrudeWorld(seed, { currentA, resistanceOhm });
        let sum = 0;
        let count = 0;
        for (let f = 0; f < 1800; f += 1) {
          stepDrudeWorld(world, 1 / 60, { currentA, resistanceOhm });
          if (f >= 600) {
            sum += world.meanDriftVx;
            count += 1;
          }
        }
        ensembleSum += sum / count;
        thermal = electronThermalSpeed(world.heatLevel);
      }
      return { meanDrift: ensembleSum / seeds.length, thermal };
    };

    // High current (I = 5 A): 5-seed ensemble rises cleanly across R = 2 -> 4 -> 6 -> 8 -> 10 Ω
    const hi2 = measureEnsembleMean(5, 2);
    const hi4 = measureEnsembleMean(5, 4);
    const hi6 = measureEnsembleMean(5, 6);
    const hi8 = measureEnsembleMean(5, 8);
    const hi10 = measureEnsembleMean(5, 10);
    expect(hi4.meanDrift).toBeGreaterThan(hi2.meanDrift);
    expect(hi6.meanDrift).toBeGreaterThan(hi4.meanDrift);
    expect(hi8.meanDrift).toBeGreaterThan(hi6.meanDrift);
    expect(hi10.meanDrift).toBeGreaterThan(hi8.meanDrift);
    expect(hi10.meanDrift).toBeLessThan(hi10.thermal);

    // Moderate current (I = 2 A): clear overall upward trend with bounded discrete-lattice ripple
    const lo1 = measureEnsembleMean(2, 1);
    const lo4 = measureEnsembleMean(2, 4);
    const lo8 = measureEnsembleMean(2, 8);
    const lo10 = measureEnsembleMean(2, 10);
    expect(lo4.meanDrift).toBeGreaterThan(lo1.meanDrift * 1.4);
    expect(lo8.meanDrift).toBeGreaterThan(lo4.meanDrift);
    expect(lo10.meanDrift).toBeGreaterThan(lo8.meanDrift * 0.94);
    expect(lo10.meanDrift).toBeGreaterThan(lo1.meanDrift * 2.0);
  }, 15_000);
});
