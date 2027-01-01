import { describe, expect, it } from 'vitest';
import {
  EYE_F_MAX_CM,
  EYE_GLASSES_TO_H_CM,
  evaluateAxialRefractionError,
  evaluateHumanEyeABCD,
  solveExactGlassesFocalCm,
  solveStandaloneEyeAccommodationCm,
} from '../../domain/optics/humanEyeEngine';
import {
  INITIAL_SINGLE_EYE_STATE,
  SINGLE_EYE_PRESET_SPECS,
  computeSingleEyeSharpnessPct,
  singleEyeReducer,
} from './eyeStateReducer';

describe('singleEyeReducer — always-on physiological auto-accommodation across all eye types', () => {
  it('applies real clinical common-high presets with automatic accommodation and clear defocus at limit', () => {
    const myopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'myopia',
    });
    expect(myopia.presetMode).toBe('myopia');
    expect(myopia.axialElongationCm).toBeCloseTo(0.28, 6);
    expect(myopia.objectAtInfinity).toBe(true);
    expect(myopia.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 3);
    expect(myopia.accommodationLimitHit).toBe('max');

    const hyperopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'hyperopia',
    });
    expect(hyperopia.presetMode).toBe('hyperopia');
    expect(hyperopia.axialElongationCm).toBeCloseTo(-0.26, 6);
    expect(hyperopia.objectAtInfinity).toBe(false);
    expect(hyperopia.objectDistCm).toBe(25);
    expect(hyperopia.focalLengthCm).toBeCloseTo(SINGLE_EYE_PRESET_SPECS.hyperopia.minFocalLengthCm, 3);
    expect(hyperopia.accommodationLimitHit).toBe('min');

    const presbyopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'presbyopia',
    });
    expect(presbyopia.presetMode).toBe('presbyopia');
    expect(presbyopia.axialElongationCm).toBe(0);
    expect(presbyopia.objectAtInfinity).toBe(false);
    expect(presbyopia.objectDistCm).toBe(25);
    expect(presbyopia.focalLengthCm).toBeCloseTo(SINGLE_EYE_PRESET_SPECS.presbyopia.minFocalLengthCm, 3);
    expect(presbyopia.accommodationLimitHit).toBe('min');
    expect(presbyopia.glassesEnabled).toBe(false);
  });

  it('auto-accommodates normal eye smoothly when dragging axial elongation, hitting limits on extreme short/long axes', () => {
    // Viewing ∞: moderate short axis (-0.15 cm) is compensated by thickening crystalline lens
    const compensatedShort = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: -0.15,
    });
    expect(compensatedShort.focalLengthCm).toBeLessThan(EYE_F_MAX_CM);
    expect(compensatedShort.focalLengthCm).toBeGreaterThan(SINGLE_EYE_PRESET_SPECS.emmetropia.minFocalLengthCm);
    expect(compensatedShort.accommodationLimitHit).toBe('none');

    // Extreme short axis (-0.38 cm) exceeds f_min = 1.453 cm -> hits min limit (manifest hyperopia)
    const extremeShort = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: -0.38,
    });
    expect(extremeShort.focalLengthCm).toBeCloseTo(SINGLE_EYE_PRESET_SPECS.emmetropia.minFocalLengthCm, 3);
    expect(extremeShort.accommodationLimitHit).toBe('min');

    // Elongated axis (+0.20 cm) at ∞ exceeds f_max = 1.70 cm -> hits max limit (axial myopia)
    const elongated = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 0.2,
    });
    expect(elongated.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 3);
    expect(elongated.accommodationLimitHit).toBe('max');

    // Viewing 25 cm: small axial elongation (+0.10 cm) relaxes crystalline lens within range
    const nearEmmetropia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: false,
      objectDistCm: 25,
    });
    const nearMildLong = singleEyeReducer(nearEmmetropia, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 0.1,
    });
    expect(nearMildLong.focalLengthCm).toBeGreaterThan(nearEmmetropia.focalLengthCm);
    expect(nearMildLong.focalLengthCm).toBeLessThan(EYE_F_MAX_CM);
    expect(nearMildLong.accommodationLimitHit).toBe('none');
  });

  it('auto-accommodates myopia when viewing near objects inside far point and relaxes presbyopia at infinity', () => {
    const myopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'myopia',
    });
    const myopiaNear = singleEyeReducer(myopia, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: false,
      objectDistCm: 12,
    });
    expect(myopiaNear.focalLengthCm).toBeLessThan(EYE_F_MAX_CM);
    expect(myopiaNear.accommodationLimitHit).toBe('none');

    const presbyopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'presbyopia',
    });
    const presbyopiaFar = singleEyeReducer(presbyopia, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: true,
    });
    expect(presbyopiaFar.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 3);
    expect(presbyopiaFar.accommodationLimitHit).toBe('none');
  });

  it('couples corrective glasses with auto-accommodation so clinical Rx brings hyperopia & presbyopia into sharp focus', () => {
    const hyperopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'hyperopia',
    });
    const rx = evaluateAxialRefractionError(hyperopia.axialElongationCm);
    expect(rx.correctionGlassesFocalCm).not.toBeNull();

    const correctedNear = singleEyeReducer(hyperopia, {
      type: 'SET_GLASSES',
      enabled: true,
      focalCm: rx.correctionGlassesFocalCm!,
    });
    expect(correctedNear.accommodationLimitHit).toBe('none');
    const nearEval = evaluateHumanEyeABCD({
      objectCoordXCm: 20 - correctedNear.objectDistCm,
      eyePrincipalPlaneXCm: 20,
      eyeFocalLengthCm: correctedNear.focalLengthCm,
      axialElongationCm: correctedNear.axialElongationCm,
      glassesFocalLengthCm: correctedNear.glassesFocalCm,
    });
    expect(nearEval.isSharpFocus).toBe(true);
    expect(nearEval.retinalBlurRadiusCm).toBeLessThan(1e-4);

    const correctedFar = singleEyeReducer(correctedNear, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: true,
    });
    expect(correctedFar.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 2);
    expect(correctedFar.accommodationLimitHit).toBe('none');
  });

  it('clamps out-of-range axial elongation, object distance, and ignores invalid glasses focal length', () => {
    const clampedAxial = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 3.5,
    });
    expect(clampedAxial.axialElongationCm).toBeLessThanOrEqual(0.42);

    const clampedObj = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: false,
      objectDistCm: 2,
    });
    expect(clampedObj.objectDistCm).toBeGreaterThanOrEqual(10);

    const badGlasses = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_GLASSES',
      enabled: true,
      focalCm: 0,
    });
    expect(badGlasses.glassesFocalCm).toBe(INITIAL_SINGLE_EYE_STATE.glassesFocalCm);

    // Ultra-mild myopia (ΔL = +0.01 cm -> ~-26°, f_g ≈ -386 cm) fits cleanly within ±400 cm (25° floor)
    const mildMyopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 0.01,
    });
    const mildRx = evaluateAxialRefractionError(mildMyopia.axialElongationCm);
    const mildCorrected = singleEyeReducer(mildMyopia, {
      type: 'SET_GLASSES',
      enabled: true,
      focalCm: mildRx.correctionGlassesFocalCm!,
    });
    expect(mildCorrected.glassesFocalCm).toBeCloseTo(mildRx.correctionGlassesFocalCm!, 2);
  });

  it('guarantees 100% sharp focus with zero spurious limit warning after exact prescription across the full eye grid', () => {
    const cases: Array<{ preset: 'emmetropia' | 'myopia' | 'hyperopia' | 'presbyopia'; dl: number; u: number }> = [
      { preset: 'emmetropia', dl: -0.42, u: Number.POSITIVE_INFINITY },
      { preset: 'emmetropia', dl: -0.42, u: 10 },
      { preset: 'myopia', dl: 0.28, u: Number.POSITIVE_INFINITY },
      { preset: 'myopia', dl: 0.42, u: Number.POSITIVE_INFINITY },
      { preset: 'hyperopia', dl: -0.31, u: Number.POSITIVE_INFINITY },
      { preset: 'hyperopia', dl: -0.32, u: 25 },
      { preset: 'hyperopia', dl: -0.32, u: 10 },
      { preset: 'presbyopia', dl: 0, u: 25 },
      { preset: 'presbyopia', dl: 0, u: 10 },
    ];
    for (const c of cases) {
      const spec = SINGLE_EYE_PRESET_SPECS[c.preset];
      let st = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, { type: 'APPLY_PRESET', preset: c.preset });
      if (c.preset !== 'presbyopia') {
        st = singleEyeReducer(st, { type: 'SET_AXIAL_ELONGATION', axialElongationCm: c.dl });
      }
      st = singleEyeReducer(st, {
        type: 'SET_OBJECT_TARGET',
        objectAtInfinity: c.u === Number.POSITIVE_INFINITY,
        objectDistCm: c.u === Number.POSITIVE_INFINITY ? 25 : c.u,
      });

      const ref = evaluateAxialRefractionError(st.axialElongationCm, EYE_GLASSES_TO_H_CM, EYE_F_MAX_CM);
      let exactFG: number | null = null;
      if (c.preset === 'presbyopia') {
        exactFG = solveExactGlassesFocalCm({
          objectDistCm: c.u,
          eyeFocalLengthCm: spec.minFocalLengthCm,
          axialElongationCm: st.axialElongationCm,
        });
      } else if (ref.correctionGlassesFocalCm !== null) {
        const underDist = solveStandaloneEyeAccommodationCm({
          objectDistCm: c.u,
          axialElongationCm: st.axialElongationCm,
          glassesFocalLengthCm: ref.correctionGlassesFocalCm,
          minFocalLengthCm: spec.minFocalLengthCm,
          maxFocalLengthCm: spec.maxFocalLengthCm,
        });
        exactFG = underDist.isWithinAccommodationRange
          ? ref.correctionGlassesFocalCm
          : solveExactGlassesFocalCm({
              objectDistCm: c.u,
              eyeFocalLengthCm: underDist.focalLengthCm,
              axialElongationCm: st.axialElongationCm,
            });
      }
      expect(exactFG).not.toBeNull();
      const clamped =
        exactFG! < 0 ? Math.max(-400, Math.min(-6.06, exactFG!)) : Math.max(6.06, Math.min(400, exactFG!));
      const corrected = singleEyeReducer(st, {
        type: 'SET_GLASSES',
        enabled: true,
        focalCm: Number(clamped.toFixed(3)),
      });
      const evalRes = evaluateHumanEyeABCD({
        objectCoordXCm: c.u === Number.POSITIVE_INFINITY ? Number.NEGATIVE_INFINITY : 20 - c.u,
        eyePrincipalPlaneXCm: 20,
        eyeFocalLengthCm: corrected.focalLengthCm,
        axialElongationCm: corrected.axialElongationCm,
        glassesFocalLengthCm: corrected.glassesFocalCm,
      });
      expect(corrected.accommodationLimitHit).toBe('none');
      expect(computeSingleEyeSharpnessPct(evalRes.retinalBlurRadiusCm)).toBe(100);
    }
  });
});
