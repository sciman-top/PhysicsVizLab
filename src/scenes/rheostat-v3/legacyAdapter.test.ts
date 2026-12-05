import { describe, expect, it } from 'vitest';
import { calculateRheostat } from '../../domain/rheostat';
import {
  ASSEMBLY_STEPS,
  EQUIV_QUAD_CODES,
  FOUR_CONN_QUAD_CODES,
  PATH_SPEEDS,
  V3_MODES,
  evaluateLegacyConn,
  getAnalysisCopy,
  getConnAdapter,
  type LegacyConnCode,
} from './legacyAdapter';

describe('rheostat V3 legacyAdapter (single physics source contract)', () => {
  it('locks frozen 6 modes, 8 assembly steps, 8 path speeds, and both quad families', () => {
    expect(V3_MODES.map((m) => m.label)).toEqual(['结构', '组装', '电流路径', '电阻变化', '等效', '四种接法']);
    expect(ASSEMBLY_STEPS).toHaveLength(8);
    expect(PATH_SPEEDS).toHaveLength(8);
    expect(EQUIV_QUAD_CODES).toEqual(['AD', 'CA', 'BC', 'DB']);
    expect(FOUR_CONN_QUAD_CODES).toEqual(['AD', 'BC', 'AB', 'CD']);
  });

  const cases: Array<[LegacyConnCode, 'A+D' | 'A+C' | 'B+C' | 'B+D' | 'A+B' | 'C+D', boolean]> = [
    ['AD', 'A+D', false],
    ['CA', 'A+C', true],
    ['BC', 'B+C', false],
    ['DB', 'B+D', true],
    ['AB', 'A+B', false],
    ['DC', 'C+D', true],
    ['CD', 'C+D', false],
  ];

  it.each(cases)('maps %s -> %s (reverse=%s) with exact domain resistance at p=0, 0.5, 1', (code, canonical, rev) => {
    const info = getConnAdapter(code);
    expect(info.canonical).toBe(canonical);
    expect(info.reversePath).toBe(rev);

    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      const adapted = evaluateLegacyConn(code, p);
      const direct = calculateRheostat(canonical, p, 20);
      expect(adapted.state.effectiveResistanceOhm).toBeCloseTo(direct.effectiveResistanceOhm, 10);
      expect(adapted.state.activeSegment).toBe(direct.activeSegment);
      expect(adapted.state.rightwardEffect).toBe(direct.rightwardEffect);
    }
  });

  it('produces explicit classroom analysis copy including slider-ineffective notices for AB and CD/DC', () => {
    expect(getAnalysisCopy('AD', 0.5).cardValue).toBe('AP: 10.0 Ω');
    expect(getAnalysisCopy('BC', 0.25).cardValue).toBe('BP: 15.0 Ω');
    expect(getAnalysisCopy('AB', 0.3).cardValue).toContain('20.0 Ω');
    expect(getAnalysisCopy('AB', 0.3).cardValue).toContain('滑片无效');
    expect(getAnalysisCopy('DC', 0.7).cardValue).toContain('0.0 Ω');
    expect(getAnalysisCopy('DC', 0.7).cardValue).toContain('滑片无效');
  });
});
