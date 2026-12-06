/**
 * Cross-scene rendering quality governor & classroom display protection (ADR-050).
 *
 * Intentionally zero Three.js / React / UI dependencies so 2D, 2.5D, and 3D
 * lessons can all share the exact same 4K-iGPU pixel-fill cap, frame-time
 * auto-downgrade policy, and background-tab hibernation without pulling WebGL
 * into lightweight 2D standalone bundles.
 */

export type QualityTier = 'high' | 'balanced' | 'safe';
export type QualityMode = 'auto' | QualityTier;

export type QualityProfile = {
  tier: QualityTier;
  label: string;
  /** Maximum backing-buffer vertical pixels (protects 4K classroom displays on iGPUs). */
  maxPixelHeight: number;
  /** Upper DPR cap before applying maxPixelHeight clamping. */
  maxDpr: number;
  /** Environment reflection multiplier (scaled down gently in safe tier). */
  envIntensityScale: number;
  /** Whether soft ground contact shadow plane is rendered. */
  contactShadow: boolean;
};

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    label: '高画质',
    maxPixelHeight: 1440,
    maxDpr: 2,
    envIntensityScale: 1.0,
    contactShadow: true,
  },
  balanced: {
    tier: 'balanced',
    label: '标准',
    maxPixelHeight: 1080,
    maxDpr: 1.5,
    envIntensityScale: 1.0,
    contactShadow: true,
  },
  safe: {
    tier: 'safe',
    label: '流畅',
    maxPixelHeight: 810,
    maxDpr: 1.0,
    envIntensityScale: 0.78,
    contactShadow: false,
  },
};

const TIER_ORDER: readonly QualityTier[] = ['high', 'balanced', 'safe'];

/**
 * Compute a safe device pixel ratio that never exceeds either the tier's DPR
 * limit or its vertical pixel budget (crucial on 4K classroom touchscreens
 * powered by Intel UHD/Iris integrated graphics).
 */
export function computeCappedPixelRatio(
  cssHeight: number,
  rawDpr: number,
  tier: QualityTier,
): number {
  const profile = QUALITY_PROFILES[tier];
  const safeHeight = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 720);
  const safeDpr = Math.max(1, Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1);
  const heightCapDpr = profile.maxPixelHeight / safeHeight;
  const bounded = Math.min(safeDpr, profile.maxDpr, heightCapDpr);
  // Honor the tier's vertical pixel budget strictly (no arbitrary 0.75 DPR floor
  // that would double backing height on 2160px CSS viewports); only guard against <= 0.
  return Math.max(1 / safeHeight, bounded);
}

export type QualityChangeReason = 'manual' | 'auto-downgrade';

export type QualityGovernorOptions = {
  initialMode?: QualityMode;
  /** Starting tier when mode === 'auto'. Defaults to 'balanced' for classroom safety. */
  autoStartTier?: QualityTier;
  /** Frame time (ms) above which a frame counts as slow. Default 24 ms (~41.6 fps). */
  slowFrameMs?: number;
  /** Number of valid frames in each evaluation window. Default 18. */
  windowSize?: number;
  /** Ratio of slow frames in window required to downgrade. Default 0.6. */
  downgradeRatio?: number;
  onTierChange?: (tier: QualityTier, reason: QualityChangeReason) => void;
};

export type QualityGovernor = {
  getMode: () => QualityMode;
  getTier: () => QualityTier;
  getProfile: () => QualityProfile;
  setMode: (mode: QualityMode) => QualityTier;
  /** Feed elapsed wall-clock ms of an active rendered frame (ignore idle pauses). */
  recordFrameDuration: (frameMs: number) => QualityTier;
  resetSamples: () => void;
};

export function createQualityGovernor(options: QualityGovernorOptions = {}): QualityGovernor {
  const autoStartTier: QualityTier = options.autoStartTier ?? 'balanced';
  const slowFrameMs = options.slowFrameMs ?? 24;
  const windowSize = Math.max(6, options.windowSize ?? 18);
  const downgradeRatio = options.downgradeRatio ?? 0.6;
  const onTierChange = options.onTierChange;

  let mode: QualityMode = options.initialMode ?? 'auto';
  let currentTier: QualityTier = mode === 'auto' ? autoStartTier : mode;
  let sampleCount = 0;
  let slowCount = 0;

  const resetSamples = () => {
    sampleCount = 0;
    slowCount = 0;
  };

  const setMode = (nextMode: QualityMode): QualityTier => {
    mode = nextMode;
    resetSamples();
    const nextTier: QualityTier = nextMode === 'auto' ? autoStartTier : nextMode;
    if (nextTier !== currentTier) {
      currentTier = nextTier;
      onTierChange?.(currentTier, 'manual');
    }
    return currentTier;
  };

  const recordFrameDuration = (frameMs: number): QualityTier => {
    if (mode !== 'auto') return currentTier;
    // Ignore invalid spikes (tab switch / alert / idle gap > 250ms or <= 0)
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) {
      return currentTier;
    }
    sampleCount += 1;
    if (frameMs > slowFrameMs) slowCount += 1;

    if (sampleCount >= windowSize) {
      const ratio = slowCount / sampleCount;
      resetSamples();
      if (ratio >= downgradeRatio) {
        const idx = TIER_ORDER.indexOf(currentTier);
        if (idx >= 0 && idx < TIER_ORDER.length - 1) {
          currentTier = TIER_ORDER[idx + 1]!;
          onTierChange?.(currentTier, 'auto-downgrade');
        }
      }
    }
    return currentTier;
  };

  return {
    getMode: () => mode,
    getTier: () => currentTier,
    getProfile: () => QUALITY_PROFILES[currentTier],
    setMode,
    recordFrameDuration,
    resetSamples,
  };
}

/**
 * Suspend active rAF loops while the browser tab is hidden (e.g., teacher
 * switches back to PowerPoint on a classroom display) and resume immediately
 * when visible again.
 */
export function bindPageVisibilityPause(
  onHide: () => void,
  onShow: () => void,
): () => void {
  if (typeof document === 'undefined') return () => {};
  const handleVisibility = () => {
    if (document.hidden) onHide();
    else onShow();
  };
  document.addEventListener('visibilitychange', handleVisibility);
  return () => {
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}
