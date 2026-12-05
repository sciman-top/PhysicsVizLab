import {
  calculateRheostat,
  rheostatTopology,
  validateRheostatInputs,
  type RheostatConnection,
} from './rheostat';

/**
 * Ideal two-terminal circuit model for the six rheostat terminal pairs.
 *
 * A and B are the resistor-wire ends. P is the slider contact on that wire.
 * C and D are the ends of the low-resistance rod, joined by the slider contact.
 * With only the two selected terminals connected to a source, each pair forms
 * one series path.
 *
 * An additional external jumper can create a parallel circuit, but that is a
 * different wiring topology and must not be silently mixed into these six pairs.
 *
 * This module used to carry its own copy of the terminal-pair topology
 * (`isAc` / `isBc` / `ap` / `pb` / `path`) next to `calculateRheostat`. The two
 * copies agreed numerically, but "the wiring model is implemented once"
 * (docs/02) was only true by coincidence: any edit to one left the other
 * describing a different circuit. It now reads `rheostatTopology()` and
 * `calculateRheostat()` and adds only what a powered circuit needs — voltage,
 * current, per-path resistance breakdown and the explicit short state.
 */
export type RheostatCircuitState = {
  modelId: 'terminal-pair-v1';
  terminalConnection: RheostatConnection;
  sliderP: number;
  rMaxOhm: number;
  rodResistanceOhm: number;
  supplyVoltageV: number;
  nominalCurrentA: number;
  path: Array<'A' | 'B' | 'P' | 'C' | 'D'>;
  activeWireSegment: 'AP' | 'BP' | 'AB' | 'NONE';
  wireResistanceOhm: number;
  totalResistanceOhm: number;
  currentA: number | null;
  overCurrent: boolean;
  shortCircuit: boolean;
};

export const DEFAULT_ROD_OHM = 0.025;
const DEFAULT_SUPPLY_V = 6;
const DEFAULT_NOMINAL_CURRENT_A = 2;

function validate(
  terminalConnection: RheostatConnection,
  sliderP: number,
  rMaxOhm: number,
  rodResistanceOhm: number,
  supplyVoltageV: number,
  nominalCurrentA: number,
): void {
  validateRheostatInputs(terminalConnection, sliderP, rMaxOhm);
  if (!Number.isFinite(rodResistanceOhm) || rodResistanceOhm < 0) throw new RangeError('rodResistanceOhm must be non-negative');
  if (!Number.isFinite(supplyVoltageV) || supplyVoltageV < 0) throw new RangeError('supplyVoltageV must be non-negative');
  if (!Number.isFinite(nominalCurrentA) || nominalCurrentA <= 0) throw new RangeError('nominalCurrentA must be positive');
}

export function evaluateRheostatCircuit(
  terminalConnection: RheostatConnection,
  sliderP: number,
  rMaxOhm: number,
  rodResistanceOhm = DEFAULT_ROD_OHM,
  supplyVoltageV = DEFAULT_SUPPLY_V,
  nominalCurrentA = DEFAULT_NOMINAL_CURRENT_A,
): RheostatCircuitState {
  validate(terminalConnection, sliderP, rMaxOhm, rodResistanceOhm, supplyVoltageV, nominalCurrentA);
  const topology = rheostatTopology(terminalConnection);
  const ideal = calculateRheostat(terminalConnection, sliderP, rMaxOhm);
  const isCd = topology.activeSegment === 'NONE';
  const wireResistanceOhm = ideal.effectiveResistanceOhm;
  // The rod is in the circuit only when the selected terminal pair forces
  // current through it: the four slider-dependent pairs route P -> C/D through
  // the rod, and C+D is the rod alone. A+B is a pure wire loop (A -> wire -> B)
  // and must not pick up rod resistance (ADR-018).
  const totalResistanceOhm = wireResistanceOhm + (topology.rodInCircuit ? rodResistanceOhm : 0);
  const shortCircuit = isCd;
  const currentA = shortCircuit || totalResistanceOhm === 0 ? null : supplyVoltageV / totalResistanceOhm;
  const overCurrent = shortCircuit || (currentA !== null && currentA > nominalCurrentA);

  return {
    modelId: 'terminal-pair-v1',
    terminalConnection,
    sliderP,
    rMaxOhm,
    rodResistanceOhm,
    supplyVoltageV,
    nominalCurrentA,
    path: topology.path,
    activeWireSegment: topology.activeSegment,
    wireResistanceOhm,
    totalResistanceOhm,
    currentA,
    overCurrent,
    shortCircuit,
  };
}

/**
 * Classroom series-bulb circuit model powered by two 1.5V AA cells (U = 3.0 V)
 * in series with a standard junior-high 2.5V / 0.3A incandescent bulb (R_L ≈ 8.333 Ω)
 * and the sliding rheostat.
 *
 * Uses strict Ohm's law I = U / (R_L + R_eff + r_rod) and Joule power P_L = I² R_L,
 * plus the physical tungsten visible-incandescence threshold (Draper point): when R_eff
 * is large (e.g. >= 15 Ω including A+B at 20 Ω), real current still flows (I > 0) but
 * filament power falls below the visible-glow threshold so the bulb stays visually dark.
 */
export const DEFAULT_CLASSROOM_BULB_SUPPLY_V = 3.0;
export const DEFAULT_CLASSROOM_BULB_OHM = 2.5 / 0.3; // 8.333... Ω (2.5V, 0.3A)
/** Below ~13% of max power (R_eff >= ~14.8 Ω), filament temperature stays below visible glow. */
export const BULB_VISIBLE_POWER_THRESHOLD = 0.13;

export type RheostatBulbCircuitState = {
  terminalConnection: RheostatConnection;
  activeWireSegment: 'AP' | 'BP' | 'AB' | 'NONE';
  wireResistanceOhm: number;
  bulbResistanceOhm: number;
  totalResistanceOhm: number;
  supplyVoltageV: number;
  currentA: number;
  bulbVoltageV: number;
  bulbPowerW: number;
  maxBulbPowerW: number;
  /** Visible luminous intensity in [0, 1]; 0 below incandescent Draper-point threshold. */
  brightness: number;
};

export function evaluateRheostatBulbCircuit(
  terminalConnection: RheostatConnection,
  sliderP: number,
  rMaxOhm: number,
  supplyVoltageV = DEFAULT_CLASSROOM_BULB_SUPPLY_V,
  bulbResistanceOhm = DEFAULT_CLASSROOM_BULB_OHM,
  rodResistanceOhm = DEFAULT_ROD_OHM,
): RheostatBulbCircuitState {
  validateRheostatInputs(terminalConnection, sliderP, rMaxOhm);
  if (!Number.isFinite(supplyVoltageV) || supplyVoltageV <= 0) {
    throw new RangeError('supplyVoltageV must be positive');
  }
  if (!Number.isFinite(bulbResistanceOhm) || bulbResistanceOhm <= 0) {
    throw new RangeError('bulbResistanceOhm must be positive');
  }
  if (!Number.isFinite(rodResistanceOhm) || rodResistanceOhm < 0) {
    throw new RangeError('rodResistanceOhm must be non-negative');
  }

  const topology = rheostatTopology(terminalConnection);
  const ideal = calculateRheostat(terminalConnection, sliderP, rMaxOhm);
  const wireResistanceOhm = ideal.effectiveResistanceOhm;
  const rodLoss = topology.rodInCircuit ? rodResistanceOhm : 0;
  const totalResistanceOhm = bulbResistanceOhm + wireResistanceOhm + rodLoss;

  const currentA = supplyVoltageV / totalResistanceOhm;
  const bulbVoltageV = currentA * bulbResistanceOhm;
  const bulbPowerW = currentA * currentA * bulbResistanceOhm;

  const maxCurrentA = supplyVoltageV / (bulbResistanceOhm + rodResistanceOhm);
  const maxBulbPowerW = maxCurrentA * maxCurrentA * bulbResistanceOhm;
  const powerRatio = Math.max(0, Math.min(1, bulbPowerW / maxBulbPowerW));

  // Real incandescent bulb remains visually unlit when power is below Draper visible threshold
  const brightness = powerRatio <= BULB_VISIBLE_POWER_THRESHOLD
    ? 0
    : Math.pow((powerRatio - BULB_VISIBLE_POWER_THRESHOLD) / (1 - BULB_VISIBLE_POWER_THRESHOLD), 0.62);

  return {
    terminalConnection,
    activeWireSegment: topology.activeSegment,
    wireResistanceOhm,
    bulbResistanceOhm,
    totalResistanceOhm,
    supplyVoltageV,
    currentA,
    bulbVoltageV,
    bulbPowerW,
    maxBulbPowerW,
    brightness,
  };
}
