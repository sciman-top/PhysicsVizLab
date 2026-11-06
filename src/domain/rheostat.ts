export type RheostatConnection = 'A+C' | 'A+D' | 'B+C' | 'B+D' | 'A+B' | 'C+D';
export type ActiveSegment = 'AP' | 'BP' | 'AB' | 'NONE';

export type RheostatState = {
  connection: RheostatConnection;
  sliderP: number;
  rMaxOhm: number;
  effectiveResistanceOhm: number;
  activeSegment: ActiveSegment;
  rightwardEffect: 'increase' | 'decrease' | 'unchanged';
};

const CONNECTIONS: readonly RheostatConnection[] = ['A+C', 'A+D', 'B+C', 'B+D', 'A+B', 'C+D'];

export function calculateRheostat(connection: RheostatConnection, sliderP: number, rMaxOhm: number): RheostatState {
  if (!CONNECTIONS.includes(connection)) throw new Error(`Unsupported connection: ${connection}`);
  if (!Number.isFinite(sliderP) || sliderP < 0 || sliderP > 1) throw new RangeError('sliderP must be within [0, 1]');
  if (!Number.isFinite(rMaxOhm) || rMaxOhm < 0) throw new RangeError('rMaxOhm must be non-negative');
  const ap = connection === 'A+C' || connection === 'A+D';
  const bp = connection === 'B+C' || connection === 'B+D';
  const activeSegment: ActiveSegment = ap ? 'AP' : bp ? 'BP' : connection === 'A+B' ? 'AB' : 'NONE';
  const ratio = ap ? sliderP : bp ? 1 - sliderP : connection === 'A+B' ? 1 : 0;
  return {
    connection, sliderP, rMaxOhm,
    effectiveResistanceOhm: ratio * rMaxOhm,
    activeSegment,
    rightwardEffect: ap ? 'increase' : bp ? 'decrease' : 'unchanged',
  };
}
