import { SingleEyeStatusBadge } from '../../ModeBCDStageOverlays';
import type { useModeCState } from '../../useModeCState';

export interface SingleEyeStageViewProps {
  readonly modeC: ReturnType<typeof useModeCState>;
}

export function SingleEyeStageView({ modeC }: SingleEyeStageViewProps) {
  return (
    <SingleEyeStatusBadge
      eyePresetMode={modeC.eyePresetMode}
      exactGlassesFocalCm={modeC.exactGlassesFocalCm}
      eyeRefraction={modeC.eyeRefraction}
      eyeAxialElongationCm={modeC.eyeAxialElongationCm}
      eyeFocalLengthCm={modeC.eyeFocalLengthCm}
      eyeAccommodationLimitHit={modeC.eyeAccommodationLimitHit}
      eyeGlassesEnabled={modeC.eyeGlassesEnabled}
      eyeGlassesFocalCm={modeC.eyeGlassesFocalCm}
      eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
      eyeObjectDistCm={modeC.eyeObjectDistCm}
      retinalBlurRadiusCm={modeC.eyeResult.retinalBlurRadiusCm}
    />
  );
}
