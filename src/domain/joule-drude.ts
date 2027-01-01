/**
 * 2D Drude–Einstein microscopic simulation core for Joule's Law (P = I²R)
 * with variable cylindrical conductor cross-section (R = ρL/S => D ∝ 1/√R).
 *
 * Pure domain module (zero DOM/Canvas/React imports).
 *
 * Physical design:
 *  1. Resistance R is carried directly by conductor cross-section S ∝ 1/R
 *     (cylindrical diameter / visible chamber height D(R) = D_max / √R) of a
 *     uniform metal material (constant lattice spacing, constant ion radius,
 *     constant free-electron volume density n).
 *  2. Current continuity I = n e S v_d means that at fixed I, narrowing the
 *     wire (increasing R) increases current density J = I/S and electric field
 *     E = ρJ ∝ I·R, driving electrons harder through the narrower channel with
 *     more energetic ion impacts.
 *  3. Positive-ion thermal vibration (amplitude & frequency) and thermal colour
 *     represent instantaneous Joule heating power P = I²R directly (brief ~0.15 s
 *     visual smoothing, zero multi-second lag, zero time dependence).
 *  4. An 11°-oriented hexagonal close-packed metal lattice has vertical column
 *     step 28.2 px < collision diameter 68.4 px, mathematically eliminating open
 *     horizontal corridors so every sharp rebound occurs visibly on an ion
 *     surface or conductor wall (zero mid-air ghost scattering).
 */

import { stepFirstOrderRelaxation } from './dynamics';

export const DRUDE_LOGICAL_WIDTH = 1920;
export const DRUDE_LOGICAL_HEIGHT = 1080;
export const DRUDE_CENTER_Y = DRUDE_LOGICAL_HEIGHT * 0.5;
export const DRUDE_WALL_HEIGHT = 56;
export const DRUDE_MAX_CHANNEL_HEIGHT = 860;

export const DRUDE_LATTICE_SPACING = 148;
export const DRUDE_LATTICE_TILT_RAD = (11 * Math.PI) / 180;
export const DRUDE_ION_RADIUS = 28;
/** Constant natural angular frequency of the harmonic crystal lattice (~4.14 Hz). */
export const DRUDE_ION_NATURAL_OMEGA = 26;
export const DRUDE_MAX_ELECTRON_COUNT = 48;
export const DRUDE_MIN_ELECTRON_COUNT = 16;
export const DRUDE_ELECTRON_RADIUS = 6.2;

export const DRUDE_CURRENT_MIN = 0;
export const DRUDE_CURRENT_MAX = 5;
export const DRUDE_CURRENT_DEFAULT = 1.5;

export const DRUDE_RESISTANCE_MIN = 1;
export const DRUDE_RESISTANCE_MAX = 10;
export const DRUDE_RESISTANCE_DEFAULT = 2;

const MAX_SIM_DT = 0.25;
const SUBSTEP_DT = 1 / 180;
const TRACER_SAMPLE_INTERVAL = 0.024;
const TRACER_MAX_AGE = 1.65;
const MAX_SPARKS = 52;

export type DrudeParams = {
  currentA: number;
  resistanceOhm: number;
};

export type DrudeIon = {
  baseX: number;
  baseY: number;
  /** Total displacement from equilibrium lattice site (thermal + impact). */
  ux: number;
  uy: number;
  /** Impact-induced damped harmonic displacement and velocity. */
  impUx: number;
  impUy: number;
  impVx: number;
  impVy: number;
  /** Snapshot of impact displacement before coupled lattice force pass (zero-GC). */
  prevImpUx: number;
  prevImpUy: number;
  /** Precomputed indices of nearest-neighbor lattice ions (acoustic phonon coupling). */
  neighbors: number[];
  /** Monotonically integrated thermal oscillator phases (never t * omega(t)). */
  phase: number;
  phase2: number;
  /** 0–1 excitation flash triggered by real electron impacts. */
  flash: number;
  /** True when this lattice site sits inside the current conductor cross-section. */
  active: boolean;
  /** Smooth 0–1 visual opacity for seamless emergence/retraction when dragging R. */
  opacity: number;
};

export type DrudeElectron = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speedJitter: number;
};

export type DrudeSpark = {
  x: number;
  y: number;
  life: number;
  intensity: number;
};

export type DrudeTrailPoint = {
  x: number;
  y: number;
  age: number;
  /** True when the electron wrapped across the periodic horizontal boundary. */
  breakBefore: boolean;
};

export type DrudeWorld = {
  /** Current electric current I (amperes) for direction/polarity cues. */
  currentA: number;
  /** Target perceptual heat level in [0, 1], determined strictly by P = I²R. */
  targetHeatLevel: number;
  /** Smoothed perceptual heat level in [0, 1] (~0.15 s follow for fluid UI drags). */
  heatLevel: number;
  /** Instantaneous Joule heating power P = I²R in watts. */
  powerW: number;
  /** Constant physical ion radius for the uniform conductor material. */
  ionRadius: number;
  /** Current inner vertical diameter D(R) of the cylindrical conductor (px). */
  channelHeight: number;
  /** Current inner top/bottom boundaries derived from channelHeight. */
  innerTop: number;
  innerBottom: number;
  /** Number of active free electrons matching constant material density n. */
  activeElectronCount: number;
  /** Cumulative electron-ion collisions since initialisation/reset. */
  collisionCount: number;
  /** Smoothed mean horizontal drift velocity of active electrons (logical px/s). */
  meanDriftVx: number;
  ions: DrudeIon[];
  electrons: DrudeElectron[];
  sparks: DrudeSpark[];
  tracerTrail: DrudeTrailPoint[];
  /** Internal PRNG state (mulberry32). */
  rngState: number;
  /** Accumulator for tracer sampling. */
  tracerAccum: number;
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? max : min;
  return Math.min(max, Math.max(min, value));
}

function nextRandom(world: DrudeWorld): number {
  world.rngState = (world.rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(world.rngState ^ (world.rngState >>> 15), 1 | world.rngState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Exact cylindrical wire diameter law: R = ρL / S = 4ρL / (πD²) => D ∝ 1/√R.
 * At R = 1 Ω, D = 860 px; at R = 4 Ω, D = 430 px (half diameter, 1/4 area);
 * at R = 10 Ω, D = 272 px (slim glowing resistor wire with ~2 ion rows).
 */
export function channelHeightForResistance(resistanceOhm: number): number {
  const r = clamp(resistanceOhm, DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX);
  return DRUDE_MAX_CHANNEL_HEIGHT / Math.sqrt(r);
}

/** Active free-electron count proportional to cross-section height (constant density n). */
export function activeElectronsForChannelHeight(channelHeight: number): number {
  const ratio = clamp(channelHeight / DRUDE_MAX_CHANNEL_HEIGHT, 0, 1);
  return clamp(Math.round(DRUDE_MAX_ELECTRON_COUNT * ratio), DRUDE_MIN_ELECTRON_COUNT, DRUDE_MAX_ELECTRON_COUNT);
}

/**
 * Direct steady-state mapping from Joule heating power P = I²R (watts) to
 * perceptual thermal intensity in [0, 1].
 */
export function heatLevelForPower(powerW: number): number {
  const p = Math.max(0, powerW);
  if (p === 0) return 0;
  return clamp(1 - Math.exp(-Math.pow(p / 24, 0.78)), 0, 1);
}

/** Base thermal speed of electrons in logical px/s as a function of heatLevel. */
export function electronThermalSpeed(heatLevel: number): number {
  return 215 + 85 * clamp(heatLevel, 0, 1);
}

const ION_WALL_PAD = DRUDE_ION_RADIUS + 20; // > ionRadius (28) + maxDisp (18.5) = 46.5, zero wall clip

function updateActiveIons(world: DrudeWorld, dt: number): void {
  const minY = world.innerTop + ION_WALL_PAD;
  const maxY = world.innerBottom - ION_WALL_PAD;
  const fadeRate = dt > 0 ? Math.min(1, dt * 14) : 1;
  for (const ion of world.ions) {
    ion.active = ion.baseY >= minY && ion.baseY <= maxY;
    const targetOpacity = ion.active ? 1 : 0;
    ion.opacity += (targetOpacity - ion.opacity) * fadeRate;
    if (ion.opacity < 0.01) ion.opacity = 0;
    else if (ion.opacity > 0.99) ion.opacity = 1;
  }
}

function scatterElectronInChamber(world: DrudeWorld, e: DrudeElectron): void {
  const minClearDist = world.ionRadius + DRUDE_ELECTRON_RADIUS + 6;
  const marginY = DRUDE_ELECTRON_RADIUS + 14;
  const spanY = Math.max(10, world.channelHeight - marginY * 2);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const cx = nextRandom(world) * DRUDE_LOGICAL_WIDTH;
    const cy = world.innerTop + marginY + nextRandom(world) * spanY;
    let clear = true;
    for (const ion of world.ions) {
      if (!ion.active) continue;
      const dx = cx - (ion.baseX + ion.ux);
      const dy = cy - (ion.baseY + ion.uy);
      if (dx * dx + dy * dy < minClearDist * minClearDist) {
        clear = false;
        break;
      }
    }
    if (clear) {
      e.x = cx;
      e.y = cy;
      return;
    }
  }
  e.y = clamp(e.y, world.innerTop + marginY, world.innerBottom - marginY);
}

export function createDrudeWorld(
  seed = 42,
  initialParams: DrudeParams = {
    currentA: DRUDE_CURRENT_DEFAULT,
    resistanceOhm: DRUDE_RESISTANCE_DEFAULT,
  },
): DrudeWorld {
  const currentA = clamp(initialParams.currentA, DRUDE_CURRENT_MIN, DRUDE_CURRENT_MAX);
  const resistanceOhm = clamp(initialParams.resistanceOhm, DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX);
  const initialPowerW = currentA * currentA * resistanceOhm;
  const initialHeat = heatLevelForPower(initialPowerW);
  const initialHeight = channelHeightForResistance(resistanceOhm);
  const innerTop = DRUDE_CENTER_Y - initialHeight * 0.5;
  const innerBottom = DRUDE_CENTER_Y + initialHeight * 0.5;

  const world: DrudeWorld = {
    currentA,
    targetHeatLevel: initialHeat,
    heatLevel: initialHeat,
    powerW: initialPowerW,
    ionRadius: DRUDE_ION_RADIUS,
    channelHeight: initialHeight,
    innerTop,
    innerBottom,
    activeElectronCount: activeElectronsForChannelHeight(initialHeight),
    collisionCount: 0,
    meanDriftVx: 0,
    ions: [],
    electrons: [],
    sparks: [],
    tracerTrail: [],
    rngState: (seed | 0) || 42,
    tracerAccum: 0,
  };

  // Pre-build uniform 11°-tilted hexagonal metal lattice across the full R=1 Ω envelope.
  // Narrowing the wire via R smoothly activates/deactivates outer lattice sites without
  // distorting crystal spacing or ion size (same conductor material).
  const cx = DRUDE_LOGICAL_WIDTH * 0.5;
  const cy = DRUDE_CENTER_Y;
  const cosT = Math.cos(DRUDE_LATTICE_TILT_RAD);
  const sinT = Math.sin(DRUDE_LATTICE_TILT_RAD);
  const e1x = DRUDE_LATTICE_SPACING * cosT;
  const e1y = DRUDE_LATTICE_SPACING * sinT;
  const cos60 = Math.cos(DRUDE_LATTICE_TILT_RAD + Math.PI / 3);
  const sin60 = Math.sin(DRUDE_LATTICE_TILT_RAD + Math.PI / 3);
  const e2x = DRUDE_LATTICE_SPACING * cos60;
  const e2y = DRUDE_LATTICE_SPACING * sin60;

  const fullTop = cy - DRUDE_MAX_CHANNEL_HEIGHT * 0.5;
  const fullBottom = cy + DRUDE_MAX_CHANNEL_HEIGHT * 0.5;
  const minX = 64;
  const maxX = DRUDE_LOGICAL_WIDTH - 64;
  const minY = fullTop + ION_WALL_PAD;
  const maxY = fullBottom - ION_WALL_PAD;

  for (let m = -12; m <= 12; m += 1) {
    for (let n = -12; n <= 12; n += 1) {
      const baseX = cx + m * e1x + n * e2x;
      const baseY = cy + m * e1y + n * e2y;
      if (baseX < minX || baseX > maxX || baseY < minY || baseY > maxY) continue;
      world.ions.push({
        baseX,
        baseY,
        ux: 0,
        uy: 0,
        impUx: 0,
        impUy: 0,
        impVx: 0,
        impVy: 0,
        prevImpUx: 0,
        prevImpUy: 0,
        neighbors: [],
        phase: nextRandom(world) * Math.PI * 2,
        phase2: nextRandom(world) * Math.PI * 2,
        flash: 0,
        active: false,
        opacity: 0,
      });
    }
  }
  // Precompute 6-way nearest-neighbor indices in the hexagonal lattice so electron
  // impact impulses propagate realistic acoustic phonon ripples across neighboring ions.
  const neighborMaxDistSq = (DRUDE_LATTICE_SPACING * 1.16) ** 2;
  for (let i = 0; i < world.ions.length; i += 1) {
    const a = world.ions[i]!;
    for (let j = i + 1; j < world.ions.length; j += 1) {
      const b = world.ions[j]!;
      const dx = a.baseX - b.baseX;
      const dy = a.baseY - b.baseY;
      if (dx * dx + dy * dy <= neighborMaxDistSq) {
        a.neighbors.push(j);
        b.neighbors.push(i);
      }
    }
  }
  updateActiveIons(world, 0);

  const baseSpeed = electronThermalSpeed(initialHeat);
  const minClearDist = world.ionRadius + DRUDE_ELECTRON_RADIUS + 6;
  const marginY = DRUDE_ELECTRON_RADIUS + 14;

  for (let idx = 0; idx < DRUDE_MAX_ELECTRON_COUNT; idx += 1) {
    let x = DRUDE_LOGICAL_WIDTH * 0.25;
    let y = cy;

    for (let attempt = 0; attempt < 28; attempt += 1) {
      const candidateX = idx === 0 && attempt === 0
        ? DRUDE_LOGICAL_WIDTH * 0.28
        : nextRandom(world) * DRUDE_LOGICAL_WIDTH;
      const candidateY = idx === 0 && attempt === 0
        ? cy
        : innerTop + marginY + nextRandom(world) * Math.max(10, initialHeight - marginY * 2);

      let clear = true;
      for (const ion of world.ions) {
        if (!ion.active) continue;
        const dx = candidateX - ion.baseX;
        const dy = candidateY - ion.baseY;
        if (dx * dx + dy * dy < minClearDist * minClearDist) {
          clear = false;
          break;
        }
      }
      if (clear) {
        x = candidateX;
        y = candidateY;
        break;
      }
    }

    const angle = nextRandom(world) * Math.PI * 2;
    const speedJitter = 0.86 + nextRandom(world) * 0.28;
    const speed = baseSpeed * speedJitter;
    world.electrons.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speedJitter,
    });
  }

  const tracer = world.electrons[0];
  if (tracer) {
    world.tracerTrail.push({ x: tracer.x, y: tracer.y, age: 0, breakBefore: true });
  }

  return world;
}

function stepSubstep(world: DrudeWorld, dt: number, currentA: number, resistanceOhm: number): void {
  // Instantaneous Joule heating power P = I²R drives steady-state visual thermal amplitude
  const powerW = currentA * currentA * resistanceOhm;
  world.currentA = currentA;
  world.powerW = powerW;
  world.targetHeatLevel = heatLevelForPower(powerW);
  world.heatLevel = stepFirstOrderRelaxation(world.heatLevel, world.targetHeatLevel, 1 / 6.5, dt);

  // Smoothly resize conductor cross-section D(R) = D_max / √R
  const targetHeight = channelHeightForResistance(resistanceOhm);
  world.channelHeight = stepFirstOrderRelaxation(world.channelHeight, targetHeight, 0.1, dt);
  world.innerTop = DRUDE_CENTER_Y - world.channelHeight * 0.5;
  world.innerBottom = DRUDE_CENTER_Y + world.channelHeight * 0.5;
  const prevActiveCount = world.activeElectronCount;
  world.activeElectronCount = activeElectronsForChannelHeight(world.channelHeight);
  updateActiveIons(world, dt);

  if (world.activeElectronCount > prevActiveCount) {
    for (let eIdx = prevActiveCount; eIdx < world.activeElectronCount; eIdx += 1) {
      const e = world.electrons[eIdx];
      if (e) scatterElectronInChamber(world, e);
    }
  }

  const ionRadius = world.ionRadius;
  const minDist = ionRadius + DRUDE_ELECTRON_RADIUS;
  const minDistSq = minDist * minDist;

  // 1. Positive ions: harmonic lattice vibrates at a constant natural frequency
  //    (omega_0 = sqrt(k/m)); heating increases oscillation amplitude & max speed,
  //    superposed with damped harmonic recoil from real excess-energy electron impacts.
  const heat = world.heatLevel;
  const omega = DRUDE_ION_NATURAL_OMEGA;
  const thermalAmp = ionRadius * (0.03 + 0.50 * Math.pow(heat, 1.02));
  const impOmegaSq = 28 * 28;
  const impGamma = 10.5;
  const phononCouplingK = 128;
  const maxDisp = 18.5;
  const maxDispSq = maxDisp * maxDisp;

  // Snapshot impact displacements before computing symmetric nearest-neighbor phonon forces
  for (const ion of world.ions) {
    ion.prevImpUx = ion.active ? ion.impUx : 0;
    ion.prevImpUy = ion.active ? ion.impUy : 0;
  }

  for (const ion of world.ions) {
    ion.phase = (ion.phase + omega * dt) % (Math.PI * 2);
    ion.phase2 = (ion.phase2 + omega * 1.43 * dt) % (Math.PI * 2);

    if (!ion.active) {
      if (ion.opacity > 0.01) {
        const damp = Math.exp(-dt * 12);
        ion.ux *= damp;
        ion.uy *= damp;
        ion.impUx *= damp;
        ion.impUy *= damp;
        ion.impVx *= damp;
        ion.impVy *= damp;
        ion.flash = Math.max(0, ion.flash - dt * 6);
      } else {
        ion.ux = 0;
        ion.uy = 0;
        ion.impUx = 0;
        ion.impUy = 0;
        ion.impVx = 0;
        ion.impVy = 0;
        ion.flash = 0;
      }
      continue;
    }

    const thUx = (Math.sin(ion.phase) * 0.72 + Math.cos(ion.phase2) * 0.28) * thermalAmp;
    const thUy = (Math.cos(ion.phase + 0.8) * 0.72 + Math.sin(ion.phase2 + 0.5) * 0.28) * thermalAmp;

    // Nearest-neighbor elastic spring coupling (acoustic phonon wave propagation)
    let coupleFx = 0;
    let coupleFy = 0;
    const curPrevX = ion.prevImpUx;
    const curPrevY = ion.prevImpUy;
    for (let nIdx = 0; nIdx < ion.neighbors.length; nIdx += 1) {
      const nb = world.ions[ion.neighbors[nIdx]!]!;
      if (!nb.active) continue;
      coupleFx += nb.prevImpUx - curPrevX;
      coupleFy += nb.prevImpUy - curPrevY;
    }

    const impAx = -impOmegaSq * curPrevX - impGamma * ion.impVx + phononCouplingK * coupleFx;
    const impAy = -impOmegaSq * curPrevY - impGamma * ion.impVy + phononCouplingK * coupleFy;
    // Symplectic Euler update preserves coupled harmonic lattice stability
    ion.impVx += impAx * dt;
    ion.impVy += impAy * dt;
    ion.impUx += ion.impVx * dt;
    ion.impUy += ion.impVy * dt;

    let ux = thUx + ion.impUx;
    let uy = thUy + ion.impUy;
    const dispSq = ux * ux + uy * uy;
    if (dispSq > maxDispSq) {
      const scale = maxDisp / Math.sqrt(dispSq);
      ux *= scale;
      uy *= scale;
      ion.impUx *= 0.75;
      ion.impUy *= 0.75;
    }
    ion.ux = ux;
    ion.uy = uy;

    if (ion.flash > 0) {
      ion.flash = Math.max(0, ion.flash - dt * 4.6);
    }
  }

  // 2. Free electrons: E = ρJ = ρ(I/S) => electric field & drift speed increase as
  //    current I rises OR as wire narrows (R rises at constant I = n e S v_d).
  const baseThermalSpeed = electronThermalSpeed(heat);
  // Visual scaling of E via (D_max / D)^1.85 (with D ∝ R^-0.5) plus gentle saturation
  // keeps qualitative drift growth visible as the wire narrows while keeping drift strictly
  // below random thermal speed so high-power trajectories retain clear Drude scattering.
  const narrowBoost = Math.pow(DRUDE_MAX_CHANNEL_HEIGHT / Math.max(120, world.channelHeight), 1.85);
  // Compensate finite-width discrete hexagonal lattice row-drop aliasing (e.g. R = 8 vs 10 Ω
  // sharing 17 active ions in narrower height) so the effective scattering mean free path
  // approximates a uniform metal crystal and time-averaged drift trends upward with R.
  let activeIonCount = 0;
  for (let i = 0; i < world.ions.length; i += 1) {
    if (world.ions[i]!.active) activeIonCount += 1;
  }
  const refIonLinearDensity = 71 / DRUDE_MAX_CHANNEL_HEIGHT;
  const curIonLinearDensity = activeIonCount / Math.max(120, world.channelHeight);
  const latticeDensityFactor = clamp(Math.pow(curIonLinearDensity / refIonLinearDensity, 1.95), 0.35, 1.9);

  const rawField = currentA * narrowBoost;
  const electricAccelX = ((42 * rawField) / (1 + rawField * 0.002)) * latticeDensityFactor;
  const narrowCapRatio = 0.78 + 0.16 * clamp((resistanceOhm - 1) / (DRUDE_RESISTANCE_MAX - 1), 0, 1);
  const maxDriftVx = baseThermalSpeed * narrowCapRatio;
  const topBound = world.innerTop + DRUDE_ELECTRON_RADIUS + 3;
  const bottomBound = world.innerBottom - DRUDE_ELECTRON_RADIUS - 3;

  let vxSum = 0;
  let tracerWrapped = false;
  const activeCount = world.activeElectronCount;

  for (let eIdx = 0; eIdx < activeCount; eIdx += 1) {
    const e = world.electrons[eIdx]!;
    e.vx += electricAccelX * dt;

    // Cap only horizontal vx (never scale vy down, preventing horizontal lane collapse)
    if (e.vx > maxDriftVx) {
      e.vx = maxDriftVx;
    } else if (e.vx < -maxDriftVx) {
      e.vx = -maxDriftVx;
    }

    e.x += e.vx * dt;
    e.y += e.vy * dt;

    // Smooth insulating conductor walls: specularly redirect vy inward into the bulk
    // without artificially damping horizontal drift vx (scattering resistance comes
    // solely from lattice ions, keeping mean drift monotonically increasing as wire narrows).
    if (e.y < topBound) {
      e.y = topBound;
      const minInwardVy = baseThermalSpeed * 0.48;
      e.vy = Math.max(minInwardVy, Math.abs(e.vy) * (0.88 + nextRandom(world) * 0.24));
    } else if (e.y > bottomBound) {
      e.y = bottomBound;
      const minInwardVy = baseThermalSpeed * 0.48;
      e.vy = -Math.max(minInwardVy, Math.abs(e.vy) * (0.88 + nextRandom(world) * 0.24));
    }

    // Periodic left/right boundaries (steady-state current continuity)
    if (e.x > DRUDE_LOGICAL_WIDTH + DRUDE_ELECTRON_RADIUS) {
      e.x -= DRUDE_LOGICAL_WIDTH + DRUDE_ELECTRON_RADIUS * 2;
      if (eIdx === 0) tracerWrapped = true;
    } else if (e.x < -DRUDE_ELECTRON_RADIUS) {
      e.x += DRUDE_LOGICAL_WIDTH + DRUDE_ELECTRON_RADIUS * 2;
      if (eIdx === 0) tracerWrapped = true;
    }

    // Real 2D circle-circle collisions with active in-wire lattice positive ions
    for (const ion of world.ions) {
      if (!ion.active) continue;
      const ix = ion.baseX + ion.ux;
      const iy = ion.baseY + ion.uy;
      const dx = e.x - ix;
      const dy = e.y - iy;
      const distSq = dx * dx + dy * dy;
      if (distSq >= minDistSq || distSq < 1e-6) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const ny = dy / dist;

      // Resolve overlap cleanly along surface normal
      e.x = ix + nx * (minDist + 0.5);
      e.y = iy + ny * (minDist + 0.5);

      const relDot = (e.vx - ion.impVx) * nx + (e.vy - ion.impVy) * ny;
      if (relDot < 0) {
        world.collisionCount += 1;
        const preSpeedSq = e.vx * e.vx + e.vy * e.vy;
        const targetSpeed = baseThermalSpeed * e.speedJitter;
        const targetSpeedSq = Math.max(1, targetSpeed * targetSpeed);
        // Normalized excess kinetic energy ΔE_k / E_th gained from the electric field
        // between collisions: drives collision recoil, local ion flash & contact sparks.
        const excessEnergy = Math.max(0, (preSpeedSq - targetSpeedSq) / targetSpeedSq);

        // Isotropic outward hemisphere scattering (rebounds in all directions,
        // including backwards against the electric field).
        const normalAngle = Math.atan2(ny, nx);
        const randSpread = (nextRandom(world) - 0.5) * Math.PI * 0.92;
        const outAngle = normalAngle + randSpread;

        const postSpeed = targetSpeed * (0.86 + nextRandom(world) * 0.28);
        e.vx = Math.cos(outAngle) * postSpeed;
        e.vy = Math.sin(outAngle) * postSpeed;

        // Transfer impulse, flash & sparks strictly from real excess kinetic energy ΔE_k
        // (zero artificial impulse/sparks/flashes at I = 0 thermal equilibrium).
        const energyTransfer = currentA > 0 ? clamp(excessEnergy * 0.62, 0, 1.45) : 0;
        if (currentA > 0) {
          const impulse = 14 + 195 * energyTransfer;
          ion.impVx += -nx * impulse;
          ion.impVy += -ny * impulse;
        }

        if (currentA > 0 && excessEnergy > 0.08) {
          const flashGain = clamp(0.16 + 0.62 * energyTransfer, 0.16, 0.92);
          ion.flash = Math.min(1, ion.flash + flashGain);
          // Subtle acoustic phonon glow ripple to immediate active neighbors on strong impacts
          const neighborFlash = flashGain * 0.22;
          for (let nIdx = 0; nIdx < ion.neighbors.length; nIdx += 1) {
            const nb = world.ions[ion.neighbors[nIdx]!]!;
            if (nb.active) {
              nb.flash = Math.min(1, nb.flash + neighborFlash);
            }
          }

          if (world.sparks.length < MAX_SPARKS) {
            world.sparks.push({
              x: ix + nx * ionRadius,
              y: iy + ny * ionRadius,
              life: 1.0,
              intensity: clamp(0.28 + 0.58 * energyTransfer, 0.28, 1.0),
            });
          }
        }
      }
    }

    vxSum += e.vx;
  }

  // Keep reserve electrons gently clamped inside the current wire so widening the
  // wire later introduces them seamlessly inside the chamber.
  for (let eIdx = activeCount; eIdx < world.electrons.length; eIdx += 1) {
    const e = world.electrons[eIdx]!;
    e.y = clamp(e.y, topBound, bottomBound);
  }

  const instantMeanVx = activeCount > 0 ? vxSum / activeCount : 0;
  world.meanDriftVx += (instantMeanVx - world.meanDriftVx) * Math.min(1, dt * 3.5);

  // 3. Decay collision sparks in-place
  for (let idx = world.sparks.length - 1; idx >= 0; idx -= 1) {
    const spark = world.sparks[idx]!;
    spark.life -= dt * 6.5;
    if (spark.life <= 0) {
      world.sparks.splice(idx, 1);
    }
  }

  // 4. Advance tracer electron trail
  for (const pt of world.tracerTrail) {
    pt.age += dt;
  }
  while (world.tracerTrail.length > 0 && world.tracerTrail[0]!.age > TRACER_MAX_AGE) {
    world.tracerTrail.shift();
  }
  world.tracerAccum += dt;
  const tracer = world.electrons[0];
  if (tracer && (tracerWrapped || world.tracerAccum >= TRACER_SAMPLE_INTERVAL)) {
    world.tracerAccum = 0;
    world.tracerTrail.push({
      x: tracer.x,
      y: tracer.y,
      age: 0,
      breakBefore: tracerWrapped,
    });
  }
}

/**
 * Immediately synchronize visual geometry & thermal state (P = I²R, wire diameter,
 * active ions, electron bounds) when sliders are adjusted while paused.
 */
export function syncDrudeVisualParams(world: DrudeWorld, params: DrudeParams): void {
  const currentA = clamp(params.currentA, DRUDE_CURRENT_MIN, DRUDE_CURRENT_MAX);
  const resistanceOhm = clamp(params.resistanceOhm, DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX);
  const powerW = currentA * currentA * resistanceOhm;
  world.currentA = currentA;
  world.powerW = powerW;
  world.targetHeatLevel = heatLevelForPower(powerW);
  world.heatLevel = world.targetHeatLevel;

  const prevActiveCount = world.activeElectronCount;
  world.channelHeight = channelHeightForResistance(resistanceOhm);
  world.innerTop = DRUDE_CENTER_Y - world.channelHeight * 0.5;
  world.innerBottom = DRUDE_CENTER_Y + world.channelHeight * 0.5;
  world.activeElectronCount = activeElectronsForChannelHeight(world.channelHeight);
  // Nearest-neighbor lattice adjacency is fixed at world creation; never append again here.
  updateActiveIons(world, 0);

  const topBound = world.innerTop + DRUDE_ELECTRON_RADIUS + 3;
  const bottomBound = world.innerBottom - DRUDE_ELECTRON_RADIUS - 3;
  for (let eIdx = 0; eIdx < world.electrons.length; eIdx += 1) {
    const e = world.electrons[eIdx]!;
    if (eIdx >= prevActiveCount && eIdx < world.activeElectronCount) {
      scatterElectronInChamber(world, e);
    } else {
      e.y = clamp(e.y, topBound, bottomBound);
    }
  }
}

/**
 * Advance the Drude simulation by `deltaSeconds` (clamped & subdivided into
 * fixed substeps so 2× playback speed never tunnels through ions).
 */
export function stepDrudeWorld(world: DrudeWorld, deltaSeconds: number, params: DrudeParams): void {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
  const currentA = clamp(params.currentA, DRUDE_CURRENT_MIN, DRUDE_CURRENT_MAX);
  const resistanceOhm = clamp(params.resistanceOhm, DRUDE_RESISTANCE_MIN, DRUDE_RESISTANCE_MAX);

  const clampedDt = Math.min(deltaSeconds, MAX_SIM_DT);
  const substeps = Math.max(1, Math.ceil(clampedDt / SUBSTEP_DT));
  const subDt = clampedDt / substeps;

  for (let step = 0; step < substeps; step += 1) {
    stepSubstep(world, subDt, currentA, resistanceOhm);
  }
}
