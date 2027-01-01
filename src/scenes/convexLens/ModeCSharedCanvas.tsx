import { EYE_VIEWING_MIN_GLASSES_TO_EYE_CM } from '../../domain/optics/presets';
import { ModeCCanvas, type ModeCCameraPreset } from '../../render/optics/ModeCCanvas';
import type { QualityMode, QualityTier } from '../../render/qualityGovernor';
import type { useModeCState } from './useModeCState';

export interface ModeCSharedCanvasProps {
  readonly modeC: ReturnType<typeof useModeCState>;
  readonly qualityMode: QualityMode;
  readonly cameraCommand: { id: number; preset: ModeCCameraPreset } | null;
  readonly onActiveTierChange: (tier: QualityTier) => void;
  readonly onRegisterPoseApplier: (
    fn: ((pos: [number, number, number], target: [number, number, number], smooth?: boolean) => void) | null,
  ) => void;
  readonly onRegisterPoseGetter: (
    fn: (() => { pos: [number, number, number]; target: [number, number, number] }) | null,
  ) => void;
  readonly onRenderStatusChange: (status: { ready: boolean; error?: string }) => void;
}

/**
 * Shared single WebGL canvas for both Mode C sub-modes ('single-eye' and 'view-lens').
 * Keeping a single mounted <ModeCCanvas> prevents tearing down and recreating the
 * Three.js WebGLRenderer when switching between "眼睛与眼镜" and "眼观实像".
 */
export function ModeCSharedCanvas({
  modeC,
  qualityMode,
  cameraCommand,
  onActiveTierChange,
  onRegisterPoseApplier,
  onRegisterPoseGetter,
  onRenderStatusChange,
}: ModeCSharedCanvasProps) {
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <ModeCCanvas
        eyeSubMode={modeC.eyeSubMode}
        eyeFocalLengthCm={modeC.eyeFocalLengthCm}
        eyeAxialElongationCm={modeC.eyeAxialElongationCm}
        eyeGlassesEnabled={modeC.eyeGlassesEnabled}
        eyeGlassesFocalCm={modeC.eyeGlassesFocalCm}
        eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
        eyeObjectDistCm={modeC.eyeObjectDistCm}
        eyeShowLabels={modeC.eyeSubMode === 'view-lens' ? modeC.eyeViewShowLabels : modeC.eyeShowLabels}
        eyeViewSourceKind={modeC.eyeViewSourceKind}
        eyeViewLensF={modeC.eyeViewLensF}
        eyeViewLensX={modeC.eyeViewLensX}
        eyeViewObjU={modeC.eyeViewObjU}
        eyeViewEyeX={modeC.eyeViewEyeX}
        eyeViewGlassesEnabled={modeC.eyeViewGlassesEnabled}
        eyeViewGlassesFocalCm={modeC.eyeViewGlassesFocalCm}
        eyeViewGlassesX={modeC.eyeViewGlassesX}
        qualityMode={qualityMode}
        cameraCommand={cameraCommand}
        onActiveTierChange={onActiveTierChange}
        onDragEyeViewX={modeC.updateEyeViewEyeX}
        onDragEyeViewLensX={modeC.updateEyeViewLensX}
        onDragEyeViewObjU={modeC.setEyeViewObjU}
        onDragEyeViewGlassesX={(nextGX) => {
          modeC.setEyeViewGlassesX(
            Number(
              Math.max(modeC.minGlassesGapCm, Math.min(modeC.eyeViewEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, nextGX)).toFixed(1),
            ),
          );
        }}
        onRegisterPoseApplier={onRegisterPoseApplier}
        onRegisterPoseGetter={onRegisterPoseGetter}
        onRenderStatusChange={onRenderStatusChange}
      />
    </div>
  );
}
