import { ModeB2DRayLocusCanvas } from '../../../../render/optics/ModeB2DRayLocusCanvas';
import { ModeBCanvas, type ModeBCameraPreset } from '../../../../render/optics/ModeBCanvas';
import type { BenchRulerMode } from '../../../../render/optics/opticalBenchBuilder';
import type { QualityMode, QualityTier } from '../../../../render/qualityGovernor';
import { ModeBStageOverlays } from '../../ModeBCDStageOverlays';
import type { useModeBState } from '../../useModeBState';

export interface ModeBStageViewProps {
  readonly modeB: ReturnType<typeof useModeBState>;
  readonly benchRulerMode: BenchRulerMode;
  readonly qualityMode: QualityMode;
  readonly cameraCommand: { id: number; preset: ModeBCameraPreset } | null;
  readonly overlayRightOffsetPx: number;
  readonly onActiveTierChange: (tier: QualityTier) => void;
  readonly onRegisterPoseApplier: (
    fn: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  readonly onRegisterPoseGetter: (
    fn: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  readonly onRenderStatusChange: (status: { ready: boolean; error?: string }) => void;
}

export function ModeBStageView({
  modeB,
  benchRulerMode,
  qualityMode,
  cameraCommand,
  overlayRightOffsetPx,
  onActiveTierChange,
  onRegisterPoseApplier,
  onRegisterPoseGetter,
  onRenderStatusChange,
}: ModeBStageViewProps) {
  return (
    <>
      {modeB.modeBViewMode === '2d' ? (
        <div style={{ position: 'absolute', inset: 0, zIndex: 2 }}>
          <ModeB2DRayLocusCanvas
            shape={modeB.modeB2DShape}
            focalLengthCm={modeB.focalLengthCm}
            objectDistanceCm={modeB.objectDistanceCm}
            minObjectDistanceCm={modeB.modeBMinU}
            pointProgress={modeB.modeB2DPointT}
            playing={modeB.modeB2DPlaying}
            showFullLocus={modeB.modeB2DShowFullLocus}
            resetViewNonce={modeB.modeB2DResetNonce}
            onPointProgressChange={modeB.setModeB2DPointT}
            onPlayingChange={modeB.setModeB2DPlaying}
            onObjectDistanceChange={modeB.setObjectDistanceCm}
          />
        </div>
      ) : (
        <div style={{ position: 'absolute', inset: 0 }}>
          <ModeBCanvas
            modeBObject={modeB.modeBObject}
            modeBRetinaEnabled={modeB.modeBRetinaEnabled}
            modeBRetinaDistCm={modeB.modeBRetinaDistCm}
            modeBRetinaBlurFactor={modeB.modeBRetinaMetrics.blurFactor}
            overlayRightOffsetPx={overlayRightOffsetPx}
            focalLengthCm={modeB.focalLengthCm}
            lensXCm={modeB.lensXCm}
            lensOffsetYCm={modeB.lensOffsetYCm}
            objectDistanceCm={modeB.objectDistanceCm}
            rulerMode={benchRulerMode}
            qualityMode={qualityMode}
            cameraCommand={cameraCommand}
            onActiveTierChange={onActiveTierChange}
            onDragObjectDistance={modeB.setObjectDistanceCm}
            onDragLensPosition={modeB.handleDragLensPosition}
            onRegisterPoseApplier={onRegisterPoseApplier}
            onRegisterPoseGetter={onRegisterPoseGetter}
            onRenderStatusChange={onRenderStatusChange}
          />
        </div>
      )}

      <ModeBStageOverlays
        modeBViewMode={modeB.modeBViewMode}
        modeBObject={modeB.modeBObject}
        modeB2DShape={modeB.modeB2DShape}
        modeB2DPointT={modeB.modeB2DPointT}
        modeBRetinaEnabled={modeB.modeBRetinaEnabled}
        modeBRetinaDistCm={modeB.modeBRetinaDistCm}
        modeBRetinaMetrics={modeB.modeBRetinaMetrics}
        modeBNPrime={modeB.modeBNPrime}
        modeBImaging={modeB.modeBImaging}
        sphereState={modeB.sphereState}
        focalLengthCm={modeB.focalLengthCm}
        objectDistanceCm={modeB.objectDistanceCm}
        paraxial={modeB.paraxial}
        overlayRightOffsetPx={overlayRightOffsetPx}
        onChangeRetinaDistCm={modeB.setModeBRetinaDistCm}
      />
    </>
  );
}
