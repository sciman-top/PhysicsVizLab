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
      eyeObjectAtInfinity={modeC.eyeObjectAtInfinity}
      eyeObjectDistCm={modeC.eyeObjectDistCm}
      retinalBlurRadiusCm={modeC.eyeResult.retinalBlurRadiusCm}
    />
  );
}
