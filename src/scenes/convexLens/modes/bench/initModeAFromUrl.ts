import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  MAX_SCREEN_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
  MIN_SCREEN_DISTANCE_CM,
  parseConvexLensUrlParams,
} from '../../../../domain/optics/presets';
import { createInitialModeAState, type ModeAState } from '../../modeAReducer';
import {
  getDefaultSnapshotForSource,
  type InitialModeConfig,
} from '../../modeASnapshots';

/**
 * Build initial Mode A state from URL params while inheriting source defaults
 * (such as screen visibility and light-cone display for `uniform-disk` / `f-led`)
 * whenever the URL did not explicitly override those fields.
 */
export function buildInitialModeAStateFromUrl(
  rawUrlParams: URLSearchParams,
  initialModeConfig: InitialModeConfig,
  initialUrl: ReturnType<typeof parseConvexLensUrlParams>,
  initialFocalLengthCm: number,
): ModeAState {
  const rawU = rawUrlParams.get('u')?.trim() ?? '';
  const hasExplicitU = rawU !== '' && Number.isFinite(Number(rawU)) && Number(rawU) > 0;
  const rawV = rawUrlParams.get('v')?.trim() ?? '';
  const hasExplicitV = rawV !== '' && Number.isFinite(Number(rawV)) && Number(rawV) > 0;
  const rawScreen = rawUrlParams.get('screen')?.trim() ?? '';
  const hasExplicitScreen =
    rawScreen === 'none' ||
    rawScreen === 'black-matte' ||
    rawScreen === 'white-matte' ||
    rawScreen === 'frosted-glass' ||
    hasExplicitV;
  const hasExplicitRays =
    rawUrlParams.has('rays') || rawUrlParams.has('rayLevel') || rawUrlParams.has('cone');
  const rawSource = rawUrlParams.get('source')?.trim() ?? '';
  const hasExplicitSource =
    rawSource === 'candle' ||
    rawSource === 'f-led' ||
    rawSource === 'point-bulb' ||
    rawSource === 'uniform-disk' ||
    rawSource === 'parallel';

  const sourceDefaultSnap = getDefaultSnapshotForSource(initialUrl.sourceKind);
  const initF = Math.max(BENCH_FOCAL_MIN_CM, Math.min(BENCH_FOCAL_MAX_CM, initialFocalLengthCm));

  const useDefaultCandleU =
    !hasExplicitU && initialModeConfig.mode === 'mode-a' && initialUrl.sourceKind === 'candle';
  // Keep dynamic u = f from parseConvexLensUrlParams when `?source=point-bulb&f=...` omits `u`.
  const initU = useDefaultCandleU
    ? 30
    : !hasExplicitU && hasExplicitSource && initialUrl.sourceKind !== 'point-bulb'
      ? sourceDefaultSnap.objectDistanceCm
      : initialUrl.objectDistanceCm;

  const initScreenRemoved =
    !hasExplicitScreen && hasExplicitSource
      ? sourceDefaultSnap.screenRemoved
      : initialModeConfig.screenRemoved;

  const initScreenDist =
    useDefaultCandleU && !hasExplicitV && initU > initF + 0.1
      ? Number(
          Math.max(
            MIN_SCREEN_DISTANCE_CM,
            Math.min(MAX_SCREEN_DISTANCE_CM, (initU * initF) / (initU - initF)),
          ).toFixed(2),
        )
      : !hasExplicitV && hasExplicitSource
        ? sourceDefaultSnap.screenDistanceCm
        : initialUrl.screenDistanceCm;

  let initLensX = 0;
  const effectiveScreenSpan = initScreenRemoved ? MIN_SCREEN_DISTANCE_CM : initScreenDist;
  if (initU > BENCH_SAFE_MAX_X_CM && effectiveScreenSpan <= BENCH_SAFE_MAX_X_CM) {
    initLensX = Number(
      Math.max(0, Math.min(BENCH_SAFE_MAX_X_CM - effectiveScreenSpan, initU - BENCH_SAFE_MAX_X_CM)).toFixed(2),
    );
  } else if (effectiveScreenSpan > BENCH_SAFE_MAX_X_CM && initU <= BENCH_SAFE_MAX_X_CM) {
    initLensX = Number(
      (-Math.max(0, Math.min(BENCH_SAFE_MAX_X_CM - initU, effectiveScreenSpan - BENCH_SAFE_MAX_X_CM))).toFixed(2),
    );
  }
  const safeInitU = Number(
    Math.max(MIN_OBJECT_DISTANCE_CM, Math.min(initLensX - BENCH_SAFE_MIN_X_CM, initU)).toFixed(2),
  );
  const safeInitScreenDist = Number(
    Math.max(MIN_SCREEN_DISTANCE_CM, Math.min(BENCH_SAFE_MAX_X_CM - initLensX, initScreenDist)).toFixed(2),
  );

  const rawProbe = rawUrlParams.get('probeFrac');
  const parsedProbe = rawProbe !== null && rawProbe.trim() !== '' ? Number(rawProbe) : NaN;

  const rayDisplayLevel =
    !hasExplicitRays && hasExplicitSource
      ? sourceDefaultSnap.rayDisplayLevel
      : initialUrl.rayDisplayLevel === 3
        ? 0
        : initialUrl.rayDisplayLevel === 4
          ? 1
          : initialUrl.rayDisplayLevel;

  const showLightCone =
    !hasExplicitRays && hasExplicitSource
      ? sourceDefaultSnap.showLightCone
      : initialUrl.rayDisplayLevel === 3 || initialUrl.rayDisplayLevel === 4;

  return createInitialModeAState({
    focalLengthCm: initF,
    lensXCm: initLensX,
    objectDistanceCm: safeInitU,
    screenDistanceCm: safeInitScreenDist,
    rayDisplayLevel,
    showLightCone,
    sourceKind: initialUrl.sourceKind,
    screenMaterial: initialUrl.screenMaterial,
    screenRemoved: initScreenRemoved,
    candleProbeEnabled:
      rawUrlParams.get('candleProbe') === '1' || rawUrlParams.get('candleProbe') === 'true',
    candleProbeFrac: Number.isFinite(parsedProbe) ? Math.max(0, Math.min(1, parsedProbe)) : 1,
  });
}
