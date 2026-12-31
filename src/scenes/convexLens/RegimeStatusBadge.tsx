import type { ReactNode } from 'react';
import type { SourceKind } from '../../domain/optics/presets';
import { summarizeParaxialImage } from '../../domain/optics/regimeSummary';
import type { ParaxialImageSolution } from '../../domain/optics/thinLens3d';
import { Formula, Op, Var } from '../../ui/PhysMath';

export interface RegimeStatusBadgeProps {
  readonly paraxial: ParaxialImageSolution;
  readonly collimatedParallel: boolean;
  readonly sourceKind?: SourceKind;
  readonly sourceOffsetYCm?: number;
  readonly lensOffsetYCm?: number;
  /** The rule sentence follows the "规律结论" switch: a predict-first lesson can hide it and keep magnification. */
  readonly showConclusion: boolean;
}

/**
 * Concise Mode A top-left readout: rule-table conclusion + magnification |m|.
 * Positioned in normal flex flow inside the top-left overlay column so it stacks naturally below any boundary warning.
 */
export function RegimeStatusBadge(props: RegimeStatusBadgeProps) {
  const {
    paraxial,
    collimatedParallel,
    sourceKind,
    sourceOffsetYCm = 0,
    lensOffsetYCm = 0,
    showConclusion,
  } = props;
  const summary = summarizeParaxialImage(paraxial);
  const isPointSource = !collimatedParallel && sourceKind === 'point-bulb';
  const isPointSourceOnAxis = isPointSource && Math.abs(sourceOffsetYCm - lensOffsetYCm) <= 0.05;
  const m = paraxial.signedMagnification;

  let conclusion: ReactNode = null;
  if (collimatedParallel && showConclusion) {
    conclusion = '平行光（物在无穷远）· 会聚于焦点 F′';
  } else if (isPointSourceOnAxis && showConclusion) {
    if (paraxial.imageType === 'real') {
      conclusion = `${summary.relation} · 出射光线会聚于主光轴（并非平行光）`;
    } else if (paraxial.imageType === 'none') {
      conclusion = 'u = f · 出射光线平行于主光轴';
    } else {
      conclusion = 'u < f · 出射光线仍发散，但向主光轴偏折（会聚作用）';
    }
  } else if (isPointSource && showConclusion) {
    if (paraxial.imageType === 'real') {
      conclusion = `${summary.relation} · 点光源成实像`;
    } else if (paraxial.imageType === 'none') {
      conclusion = 'u = f · 出射光线平行（不成像）';
    } else {
      conclusion = 'u < f · 点光源成虚像';
    }
  } else if (showConclusion) {
    const words = summary.orientation === null ? summary.kind : `${summary.orientation} ${summary.size} ${summary.kind}`;
    conclusion = `${summary.relation} · ${words}${summary.application ? ` · ${summary.application}` : ''}`;
  }

  let magnificationLine: ReactNode = null;
  if (!collimatedParallel && m !== null) {
    magnificationLine = (
      <>
        放大率{' '}
        <Formula>
          <Op>|</Op>
          <Var>m</Var>
          <Op>|</Op>
          <Op>=</Op>
          {Math.abs(m).toFixed(2)}
        </Formula>
      </>
    );
  }

  if (conclusion === null && magnificationLine === null) {
    return null;
  }

  return (
    <div
      data-testid="convex-lens-regime-badge"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        background: 'rgba(15, 23, 42, 0.86)',
        border: '1px solid rgba(56, 189, 248, 0.5)',
        borderRadius: 10,
        padding: '7px 14px',
        color: '#e2e8f0',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        backdropFilter: 'blur(8px)',
      }}
    >
      {conclusion !== null && (
        <div style={{ fontSize: 20, fontWeight: 700, color: '#f8fafc' }}>{conclusion}</div>
      )}
      {magnificationLine !== null && (
        <div style={{ fontSize: 19, fontWeight: 600 }}>{magnificationLine}</div>
      )}
    </div>
  );
}
