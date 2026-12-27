import type { ReactNode } from 'react';
import { analyticCoCDiameterCm } from '../../domain/optics/apertureIntegration';
import { DEFAULT_LENS_RADIUS_CM } from '../../domain/optics/presets';
import { summarizeParaxialImage } from '../../domain/optics/regimeSummary';
import type { ParaxialImageSolution } from '../../domain/optics/thinLens3d';
import { Formula, Op, Unit, Var } from '../../ui/PhysMath';

/** A circle of confusion up to this diameter (cm) still reads as a sharp image from the back row. */
const SHARP_COC_CM = 0.3;

/** Below the warning pill "实像超出光具座（v = … cm）", which owns the top-left corner while it is shown. */
const TOP_BELOW_WARNING_PX = 64;

export interface RegimeStatusBadgeProps {
  readonly paraxial: ParaxialImageSolution;
  readonly screenDistanceCm: number;
  readonly screenRemoved: boolean;
  readonly collimatedParallel: boolean;
  /** The rule sentence follows the "显示像" overlay: a predict-first lesson can hide it and keep the readings. */
  readonly showConclusion: boolean;
  readonly belowWarning: boolean;
}

/**
 * Mode A top-left readout: the rule-table sentence for the current object distance, the image distance
 * and magnification it implies, and whether the screen actually sits on the image plane.
 */
export function RegimeStatusBadge(props: RegimeStatusBadgeProps) {
  const { paraxial, screenDistanceCm, screenRemoved, collimatedParallel, showConclusion, belowWarning } = props;
  const summary = summarizeParaxialImage(paraxial);
  const u = paraxial.objectDistanceCm;
  const v = paraxial.imageDistanceCm;
  const m = paraxial.signedMagnification;
  // Collimated light arrives from infinity: it converges at the rear focal point, v = f.
  const imageDistCm = collimatedParallel ? paraxial.focalLengthCm : v;
  const outOfBench = paraxial.isOutOfBenchRange && v !== null;

  let conclusion: ReactNode = null;
  if (collimatedParallel) {
    conclusion = '平行光（物在无穷远）· 会聚于焦点 F′';
  } else if (showConclusion) {
    const words = summary.orientation === null ? summary.kind : `${summary.orientation} ${summary.size} ${summary.kind}`;
    conclusion = `${summary.relation} · ${words}${summary.application ? ` · ${summary.application}` : ''}`;
  }

  let readings: ReactNode;
  if (collimatedParallel) {
    readings = (
      <Formula>
        <Var>v</Var>
        <Op>=</Op>
        <Var>f</Var>
        <Op>=</Op>
        {paraxial.focalLengthCm.toFixed(1)}
        <Unit>cm</Unit>
      </Formula>
    );
  } else if (v === null || m === null) {
    readings = (
      <>
        物距{' '}
        <Formula>
          <Var>u</Var>
          <Op>=</Op>
          <Var>f</Var>
          <Op>=</Op>
          {u.toFixed(1)}
          <Unit>cm</Unit>
        </Formula>{' '}
        · <Formula><Var>v</Var> → ∞</Formula>
      </>
    );
  } else {
    readings = (
      <>
        物距{' '}
        <Formula>
          <Var>u</Var>
          <Op>=</Op>
          {u.toFixed(1)}
          <Unit>cm</Unit>
        </Formula>{' '}
        · 像距{' '}
        <Formula>
          <Var>v</Var>
          <Op>=</Op>
          {Math.abs(v).toFixed(1)}
          <Unit>cm</Unit>
        </Formula>
        {v < 0 ? '（物像同侧）' : ''} · 放大率{' '}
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

  let focusLine: ReactNode = null;
  let focusColor = '#e2e8f0';
  if (!screenRemoved) {
    if (paraxial.imageType === 'none' && !collimatedParallel) {
      focusLine = '光屏上只有光斑 · 不成像';
    } else if (paraxial.imageType === 'virtual') {
      focusLine = '光屏接收不到虚像 · 只有一片模糊光斑';
    } else if (imageDistCm !== null && !outOfBench) {
      const offsetCm = Math.abs(screenDistanceCm - imageDistCm);
      const cocCm = analyticCoCDiameterCm(DEFAULT_LENS_RADIUS_CM, screenDistanceCm, imageDistCm);
      if (cocCm <= SHARP_COC_CM) {
        focusLine = '光屏在像面 · 像清晰';
        focusColor = '#bbf7d0';
      } else {
        focusLine = (
          <>
            光屏偏离像面 <Formula>{offsetCm.toFixed(1)}<Unit>cm</Unit></Formula> · 像模糊
          </>
        );
        focusColor = '#fde68a';
      }
    }
  }

  return (
    <div
      data-testid="convex-lens-regime-badge"
      style={{
        position: 'absolute',
        top: belowWarning ? TOP_BELOW_WARNING_PX : 18,
        left: 22,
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
        zIndex: 10,
        backdropFilter: 'blur(8px)',
      }}
    >
      {conclusion !== null && (
        <div style={{ fontSize: 20, fontWeight: 700, color: '#f8fafc' }}>{conclusion}</div>
      )}
      <div style={{ fontSize: 19, fontWeight: 600 }}>{readings}</div>
      {focusLine !== null && (
        <div style={{ fontSize: 19, fontWeight: 600, color: focusColor }}>{focusLine}</div>
      )}
    </div>
  );
}
