import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  EYE_VIEWING_MIN_GLASSES_TO_EYE_CM,
  computeEyeViewingMinEyeXCm,
  computeEyeViewingMinGlassesGapCm,
  parseConvexLensUrlParams,
} from '../../domain/optics/presets';
import { parseInitialModeConfig, resolveInitialFocalLengthCm } from './modeASnapshots';
import { buildInitialModeAStateFromUrl } from './modes/bench/initModeAFromUrl';
import { useModeBState } from './useModeBState';
import { useModeCState } from './useModeCState';

describe('convexLens mode state initialization & invariants', () => {
  it('URL ?source=uniform-disk inherits uniform-disk default screen & light-cone snapshot', () => {
    const raw = new URLSearchParams('source=uniform-disk');
    const url = parseConvexLensUrlParams(raw);
    const cfg = parseInitialModeConfig(raw);
    const initF = resolveInitialFocalLengthCm(raw, cfg, url.focalLengthCm);
    const state = buildInitialModeAStateFromUrl(raw, cfg, url, initF);

    expect(state.sourceKind).toBe('uniform-disk');
    expect(state.screenRemoved).toBe(false);
    expect(state.showLightCone).toBe(true);
    expect(state.rayDisplayLevel).toBe(0);
  });

  it('URL ?source=uniform-disk&rayLevel=2 respects explicit rayLevel and ?source=point-bulb&f=15 keeps u = f', () => {
    const rawRay = new URLSearchParams('source=uniform-disk&rayLevel=2');
    const urlRay = parseConvexLensUrlParams(rawRay);
    const cfgRay = parseInitialModeConfig(rawRay);
    const fRay = resolveInitialFocalLengthCm(rawRay, cfgRay, urlRay.focalLengthCm);
    const stateRay = buildInitialModeAStateFromUrl(rawRay, cfgRay, urlRay, fRay);
    expect(stateRay.rayDisplayLevel).toBe(2);
    expect(stateRay.showLightCone).toBe(false);

    const rawRayCone = new URLSearchParams('source=candle&rayLevel=2&cone=1');
    const urlRayCone = parseConvexLensUrlParams(rawRayCone);
    const cfgRayCone = parseInitialModeConfig(rawRayCone);
    const fRayCone = resolveInitialFocalLengthCm(rawRayCone, cfgRayCone, urlRayCone.focalLengthCm);
    const stateRayCone = buildInitialModeAStateFromUrl(rawRayCone, cfgRayCone, urlRayCone, fRayCone);
    expect(stateRayCone.rayDisplayLevel).toBe(2);
    expect(stateRayCone.showLightCone).toBe(true);

    const rawBulb = new URLSearchParams('source=point-bulb&f=15');
    const urlBulb = parseConvexLensUrlParams(rawBulb);
    const cfgBulb = parseInitialModeConfig(rawBulb);
    const fBulb = resolveInitialFocalLengthCm(rawBulb, cfgBulb, urlBulb.focalLengthCm);
    const stateBulb = buildInitialModeAStateFromUrl(rawBulb, cfgBulb, urlBulb, fBulb);
    expect(stateBulb.focalLengthCm).toBe(15);
    expect(stateBulb.objectDistanceCm).toBe(15);
  });

  it('useModeBState switches vitreous refractive index nPrime = 1.336 when f <= 2.2 cm', () => {
    let capturedEye: ReturnType<typeof useModeBState> | null = null;
    let capturedAir: ReturnType<typeof useModeBState> | null = null;

    function Probe({ f }: { f: number }) {
      const st = useModeBState({
        initialView: '3d',
        initialObject: 'sphere',
        initialFocalLengthCm: f,
        initialObjectDistanceCm: 15,
        initialRetinaEnabled: f <= 2.2,
      });
      if (f <= 2.2) capturedEye = st;
      else capturedAir = st;
      return null;
    }

    renderToStaticMarkup(<Probe f={1.7} />);
    renderToStaticMarkup(<Probe f={10} />);

    expect(capturedEye!.modeBNPrime).toBeCloseTo(1.336, 3);
    expect(capturedEye!.modeBRetinaEnabled).toBe(true);
    expect(capturedAir!.modeBNPrime).toBe(1);
    expect(capturedAir!.modeBRetinaEnabled).toBe(false);
  });

  it('useModeCState initializes eye-viewing geometry within safe optical rail bounds', () => {
    let captured: ReturnType<typeof useModeCState> | null = null;
    function Probe() {
      captured = useModeCState('view-lens');
      return null;
    }

    renderToStaticMarkup(<Probe />);

    expect(captured!.eyeSubMode).toBe('view-lens');
    expect(captured!.eyeViewLensX).toBe(0);
    expect(captured!.eyeViewObjU).toBeGreaterThanOrEqual(4);
    expect(captured!.eyeViewObjU).toBeLessThanOrEqual(35);
    expect(captured!.eyeViewingResult.primaryImageType).toBe('real');
    expect(Number.isFinite(captured!.eyeViewingResult.eyeResult.retinalBlurRadiusCm)).toBe(true);

    let capturedViewUrl: ReturnType<typeof useModeCState> | null = null;
    let capturedSingleUrl: ReturnType<typeof useModeCState> | null = null;
    function ProbeViewUrl() {
      capturedViewUrl = useModeCState('view-lens', { focalLengthCm: 14, objectDistanceCm: 22 });
      return null;
    }
    function ProbeSingleUrl() {
      capturedSingleUrl = useModeCState('single-eye', { focalLengthCm: 1.55, objectDistanceCm: 32, objectAtInfinity: false });
      return null;
    }
    renderToStaticMarkup(<ProbeViewUrl />);
    renderToStaticMarkup(<ProbeSingleUrl />);
    expect(capturedViewUrl!.eyeViewLensF).toBe(14);
    expect(capturedViewUrl!.eyeViewObjU).toBe(22);
    // Single-eye mode always auto-accommodates to objectDistanceCm = 32 cm -> 1 / (1/1.70 + 1/32) ≈ 1.614 cm
    expect(capturedSingleUrl!.eyeFocalLengthCm).toBeCloseTo(1.614, 3);
    expect(capturedSingleUrl!.eyeObjectDistCm).toBe(32);
    expect(capturedSingleUrl!.eyeObjectAtInfinity).toBe(false);
  });

  it('computeEyeViewingMinGlassesGapCm increases monotonically as focal length shortens and prevents lens-glasses collision', () => {
    const gapLongF = computeEyeViewingMinGlassesGapCm(18);
    const gapShortF = computeEyeViewingMinGlassesGapCm(5);
    expect(gapShortF).toBeGreaterThan(gapLongF);
    const minEyeWithGlasses = computeEyeViewingMinEyeXCm(5, true);
    expect(minEyeWithGlasses).toBeGreaterThanOrEqual(gapShortF + EYE_VIEWING_MIN_GLASSES_TO_EYE_CM - 1e-6);
    expect(computeEyeViewingMinEyeXCm(5, false)).toBe(3);
  });
});
