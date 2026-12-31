import type {
  RayDisplayLevel,
  ScreenMaterialKind,
  SourceKind,
} from '../../domain/optics/presets';
import type { QualityMode, QualityTier } from '../qualityGovernor';
import type { BenchRulerMode } from './opticalBenchBuilder';
import type { GpuOccluderMode } from './screenApertureShader';

export type ConvexLensCameraPreset = 'studio' | 'side-2d' | 'screen-rear';

export type FLedAlignmentMode = 'above-axis' | 'center-axis';

export interface SplitConjugateConfig {
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  occluderXCm: number;
  onDragObjectDistance?: (nextU: number) => void;
  onDragLensPosition?: (nextLensX: number, nextLensY: number) => void;
  onDragScreenDistance?: (nextScreenX: number) => void;
}

export interface ConvexLensCanvasProps {
  fLedAlign: FLedAlignmentMode;
  focalLengthCm: number;
  lensXCm: number;
  objectDistanceCm: number;
  screenDistanceCm: number;
  sourceKind: SourceKind;
  sourceDiameterCm: number;
  sourceOffsetYCm: number;
  collimatedParallel: boolean;
  screenMaterial: ScreenMaterialKind;
  rulerMode?: BenchRulerMode;
  screenRemoved?: boolean;
  showSpatialImage?: boolean;
  showSpatialSilhouette?: boolean;
  oneShapeRayTarget?: 'silhouette' | 'source';
  occluderMode: GpuOccluderMode;
  occluderXCm: number;
  occluderOffsetYCm: number;
  occluderCardSizeCm?: number;
  showBlindZone?: boolean;
  showUmbraZone?: boolean;
  showAxisAndFocal?: boolean;
  rayDisplayLevel: RayDisplayLevel;
  showLightCone?: boolean;
  candleBaseYCm: number;
  waxHeightCm: number;
  candleProbeEnabled?: boolean;
  candleProbeFrac?: number;
  candleProbeAutoScan?: boolean;
  onDragCandleProbeFrac?: (frac: number) => void;
  onCandleProbeScanSync?: (frac: number) => void;
  lensOffsetYCm: number;
  screenOffsetYCm: number;
  reversibilityGhostXCm: number | null;
  reverseRays?: boolean;
  rayAnimNonce?: number;
  rayAnimHidden?: boolean;
  onRayAnimComplete?: () => void;
  mirrorOpticalX?: boolean;
  splitConjugate?: SplitConjugateConfig | null;
  isSplitPane?: boolean;
  minObjectDistanceCm?: number;
  externalCameraPose?: { id: number; pos: [number, number, number]; target: [number, number, number] } | null;
  onCameraPoseChange?: (pos: [number, number, number], target: [number, number, number]) => void;
  onRegisterPoseApplier?: (
    applier: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  onRegisterPoseGetter?: (
    getter: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  qualityMode: QualityMode;
  cameraCommand: { id: number; preset: ConvexLensCameraPreset } | null;
  onActiveTierChange?: (tier: QualityTier) => void;
  onDragObjectDistance?: (nextU: number) => void;
  onDragSourceOffsetY?: (nextY: number) => void;
  onDragCandleBaseY?: (nextY: number) => void;
  onDragLensPosition?: (nextLensX: number, nextLensY: number) => void;
  onDragScreenDistance?: (nextScreenX: number) => void;
  onDragScreenOffsetY?: (nextY: number) => void;
  onDragOccluderX?: (nextOccX: number) => void;
  onDragOccluderOffsetY?: (nextOccY: number) => void;
  onRenderStatusChange?: (status: { ready: boolean; error?: string }) => void;
}

export function buildUpperSplitParams(p: ConvexLensCanvasProps): ConvexLensCanvasProps {
  const sc = p.splitConjugate!;
  return {
    ...p,
    lensXCm: sc.lensXCm,
    objectDistanceCm: sc.objectDistanceCm,
    screenDistanceCm: sc.screenDistanceCm,
    occluderXCm: sc.occluderXCm,
    mirrorOpticalX: true,
    isSplitPane: true,
    reverseRays: false,
    reversibilityGhostXCm: null,
    onDragObjectDistance: sc.onDragObjectDistance ?? p.onDragObjectDistance,
    onDragLensPosition: sc.onDragLensPosition ?? p.onDragLensPosition,
    onDragScreenDistance: sc.onDragScreenDistance ?? p.onDragScreenDistance,
    onDragOccluderX: undefined,
    onDragOccluderOffsetY: undefined,
  };
}
