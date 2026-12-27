import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import type { AberrationPresetId } from '../../render/optics/thickLensRig';
import { BAR_DIVIDER_STYLE } from './constants';

export interface ThickLensControlBarProps {
  aberrationPreset: AberrationPresetId;
  thickLensMaterial: OpticalMaterialId;
  thickLensRadiusCm: number;
  thickLensStopSide: 'front' | 'rear';
  onSelectAberration: (preset: AberrationPresetId) => void;
  onSelectMaterial: (mat: OpticalMaterialId) => void;
  onSelectStopSide: (side: 'front' | 'rear') => void;
  onChangeRadiusCm: (r: number) => void;
}

/**
 * Full grouped main-window bottom bar for 厚透镜像差 (Mode D, zero right drawer):
 *   六类像差 | 三种材料 | 光阑位置（畸变时）/ 球面半径 |R|
 */
export function ThickLensControlBarGroups(props: ThickLensControlBarProps) {
  const {
    aberrationPreset,
    thickLensMaterial,
    thickLensRadiusCm,
    thickLensStopSide,
    onSelectAberration,
    onSelectMaterial,
    onSelectStopSide,
    onChangeRadiusCm,
  } = props;

  return (
    <>
      {/* Group 1: 6 aberrations */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        {(
          [
            ['spherical', '球差'],
            ['chromatic', '色差'],
            ['coma', '彗差'],
            ['astigmatism', '像散'],
            ['field-curvature', '场曲'],
            ['distortion', '畸变'],
          ] as const
        ).map(([id, label]) => {
          const active = aberrationPreset === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectAberration(id)}
              style={{
                minHeight: 40,
                padding: '0 13px',
                borderRadius: 8,
                border: active ? '1px solid #fbbf24' : '1px solid rgba(148,163,184,0.28)',
                background: active ? 'rgba(251,191,36,0.24)' : 'rgba(30,41,59,0.75)',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: Material */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        {(['N-BK7', 'N-SF11', 'PMMA'] as const).map((matId) => {
          const active = thickLensMaterial === matId;
          return (
            <button
              key={matId}
              type="button"
              onClick={() => onSelectMaterial(matId)}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                background: active ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.75)',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {matId}
            </button>
          );
        })}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 3: Context-sensitive stop / curvature radius */}
      {aberrationPreset === 'distortion' && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            onClick={() => onSelectStopSide('front')}
            style={{
              minHeight: 40,
              padding: '0 11px',
              borderRadius: 8,
              border: thickLensStopSide === 'front' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
              background: thickLensStopSide === 'front' ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.75)',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
            }}
          >
            前置（桶形）
          </button>
          <button
            type="button"
            onClick={() => onSelectStopSide('rear')}
            style={{
              minHeight: 40,
              padding: '0 11px',
              borderRadius: 8,
              border: thickLensStopSide === 'rear' ? '1px solid #f472b6' : '1px solid rgba(148,163,184,0.28)',
              background: thickLensStopSide === 'rear' ? 'rgba(244,114,182,0.24)' : 'rgba(30,41,59,0.75)',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: 15,
              whiteSpace: 'nowrap',
            }}
          >
            后置（枕形）
          </button>
        </div>
      )}

      {aberrationPreset === 'coma' ? (
        <span style={{ fontSize: 15, color: '#cbd5e1', whiteSpace: 'nowrap' }}>平凸透镜（R₁=∞, R₂=-5.17 cm）</span>
      ) : (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, whiteSpace: 'nowrap' }}>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>|R| {thickLensRadiusCm.toFixed(1)} cm</span>
          <input
            type="range"
            min={6.5}
            max={20}
            step={0.5}
            value={thickLensRadiusCm}
            onChange={(e) => onChangeRadiusCm(Number(e.target.value))}
            style={{ width: 150, touchAction: 'pan-x' }}
          />
        </label>
      )}
    </>
  );
}
