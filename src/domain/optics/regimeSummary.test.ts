import { describe, expect, it } from 'vitest';
import { STANDARD_REGIME_PRESETS } from './presets.ts';
import { summarizeParaxialImage } from './regimeSummary.ts';
import { solveThinLensParaxial } from './thinLens3d.ts';

const summaryAt = (u: number, f = 10) => summarizeParaxialImage(solveThinLensParaxial(f, u));

describe('regimeSummary — junior-high rule table (truth table from the textbook)', () => {
  it('REG-01: the five rows of the rule table', () => {
    expect(summaryAt(30)).toEqual({
      relation: 'u > 2f',
      orientation: '倒立',
      size: '缩小',
      kind: '实像',
      application: '照相机',
    });
    expect(summaryAt(20)).toEqual({
      relation: 'u = 2f',
      orientation: '倒立',
      size: '等大',
      kind: '实像',
      application: null,
    });
    expect(summaryAt(15)).toEqual({
      relation: 'f < u < 2f',
      orientation: '倒立',
      size: '放大',
      kind: '实像',
      application: '投影仪',
    });
    expect(summaryAt(10)).toEqual({
      relation: 'u = f',
      orientation: null,
      size: null,
      kind: '不成像',
      application: null,
    });
    expect(summaryAt(6)).toEqual({
      relation: 'u < f',
      orientation: '正立',
      size: '放大',
      kind: '虚像',
      application: '放大镜',
    });
  });

  it('REG-02: boundaries flip exactly at u = 2f and at u = f for other focal lengths', () => {
    expect(summaryAt(12, 6)).toMatchObject({ relation: 'u = 2f', size: '等大' });
    expect(summaryAt(12.5, 6)).toMatchObject({ relation: 'u > 2f', size: '缩小' });
    expect(summaryAt(11.5, 6)).toMatchObject({ relation: 'f < u < 2f', size: '放大' });
    expect(summaryAt(5.5, 6)).toMatchObject({ relation: 'u < f', orientation: '正立', kind: '虚像' });
  });

  it('REG-03: orientation follows the sign of m and size follows |m|, for every integer object distance', () => {
    for (let f = 5; f <= 20; f += 1) {
      for (let u = 2; u <= 50; u += 1) {
        const solution = solveThinLensParaxial(f, u);
        const summary = summarizeParaxialImage(solution);
        const m = solution.signedMagnification;
        if (m === null) {
          expect(summary.kind).toBe('不成像');
          continue;
        }
        expect(summary.orientation).toBe(m < 0 ? '倒立' : '正立');
        expect(summary.kind).toBe(m < 0 ? '实像' : '虚像');
        expect(summary.size).toBe(Math.abs(m) === 1 ? '等大' : Math.abs(m) < 1 ? '缩小' : '放大');
        // Real images are inverted and virtual images upright; a virtual image of this lens is always magnified.
        if (summary.kind === '实像') expect(m).toBeLessThan(0);
        if (summary.kind === '虚像') expect(Math.abs(m)).toBeGreaterThan(1);
      }
    }
  });

  it('REG-04: the words agree with the wording stored in the standard regime presets', () => {
    for (const preset of STANDARD_REGIME_PRESETS) {
      const summary = summarizeParaxialImage(
        solveThinLensParaxial(preset.focalLengthCm, preset.objectDistanceCm),
      );
      const words = `${summary.orientation ?? ''}${summary.size ?? ''}${summary.kind}`;
      expect(preset.label).toContain(words);
      expect(preset.label.startsWith(summary.relation)).toBe(true);
      if (summary.application !== null) expect(preset.application).toBe(summary.application);
    }
  });

  it('REG-05: u = 2f regime tolerance never contradicts size label (no u = 2f + 缩小/放大)', () => {
    for (const delta of [-5e-8, 0, 5e-8]) {
      const near2f = solveThinLensParaxial(10, 20 + delta);
      expect(near2f.regime).toBe('u_eq_2f');
      expect(summarizeParaxialImage(near2f)).toMatchObject({ relation: 'u = 2f', size: '等大' });
    }
  });
});
