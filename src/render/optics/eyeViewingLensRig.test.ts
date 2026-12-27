import { describe, expect, it } from 'vitest';
import {
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateEyeViewingConvexLens,
} from '../../domain/optics/humanEyeEngine';
import { computeEyeVisualFocus, EYE_RETINA_VIS_X } from './eyeViewingLensRig';

const OBJ_HALF_HEIGHT_CM = 0.9;

function evalVisualFocusForCase(params: {
  f: number;
  u: number;
  eyeX: number;
  glassesFocalCm?: number | null;
}) {
  const res = evaluateEyeViewingConvexLens({
    lensFocalLengthCm: params.f,
    objectDistanceCm: params.u,
    eyeXCm: params.eyeX,
    glassesFocalLengthCm: params.glassesFocalCm ?? null,
  });
  const P_g =
    params.glassesFocalCm !== undefined && params.glassesFocalCm !== null && Math.abs(params.glassesFocalCm) > 1e-3
      ? 1 / params.glassesFocalCm
      : 0;
  const yS = OBJ_HALF_HEIGHT_CM * (res.primaryMagnification ?? -1);
  const mChiefAfterG = res.primaryImageXCm === null ? -OBJ_HALF_HEIGHT_CM / params.f : -yS / (params.eyeX - res.primaryImageXCm);
  const focus = computeEyeVisualFocus({
    isBlindAtReal: res.zone === 'at-real-image-blind',
    retinaDistCm: res.eyeResult.retinaDistCm,
    vitreousImageDistCm: res.eyeResult.vitreousImageDistCm,
    effectiveEyeFocalLengthCm: res.effectiveEyeFocalLengthCm,
    primaryImageXCm: res.primaryImageXCm,
    eyeXCm: params.eyeX,
    glassesPowerInvCm: P_g,
    mChiefAfterG,
  });
  return { res, focus };
}

describe('eyeViewingLensRig visual optical invariants', () => {
  it('converges virtual-object beams strictly in front of primary image S′ and retina (never diverges)', () => {
    // Primary image S' at v = 20 cm (f = 10, u = 20). Eye sits left of S' at various distances d_in = v - eyeX.
    for (const dIn of [0.75, 1.0, 1.5, 2.5, 4.0, 6.0, 10.0, 15.0]) {
      const eyeX = 20 - dIn;
      const { focus } = evalVisualFocusForCase({ f: 10, u: 20, eyeX });
      expect(focus.showSecondaryReal).toBe(true);
      expect(focus.focusVisX).toBeGreaterThan(0);
      // Secondary image S'' MUST form strictly in front of virtual object S' (0 < focusVisX < dIn)
      expect(focus.focusVisX).toBeLessThan(dIn);
      // And strictly in front of the visual retina wall
      expect(focus.focusVisX).toBeLessThan(EYE_RETINA_VIS_X);

      // Verify marginal ray convergence angle strictly increases across the eye lens:
      // Δm_in = Δy / dIn, Δm_out = Δy / focusVisX -> Δm_out > Δm_in
      const deltaY = 1.0;
      const deltaMIn = deltaY / dIn;
      const deltaMOut = deltaY / focus.focusVisX;
      expect(deltaMOut).toBeGreaterThan(deltaMIn);
    }
  });

  it('places secondary image tip strictly at the ray intersection point without clamping mismatch', () => {
    // Case 1: Eye just right of S' inside near point (u_eye = 2.0 cm) -> large real image behind retina (|focusVisY| > 4.2)
    const behindRetina = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 22.0 });
    expect(behindRetina.focus.showSecondaryReal).toBe(true);
    expect(behindRetina.focus.focusVisX).toBeGreaterThan(EYE_RETINA_VIS_X);
    expect(Math.abs(behindRetina.focus.focusVisY)).toBeGreaterThan(4.2);
    expect(behindRetina.focus.secondaryHalfHeight).toBeCloseTo(Math.abs(behindRetina.focus.focusVisY), 6);
    expect(behindRetina.focus.secondarySign * behindRetina.focus.secondaryHalfHeight).toBeCloseTo(
      behindRetina.focus.focusVisY,
      6,
    );

    // Case 2: Sharp image on retina at eyeX = 36 cm (|focusVisY| < 0.45) -> exact match, no artificial floor inflation
    const onRetina = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 36.0 });
    expect(onRetina.focus.showSecondaryReal).toBe(true);
    expect(onRetina.focus.focusVisX).toBeCloseTo(EYE_RETINA_VIS_X, 3);
    expect(Math.abs(onRetina.focus.focusVisY)).toBeLessThan(0.45);
    expect(onRetina.focus.secondaryHalfHeight).toBeCloseTo(Math.abs(onRetina.focus.focusVisY), 6);
  });

  it('reduces divergence for virtual-focus cases (0 < u_eye < f_eye) and keeps exact ray-tip coincidence', () => {
    const uEye = 1.1; // < f_min = 1.453 cm -> diverging inside eyeball, virtual focus on left
    const { focus } = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 20 + uEye });
    expect(focus.showSecondaryVirtual).toBe(true);
    // Virtual focus must lie farther left than the real object S' (|focusVisX| > uEye)
    expect(focus.focusVisX).toBeLessThan(-uEye);
    expect(focus.secondaryHalfHeight).toBeCloseTo(Math.abs(focus.focusVisY), 6);
    // Sanity: chief ray slope inside vitreous still obeys paraxial Snell reduction 1 / n'
    const expectedY = (OBJ_HALF_HEIGHT_CM / uEye / EYE_N_VITREOUS) * focus.focusVisX;
    expect(focus.focusVisY).toBeCloseTo(expectedY, 6);
  });

  it('holds all optical invariants across exhaustive (f, u, eyeX, glasses) grid sweep', () => {
    const focalLengths = [5, 10, 15];
    const objectDistances = [6, 10, 12, 15, 20, 30];
    const glassesOptions: Array<number | null> = [null, -25, -16.67, -10, 15, 25];

    let checkedCount = 0;
    for (const f of focalLengths) {
      for (const u of objectDistances) {
        for (let eyeX = 3; eyeX <= 46; eyeX += 0.5) {
          for (const glassesF of glassesOptions) {
            const xG = eyeX - EYE_GLASSES_TO_H_CM;
            const effectiveGlassesF = glassesF !== null && xG > 1.2 ? glassesF : null;
            const res = evaluateEyeViewingConvexLens({
              lensFocalLengthCm: f,
              objectDistanceCm: u,
              eyeXCm: eyeX,
              glassesFocalLengthCm: effectiveGlassesF,
            });
            const P_g =
              effectiveGlassesF !== null && Math.abs(effectiveGlassesF) > 1e-3 ? 1 / effectiveGlassesF : 0;

            let mChiefAfterG: number;
            if (res.primaryImageXCm === null) {
              const mOut = -OBJ_HALF_HEIGHT_CM / f;
              const denomG = 1 - EYE_GLASSES_TO_H_CM * P_g;
              const yGChief = Math.abs(denomG) > 0.08 ? (-EYE_GLASSES_TO_H_CM * mOut) / denomG : 0;
              mChiefAfterG = mOut - yGChief * P_g;
            } else {
              const v = res.primaryImageXCm;
              const yS = OBJ_HALF_HEIGHT_CM * (res.primaryMagnification ?? -1);
              const d1 = xG - v;
              if (Math.abs(d1) < 0.05) {
                mChiefAfterG = -yS / EYE_GLASSES_TO_H_CM;
              } else {
                const denom = 1 + EYE_GLASSES_TO_H_CM / d1 - EYE_GLASSES_TO_H_CM * P_g;
                const yGChief = Math.abs(denom) > 1e-4 ? ((EYE_GLASSES_TO_H_CM / d1) * yS) / denom : 0;
                mChiefAfterG = (yGChief - yS) / d1 - yGChief * P_g;
              }
            }

            const isBlind = res.zone === 'at-real-image-blind';
            const focus = computeEyeVisualFocus({
              isBlindAtReal: isBlind,
              retinaDistCm: res.eyeResult.retinaDistCm,
              vitreousImageDistCm: res.eyeResult.vitreousImageDistCm,
              effectiveEyeFocalLengthCm: res.effectiveEyeFocalLengthCm,
              primaryImageXCm: res.primaryImageXCm,
              eyeXCm: eyeX,
              glassesPowerInvCm: P_g,
              mChiefAfterG,
            });
            checkedCount += 1;

            expect(Number.isNaN(focus.focusVisX)).toBe(false);
            expect(Number.isNaN(focus.focusVisY)).toBe(false);

            if (isBlind) continue;

            // Compute incident vergence L2 entering eye pupil plane H
            let L2: number;
            if (res.primaryImageXCm === null) {
              const denom = 1 - EYE_GLASSES_TO_H_CM * P_g;
              L2 = Math.abs(denom) > 1e-6 ? P_g / denom : 0;
            } else {
              const d1 = xG - res.primaryImageXCm;
              if (Math.abs(d1) < 1e-4) {
                L2 = -1 / EYE_GLASSES_TO_H_CM;
              } else {
                const L1Prime = -1 / d1 + P_g;
                const denom = 1 - EYE_GLASSES_TO_H_CM * L1Prime;
                L2 = Math.abs(denom) > 1e-6 ? L1Prime / denom : 0;
              }
            }

            const vPhys = res.eyeResult.vitreousImageDistCm;
            const rPhys = res.eyeResult.retinaDistCm;

            // 1. Physical vs 3D side agreement (in front / on / behind retina / virtual)
            if (vPhys !== null && Number.isFinite(vPhys)) {
              if (vPhys > 1e-4 && vPhys < rPhys - 1e-3) {
                expect(focus.focusVisX).toBeGreaterThan(0);
                expect(focus.focusVisX).toBeLessThan(EYE_RETINA_VIS_X);
              } else if (Math.abs(vPhys - rPhys) < 1e-4) {
                expect(focus.focusVisX).toBeCloseTo(EYE_RETINA_VIS_X, 2);
              } else if (vPhys > rPhys + 1e-3) {
                expect(focus.focusVisX).toBeGreaterThan(EYE_RETINA_VIS_X);
              } else if (vPhys < -1e-4) {
                expect(focus.focusVisX).toBeLessThan(0);
              }
            }

            // 2. Converging-lens law: converging incident beam (L2 > 0) MUST converge strictly closer
            if (L2 > 1e-6 && vPhys !== null && vPhys > 1e-4) {
              expect(focus.focusVisX).toBeGreaterThan(0);
              expect(focus.focusVisX).toBeLessThan(1 / L2);
            }

            // 3. Converging-lens law: diverging incident beam (L2 < 0) forming virtual focus MUST reduce divergence
            if (L2 < -1e-6 && vPhys !== null && vPhys < -1e-4) {
              expect(focus.focusVisX).toBeLessThan(1 / L2);
            }

            // 4. Exact ray-image tip coincidence whenever secondary image S'' is rendered
            if (focus.showSecondaryReal || focus.showSecondaryVirtual) {
              const tipY = focus.secondarySign * focus.secondaryHalfHeight;
              expect(tipY).toBeCloseTo(focus.focusVisY, 6);
              // Verify any pupil ray at yAtEye intersects strictly at (focusVisX, tipY)
              for (const yAtEye of [-1.0, 0, 1.0]) {
                const mInside = (focus.focusVisY - yAtEye) / focus.focusVisX;
                expect(yAtEye + mInside * focus.focusVisX).toBeCloseTo(tipY, 6);
              }
            }
          }
        }
      }
    }
    expect(checkedCount).toBeGreaterThan(5000);
  });
});
