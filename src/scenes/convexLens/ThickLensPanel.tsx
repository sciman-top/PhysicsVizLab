import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import type { AberrationPresetId } from '../../render/optics/thickLensRig';
import { BAR_DIVIDER_STYLE, THICK_LENS_MATERIAL_META } from './constants';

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
              aria-pressed={active}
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
              aria-pressed={active}
              title={THICK_LENS_MATERIAL_META[matId].tip}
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

      {/* Group 3: Fixed-slot stop & curvature radius (never shifts left-side groups) */}
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          opacity: aberrationPreset === 'distortion' ? 1 : 0.4,
        }}
        title={aberrationPreset === 'distortion' ? '切换光阑位置观察桶形/枕形畸变' : '仅畸变模式下可调光阑位置'}
      >
        <button
          type="button"
          disabled={aberrationPreset !== 'distortion'}
          aria-pressed={aberrationPreset === 'distortion' && thickLensStopSide === 'front'}
          onClick={() => onSelectStopSide('front')}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border:
              aberrationPreset === 'distortion' && thickLensStopSide === 'front'
                ? '1px solid #38bdf8'
                : '1px solid rgba(148,163,184,0.28)',
            background:
              aberrationPreset === 'distortion' && thickLensStopSide === 'front'
                ? 'rgba(56,189,248,0.24)'
                : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: aberrationPreset === 'distortion' ? 'pointer' : 'not-allowed',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          前置（桶形）
        </button>
        <button
          type="button"
          disabled={aberrationPreset !== 'distortion'}
          aria-pressed={aberrationPreset === 'distortion' && thickLensStopSide === 'rear'}
          onClick={() => onSelectStopSide('rear')}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border:
              aberrationPreset === 'distortion' && thickLensStopSide === 'rear'
                ? '1px solid #f472b6'
                : '1px solid rgba(148,163,184,0.28)',
            background:
              aberrationPreset === 'distortion' && thickLensStopSide === 'rear'
                ? 'rgba(244,114,182,0.24)'
                : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: aberrationPreset === 'distortion' ? 'pointer' : 'not-allowed',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          后置（枕形）
        </button>
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 15,
          whiteSpace: 'nowrap',
          opacity: aberrationPreset === 'coma' ? 0.45 : 1,
        }}
        title={aberrationPreset === 'coma' ? '彗差固定使用平凸透镜（R₁=∞, R₂=-5.17 cm）' : '调节双凸透镜球面半径 |R|'}
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 88, display: 'inline-block' }}>
          {aberrationPreset === 'coma' ? '平凸固定' : `|R| ${thickLensRadiusCm.toFixed(1)} cm`}
        </span>
        <input
          type="range"
          disabled={aberrationPreset === 'coma'}
          min={6.5}
          max={20}
          step={0.5}
          value={thickLensRadiusCm}
          onChange={(e) => onChangeRadiusCm(Number(e.target.value))}
          style={{ width: 140, touchAction: 'pan-x', cursor: aberrationPreset === 'coma' ? 'not-allowed' : 'pointer' }}
        />
      </label>
    </>
  );
}
