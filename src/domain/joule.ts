export type JouleState = {
  timeSeconds: number;
  /** Instantaneous current at `timeSeconds`, not an average. */
  currentA: number;
  /** Instantaneous resistance at `timeSeconds`. */
  resistanceOhm: number;
  energyJ: number;
  /**
   * Progress through the *current* programme, 0–1. Used only for the Q–t trace's
   * vertical scale.
   */
  heatFactor: number;
  /**
   * Absolute heat level, 0–1, normalised against a fixed reference energy rather
   * than against the current programme's total.
   *
   * Why it is separate from `heatFactor`: the ion colour and vibration amplitude
   * encode *how hot the conductor is*. Normalising them per-programme made a
   * comparison frame with Q = 108 J render visibly cooler than the end-of-film
   * frame with Q = 104 J, because 108/216 was "less far along" than 104/104.
   * A pixel that means "amount of heat" must not depend on which programme is
   * running.
   */
  heatLevel: number;
  seed: number;
  particlePhase: number;
  /**
   * Electron drift rate, normalised so that `currentA` ampères give a rate of
   * `currentA`. Drift velocity is proportional to current (j = n e v_d), so a
   * viewer sees the electron stream speed up when I rises — which is the
   * "current is larger" part of Q = I²Rt that the picture must carry.
   */
  driftRate: number;
  /** Distance electrons have drifted by `timeSeconds` (∫ I dt), for trail layout. */
  driftDistance: number;
  /** Instantaneous heating power `P = I²R` at `timeSeconds`, in watts. */
  powerW: number;
  /** Index into `phases` that `timeSeconds` falls in. */
  phaseIndex: number;
  /** Every completed/current phase with its own exact contribution to `energyJ`. */
  phases: JoulePhaseState[];
};

export type JoulePhase = {
  /** Teaching instant at which this phase starts. */
  startSeconds: number;
  /** Inclusive-end instant; the next phase starts here. */
  endSeconds: number;
  currentA: number;
  resistanceOhm: number;
  /** Short human label for the on-screen readout. */
  label: string;
};

export type JoulePhaseState = JoulePhase & {
  /** Energy released inside this phase by the sampled instant (clamped to its span). */
  energyJ: number;
  /** Energy this phase will release in total. */
  fullEnergyJ: number;
  /**
   * Cumulative heat through the END of this phase, `Σ fullEnergyJ` up to and
   * including it. This is the y value the Q–t trace's elbow must plot: the
   * trace's claim is "slope = I²R", and a slope only exists on the *accumulated*
   * curve — plotting a phase's own `fullEnergyJ` there draws 8 → 32 → 64 J,
   * slopes 2 → 6 → 8 W, which contradicts the printed 4×/2× ratios.
   */
  cumulativeFullJ: number;
  /** Elapsed seconds inside this phase at the sampled instant. */
  elapsedSeconds: number;
  /** Heating power in this phase, `I²R`. */
  powerW: number;
};

/**
 * The joule film's parameter programme.
 *
 * Why the current and resistance are *not* constant: `Q = I²Rt` is a statement
 * about three proportionalities, and a film that holds every input fixed while
 * printing the formula teaches none of them — the viewer sees one straight line
 * and has to take the exponents on faith. Each phase below changes exactly one
 * factor, so the slope of Q(t) is the evidence:
 *
 *   ① 0–4 s   I = 1 A, R = 2 Ω  → P = 2 W     (reference slope)
 *   ② 4–8 s   I = 2 A, R = 2 Ω  → P = 8 W     (I×2 ⇒ slope ×4, so Q ∝ I²)
 *   ③ 8–12 s  I = 2 A, R = 4 Ω  → P = 16 W    (R×2 ⇒ slope ×2, so Q ∝ R)
 *
 * Time proportionality is carried by the accumulation itself. Holding one
 * factor at a time is the standard controlled-comparison form of this lesson;
 * changing two at once would make every slope ambiguous.
 *
 * A step (rather than a ramp) is deliberate: the slope discontinuity is
 * unmissable in a 12 s clip, and the frame at any t stays a pure closed-form
 * function of t with no accumulated integration state.
 */
export const JOULE_PHASES: readonly JoulePhase[] = [
  { startSeconds: 0, endSeconds: 4, currentA: 1, resistanceOhm: 2, label: 'I = 1 A, R = 2 Ω' },
  { startSeconds: 4, endSeconds: 8, currentA: 2, resistanceOhm: 2, label: 'I = 2 A, R = 2 Ω' },
  { startSeconds: 8, endSeconds: 12, currentA: 2, resistanceOhm: 4, label: 'I = 2 A, R = 4 Ω' },
];

export const JOULE_DURATION_SECONDS = 12;

/**
 * Heat at which the visual encoding is considered "fully hot".
 *
 * The film's own programme releases 104 J, and the parameter-comparison frame
 * reaches 108 J, so this reference sits just above both. It is a *visual* scale,
 * declared once so that "hotter" always means "more joules" across every frame
 * of the film and every comparison still; it is not a physical constant and
 * carries no claim about real temperature (docs/03 nonInferences).
 */
export const JOULE_VISUAL_FULL_HEAT_J = 112;

function hash(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Locate the phase covering `timeSeconds`. The last phase is inclusive of its
 * end instant so that t = duration still reports a phase instead of falling off
 * the end of the programme.
 */
function phaseAt(phases: readonly JoulePhase[], timeSeconds: number): number {
  for (let index = 0; index < phases.length; index += 1) {
    const phase = phases[index];
    if (!phase) continue;
    const isLast = index === phases.length - 1;
    if (timeSeconds < phase.endSeconds || (isLast && timeSeconds <= phase.endSeconds)) return index;
  }
  return phases.length - 1;
}

function phaseStates(phases: readonly JoulePhase[], timeSeconds: number): JoulePhaseState[] {
  let cumulativeFullJ = 0;
  return phases.map((phase) => {
    const elapsedSeconds = Math.min(Math.max(timeSeconds - phase.startSeconds, 0), phase.endSeconds - phase.startSeconds);
    const powerW = phase.currentA ** 2 * phase.resistanceOhm;
    const fullEnergyJ = powerW * (phase.endSeconds - phase.startSeconds);
    cumulativeFullJ += fullEnergyJ;
    return {
      ...phase,
      elapsedSeconds,
      energyJ: powerW * elapsedSeconds,
      fullEnergyJ,
      cumulativeFullJ,
      powerW,
    };
  });
}

/**
 * Total heat released by `timeSeconds`: the sum of every phase's contribution,
 * each closed form. `Q = Σ Iₖ² Rₖ Δtₖ`.
 */
export function jouleEnergy(phases: readonly JoulePhase[], timeSeconds: number): number {
  return phaseStates(phases, timeSeconds).reduce((total, phase) => total + phase.energyJ, 0);
}

/** Total heat the whole programme releases. */
export function jouleTotalEnergy(phases: readonly JoulePhase[]): number {
  const lastEnd = phases[phases.length - 1]?.endSeconds ?? 0;
  return jouleEnergy(phases, lastEnd);
}

/**
 * Electrons drift further in a stronger current: `∫ I dt` is the shape of that
 * accumulation. Keeping it here means the renderer never re-integrates the
 * programme itself (docs/02: the model is implemented once).
 */
export function jouleDriftDistance(phases: readonly JoulePhase[], timeSeconds: number): number {
  return phaseStates(phases, timeSeconds).reduce(
    (total, phase) => total + phase.currentA * phase.elapsedSeconds,
    0,
  );
}

export type JouleOptions = {
  seed?: number;
  durationSeconds?: number;
  /**
   * Override the programme with a single constant current for the whole
   * duration. Used by parameter-comparison keyframes, where the point is to
   * hold one input fixed and read a number off the formula.
   */
  constantCurrentA?: number;
  /** Resistance used with `constantCurrentA` (ignored otherwise). */
  constantResistanceOhm?: number;
  phases?: readonly JoulePhase[];
  /** Energy that maps to "fully hot" in the picture. Defaults to the film reference. */
  fullHeatEnergyJ?: number;
};

export function evaluateJoule(
  timeSeconds: number,
  options: JouleOptions = {},
): JouleState {
  const {
    seed = 1,
    durationSeconds = JOULE_DURATION_SECONDS,
    constantCurrentA,
    constantResistanceOhm = 2,
    phases: phaseSource = JOULE_PHASES,
    fullHeatEnergyJ = JOULE_VISUAL_FULL_HEAT_J,
  } = options;

  if (!Number.isFinite(timeSeconds) || timeSeconds < 0) throw new RangeError('timeSeconds must be non-negative');
  if (!Number.isFinite(seed)) throw new RangeError('seed must be finite');
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new RangeError('durationSeconds must be positive');
  if (constantCurrentA !== undefined && (!Number.isFinite(constantCurrentA) || constantCurrentA < 0)) {
    throw new RangeError('constantCurrentA must be non-negative');
  }
  if (!Number.isFinite(constantResistanceOhm) || constantResistanceOhm < 0) {
    throw new RangeError('constantResistanceOhm must be non-negative');
  }
  if (phaseSource.length === 0) throw new RangeError('phases must not be empty');
  if (!Number.isFinite(fullHeatEnergyJ) || fullHeatEnergyJ <= 0) {
    throw new RangeError('fullHeatEnergyJ must be positive');
  }

  const time = Math.min(timeSeconds, durationSeconds);
  const phases = constantCurrentA === undefined
    ? phaseSource
    : [{ startSeconds: 0, endSeconds: durationSeconds, currentA: constantCurrentA, resistanceOhm: constantResistanceOhm, label: `I = ${constantCurrentA} A, R = ${constantResistanceOhm} Ω` }];

  const states = phaseStates(phases, time);
  // Single pass over `states` avoids recomputing `phaseStates` 3 extra times per frame.
  let energyJ = 0;
  let driftDistance = 0;
  for (const s of states) {
    energyJ += s.energyJ;
    driftDistance += s.currentA * s.elapsedSeconds;
  }
  const maxEnergyJ = jouleTotalEnergy(phases);
  const phaseIndex = phaseAt(phases, time);
  const active = states[phaseIndex];
  if (!active) {
    // Unreachable given the non-empty check above, but `noUncheckedIndexedAccess`
    // is right to demand it: an empty programme would otherwise produce a frame
    // with NaN current and a silently blank readout.
    throw new RangeError(`no phase covers t = ${time} s`);
  }

  return {
    timeSeconds: time,
    currentA: active.currentA,
    resistanceOhm: active.resistanceOhm,
    energyJ,
    heatFactor: maxEnergyJ === 0 ? 0 : energyJ / maxEnergyJ,
    heatLevel: Math.min(1, energyJ / fullHeatEnergyJ),
    seed,
    particlePhase: hash(seed) + time * (0.35 + hash(seed + 1) * 0.2),
    driftRate: active.currentA,
    driftDistance,
    powerW: active.powerW,
    phaseIndex,
    phases: states,
  };
}
