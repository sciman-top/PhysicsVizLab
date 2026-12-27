/**
 * Junior-high rule-table summary of a paraxial thin-lens solution (《凸透镜成像》规律表).
 *
 * Every word is derived from the same domain solution that drives the screen image and the rays, so the
 * on-screen rule can never drift from the physics. The applications are the three rows of the textbook
 * table that name one (照相机 / 投影仪 / 放大镜); u = 2f and u = f have no textbook application.
 *
 * Pure domain module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { STANDARD_REGIME_PRESETS } from './presets.ts';
import type { ParaxialImageSolution } from './thinLens3d.ts';

type Regime = ParaxialImageSolution['regime'];

const RELATION_LABEL: Record<Regime, string> = {
  u_gt_2f: 'u > 2f',
  u_eq_2f: 'u = 2f',
  f_lt_u_lt_2f: 'f < u < 2f',
  u_eq_f: 'u = f',
  u_lt_f: 'u < f',
};

const TEXTBOOK_APPLICATION_REGIMES: ReadonlySet<Regime> = new Set<Regime>(['u_gt_2f', 'f_lt_u_lt_2f', 'u_lt_f']);

export interface RegimeSummary {
  /** Object-distance relation shown in the rule table's first column. */
  readonly relation: string;
  readonly orientation: '倒立' | '正立' | null;
  readonly size: '缩小' | '等大' | '放大' | null;
  readonly kind: '实像' | '虚像' | '不成像';
  /** Textbook application of this row, or null when the table names none. */
  readonly application: string | null;
}

export function summarizeParaxialImage(solution: ParaxialImageSolution): RegimeSummary {
  const { regime, imageType, signedMagnification: m } = solution;
  const relation = RELATION_LABEL[regime];
  if (imageType === 'none' || m === null) {
    return { relation, orientation: null, size: null, kind: '不成像', application: null };
  }
  const absM = Math.abs(m);
  const preset = STANDARD_REGIME_PRESETS.find((p) => p.id === regime);
  // Derive '等大' directly from solution.regime === 'u_eq_2f' so relation & size share SINGULARITY_EPS_CM (1e-7)
  const size: RegimeSummary['size'] = regime === 'u_eq_2f' ? '等大' : absM < 1 ? '缩小' : '放大';
  return {
    relation,
    orientation: m < 0 ? '倒立' : '正立',
    size,
    kind: imageType === 'real' ? '实像' : '虚像',
    application: TEXTBOOK_APPLICATION_REGIMES.has(regime) ? (preset?.application ?? null) : null,
  };
}
