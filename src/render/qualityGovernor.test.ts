import { describe, expect, it, vi } from 'vitest';
import {
  computeCappedPixelRatio,
  createQualityGovernor,
  isVideoRenderMode,
  QUALITY_PROFILES,
} from './qualityGovernor';

describe('qualityGovernor (ADR-050 classroom iGPU protection)', () => {
  it('recovers at a real 60 Hz refresh interval after a temporary slowdown', () => {
    const gov = createQualityGovernor();
    for (let i = 0; i < 18; i += 1) gov.recordFrameDuration(1000 / 30);
    expect(gov.getTier()).toBe('safe');
    for (let i = 0; i < 18; i += 1) gov.recordFrameDuration(1000 / 60);
    expect(gov.getTier()).toBe('safe');
    for (let i = 0; i < 18; i += 1) gov.recordFrameDuration(1000 / 60);
    expect(gov.getTier()).toBe('balanced');
  });
  it('caps pixel ratio to protect 4K classroom displays on integrated GPUs', () => {
    // 1080px CSS height at DPR=2 (3840x2160 4K screen)
    expect(computeCappedPixelRatio(1080, 2, 'balanced')).toBeCloseTo(1.0, 5);
    expect(computeCappedPixelRatio(1080, 2, 'safe')).toBeCloseTo(0.75, 5);
    expect(computeCappedPixelRatio(1080, 2, 'high')).toBeCloseTo(1440 / 1080, 5);

    // 720px CSS height at DPR=2
    expect(computeCappedPixelRatio(720, 2, 'balanced')).toBeCloseTo(1.5, 5);
    expect(computeCappedPixelRatio(720, 2, 'safe')).toBeCloseTo(1.0, 5);

    // Standard 1080p DPR=1 display never upscales beyond native DPR
    expect(computeCappedPixelRatio(720, 1, 'high')).toBeCloseTo(1.0, 5);

    // 4K 100%-scaled viewport (cssHeight = 2160, DPR = 1) must still honor every tier's pixel budget
    expect(Math.round(2160 * computeCappedPixelRatio(2160, 1, 'safe'))).toBeLessThanOrEqual(QUALITY_PROFILES.safe.maxPixelHeight);
    expect(Math.round(2160 * computeCappedPixelRatio(2160, 1, 'balanced'))).toBeLessThanOrEqual(QUALITY_PROFILES.balanced.maxPixelHeight);
    expect(Math.round(2160 * computeCappedPixelRatio(2160, 1, 'high'))).toBeLessThanOrEqual(QUALITY_PROFILES.high.maxPixelHeight);
  });

  it('honors sub-1 effective canvas scale (e.g. 720p projector stage scale) down to 0.5 floor while guarding invalid inputs', () => {
    const projectorScale = 720 / 1080; // ~0.6667
    expect(computeCappedPixelRatio(1080, projectorScale, 'balanced')).toBeCloseTo(projectorScale, 5);
    expect(computeCappedPixelRatio(1080, projectorScale, 'high')).toBeCloseTo(projectorScale, 5);
    expect(computeCappedPixelRatio(1080, projectorScale, 'safe')).toBeCloseTo(projectorScale, 5);
    // Extreme sub-scale floors cleanly at 0.5 instead of collapsing to unreadably blurry buffers
    expect(computeCappedPixelRatio(720, 0.25, 'balanced')).toBeCloseTo(0.5, 5);
    // Invalid non-positive / NaN rawDpr falls back to 1.0
    expect(computeCappedPixelRatio(720, 0, 'balanced')).toBeCloseTo(1.0, 5);
    expect(computeCappedPixelRatio(720, -1, 'balanced')).toBeCloseTo(1.0, 5);
    expect(computeCappedPixelRatio(720, Number.NaN, 'balanced')).toBeCloseTo(1.0, 5);
  });

  it('auto-downgrades smoothly when sustained frame times exceed budget', () => {
    const changes: Array<[string, string]> = [];
    const gov = createQualityGovernor({
      initialMode: 'auto',
      autoStartTier: 'high',
      windowSize: 10,
      slowFrameMs: 24,
      downgradeRatio: 0.6,
      onTierChange: (tier, reason) => changes.push([tier, reason]),
    });

    expect(gov.getTier()).toBe('high');

    // Healthy 60fps window keeps 'high'
    for (let i = 0; i < 10; i += 1) gov.recordFrameDuration(16.6);
    expect(gov.getTier()).toBe('high');

    // Spikes > 250ms (tab switch / modal pause) are ignored
    for (let i = 0; i < 20; i += 1) gov.recordFrameDuration(420);
    expect(gov.getTier()).toBe('high');

    // Sustained 33ms (~30fps) triggers high -> balanced
    for (let i = 0; i < 10; i += 1) gov.recordFrameDuration(33);
    expect(gov.getTier()).toBe('balanced');

    // Another slow window triggers balanced -> safe
    for (let i = 0; i < 10; i += 1) gov.recordFrameDuration(38);
    expect(gov.getTier()).toBe('safe');
    expect(gov.getProfile().contactShadow).toBe(false);

    // Stays floored at safe
    for (let i = 0; i < 10; i += 1) gov.recordFrameDuration(45);
    expect(gov.getTier()).toBe('safe');

    expect(changes).toEqual([
      ['balanced', 'auto-downgrade'],
      ['safe', 'auto-downgrade'],
    ]);
  });

  it('detects ?videoRender=1 and unlocks supersampling pixel budget without affecting classroom defaults', () => {
    expect(isVideoRenderMode('')).toBe(false);
    expect(isVideoRenderMode('?stageOnly=1')).toBe(false);
    expect(isVideoRenderMode('?stageOnly=1&videoRender=1')).toBe(true);
    // In videoRender mode, 1080px CSS height at 1.5x / 2x DPR is preserved instead of clamped to 1.0
    expect(computeCappedPixelRatio(1080, 1.5, 'balanced', true)).toBeCloseTo(1.5, 5);
    expect(computeCappedPixelRatio(1080, 2.0, 'high', true)).toBeCloseTo(2.0, 5);
    // Interactive mode remains strictly protected
    expect(computeCappedPixelRatio(1080, 1.5, 'balanced', false)).toBeCloseTo(1.0, 5);
  });

  it('honors manual quality lock without auto-downgrading', () => {
    const onTierChange = vi.fn();
    const gov = createQualityGovernor({
      initialMode: 'high',
      windowSize: 6,
      onTierChange,
    });

    for (let i = 0; i < 18; i += 1) gov.recordFrameDuration(60);
    expect(gov.getTier()).toBe('high');
    expect(onTierChange).not.toHaveBeenCalled();

    gov.setMode('safe');
    expect(gov.getTier()).toBe('safe');
    expect(gov.getProfile()).toEqual(QUALITY_PROFILES.safe);
    expect(onTierChange).toHaveBeenCalledWith('safe', 'manual');
  });

  it('recovers smoothly back upward after sustained fast frames without exceeding autoStartTier', () => {
    const changes: Array<[string, string]> = [];
    const gov = createQualityGovernor({
      initialMode: 'auto',
      autoStartTier: 'high',
      windowSize: 8,
      slowFrameMs: 24,
      fastFrameMs: 15,
      upgradeWindows: 2,
      onTierChange: (tier, reason) => changes.push([tier, reason]),
    });

    // Transient slowdown drops high -> balanced
    for (let i = 0; i < 8; i += 1) gov.recordFrameDuration(32);
    expect(gov.getTier()).toBe('balanced');
    expect(gov.getProfile().shadows).toBe(false);

    // One fast window is not enough (hysteresis prevents ping-ponging)
    for (let i = 0; i < 8; i += 1) gov.recordFrameDuration(11);
    expect(gov.getTier()).toBe('balanced');

    // Second consecutive fast window restores balanced -> high
    for (let i = 0; i < 8; i += 1) gov.recordFrameDuration(11);
    expect(gov.getTier()).toBe('high');
    expect(gov.getProfile().shadows).toBe(true);
    expect(changes).toEqual([
      ['balanced', 'auto-downgrade'],
      ['high', 'auto-upgrade'],
    ]);
  });
});
