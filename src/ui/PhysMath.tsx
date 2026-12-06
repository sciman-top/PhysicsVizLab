import type { ReactNode } from 'react';
import { COLORS } from '../design/tokens';

/**
 * Semantic colour tones for 3Blue1Brown-style formula-to-canvas correspondence.
 * Every tone maps directly to a single source-of-truth token in `src/design/tokens.ts`.
 */
export type PhysTone = 'current' | 'field' | 'force' | 'resistance' | 'heat' | 'electron';

const TONE_COLOR: Record<PhysTone, string> = {
  current: COLORS.vectorI,
  field: COLORS.vectorB,
  force: COLORS.vectorF,
  resistance: COLORS.danger,
  heat: COLORS.ionHot,
  electron: COLORS.electron,
};

function toneStyle(tone?: PhysTone): { color: string } | undefined {
  return tone ? { color: TONE_COLOR[tone] } : undefined;
}

type VarProps = {
  children: ReactNode;
  /** Upright descriptive subscript per GB/T 3102 (e.g. d, eff, L, rod, k). */
  sub?: ReactNode;
  /** Upright exponent or charge superscript (e.g. 2). */
  sup?: ReactNode;
  /** Optional semantic colour matching the same physical quantity on the canvas. */
  tone?: PhysTone;
};

/** Scalar physical quantity / variable in italic mathematical serif (e.g. I, R, P, U, v_d). */
export function Var({ children, sub, sup, tone }: VarProps) {
  return (
    <span className="phys-term" style={toneStyle(tone)} data-phys-tone={tone}>
      <var className="phys-var">{children}</var>
      {sub !== undefined && <sub className="phys-sub">{sub}</sub>}
      {sup !== undefined && <sup className="phys-sup">{sup}</sup>}
    </span>
  );
}

type VecProps = {
  children: ReactNode;
  tone?: PhysTone;
};

/** Vector physical quantity in bold italic mathematical serif (e.g. B, F, E). */
export function Vec({ children, tone }: VecProps) {
  return (
    <var className="phys-vec" style={toneStyle(tone)} data-phys-tone={tone}>
      {children}
    </var>
  );
}

type SymProps = {
  children: ReactNode;
  sup?: ReactNode;
  tone?: PhysTone;
};

/** Upright mathematical/particle/function symbol (e.g. e⁻, Δ, sin). */
export function Sym({ children, sup, tone }: SymProps) {
  return (
    <span className="phys-term" style={toneStyle(tone)} data-phys-tone={tone}>
      <span className="phys-sym">{children}</span>
      {sup !== undefined && <sup className="phys-sup">{sup}</sup>}
    </span>
  );
}

/** Upright SI/measurement unit with thin leading space per GB/T 3100 (e.g. A, V, Ω, W, m/s). */
export function Unit({ children }: { children: ReactNode }) {
  return <span className="phys-unit">{children}</span>;
}

/** Upright mathematical operator with balanced spacing (=, +, −, ×, ∝, ≈, ≥). */
export function Op({ children }: { children: ReactNode }) {
  return <span className="phys-op">{children}</span>;
}

/** Inline textbook formula wrapper preventing awkward mid-equation line breaks. */
export function Formula({ children }: { children: ReactNode }) {
  return <span className="phys-formula">{children}</span>;
}

/** Stacked mathematical fraction (e.g. L/S, Q/t, U/(R_L + R_eff + r_rod)). */
export function Frac({ num, den }: { num: ReactNode; den: ReactNode }) {
  return (
    <span className="phys-frac">
      <span className="phys-frac-num">{num}</span>
      <span className="phys-frac-den">{den}</span>
    </span>
  );
}

/** Mathematical square root with overline bar (e.g. √R). */
export function Sqrt({ children }: { children: ReactNode }) {
  return (
    <span className="phys-sqrt">
      <span className="phys-sqrt-sign" aria-hidden="true">√</span>
      <span className="phys-sqrt-body">{children}</span>
    </span>
  );
}
