import { UI_CLASSROOM } from '../../design/tokens';
import type { OpticalMaterialId } from '../../domain/optics/snellThickLens';
import type { AberrationPresetId } from '../../render/optics/thickLensRig';
import { Formula, Op, Unit, Var } from '../../ui/PhysMath';
import { BAR_DIVIDER_STYLE, THICK_LENS_MATERIAL_META } from './constants';

export interface ThickLensTopToolbarProps {
  aberrationPreset: AberrationPresetId;
  onSelectAberration: (preset: AberrationPresetId) => void;
}

export interface ThickLensControlBarProps {
  aberrationPreset: AberrationPresetId;
  thickLensMaterial: OpticalMaterialId;
  thickLensRadiusCm: number;
  thickLensStopSide: 'front' | 'rear';
  onSelectMaterial: (mat: OpticalMaterialId) => void;
  onSelectStopSide: (side: 'front' | 'rear') => void;
  onChangeRadiusCm: (r: number) => void;
}

/** Top-bar middle toolbar for 厚透镜像差 (Mode D): 六类像差直选 */
export function ThickLensTopToolbar(props: ThickLensTopToolbarProps) {
  const { aberrationPreset, onSelectAberration } = props;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="像差类型">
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
              minHeight: 38,
              padding: '0 13px',
              borderRadius: 8,
              border: active ? '1px solid var(--pvl-control-active-border)' : '1px solid var(--pvl-control-border)',
              background: active ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
              color: active ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: active ? 700 : 500,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Bottom control bar for 厚透镜像差 (Mode D):
 *   光阑位置（前置桶形 / 后置枕形）| 三种材料 | 球面半径 |R|
 */
export function ThickLensControlBarGroups(props: ThickLensControlBarProps) {
  const {
    aberrationPreset,
    thickLensMaterial,
    thickLensRadiusCm,
    thickLensStopSide,
    onSelectMaterial,
    onSelectStopSide,
    onChangeRadiusCm,
  } = props;

  return (
    <>
      {/* Group 1: Distortion stop position */}
      <div
        style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
        title={aberrationPreset === 'distortion' ? '切换光阑位置观察桶形/枕形畸变' : '仅畸变模式下可调光阑位置'}
      >
        <button
          type="button"
          disabled={aberrationPreset !== 'distortion'}
          aria-pressed={aberrationPreset === 'distortion' && thickLensStopSide === 'front'}
          onClick={() => onSelectStopSide('front')}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 8,
            border:
              aberrationPreset === 'distortion' && thickLensStopSide === 'front'
                ? '1px solid var(--pvl-control-active-border)'
                : aberrationPreset === 'distortion'
                  ? '1px solid var(--pvl-control-border)'
                  : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
            background:
              aberrationPreset === 'distortion' && thickLensStopSide === 'front'
                ? 'var(--pvl-control-active-bg)'
                : aberrationPreset === 'distortion'
                  ? 'var(--pvl-control-bg)'
                  : UI_CLASSROOM.disabledBg,
            color:
              aberrationPreset === 'distortion' && thickLensStopSide === 'front'
                ? 'var(--pvl-control-active-text)'
                : aberrationPreset === 'distortion'
                  ? 'var(--pvl-control-text)'
                  : UI_CLASSROOM.disabledText,
            opacity: 1,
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
            padding: '0 12px',
            borderRadius: 8,
            border:
              aberrationPreset === 'distortion' && thickLensStopSide === 'rear'
                ? '1px solid var(--pvl-control-active-border)'
                : aberrationPreset === 'distortion'
                  ? '1px solid var(--pvl-control-border)'
                  : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
            background:
              aberrationPreset === 'distortion' && thickLensStopSide === 'rear'
                ? 'var(--pvl-control-active-bg)'
                : aberrationPreset === 'distortion'
                  ? 'var(--pvl-control-bg)'
                  : UI_CLASSROOM.disabledBg,
            color:
              aberrationPreset === 'distortion' && thickLensStopSide === 'rear'
                ? 'var(--pvl-control-active-text)'
                : aberrationPreset === 'distortion'
                  ? 'var(--pvl-control-text)'
                  : UI_CLASSROOM.disabledText,
            opacity: 1,
            cursor: aberrationPreset === 'distortion' ? 'pointer' : 'not-allowed',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          后置（枕形）
        </button>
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
                padding: '0 13px',
                borderRadius: 8,
                border: active ? '1px solid var(--pvl-control-active-border)' : '1px solid var(--pvl-control-border)',
                background: active ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                color: active ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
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

      {/* Group 3: Curvature radius |R| */}
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 15,
          whiteSpace: 'nowrap',
          minHeight: 40,
          padding: '0 10px',
          borderRadius: 8,
          border: aberrationPreset === 'coma' ? `1px dashed ${UI_CLASSROOM.disabledBorder}` : '1px solid transparent',
          background: aberrationPreset === 'coma' ? UI_CLASSROOM.disabledBg : 'transparent',
          color: aberrationPreset === 'coma' ? UI_CLASSROOM.disabledText : 'inherit',
          cursor: aberrationPreset === 'coma' ? 'not-allowed' : 'default',
        }}
        title={aberrationPreset === 'coma' ? '彗差固定使用平凸透镜（R₁=∞, R₂=-5.17 cm）' : '调节双凸透镜球面半径 |R|'}
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 92, display: 'inline-block' }}>
          {aberrationPreset === 'coma' ? (
            '平凸固定'
          ) : (
            <Formula>
              |<Var>R</Var>| {thickLensRadiusCm.toFixed(1)}<Unit>cm</Unit>
            </Formula>
          )}
        </span>
        <input
          type="range"
          disabled={aberrationPreset === 'coma'}
          min={6.5}
          max={20}
          step={0.5}
          value={thickLensRadiusCm}
          onChange={(e) => onChangeRadiusCm(Number(e.target.value))}
          style={{ width: 190, touchAction: 'pan-x', cursor: aberrationPreset === 'coma' ? 'not-allowed' : 'pointer' }}
        />
      </label>
    </>
  );
}

export interface ThickLensStatusBadgeProps {
  thickLensMaterial: OpticalMaterialId;
  metricLabel: string;
  metricValue: string;
  fEffCm: number;
  edgeThicknessCm: number;
}

export function ThickLensStatusBadge({
  thickLensMaterial,
  metricLabel,
  metricValue,
  fEffCm,
  edgeThicknessCm,
}: ThickLensStatusBadgeProps) {
  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        left: 22,
        background: 'var(--pvl-pill-bg)',
        border: '1px solid rgba(251, 191, 36, 0.5)',
        borderRadius: 10,
        padding: '8px 16px',
        color: 'var(--pvl-pill-text)',
        fontSize: 20,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        pointerEvents: 'none',
        zIndex: 10,
        backdropFilter: 'blur(8px)',
      }}
    >
      {thickLensMaterial}（{THICK_LENS_MATERIAL_META[thickLensMaterial].shortCn}） · {metricLabel} {metricValue} ·{' '}
      <Formula>
        <Var>f</Var><Op>=</Op>{fEffCm.toFixed(1)}<Unit>cm</Unit>
      </Formula>{' '}
      · 边缘厚度 {edgeThicknessCm.toFixed(2)} <Unit>cm</Unit>
    </div>
  );
}
