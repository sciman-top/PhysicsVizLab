import { EyeViewingPerceptionCard } from '../../EyeViewingPanels';
import type { useModeCState } from '../../useModeCState';

export interface EyeViewingStageViewProps {
  readonly modeC: ReturnType<typeof useModeCState>;
  readonly overlayRightOffsetPx: number;
}

export function EyeViewingStageView({ modeC, overlayRightOffsetPx }: EyeViewingStageViewProps) {
  return (
    <EyeViewingPerceptionCard
      result={modeC.eyeViewingResult}
      sourceKind={modeC.eyeViewSourceKind}
      lensFocalLengthCm={modeC.eyeViewLensF}
      objectDistanceCm={modeC.eyeViewObjU}
      eyeXCm={modeC.eyeViewEyeX}
      glassesEnabled={modeC.eyeViewGlassesEnabled}
      glassesFocalCm={modeC.eyeViewGlassesFocalCm}
      glassesXCm={modeC.eyeViewGlassesX}
      rightOffsetPx={overlayRightOffsetPx}
    />
  );
}
