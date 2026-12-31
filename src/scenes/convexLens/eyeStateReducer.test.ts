import { describe, expect, it } from 'vitest';
import { EYE_F_MAX_CM } from '../../domain/optics/humanEyeEngine';
import { INITIAL_SINGLE_EYE_STATE, singleEyeReducer } from './eyeStateReducer';

describe('singleEyeReducer — atomic transitions without stale closure overwrites', () => {
  it('switches from emmetropia (autoAccommodate=true) to presbyopia/hyperopia without overwriting focal length', () => {
    const presbyopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'presbyopia',
    });
    expect(presbyopia.presetMode).toBe('presbyopia');
    expect(presbyopia.focalLengthCm).toBeCloseTo(1.68, 6);
    expect(presbyopia.objectAtInfinity).toBe(false);
    expect(presbyopia.objectDistCm).toBe(18);
    expect(presbyopia.autoAccommodate).toBe(false);
    expect(presbyopia.glassesEnabled).toBe(false);

    const hyperopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'hyperopia',
    });
    expect(hyperopia.presetMode).toBe('hyperopia');
    expect(hyperopia.axialElongationCm).toBeCloseTo(-0.26, 6);
    expect(hyperopia.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 6);
    expect(hyperopia.objectAtInfinity).toBe(false);
    expect(hyperopia.objectDistCm).toBe(25);
    expect(hyperopia.autoAccommodate).toBe(false);
  });

  it('atomically switches from infinity to finite distance and auto-accommodates once', () => {
    const near = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: false,
      objectDistCm: 25,
    });
    expect(near.objectAtInfinity).toBe(false);
    expect(near.objectDistCm).toBe(25);
    // For normal eye looking at 25 cm, crystalline lens accommodates below EYE_F_MAX_CM (1.70 cm)
    expect(near.focalLengthCm).toBeLessThan(EYE_F_MAX_CM);

    const far = singleEyeReducer(near, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: true,
    });
    expect(far.objectAtInfinity).toBe(true);
    expect(far.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 2);
  });

  it('locks auto-accommodation during myopia and hyperopia presets', () => {
    const myopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'myopia',
    });
    const toggled = singleEyeReducer(myopia, { type: 'TOGGLE_AUTO_ACCOMMODATE' });
    expect(toggled.autoAccommodate).toBe(false);
    expect(toggled.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 6);
  });

  it('atomically sets glasses focal length and enabled state in one transition', () => {
    const withGlasses = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_GLASSES',
      enabled: true,
      focalCm: -20.0,
    });
    expect(withGlasses.glassesEnabled).toBe(true);
    expect(withGlasses.glassesFocalCm).toBeCloseTo(-20.0, 6);
  });

  it('relaxes presbyopia crystalline lens back to EYE_F_MAX_CM when switching to infinity', () => {
    const presbyopia = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'APPLY_PRESET',
      preset: 'presbyopia',
    });
    expect(presbyopia.focalLengthCm).toBeCloseTo(1.68, 6);

    const far = singleEyeReducer(presbyopia, {
      type: 'SET_OBJECT_TARGET',
      objectAtInfinity: true,
    });
    expect(far.objectAtInfinity).toBe(true);
    expect(far.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 6);
  });

  it('disables autoAccommodate when manually elongating emmetropic eye axis', () => {
    const elongated = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 0.25,
    });
    expect(elongated.axialElongationCm).toBeCloseTo(0.25, 6);
    expect(elongated.autoAccommodate).toBe(false);
  });

  it('clamps out-of-range focal length, axial elongation, object distance, and glasses focal length', () => {
    const clampedF = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_FOCAL_LENGTH',
      focalLengthCm: 99,
    });
    expect(clampedF.focalLengthCm).toBeCloseTo(EYE_F_MAX_CM, 6);

    const clampedAxial = singleEyeReducer(INITIAL_SINGLE_EYE_STATE, {
      type: 'SET_AXIAL_ELONGATION',
      axialElongationCm: 3.5,
    });
    expect(clampedAxial.axialElongationCm).toBeLessThanOrEqual(0.45);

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
  });
});
