import { describe, expect, it } from 'vitest';
import { calculateRheostat } from './rheostat';

describe('calculateRheostat', () => {
  it.each([
    ['A+C', 0.25, 5, 'AP'], ['A+D', 0.75, 15, 'AP'], ['B+C', 0.25, 15, 'BP'],
    ['B+D', 0.75, 5, 'BP'], ['A+B', 0.5, 20, 'AB'], ['C+D', 0.5, 0, 'NONE'],
  ] as const)('%s at %s gives %s ohm and %s', (connection, p, resistance, segment) => {
    const result = calculateRheostat(connection, p, 20);
    expect(result.effectiveResistanceOhm).toBe(resistance);
    expect(result.activeSegment).toBe(segment);
  });
  it('rejects invalid slider positions and resistance', () => {
    expect(() => calculateRheostat('A+C', -0.1, 20)).toThrow(RangeError);
    expect(() => calculateRheostat('A+C', 0.5, -1)).toThrow(RangeError);
  });
});
