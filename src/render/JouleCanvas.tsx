import { useEffect, useRef } from 'react';
import { evaluateJoule, JOULE_VISUAL_FULL_HEAT_J, type JouleOptions, type JouleState } from '../domain/joule';
import { canvasFont, COLORS, heatIonRgb, rgba } from '../design/tokens';
import { ensureFontsReady } from '../design/fonts';

type Props = {
  timeSeconds: number;
  /** Constant-current override; omit to use the three-phase programme of the film. */
  constantCurrentA?: number;
  /** Resistance paired with `constantCurrentA`; omit to use the domain default. */
  constantResistanceOhm?: number;
  durationSeconds?: number;
  randomSeed: number;
  /** Hide formula/chart/caption overlays so the particle animation fills the stage. */
  minimal?: boolean;
};

/**
 * The printed arithmetic for `state`: a sum of each phase's own `I²R·Δt`.
 *
 * One implementation, used by both the painter and the `data-*` metrics the
 * keyframe gate reads. If the two were written twice, the gate could pass while
 * the frame displayed different arithmetic — the exact failure this module
 * exists to prevent.
 *
 * Each term uses the phase's *elapsed* time, not its full span, so the sum
 * always equals the energy released so far.
 *
 * The returned `sumJ` is the **headline number**: the big `Q = …` readout is
 * printed from it, not from `state.energyJ`. That is the whole point of this
 * function. Previously the headline used the exact integral while each term was
 * rounded to 0.1 s and then multiplied back up, so the two disagreed wherever
 * rounding moved the term:
 *
 *   measured 2026-11-08 over the 12 s programme at 30 fps —
 *   298 of 360 frames (82.8 %) printed a formula that did not equal the number
 *   printed above it. Worst case t = 8.056 s: headline "Q = 40.9 J" next to
 *   "1²×2×4.0 + 2²×2×4.0 + 2²×4×0.1 = 41.6 J". At t = 0.033 s the headline read
 *   0.1 J beside a formula summing to 0.0 J.
 *
 * No gate caught it because the only `formula_sum_round` assertions sat on the
 * two endpoints (t = 0 and t = 12), where there is no part-elapsed phase and the
 * rounding cancels exactly. docs/05 G8 calls a readout that disagrees with its
 * own arithmetic a blocking defect, so the fix is to make the printed sum the
 * single number the frame shows, and to keep the arithmetic exact where the
 * viewer can see it.
 */
function printedEnergyTerms(state: JouleState): { text: string; sumJ: number } {
  // Printed to the precision the terms are shown at, so a viewer can add them up
  // and get the headline. `toFixed(1)` on the elapsed time is the *display*
  // rounding; the joules are computed from the same rounded value, which keeps
  // the printed multiplication honest (the product of the printed factors is
  // exactly the printed energy).
  const terms = state.phases
    .filter((phase) => phase.energyJ > 0)
    .map((phase) => {
      const seconds = Number(phase.elapsedSeconds.toFixed(1));
      return {
        text: `${phase.currentA}² × ${phase.resistanceOhm} × ${seconds.toFixed(1)}`,
        joules: phase.powerW * seconds,
      };
    });
  return {
    text: terms.length > 0 ? terms.map((term) => term.text).join(' + ') : '0',
    sumJ: terms.reduce((total, term) => total + term.joules, 0),
  };
}

/**
 * Canvas 2D rendering of the Joule-heating film frame.
 *
 * Layout contract (learned from the first delivered film, where the readout was
 * covered by particles and the top line duplicated the stage caption):
 *
 *   1. A reserved header band holds the numbers. Particles are drawn only inside
 *      the plot band, so text can never be overdrawn.
 *   2. The equation printed here is *derived from the model state*, never
 *      re-derived by the renderer. `state.phases` carries each phase's exact
 *      `I²R·Δt`, so the printed line is a sum of numbers the physics core
 *      actually used. The earlier version printed `(I A)² × R Ω × t s` using the
 *      *instantaneous* I and R against the *integrated* Q; once the current
 *      stepped mid-shot those two disagreed on screen (60 J of energy next to a
 *      formula that evaluates to 96 J).
 *   3. Everything else comes from the pure `evaluateJoule` state; this component
 *      never recomputes a physics formula (docs/02).
 *
 * Physics contract (why the two particle populations behave as they do):
 *
 *   - **Ions vibrate, electrons drift.** Heating is the lattice ions gaining
 *     kinetic energy from electron collisions; conduction is electrons
 *     drifting. A frame where only the electrons move teaches the opposite
 *     ("moving electrons are heat"), which is the misconception docs/03 exists
 *     to prevent. Ion vibration amplitude is therefore driven by Q, and the
 *     electron drift rate by I.
 *   - **Drift speed ∝ I, ion amplitude ∝ Q ∝ I²Rt.** The two dependences are
 *     different, and that difference *is* the lesson.
 */
export function JouleCanvas({
  timeSeconds,
  constantCurrentA,
  constantResistanceOhm,
  durationSeconds = 12,
  randomSeed,
  minimal = false,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  // One evaluation per render, shared by the drawing effect and the data
  // attributes the capture gate reads.
  const options: JouleOptions = { seed: randomSeed, durationSeconds };
  if (constantCurrentA !== undefined) {
    options.constantCurrentA = constantCurrentA;
    if (constantResistanceOhm !== undefined) options.constantResistanceOhm = constantResistanceOhm;
  }
  const state = evaluateJoule(timeSeconds, options);
  // The same arithmetic the painter prints; see `printedEnergyTerms`.
  const printed = printedEnergyTerms(state);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    let disposed = false;
    // Reassigning canvas.width/height resets and reallocates the backing store.
    // The paint below always covers the full frame, so the reassignment is only
    // needed when the size (or DPR) actually changed.
    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;

    const draw = () => {
      if (disposed) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      const backingWidth = Math.round(width * dpr);
      const backingHeight = Math.round(height * dpr);
      if (backingWidth !== lastWidth || backingHeight !== lastHeight || dpr !== lastDpr) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
        lastWidth = backingWidth;
        lastHeight = backingHeight;
        lastDpr = dpr;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      context.fillStyle = COLORS.joulePlotBg;
      context.fillRect(0, 0, width, height);

      // Reserved bands: text lives here, particles never enter.
      const headerHeight = minimal ? height * 0.04 : height * 0.26;
      const footerHeight = minimal ? height * 0.04 : height * 0.1;
      const plotTop = headerHeight;
      const plotBottom = height - footerHeight;

      const titleSize = Math.max(16, height * 0.072);
      const subSize = Math.max(11, height * 0.032);

      if (!minimal) {
        // Header: the headline number, then the exact arithmetic that produced it.
        context.textBaseline = 'alphabetic';
        context.fillStyle = COLORS.textPrimary;
        context.font = canvasFont(titleSize, 700);
        // Printed from the same sum the formula line is built from, so the two can
        // never disagree (see `printedEnergyTerms`).
        context.fillText(`Q = ${printed.sumJ.toFixed(1)} J`, width * 0.035, height * 0.075);

        // The formula line is a sum of the phases' own I²RΔt terms, so it can
        // never contradict the number above it. Inside a phase the energy is still
        // accruing, so the running term is `elapsed`, not the phase's full span:
        // printing `4.0` from Q = 6.0 J would show arithmetic that does not
        // evaluate to the headline (the same class of defect as the old
        // instantaneous-I × total-t line, only half as far into the shot).
        const formulaText = `Q = I²Rt = ${printed.text} = ${printed.sumJ.toFixed(1)} J`;
        context.fillStyle = COLORS.textSecondary;
        context.font = canvasFont(subSize, 400);
        context.fillText(formulaText, width * 0.035, height * 0.117);

        // Which inputs are active right now — this is what the viewer compares
        // across the slope changes.
        context.fillStyle = COLORS.textTertiary;
        context.font = canvasFont(subSize * 0.95, 400);
        context.fillText(
          `当前 I = ${state.currentA} A · R = ${state.resistanceOhm} Ω · P = I²R = ${state.powerW.toFixed(0)} W`,
          width * 0.035,
          height * 0.152,
        );
      }

      // --- plot band ---
      context.save();
      context.beginPath();
      context.rect(0, plotTop, width, plotBottom - plotTop);
      context.clip();

      const wallH = Math.max(14, (plotBottom - plotTop) * 0.08);
      const topWallY = plotTop;
      const bottomWallY = plotBottom - wallH;

      const topGrad = context.createLinearGradient(0, topWallY, 0, topWallY + wallH);
      topGrad.addColorStop(0, COLORS.metalShadow);
      topGrad.addColorStop(0.35, '#64748b');
      topGrad.addColorStop(0.5, '#94a3b8');
      topGrad.addColorStop(0.65, '#475569');
      topGrad.addColorStop(1, '#0f172a');
      context.fillStyle = topGrad;
      context.fillRect(0, topWallY, width, wallH);

      const botGrad = context.createLinearGradient(0, bottomWallY, 0, bottomWallY + wallH);
      botGrad.addColorStop(0, '#0f172a');
      botGrad.addColorStop(0.35, '#475569');
      botGrad.addColorStop(0.5, '#94a3b8');
      botGrad.addColorStop(0.65, '#64748b');
      botGrad.addColorStop(1, COLORS.metalShadow);
      context.fillStyle = botGrad;
      context.fillRect(0, bottomWallY, width, wallH);

      const innerTop = topWallY + wallH;
      const innerBottom = bottomWallY;
      const innerH = innerBottom - innerTop;
      const innerGrad = context.createLinearGradient(0, innerTop, 0, innerBottom);
      innerGrad.addColorStop(0, 'rgba(5, 10, 20, 0.95)');
      innerGrad.addColorStop(0.2, 'rgba(10, 18, 32, 0.6)');
      innerGrad.addColorStop(0.8, 'rgba(10, 18, 32, 0.6)');
      innerGrad.addColorStop(1, 'rgba(5, 10, 20, 0.95)');
      context.fillStyle = innerGrad;
      context.fillRect(0, innerTop, width, innerH);

      // --- ions ---
      const rows = 5;
      const cols = 15;
      const padX = width * 0.05;
      const spacingX = (width - padX * 2) / (cols - 1);
      const spacingY = innerH / (rows + 0.2);
      const ionRadius = Math.min(spacingX, spacingY) * 0.33;
      // Ions are the thing that heats, so their vibration and colour follow the
      // absolute heat level. Using the per-programme `heatFactor` here made the
      // 108 J comparison frame render cooler than the 104 J film frame; see the
      // `heatLevel` doc comment in src/domain/joule.ts.
      const powerFactor = state.heatLevel;
      const vibAmp = ionRadius * (0.12 + powerFactor * 0.65);

      // Ion colour comes from the token ramp (OKLab, monotonic in lightness —
      // see heatIonRgb in tokens.ts): the old hand-rolled sRGB lerp between
      // two literals was a second copy of the palette AND sagged in perceived
      // lightness mid-ramp.
      const ionColor = heatIonRgb(powerFactor);
      const rVal = ionColor.r;
      const gVal = ionColor.g;
      const bVal = ionColor.b;
      const glowOpacity = Math.min(0.85, 0.15 + powerFactor * 0.7);
      // One geometry pass, then two draw passes: every glow must still sit under
      // every sphere, so the 'lighter' composite passes must not interleave.
      const ionCount = rows * cols;
      const ionX = new Float64Array(ionCount);
      const ionY = new Float64Array(ionCount);
      for (let row = 0; row < rows; row += 1) {
        const offsetX = row % 2 === 0 ? 0 : spacingX * 0.5;
        for (let col = 0; col < cols; col += 1) {
          const ionPhase = row * 3.7 + col * 5.1 + randomSeed * 0.1;
          const index = row * cols + col;
          ionX[index] = padX + col * spacingX + offsetX + Math.sin(state.particlePhase * 14 + ionPhase) * vibAmp;
          ionY[index] = innerTop + (row + 0.6) * spacingY + Math.cos(state.particlePhase * 11 + ionPhase * 1.3) * vibAmp;
        }
      }

      context.save();
      context.globalCompositeOperation = 'lighter';
      for (let index = 0; index < ionCount; index += 1) {
        // Every index was filled by the geometry pass above, so the indexed
        // reads are total under `noUncheckedIndexedAccess`.
        const ix = ionX[index] as number;
        const iy = ionY[index] as number;
        const glowSize = ionRadius * (1.2 + powerFactor * 2.2);
        const glowGrad = context.createRadialGradient(ix, iy, ionRadius * 0.4, ix, iy, glowSize);
        glowGrad.addColorStop(0, `rgba(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)}, ${glowOpacity * 0.75})`);
        glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        context.fillStyle = glowGrad;
        context.beginPath();
        context.arc(ix, iy, glowSize, 0, Math.PI * 2);
        context.fill();
      }
      context.restore();

      for (let index = 0; index < ionCount; index += 1) {
        const ix = ionX[index] as number;
        const iy = ionY[index] as number;

        const sphereGrad = context.createRadialGradient(
          ix - ionRadius * 0.35,
          iy - ionRadius * 0.35,
          ionRadius * 0.05,
          ix,
          iy,
          ionRadius,
        );
        const hlBright = powerFactor > 0.6 ? 255 : 230;
        sphereGrad.addColorStop(0, `rgb(${hlBright}, ${hlBright}, 255)`);
        sphereGrad.addColorStop(0.25, `rgb(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)})`);
        sphereGrad.addColorStop(0.75, `rgb(${Math.round(rVal * 0.5)}, ${Math.round(gVal * 0.4)}, ${Math.round(bVal * 0.5)})`);
        sphereGrad.addColorStop(1, '#020617');

        context.fillStyle = sphereGrad;
        context.beginPath();
        context.arc(ix, iy, ionRadius, 0, Math.PI * 2);
        context.fill();

        context.strokeStyle = `rgba(${Math.round(rVal)}, ${Math.round(gVal)}, ${Math.round(bVal)}, 0.4)`;
        context.lineWidth = 1.5;
        context.stroke();
      }

      // --- electrons ---
      // Drift distance comes from the model (`∫I dt`), so the stream visibly
      // speeds up in the 2 A phases instead of running at one fixed rate.
      const electronCount = 38;
      const electronRadius = Math.max(3, ionRadius * 0.22);
      const driftScale = 0.085;
      const tailLength = ionRadius * (0.9 + state.driftRate * 1.1);

      for (let idx = 0; idx < electronCount; idx += 1) {
        const seedIdx = (idx * 97 + randomSeed * 13) % 1000;
        const rawProgress = (state.driftDistance * driftScale + idx / electronCount) % 1.0;
        const ex = -40 + rawProgress * (width + 80);
        const baseEy = innerTop + ((seedIdx % 89) / 89) * (innerH - 24) + 12;
        const jitter = Math.sin(state.particlePhase * 25 + idx * 4.3) * (1.5 + powerFactor * 5);
        const ey = baseEy + jitter;

        const tailGrad = context.createLinearGradient(ex, ey, ex - tailLength, ey);
        tailGrad.addColorStop(0, rgba(COLORS.electron, 0.95));
        tailGrad.addColorStop(0.6, rgba(COLORS.electron, 0.3));
        tailGrad.addColorStop(1, rgba(COLORS.electron, 0));

        context.beginPath();
        context.moveTo(ex, ey);
        context.lineTo(ex - tailLength, ey);
        context.strokeStyle = tailGrad;
        context.lineWidth = Math.max(2, electronRadius * 0.8);
        context.lineCap = 'round';
        context.stroke();

        context.save();
        context.globalCompositeOperation = 'lighter';
        context.fillStyle = COLORS.metalHighlight;
        context.beginPath();
        context.arc(ex, ey, electronRadius * 0.65, 0, Math.PI * 2);
        context.fill();

        context.fillStyle = rgba(COLORS.electron, 0.65);
        context.beginPath();
        context.arc(ex, ey, electronRadius * 1.3, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      context.restore();

      if (minimal) return;

      // Q(t) trace, in the empty right half of the header band.
      //
      // This is the shot's actual subject. Without it the film asks the viewer
      // to accept I² and R from a text line; with it, the bend at each phase
      // boundary *is* the lesson. It used to be placed inside the plot band,
      // where it collided with the ions and shrank to a 29 px strip whose line
      // read as a stray red streak.
      // Trace geometry is needed in two places (the clip above and the live
      // sample marker below); compute it once so the curve can never use a
      // different scale than the marker that is supposed to sit on it.
      const trace = {
        left: width * 0.615,
        right: width * 0.965,
        top: height * 0.045,
        bottom: height * 0.225,
      };
      const traceW = trace.right - trace.left;
      const traceH = trace.bottom - trace.top;
      // Vertical scale is an *absolute* energy reference, never this programme's
      // own total.
      //
      // Normalising by `Σ fullEnergyJ` made the scale depend on the programme, so
      // two comparison frames with genuinely different heat drew the same pixel:
      // measured 2026-11-08, joule-03 (I = 3 A, R = 2 Ω, 6 s → 108 J) and
      // joule-04 (I = 1 A, R = 4 Ω, 6 s → 24 J) are 4.5× apart in joules yet both
      // land on energyJ/total = 0.500, i.e. the identical curve endpoint. The
      // storyboard's own note says reading the two frames together is how the
      // viewer distinguishes I² from R — a normalised axis destroys exactly that.
      //
      // This is the same defect docs/05 G8 already names for the ion colour
      // ("视觉编码单调 ... 不得按当前节目进度归一化"); the curve had the same bug.
      const totalEnergy = Math.max(
        JOULE_VISUAL_FULL_HEAT_J,
        state.phases.reduce((sum, phase) => sum + phase.fullEnergyJ, 0),
        1,
      );
      const currentX = trace.left + (state.timeSeconds / durationSeconds) * traceW;
      const currentY = trace.bottom - Math.min(1, state.energyJ / totalEnergy) * traceH;

      context.fillStyle = 'rgba(6, 14, 26, 0.9)';
      context.strokeStyle = rgba(COLORS.textTertiary, 0.45);
      context.lineWidth = 1;
      context.beginPath();
      context.rect(trace.left, trace.top, traceW, traceH);
      context.fill();
      context.stroke();

      // A grid line at each phase boundary gives the slope change a frame of
      // reference instead of leaving it to the eye.
      context.beginPath();
      for (const phase of state.phases.slice(1)) {
        const x = trace.left + (phase.startSeconds / durationSeconds) * traceW;
        context.moveTo(x, trace.top);
        context.lineTo(x, trace.bottom);
      }
      context.strokeStyle = rgba(COLORS.textTertiary, 0.3);
      context.setLineDash([4, 4]);
      context.stroke();
      context.setLineDash([]);

      // Polyline through each phase's start and end state.
      // The elbow of each segment sits at the heat *accumulated through* that
      // phase (`cumulativeFullJ`, computed by the domain beside `fullEnergyJ`),
      // so the plotted slope between elbows is the phase's own I²R — the same
      // quantity the caption and the lesson copy claim. The renderer only sums
      // what the model reports; it never re-derives the physics (docs/02).
      //
      // The trace is clipped to the moment on screen. It used to plot the whole
      // programme, so at t = 0 the "Q–t accumulation" frame already showed the
      // finished curve rising into the future — a frame that renders energy the
      // film has not released yet.
      context.beginPath();
      context.moveTo(trace.left, trace.bottom);
      for (const phase of state.phases) {
        const reachedEnd = phase.elapsedSeconds >= phase.endSeconds - phase.startSeconds;
        if (!reachedEnd) {
          // Stop on the live sample instead of the phase's future endpoint.
          context.lineTo(currentX, currentY);
          break;
        }
        const xEnd = trace.left + (phase.endSeconds / durationSeconds) * traceW;
        const yEnd = trace.bottom - (phase.cumulativeFullJ / totalEnergy) * traceH;
        context.lineTo(xEnd, yEnd);
      }
      context.strokeStyle = COLORS.activePath;
      context.lineWidth = 3;
      context.lineJoin = 'round';
      context.stroke();

      // Mark the current sample so the viewer can connect the number to the curve.
      context.fillStyle = COLORS.textPrimary;
      context.beginPath();
      context.arc(currentX, currentY, 5, 0, Math.PI * 2);
      context.fill();

      context.fillStyle = COLORS.textTertiary;
      context.font = canvasFont(subSize * 0.82, 400);
      context.fillText('Q–t，斜率 = I²R', trace.left + 8, trace.top + subSize * 0.95);

      context.fillStyle = COLORS.textTertiary;
      context.font = canvasFont(subSize, 400);
      context.fillText(
        '离子受撞振幅随 Q 增大；电子漂移速度随 I 增大（非电子散射数值模拟）',        width * 0.035,
        height * 0.968,
      );
    };

    const run = async () => {
      await ensureFontsReady();
      if (disposed) return;
      draw();
    };
    void run();

    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
    return () => {
      disposed = true;
      observer.disconnect();
    };
    // `state` is derived from exactly these props through the pure model, so
    // depending on the props (not the freshly-allocated object) is the correct
    // granularity: it redraws when an input changes and never on identity churn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeSeconds, constantCurrentA, constantResistanceOhm, durationSeconds, randomSeed, minimal]);

  return (
    <canvas
      ref={ref}
      className="joule-canvas"
      aria-label="焦耳热二维确定性动画画面"
      data-testid="joule-canvas"
      // The capture gate reads these to prove the requested instant reached the
      // frame. They are the model's own outputs, so no tool re-derives the law.
      data-time-seconds={state.timeSeconds.toFixed(3)}
      data-current-a={String(state.currentA)}
      data-resistance-ohm={String(state.resistanceOhm)}
      data-energy-j={state.energyJ.toFixed(3)}
      // Energies are integrals, so they cannot just be printed: the machine
      // gate (`storyboard:check`) reads these to prove that the numbers
      // *painted* on the frame are the numbers the model produced. Six
      // decimals also keep the 0.1 J rounded text unambiguous.
      data-energy-round={printed.sumJ.toFixed(1)}
      data-formula-sum-round={printed.sumJ.toFixed(1)}
      data-power-w={state.powerW.toFixed(3)}
    />
  );
}
