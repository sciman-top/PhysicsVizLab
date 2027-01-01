import { describe, expect, it } from 'vitest';
import {
  buildPresetQueryString,
  readMergedUrlParams,
  readUrlBoolean,
  readUrlEnum,
  readUrlNumber,
} from './urlPresets';

describe('urlPresets — classroom host query/hash parameterization', () => {
  it('merges hash and search params with search taking precedence', () => {
    const params = readMergedUrlParams('?u=15&rays=0', '#scene=convex-lens&u=25&f=10');
    expect(params.get('scene')).toBe('convex-lens');
    expect(params.get('f')).toBe('10');
    expect(params.get('u')).toBe('15');
    expect(params.get('rays')).toBe('0');
  });

  it('clamps, snaps, and guards invalid numeric inputs', () => {
    const params = readMergedUrlParams('?u=999&f=bad&I=2.34&neg=-5', '');
    expect(readUrlNumber(params, 'u', 25, { min: 4, max: 42, step: 0.5 })).toBe(42);
    expect(readUrlNumber(params, 'f', 10, { min: 8, max: 12, step: 2 })).toBe(10);
    expect(readUrlNumber(params, 'I', 1.5, { min: 0, max: 5, step: 0.1 })).toBe(2.3);
    expect(readUrlNumber(params, 'neg', 1, { min: 0, max: 1, step: 0.01 })).toBe(0);
    expect(readUrlNumber(params, 'missing', 12, { min: 0, max: 20 })).toBe(12);
    const tinyParams = readMergedUrlParams('?eps=0.00000034', '');
    expect(readUrlNumber(tinyParams, 'eps', 0, { min: 0, max: 1, step: 1e-7 })).toBeCloseTo(3e-7, 12);
  });

  it('validates enums and booleans strictly without throwing on unknown values', () => {
    const params = readMergedUrlParams('?mode=path&bad=hack&a=1&b=false&c=maybe', '');
    expect(readUrlEnum(params, 'mode', ['structure', 'path'] as const, 'structure')).toBe('path');
    expect(readUrlEnum(params, 'bad', ['structure', 'path'] as const, 'structure')).toBe('structure');
    expect(readUrlBoolean(params, 'a', false)).toBe(true);
    expect(readUrlBoolean(params, 'b', true)).toBe(false);
    expect(readUrlBoolean(params, 'c', true)).toBe(true);
  });

  it('builds deterministic compact query strings for PPT / whiteboard links', () => {
    expect(buildPresetQueryString({ scene: 'joule', I: 3, R: 4, tracer: true, skip: null }))
      .toBe('scene=joule&I=3&R=4&tracer=1');
  });
});
