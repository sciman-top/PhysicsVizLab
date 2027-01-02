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
  /** Whether on-demand static shadow maps (`shadowAutoUpdate: false`) are enabled. */
  onDemandShadows: boolean;
  /** Whether real-time directional soft shadow maps are enabled (high tier only). */
  shadows: boolean;
};

export const QUALITY_PROFILES: Record<QualityTier, QualityProfile> = {
  high: {
    tier: 'high',
    label: '高画质',
    maxPixelHeight: 1440,
    maxDpr: 2,
    envIntensityScale: 1.0,
    contactShadow: true,
    onDemandShadows: true,
    shadows: true,
  },
  balanced: {
    tier: 'balanced',
    label: '标准',
    maxPixelHeight: 1080,
    maxDpr: 1.5,
    envIntensityScale: 1.0,
    contactShadow: true,
    onDemandShadows: true,
    shadows: false,
  },
  safe: {
    tier: 'safe',
    label: '流畅',
    maxPixelHeight: 810,
    maxDpr: 1.0,
    envIntensityScale: 0.78,
    contactShadow: false,
    onDemandShadows: false,
    shadows: false,
  },
};

const TIER_ORDER: readonly QualityTier[] = ['high', 'balanced', 'safe'];

/**
 * True when launched by the deterministic offline video renderer (`?videoRender=1`).
 * Never affects interactive classroom/browser sessions.
 */
export function isVideoRenderMode(search?: string): boolean {
  const qs =
    search !== undefined
      ? search
      : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '';
  if (!qs) return false;
  try {
    return new URLSearchParams(qs).get('videoRender') === '1';
  } catch {
    return false;
  }
}

/**
 * Compute a safe device pixel ratio that never exceeds either the tier's DPR
 * limit or its vertical pixel budget (crucial on 4K classroom touchscreens
 * powered by Intel UHD/Iris integrated graphics).
 */
export function computeCappedPixelRatio(
  cssHeight: number,
  rawDpr: number,
  tier: QualityTier,
  videoRender: boolean = isVideoRenderMode(),
): number {
  const profile = QUALITY_PROFILES[tier];
  const safeHeight = Math.max(1, Number.isFinite(cssHeight) ? cssHeight : 720);
  const safeDpr = Math.max(0.5, Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1);
  const maxPixelHeight = videoRender ? 2160 : profile.maxPixelHeight;
  const maxDpr = videoRender ? 2 : profile.maxDpr;
  const heightCapDpr = maxPixelHeight / safeHeight;
  const bounded = Math.min(safeDpr, maxDpr, heightCapDpr);
  // Honor the tier's vertical pixel budget strictly (no arbitrary 0.75 DPR floor
  // that would double backing height on 2160px CSS viewports); only guard against <= 0.
  return Math.max(1 / safeHeight, bounded);
}

export type QualityChangeReason = 'manual' | 'auto-downgrade' | 'auto-upgrade';

export type QualityGovernorOptions = {
  initialMode?: QualityMode;
  /** Starting (and maximum auto-recovery) tier when mode === 'auto'. Defaults to 'balanced'. */
  autoStartTier?: QualityTier;
  /** Frame time (ms) above which a frame counts as slow. Default 24 ms (~41.6 fps). */
  slowFrameMs?: number;
  /** Frame interval (ms) allowing recovery. Default 18 ms accommodates 60 Hz with jitter. */
  fastFrameMs?: number;
  /** Number of valid frames in each evaluation window. Default 18. */
  windowSize?: number;
  /** Ratio of slow frames in window required to downgrade. Default 0.6. */
  downgradeRatio?: number;
  /** Consecutive fast windows required before stepping back up one tier. Default 2. */
  upgradeWindows?: number;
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
  const videoRenderLock = isVideoRenderMode();
  const autoStartTier: QualityTier = videoRenderLock ? 'high' : (options.autoStartTier ?? 'balanced');
  const minTierIdx = TIER_ORDER.indexOf(autoStartTier);
  const slowFrameMs = options.slowFrameMs ?? 24;
  const fastFrameMs = options.fastFrameMs ?? 18;
  const windowSize = Math.max(6, options.windowSize ?? 18);
  const downgradeRatio = options.downgradeRatio ?? 0.6;
  const upgradeWindows = Math.max(1, options.upgradeWindows ?? 2);
  const onTierChange = options.onTierChange;

  let mode: QualityMode = videoRenderLock ? 'high' : (options.initialMode ?? 'auto');
  let currentTier: QualityTier = mode === 'auto' ? autoStartTier : mode;
  let sampleCount = 0;
  let slowCount = 0;
  let fastCount = 0;
  let consecutiveFastWindows = 0;

  const resetSamples = () => {
    sampleCount = 0;
    slowCount = 0;
    fastCount = 0;
    consecutiveFastWindows = 0;
  };

  const setMode = (nextMode: QualityMode): QualityTier => {
    if (videoRenderLock) {
      mode = 'high';
      currentTier = 'high';
      return currentTier;
    }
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
    if (videoRenderLock || mode !== 'auto') return currentTier;
    // Ignore invalid spikes (tab switch / alert / idle gap > 250ms or <= 0)
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) {
      return currentTier;
    }
    sampleCount += 1;
    if (frameMs > slowFrameMs) slowCount += 1;
    if (frameMs <= fastFrameMs) fastCount += 1;

    if (sampleCount >= windowSize) {
      const slowRatio = slowCount / sampleCount;
      const fastRatio = fastCount / sampleCount;
      sampleCount = 0;
      slowCount = 0;
      fastCount = 0;
      const idx = TIER_ORDER.indexOf(currentTier);
      if (slowRatio >= downgradeRatio) {
        consecutiveFastWindows = 0;
        if (idx >= 0 && idx < TIER_ORDER.length - 1) {
          currentTier = TIER_ORDER[idx + 1]!;
          onTierChange?.(currentTier, 'auto-downgrade');
        }
      } else if (fastRatio >= 0.9 && idx > minTierIdx) {
        consecutiveFastWindows += 1;
        if (consecutiveFastWindows >= upgradeWindows) {
          consecutiveFastWindows = 0;
          currentTier = TIER_ORDER[idx - 1]!;
          onTierChange?.(currentTier, 'auto-upgrade');
        }
      } else {
        consecutiveFastWindows = 0;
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
