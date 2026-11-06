import type { RheostatConnection } from './rheostat';

/**
 * Ideal two-terminal circuit model for the six rheostat terminal pairs.
 *
 * A and B are the resistor-wire ends. P is the slider contact on that wire.
 * C and D are the ends of the low-resistance rod, joined by the slider contact.
 * With only the two selected terminals connected to a source, each pair forms
 * one series path. The model therefore agrees with calculateRheostat while
 * adding voltage, current direction, rod loss, and an explicit C+D short state.
 *
 * An additional external jumper can create a parallel circuit, but that is a
 * different wiring topology and must not be silently mixed into these six pairs.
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
export const DEFAULT_SUPPLY_V = 6;
export const DEFAULT_NOMINAL_CURRENT_A = 2;

const CONNECTIONS: readonly RheostatConnection[] = ['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'];

function validate(
  terminalConnection: RheostatConnection,
  sliderP: number,
  rMaxOhm: number,
  rodResistanceOhm: number,
  supplyVoltageV: number,
  nominalCurrentA: number,
) {
  if (!CONNECTIONS.includes(terminalConnection)) throw new Error(`Unsupported connection: ${terminalConnection}`);
  if (!Number.isFinite(sliderP) || sliderP < 0 || sliderP > 1) throw new RangeError('sliderP must be within [0, 1]');
  if (!Number.isFinite(rMaxOhm) || rMaxOhm < 0) throw new RangeError('rMaxOhm must be non-negative');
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
  const ap = sliderP * rMaxOhm;
  const pb = (1 - sliderP) * rMaxOhm;
  const isAc = terminalConnection === 'A+C' || terminalConnection === 'A+D';
  const isBc = terminalConnection === 'B+C' || terminalConnection === 'B+D';
  const isAb = terminalConnection === 'A+B';
  const isCd = terminalConnection === 'C+D';
  const activeWireSegment = isAc ? 'AP' : isBc ? 'BP' : isAb ? 'AB' : 'NONE';
  const wireResistanceOhm = isAc ? ap : isBc ? pb : isAb ? rMaxOhm : 0;
  // The rod is in the circuit only when the selected terminal pair forces
  // current through it: the four slider-dependent pairs route P -> C/D through
  // the rod, and C+D is the rod alone. A+B is a pure wire loop (A -> wire -> B)
  // and must not pick up rod resistance; the earlier
  // `isCd || activeWireSegment !== 'NONE'` test wrongly matched A+B (AB segment)
  // and reported 20.025 ohm instead of Rmax.
  const rodInCircuit = isAc || isBc || isCd;
  const totalResistanceOhm = wireResistanceOhm + (rodInCircuit ? rodResistanceOhm : 0);
  const shortCircuit = isCd;
  const currentA = shortCircuit || totalResistanceOhm === 0 ? null : supplyVoltageV / totalResistanceOhm;
  const overCurrent = shortCircuit || (currentA !== null && currentA > nominalCurrentA);
  const path: RheostatCircuitState['path'] = isCd
    ? ['C', 'D']
    : isAb ? ['A', 'B']
      : [isBc ? 'B' : 'A', 'P', terminalConnection.endsWith('D') ? 'D' : 'C'];

  return {
    modelId: 'terminal-pair-v1',
    terminalConnection,
    sliderP,
    rMaxOhm,
    rodResistanceOhm,
    supplyVoltageV,
    nominalCurrentA,
    path,
    activeWireSegment,
    wireResistanceOhm,
    totalResistanceOhm,
    currentA,
    overCurrent,
    shortCircuit,
  };
}
