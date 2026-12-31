import { EyeViewingPerceptionCard } from '../../EyeViewingPanels';
import type { useModeCState } from '../../useModeCState';

export interface EyeViewingStageViewProps {
  readonly modeC: ReturnType<typeof useModeCState>;
}

export function EyeViewingStageView({ modeC }: EyeViewingStageViewProps) {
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
    />
  );
}
