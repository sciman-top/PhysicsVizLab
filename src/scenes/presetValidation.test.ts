import { describe, expect, it } from 'vitest';
import { presetBoolean, presetEnum, presetNumber, presetPositions, validatePreset } from './presetValidation';

describe('imported parameter presets', () => {
  const rules = { current: presetNumber(0, 5), mode: presetEnum(['basic', 'commutator']), playing: presetBoolean, positions: presetPositions };
  it('rejects out-of-range, nonfinite, wrong-type and unknown enum values before applying a patch', () => {
    for (const patch of [{ current: 100 }, { current: NaN }, { current: '2' }, { mode: 'bad' }, { playing: 1 }, { positions: [0, 0, 2, 0] }]) {
      expect(() => validatePreset(patch, rules)).toThrow('Invalid preset parameter');
    }
  });
  it('allows partial, bounded parameters and copies of four-position presets', () => {
    expect(() => validatePreset({ current: 5, mode: 'basic', positions: [0, 0.2, 0.5, 1] }, rules)).not.toThrow();
    expect(() => validatePreset({}, rules)).not.toThrow();
  });
});
