import { describe, expect, it } from 'vitest';
import {
  hasLeftOpticalOccluder,
  resolveOpticalCapabilities,
  solveSilhouetteConjugate,
} from './opticalCapabilities';

describe('opticalCapabilities — single source of truth for occlusion & lens-view focus', () => {
  const baseInput = {
    sourceKind: 'candle' as const,
    collimatedParallel: false,
    focalLengthCm: 10,
    objectDistanceCm: 25,
    lensXCm: 0,
    lensOffsetYCm: 0,
    occluderMode: 2 as const,
    occluderXCm: -20,
    occluderOffsetYCm: 0,
    occluderCardSizeCm: 10.2,
    screenDistanceCm: 16.5,
    screenRemoved: false,
    reversibilitySplitView: false,
    showSpatialImage: true,
    showSpatialSilhouette: false,
  };

  it('OC-01: point-bulb + square baffle consistently disables silhouette conjugation and never redirects lens-view focus to occluder', () => {
    const cap = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'point-bulb',
      occluderMode: 1,
      occluderXCm: -15,
      screenDistanceCm: 30, // exact v_occ if baffle were treated as silhouette
    });
    expect(cap.hasLeftOpticalOccluder).toBe(false);
    expect(cap.silhouetteConjugate).toBeNull();
    expect(cap.canSnapShadow).toBe(false);
    expect(cap.canAutoFocusShadow).toBe(false);
    expect(cap.canShowSpatialSilhouette).toBe(false);
    expect(cap.preferredLensViewFocusTarget).toBe('source');
  });

  it('OC-02: candle/f-led + 1-shape screen supports BOTH autoFocusScreen and autoFocusShadow to contrast real image vs silhouette', () => {
    const capCandle = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'candle',
      occluderMode: 2,
      occluderXCm: -20,
    });
    expect(capCandle.canSnapRealImage).toBe(true);
    expect(capCandle.canAutoFocusScreen).toBe(true);
    expect(capCandle.canSnapShadow).toBe(true);
    expect(capCandle.canAutoFocusShadow).toBe(true);
    expect(capCandle.silhouetteConjugate?.vOccCm).toBeCloseTo(20, 4);

    // Uniform backlight + 1-shape screen keeps autoFocusScreen disabled (no localized source image)
    const capDisk = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'uniform-disk',
      occluderMode: 2,
      occluderXCm: -20,
    });
    expect(capDisk.canAutoFocusScreen).toBe(false);
    expect(capDisk.canAutoFocusShadow).toBe(true);
    expect(capDisk.preferredLensViewFocusTarget).toBe('occluder');
  });

  it('OC-03: through-lens focus syncs to real silhouette when screen is near v_occ, and to virtual silhouette when only silhouette indicator is shown', () => {
    // Screen snapped to source real image (16.7 cm) vs silhouette real image (20 cm)
    const nearSource = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'f-led',
      occluderMode: 2,
      occluderXCm: -20,
      screenDistanceCm: 16.7,
    });
    expect(nearSource.preferredLensViewFocusTarget).toBe('source');

    const nearSil = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'f-led',
      occluderMode: 2,
      occluderXCm: -20,
      screenDistanceCm: 20.0,
    });
    expect(nearSil.preferredLensViewFocusTarget).toBe('occluder');

    // Virtual silhouette inside focal length (u_occ = 6 < f = 10 -> v_occ = -15)
    const virtualBoth = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'candle',
      occluderMode: 2,
      occluderXCm: -6,
      showSpatialImage: true,
      showSpatialSilhouette: true,
    });
    expect(virtualBoth.spatialSilhouetteKind).toBe('virtual');
    expect(virtualBoth.preferredLensViewFocusTarget).toBe('source');

    const virtualSilhouetteOnly = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'candle',
      occluderMode: 2,
      occluderXCm: -6,
      showSpatialImage: false,
      showSpatialSilhouette: true,
    });
    expect(virtualSilhouetteOnly.preferredLensViewFocusTarget).toBe('occluder');
  });

  it('OC-04: rejects lens-attached baffle, focal-plane singularity, and collimated mode from silhouette conjugate', () => {
    expect(
      hasLeftOpticalOccluder({
        sourceKind: 'candle',
        collimatedParallel: false,
        objectDistanceCm: 25,
        occluderMode: 1,
        occluderXCm: 0,
      }),
    ).toBe(false);

    expect(
      solveSilhouetteConjugate({
        ...baseInput,
        occluderXCm: -10,
      }),
    ).toBeNull();

    const collimatedCap = resolveOpticalCapabilities({
      ...baseInput,
      collimatedParallel: true,
      occluderXCm: -15,
    });
    expect(collimatedCap.hasLeftOpticalOccluder).toBe(false);
    expect(collimatedCap.canSnapShadow).toBe(true);
    expect(collimatedCap.preferredLensViewFocusTarget).toBe('source');
  });

  it('OC-05: disables both canSnapRealImage and canAutoFocusScreen for uniform-disk + 1-shape screen', () => {
    const cap = resolveOpticalCapabilities({
      ...baseInput,
      sourceKind: 'uniform-disk',
      occluderMode: 2,
      occluderXCm: -20,
    });
    expect(cap.canSnapRealImage).toBe(false);
    expect(cap.canAutoFocusScreen).toBe(false);
    expect(cap.canSnapShadow).toBe(true);
    expect(cap.canAutoFocusShadow).toBe(true);
  });
});
