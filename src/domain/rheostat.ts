export const RHEOSTAT_CONNECTIONS = ['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'] as const;
export type RheostatConnection = (typeof RHEOSTAT_CONNECTIONS)[number];
export type ActiveSegment = 'AP' | 'BP' | 'AB' | 'NONE';

/**
 * Which series path a terminal pair closes, and how the ideal resistance
 * depends on the slider position.
 *
 * This record is the single topology source. `calculateRheostat` and
 * `evaluateRheostatCircuit` both read it; neither re-derives `p·R` or
 * `(1−p)·R` on its own. Before it existed the two modules each carried their
 * own `isAc` / `isBc` / `ap` / `pb` derivation, so "one physics implementation"
 * (docs/02) was true of the formulas but not of the wiring topology.
 */
type ConnectionTopology = {
  activeSegment: ActiveSegment;
  /** Fraction of `rMaxOhm` in the circuit at slider position `p`. */
  ratio: (p: number) => number;
  rightwardEffect: 'increase' | 'decrease' | 'unchanged';
  /** True when the current is forced through the low-resistance rod. */
  rodInCircuit: boolean;
};

const TOPOLOGY: Record<RheostatConnection, ConnectionTopology> = {
  'A+C': { activeSegment: 'AP', ratio: (p) => p, rightwardEffect: 'increase', rodInCircuit: true },
  'A+D': { activeSegment: 'AP', ratio: (p) => p, rightwardEffect: 'increase', rodInCircuit: true },
  'B+C': { activeSegment: 'BP', ratio: (p) => 1 - p, rightwardEffect: 'decrease', rodInCircuit: true },
  'B+D': { activeSegment: 'BP', ratio: (p) => 1 - p, rightwardEffect: 'decrease', rodInCircuit: true },
  // A+B is a pure wire loop: the whole winding is always in circuit and the
  // slider changes nothing, so the rod must stay out (ADR-018).
  'A+B': { activeSegment: 'AB', ratio: () => 1, rightwardEffect: 'unchanged', rodInCircuit: false },
  'C+D': { activeSegment: 'NONE', ratio: () => 0, rightwardEffect: 'unchanged', rodInCircuit: true },
};

export type RheostatTopologyInfo = {
  connection: RheostatConnection;
  activeSegment: ActiveSegment;
  rightwardEffect: 'increase' | 'decrease' | 'unchanged';
  rodInCircuit: boolean;
  /** Terminal order along the closed loop, starting at the supplying terminal. */
  path: Array<'A' | 'B' | 'P' | 'C' | 'D'>;
};

export function rheostatTopology(connection: RheostatConnection): RheostatTopologyInfo {
  const topology = TOPOLOGY[connection];
  if (!topology) throw new Error(`Unsupported connection: ${connection}`);
  const path: RheostatTopologyInfo['path'] = connection === 'C+D'
    ? ['C', 'D']
    : connection === 'A+B'
      ? ['A', 'B']
      : [connection.startsWith('B') ? 'B' : 'A', 'P', connection.endsWith('D') ? 'D' : 'C'];
  return {
    connection,
    activeSegment: topology.activeSegment,
    rightwardEffect: topology.rightwardEffect,
    rodInCircuit: topology.rodInCircuit,
    path,
  };
}

export type RheostatState = {
  connection: RheostatConnection;
  sliderP: number;
  rMaxOhm: number;
  effectiveResistanceOhm: number;
  activeSegment: ActiveSegment;
  rightwardEffect: 'increase' | 'decrease' | 'unchanged';
};

export function validateRheostatInputs(connection: RheostatConnection, sliderP: number, rMaxOhm: number): void {
  if (!Object.hasOwn(TOPOLOGY, connection)) throw new Error(`Unsupported connection: ${connection}`);
  if (!Number.isFinite(sliderP) || sliderP < 0 || sliderP > 1) throw new RangeError('sliderP must be within [0, 1]');
  if (!Number.isFinite(rMaxOhm) || rMaxOhm < 0) throw new RangeError('rMaxOhm must be non-negative');
}

export function calculateRheostat(connection: RheostatConnection, sliderP: number, rMaxOhm: number): RheostatState {
  validateRheostatInputs(connection, sliderP, rMaxOhm);
  const { activeSegment, rightwardEffect } = rheostatTopology(connection);
  const { ratio } = TOPOLOGY[connection];
  return {
    connection, sliderP, rMaxOhm,
    effectiveResistanceOhm: ratio(sliderP) * rMaxOhm,
    activeSegment,
    rightwardEffect,
  };
}

/**
 * Standard physical parameters of school laboratory sliding rheostats (J2354 standard).
 */
export const STANDARD_RHEOSTAT_PHYSICAL_CONFIG = {
  wireTurns: 34,
  coilLen: 12.0,
  cylinderRadius: 2.4,
  wireRadius: 0.125,
  effectiveRadius: 2.525, // cylinderRadius + wireRadius
  rodHeight: 4.10,
  yScratch: 0.18,
} as const;

/**
 * Calculates the normalized helix phase uContact where the slider contact tongue
 * touches the front-side insulation scratch track (y = yScratch, z > 0).
 *
 * In standard laboratory rheostats, the insulation paint is scraped along a single
 * horizontal track on the front side of the coil at y = yScratch (≈ 0.18),
 * revealing the nickel-chromium alloy underneath. The rear side retains complete insulation.
 *
 * @param sliderP Normalized slider position in [0, 1]
 * @param turns Number of helix wire turns (default 34)
 * @param effectiveRadius Cylinder radius + wire radius (default 2.525)
 * @param yScratch Height offset of the front scraped track (default 0.18)
 * @returns Normalized helix phase uContact in [0, 1] where the slider touches the front scratch
 */
export function getSliderContactHelixU(
  sliderP: number,
  turns: number = STANDARD_RHEOSTAT_PHYSICAL_CONFIG.wireTurns,
  effectiveRadius: number = STANDARD_RHEOSTAT_PHYSICAL_CONFIG.effectiveRadius,
  yScratch: number = STANDARD_RHEOSTAT_PHYSICAL_CONFIG.yScratch,
): number {
  if (!Number.isFinite(turns) || turns <= 0) throw new RangeError('turns must be positive');
  const clampedP = Math.max(0, Math.min(1, Number.isFinite(sliderP) ? sliderP : 0));
  const phiScratch = Math.acos(-yScratch / effectiveRadius);
  const fracTurn = phiScratch / (Math.PI * 2);
  const exactK = Math.max(0, Math.min(turns - 1, Math.round(clampedP * turns - fracTurn)));
  const uContact = (exactK + fracTurn) / turns;
  return Math.max(0.005, Math.min(0.995, uContact));
}
