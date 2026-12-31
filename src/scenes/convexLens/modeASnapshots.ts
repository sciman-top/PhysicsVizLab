import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  CANDLE_CENTER_AXIS_BASE_Y_CM,
  CANDLE_DEFAULT_WAX_HEIGHT_CM,
  DEFAULT_SCREEN_DISTANCE_CM,
  MAX_FOCAL_LENGTH_CM,
  MAX_OBJECT_DISTANCE_CM,
  MIN_FOCAL_LENGTH_CM,
  type RayDisplayLevel,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import type { FLedAlignmentMode } from '../../render/ConvexLensCanvas';
import type { ModeBObjectKind } from '../../render/optics/modeB3dImage';
import type { ModeBViewMode } from './ModeBPanel';

export const RAY_SHORT_LABELS: Record<RayDisplayLevel, string> = {
  0: '无线',
  1: '二线',
  2: '三线',
  3: '光锥',
  4: '全显',
  5: '五线',
};

export const SOURCE_KINDS = ['f-led', 'candle', 'point-bulb', 'uniform-disk'] as const;
export const SCREEN_MATERIALS = ['black-matte', 'white-matte', 'frosted-glass'] as const;
export const RAY_LEVELS = [0, 1, 2, 3, 4, 5] as const;

export type ModeASourceKey = SourceKind | 'parallel';

export interface ModeASourceSnapshot {
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  fLedAlign: FLedAlignmentMode;
  candleAlign: FLedAlignmentMode;
  sourceDiameterCm: number;
  sourceOffsetYCm: number;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  showSpatialImage: boolean;
  showSpatialSilhouette: boolean;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone: boolean;
  showBlindZone: boolean;
  showUmbraZone: boolean;
  showAxisAndFocal: boolean;
  candleBaseYCm: number;
  waxHeightCm: number;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  autoFocusScreen: boolean;
  autoFocusShadow: boolean;
  candleProbeEnabled: boolean;
  candleProbeFrac: number;
  candleProbeAutoScan: boolean;
}

export function getDefaultSnapshotForSource(key: ModeASourceKey): ModeASourceSnapshot {
  const base: ModeASourceSnapshot = {
    focalLengthCm: 10,
    lensXCm: 0,
    objectDistanceCm: 30,
    screenDistanceCm: DEFAULT_SCREEN_DISTANCE_CM,
    fLedAlign: 'center-axis',
    candleAlign: 'center-axis',
    sourceDiameterCm: 12,
    sourceOffsetYCm: 0,
    screenMaterial: 'black-matte',
    screenRemoved: true,
    showSpatialImage: true,
    showSpatialSilhouette: false,
    rayDisplayLevel: 1,
    showLightCone: false,
    showBlindZone: true,
    showUmbraZone: true,
    showAxisAndFocal: true,
    candleBaseYCm: CANDLE_CENTER_AXIS_BASE_Y_CM,
    waxHeightCm: CANDLE_DEFAULT_WAX_HEIGHT_CM,
    lensOffsetYCm: 0,
    screenOffsetYCm: 0,
    autoFocusScreen: false,
    autoFocusShadow: false,
    candleProbeEnabled: false,
    candleProbeFrac: 1,
    candleProbeAutoScan: false,
  };
  if (key === 'point-bulb') {
    return {
      ...base,
      objectDistanceCm: 10,
      rayDisplayLevel: 1,
      showLightCone: false,
    };
  }
  if (key === 'f-led') {
    return {
      ...base,
      objectDistanceCm: 30,
      screenDistanceCm: 30,
      screenMaterial: 'black-matte',
      screenRemoved: false,
      showSpatialImage: false,
      showAxisAndFocal: false,
      rayDisplayLevel: 0,
      showLightCone: false,
    };
  }
  if (key === 'uniform-disk') {
    return {
      ...base,
      objectDistanceCm: 25,
      screenDistanceCm: 30,
      screenRemoved: false,
      rayDisplayLevel: 0,
      showLightCone: true,
    };
  }
  if (key === 'parallel') {
    return {
      ...base,
      objectDistanceCm: 25,
      screenDistanceCm: 20,
      screenRemoved: false,
      rayDisplayLevel: 1,
      showLightCone: true,
    };
  }
  return base;
}

/**
 * Minimum object distance in dual reversibility split-view rounded up to the 0.5 cm slider grid
 * so the conjugate image distance v = u*f/(u-f) always fits inside the safe bench rail span.
 */
export function computeSplitMinRealU(focalLengthCm: number): number {
  const minForBench =
    (focalLengthCm * MAX_OBJECT_DISTANCE_CM) / Math.max(2, MAX_OBJECT_DISTANCE_CM - focalLengthCm);
  return Math.ceil(Math.max(focalLengthCm + 0.8, minForBench) / 0.5) * 0.5;
}

export interface InitialModeConfig {
  mode: 'mode-a' | 'mode-b' | 'mode-c';
  eyeSub: 'single-eye' | 'view-lens';
  obj: ModeBObjectKind;
  view: ModeBViewMode;
  screenRemoved: boolean;
}

export function parseInitialModeConfig(rawUrlParams: URLSearchParams): InitialModeConfig {
  const rawMode = rawUrlParams.get('mode')?.trim().toLowerCase() ?? null;
  const rawView = (rawUrlParams.get('modeBView') ?? rawUrlParams.get('view'))?.trim().toLowerCase() ?? null;
  const hasModeBView = rawView === '2d' || rawView === '3d';
  let mode: 'mode-a' | 'mode-b' | 'mode-c' = 'mode-a';
  let eyeSub: 'single-eye' | 'view-lens' = 'single-eye';
  if (rawMode === 'mode-a' || rawMode === 'mode-b' || rawMode === 'mode-c') {
    mode = rawMode;
  } else if (rawMode === 'eye-single') {
    mode = 'mode-c';
    eyeSub = 'single-eye';
  } else if (rawMode === 'eye-view') {
    mode = 'mode-c';
    eyeSub = 'view-lens';
  } else if (hasModeBView) {
    mode = 'mode-b';
  }
  const view: ModeBViewMode = rawView === '3d' ? '3d' : '2d';
  const rawObj = rawUrlParams.get('obj')?.trim().toLowerCase();
  const obj: ModeBObjectKind = rawObj === 'cube' || rawObj === 'cone' ? rawObj : 'sphere';
  const rawV = rawUrlParams.get('v')?.trim() ?? '';
  const parsedV = rawV !== '' ? Number(rawV) : Number.NaN;
  const rawScreen = rawUrlParams.get('screen')?.trim().toLowerCase() ?? '';
  const explicitScreenNone = rawScreen === 'none';
  const hasExplicitScreen =
    !explicitScreenNone &&
    ((Number.isFinite(parsedV) && parsedV > 0) ||
      (SCREEN_MATERIALS as readonly string[]).includes(rawScreen));
  return {
    mode,
    eyeSub,
    obj,
    view,
    screenRemoved: explicitScreenNone || !hasExplicitScreen,
  };
}

export function resolveInitialFocalLengthCm(
  rawUrlParams: URLSearchParams,
  initialModeConfig: InitialModeConfig,
  parsedUrlFocalCm: number,
): number {
  if (initialModeConfig.mode === 'mode-b') {
    const rawF = rawUrlParams.get('f');
    if (rawF !== null && rawF.trim() !== '') {
      const parsed = Number(rawF);
      if (Number.isFinite(parsed) && parsed > 0) {
        const minF = initialModeConfig.view === '2d' ? BENCH_FOCAL_MIN_CM : MIN_FOCAL_LENGTH_CM;
        return Number(Math.max(minF, Math.min(MAX_FOCAL_LENGTH_CM, parsed)).toFixed(2));
      }
    }
  }
  return Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, parsedUrlFocalCm));
}
