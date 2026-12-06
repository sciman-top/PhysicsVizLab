import { describe, expect, it } from 'vitest';
import {
  DRUDE_ION_NATURAL_OMEGA,
  DRUDE_MAX_CHANNEL_HEIGHT,
  DRUDE_MAX_ELECTRON_COUNT,
  activeElectronsForChannelHeight,
  channelHeightForResistance,
  createDrudeWorld,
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
});
