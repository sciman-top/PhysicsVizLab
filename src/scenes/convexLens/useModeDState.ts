import { useMemo, useState } from 'react';
import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import { computeThickLensTelemetry, type AberrationPresetId } from '../../render/optics/thickLensRig';

export interface ModeDInitialOptions {
  aberrationPreset?: AberrationPresetId;
  materialId?: OpticalMaterialId;
  radiusCm?: number;
  stopSide?: 'front' | 'rear';
}

export function useModeDState(initial?: ModeDInitialOptions) {
  const [aberrationPreset, setAberrationPreset] = useState<AberrationPresetId>(
    initial?.aberrationPreset ?? 'spherical',
  );
  const [thickLensMaterial, setThickLensMaterial] = useState<OpticalMaterialId>(
    initial?.materialId ?? 'N-BK7',
  );
  const [thickLensRadiusCm, setThickLensRadiusCm] = useState(initial?.radiusCm ?? 10);
  const [thickLensStopSide, setThickLensStopSide] = useState<'front' | 'rear'>(
    initial?.stopSide ?? 'front',
  );

  const thickLensTelemetry = useMemo(
    () =>
      computeThickLensTelemetry({
        aberrationPreset,
        materialId: thickLensMaterial,
        curvatureRadiusCm: thickLensRadiusCm,
        stopSide: thickLensStopSide,
      }),
    [aberrationPreset, thickLensMaterial, thickLensRadiusCm, thickLensStopSide],
  );

  const resetModeD = () => {
    setAberrationPreset('spherical');
    setThickLensMaterial('N-BK7');
    setThickLensRadiusCm(10);
    setThickLensStopSide('front');
  };

  return {
    aberrationPreset,
    setAberrationPreset,
    thickLensMaterial,
    setThickLensMaterial,
    thickLensRadiusCm,
    setThickLensRadiusCm,
    thickLensStopSide,
    setThickLensStopSide,
    thickLensTelemetry,
    resetModeD,
  };
}
