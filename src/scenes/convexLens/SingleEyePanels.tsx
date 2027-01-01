import {
  EYE_GLASSES_MAX_ABS_FOCAL_CM,
  EYE_GLASSES_MAX_DEG,
  EYE_GLASSES_MIN_ABS_FOCAL_CM,
  EYE_GLASSES_MIN_DEG,
  EYE_GLASSES_STEP_DEG,
} from '../../domain/optics/humanEyeEngine';
import { Sym, Var } from '../../ui/PhysMath';
import { BAR_DIVIDER_STYLE, ctrlButtonStyle } from './constants';
import { SINGLE_EYE_PRESET_SPECS } from './eyeStateReducer';

export type SingleEyePresetMode = 'emmetropia' | 'myopia' | 'hyperopia' | 'presbyopia';

export interface SingleEyeControlBarProps {
  eyePresetMode: SingleEyePresetMode;
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  eyeAxialElongationCm: number;
  eyeFocalLengthCm: number;
  eyeAccommodationLimitHit?: 'none' | 'min' | 'max';
  eyeGlassesEnabled: boolean;
  eyeGlassesFocalCm: number;
  exactGlassesFocalCm: number | null;
  eyeShowLabels?: boolean;
  onToggleLabels?: () => void;
  onApplyPreset: (mode: SingleEyePresetMode) => void;
  onChangeObjectTarget: (atInfinity: boolean, distCm?: number) => void;
  onChangeAxialElongationCm: (dl: number) => void;
  onChangeGlasses: (enabled?: boolean, focalCm?: number) => void;
}

/**
 * Bottom control bar for 眼睛与眼镜:
 *   正常眼 / 近视眼 / 远视眼 / 老花眼 | 眼轴 ΔL / 晶状体 f（自动调节只读）/ 物距 | 凹透镜 / 凸透镜 / 镜度数 / 精准配镜
 */
export function SingleEyeControlBarSlice(props: SingleEyeControlBarProps) {
  const {
    eyePresetMode,
    eyeObjectAtInfinity,
    eyeObjectDistCm,
    eyeAxialElongationCm,
    eyeFocalLengthCm,
    eyeAccommodationLimitHit = 'none',
    eyeGlassesEnabled,
    eyeGlassesFocalCm,
    exactGlassesFocalCm,
    eyeShowLabels = true,
    onToggleLabels,
    onApplyPreset,
    onChangeObjectTarget,
    onChangeAxialElongationCm,
    onChangeGlasses,
  } = props;

  const axialLocked = eyePresetMode === 'presbyopia';
  const axialMin = eyePresetMode === 'myopia' ? 0.05 : eyePresetMode === 'hyperopia' ? -0.32 : -0.42;
  const axialMax = eyePresetMode === 'hyperopia' ? -0.05 : 0.42;
  const presetSpec = SINGLE_EYE_PRESET_SPECS[eyePresetMode];

  return (
    <>
      {/* Group 1: Eye presets (leftmost) */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }} role="group" aria-label="眼型预设">
        {(() => {
          const emmetropiaActive =
            eyePresetMode === 'emmetropia' && Math.abs(eyeAxialElongationCm) <= 1e-3;
          return (
            <button
              type="button"
              aria-pressed={emmetropiaActive}
              onClick={() => onApplyPreset('emmetropia')}
              style={{
                ...ctrlButtonStyle({ active: emmetropiaActive, minHeight: 40 }),
                padding: '0 10px',
                fontSize: 15.5,
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
            >
              正常眼
            </button>
          );
        })()}
        <button
          type="button"
          aria-pressed={eyePresetMode === 'myopia'}
          onClick={() => onApplyPreset('myopia')}
          style={{
            ...ctrlButtonStyle({ active: eyePresetMode === 'myopia', minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15.5,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          近视眼
        </button>
        <button
          type="button"
          aria-pressed={eyePresetMode === 'hyperopia'}
          onClick={() => onApplyPreset('hyperopia')}
          style={{
            ...ctrlButtonStyle({ active: eyePresetMode === 'hyperopia', minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15.5,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          远视眼
        </button>
        <button
          type="button"
          aria-pressed={eyePresetMode === 'presbyopia'}
          title="晶状体硬化、调节力退化：眼轴正常（ΔL = 0，总眼轴 24.0 mm），看近 25 cm 时晶状体自动变厚但仅能调至 1.69 cm（约 68 岁常见高龄老花，像明显落在视网膜后，约需 +393 度老花镜；看远时自动放松清晰）"
          onClick={() => onApplyPreset('presbyopia')}
          style={{
            ...ctrlButtonStyle({ active: eyePresetMode === 'presbyopia', minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15.5,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          老花眼
        </button>
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: 眼轴、晶状体、物距 */}
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 15.5,
          whiteSpace: 'nowrap',
          color: axialLocked ? 'var(--pvl-disabled-text)' : 'var(--pvl-control-text)',
          cursor: axialLocked ? 'not-allowed' : 'default',
        }}
        title={
          axialLocked
            ? '老花眼眼轴正常（锁定 0.00 cm，总眼轴约 24.0 mm），成因主要是晶状体硬化'
            : eyePresetMode === 'myopia'
              ? '近视眼眼轴偏长（+0.05 ~ +0.42 cm，对应总眼轴约 24.5 ~ 28.2 mm / -130 ~ -1080 度）'
              : eyePresetMode === 'hyperopia'
                ? '远视眼眼轴偏短（-0.32 ~ -0.05 cm，对应总眼轴约 20.8 ~ 23.5 mm / +130 ~ +840 度）'
                : '可自由调节眼轴（-0.42 ~ +0.42 cm），演示晶状体自动代偿及超限后演变为近视或远视'
        }
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', width: 132, flexShrink: 0, display: 'inline-block' }}>
          眼轴 <Sym>Δ</Sym><Var>L</Var> {eyeAxialElongationCm > 0 ? '+' : ''}
          {eyeAxialElongationCm.toFixed(2)} cm
        </span>
        <input
          type="range"
          disabled={axialLocked}
          min={axialMin}
          max={axialMax}
          step={0.01}
          value={eyeAxialElongationCm}
          onChange={(e) => onChangeAxialElongationCm(Number(e.target.value))}
          style={{ width: 96, minHeight: 40, height: 40, touchAction: 'pan-x', cursor: axialLocked ? 'not-allowed' : 'pointer' }}
        />
      </label>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 184,
          flexShrink: 0,
          boxSizing: 'border-box',
          fontSize: 15.5,
          fontWeight: eyeAccommodationLimitHit !== 'none' ? 700 : 500,
          whiteSpace: 'nowrap',
          color: eyeAccommodationLimitHit !== 'none' ? '#fde68a' : 'var(--pvl-control-text)',
          fontVariantNumeric: 'tabular-nums',
          padding: '0 8px',
          minHeight: 36,
          borderRadius: 8,
          background:
            eyeAccommodationLimitHit !== 'none'
              ? 'rgba(245, 158, 11, 0.18)'
              : 'rgba(148, 163, 184, 0.12)',
          border:
            eyeAccommodationLimitHit !== 'none'
              ? '1px solid rgba(251, 191, 36, 0.65)'
              : '1px solid rgba(148, 163, 184, 0.25)',
        }}
        title={
          eyeAccommodationLimitHit === 'min'
            ? `晶状体已自动变厚至生理极限（${presetSpec.minFocalLengthCm.toFixed(2)} cm），无法继续增强折光`
            : eyeAccommodationLimitHit === 'max'
              ? `晶状体已自动放松至最薄极限（${presetSpec.maxFocalLengthCm.toFixed(2)} cm），无法继续变薄`
              : `晶状体自动调节（不可手动拖动），当前眼型生理调节范围 ${presetSpec.minFocalLengthCm.toFixed(2)} ~ ${presetSpec.maxFocalLengthCm.toFixed(2)} cm`
        }
      >
        晶状体 <Var>f</Var>&nbsp;{eyeFocalLengthCm.toFixed(2)} cm
        {eyeAccommodationLimitHit !== 'none' ? '（极限）' : ''}
      </span>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 15.5, color: 'var(--pvl-control-text)', whiteSpace: 'nowrap' }}>
          <span style={{ fontVariantNumeric: 'tabular-nums', width: 96, flexShrink: 0, display: 'inline-block' }}>
            物距 {eyeObjectAtInfinity ? '∞' : `${eyeObjectDistCm} cm`}
          </span>
          <input
            type="range"
            min={10}
            max={105}
            step={1}
            value={eyeObjectAtInfinity ? 105 : eyeObjectDistCm}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (val >= 105) {
                onChangeObjectTarget(true);
              } else {
                onChangeObjectTarget(false, val);
              }
            }}
            style={{ width: 100, minHeight: 40, height: 40, touchAction: 'pan-x' }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            if (eyeObjectAtInfinity) {
              onChangeObjectTarget(false, 25);
            } else {
              onChangeObjectTarget(true);
            }
          }}
          title={eyeObjectAtInfinity ? '切换至明视距离 25 cm（约化眼调节近点为 10 cm）' : '切换至远物无穷远 ∞'}
          style={{
            ...ctrlButtonStyle({ minHeight: 40 }),
            minWidth: 74,
            padding: '0 10px',
            fontSize: 15.5,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {eyeObjectAtInfinity ? '看近25' : '看远∞'}
        </button>
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 3: 凹透镜、凸透镜、眼镜焦距、精准配镜 */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <button
          type="button"
          aria-pressed={eyeGlassesEnabled && eyeGlassesFocalCm < 0}
          onClick={() => {
            if (eyeGlassesEnabled && eyeGlassesFocalCm < 0) {
              onChangeGlasses(false);
            } else {
              onChangeGlasses(true, -100.0);
            }
          }}
          style={{
            ...ctrlButtonStyle({ active: eyeGlassesEnabled && eyeGlassesFocalCm < 0, minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15.5,
            whiteSpace: 'nowrap',
          }}
        >
          {eyeGlassesEnabled && eyeGlassesFocalCm < 0 ? '摘凹镜' : '凹透镜'}
        </button>
        <button
          type="button"
          aria-pressed={eyeGlassesEnabled && eyeGlassesFocalCm > 0}
          onClick={() => {
            if (eyeGlassesEnabled && eyeGlassesFocalCm > 0) {
              onChangeGlasses(false);
            } else {
              onChangeGlasses(true, 100.0);
            }
          }}
          style={{
            ...ctrlButtonStyle({ active: eyeGlassesEnabled && eyeGlassesFocalCm > 0, minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15.5,
            whiteSpace: 'nowrap',
          }}
        >
          {eyeGlassesEnabled && eyeGlassesFocalCm > 0 ? '摘凸镜' : '凸透镜'}
        </button>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 15.5,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            color: eyeGlassesEnabled ? 'var(--pvl-control-text)' : 'var(--pvl-disabled-text)',
          }}
          title={
            eyeGlassesEnabled
              ? `眼镜片度数（约 ${eyeGlassesFocalCm > 0 ? '+' : '-'}${Math.round(Math.abs(10000 / eyeGlassesFocalCm))} 度，右拖度数增强）`
              : '戴上凹透镜或凸透镜后可调'
          }
        >
          <span style={{ fontVariantNumeric: 'tabular-nums', width: 108, flexShrink: 0, display: 'inline-block' }}>
            {eyeGlassesEnabled
              ? `${eyeGlassesFocalCm > 0 ? '凸' : '凹'} ${Math.round(Math.abs(10000 / eyeGlassesFocalCm))} 度`
              : '未佩戴镜片'}
          </span>
          <input
            type="range"
            aria-label="眼镜片度数"
            disabled={!eyeGlassesEnabled}
            min={EYE_GLASSES_MIN_DEG}
            max={EYE_GLASSES_MAX_DEG}
            step={EYE_GLASSES_STEP_DEG}
            value={
              Math.abs(eyeGlassesFocalCm) > 1e-3
                ? Math.max(EYE_GLASSES_MIN_DEG, Math.min(EYE_GLASSES_MAX_DEG, Math.round(Math.abs(10000 / eyeGlassesFocalCm))))
                : EYE_GLASSES_MIN_DEG
            }
            onChange={(e) => {
              const deg = Math.max(EYE_GLASSES_MIN_DEG, Math.min(EYE_GLASSES_MAX_DEG, Number(e.target.value)));
              const sign = eyeGlassesFocalCm < 0 ? -1 : 1;
              onChangeGlasses(undefined, Number((sign * (10000 / deg)).toFixed(2)));
            }}
            style={{ width: 112, minHeight: 40, height: 40, touchAction: 'pan-x', cursor: eyeGlassesEnabled ? 'pointer' : 'not-allowed' }}
          />
        </label>
        <button
          type="button"
          disabled={exactGlassesFocalCm === null}
          title={
            exactGlassesFocalCm === null
              ? '无需配镜'
              : `按当前物距推荐 f = ${exactGlassesFocalCm > 0 ? '+' : ''}${exactGlassesFocalCm.toFixed(1)} cm（约 ${exactGlassesFocalCm > 0 ? '+' : ''}${Math.round(10000 / exactGlassesFocalCm)} 度）`
          }
          onClick={() => {
            if (exactGlassesFocalCm !== null && Number.isFinite(exactGlassesFocalCm)) {
              const clamped =
                exactGlassesFocalCm < 0
                  ? Math.max(-EYE_GLASSES_MAX_ABS_FOCAL_CM, Math.min(-EYE_GLASSES_MIN_ABS_FOCAL_CM, exactGlassesFocalCm))
                  : Math.max(EYE_GLASSES_MIN_ABS_FOCAL_CM, Math.min(EYE_GLASSES_MAX_ABS_FOCAL_CM, exactGlassesFocalCm));
              onChangeGlasses(true, Number(clamped.toFixed(3)));
            }
          }}
          style={{
            ...ctrlButtonStyle({ disabled: exactGlassesFocalCm === null, minHeight: 40 }),
            padding: '0 10px',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          精准配镜
        </button>
      </div>
      {onToggleLabels && (
        <>
          <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
          <button
            type="button"
            aria-pressed={eyeShowLabels}
            onClick={onToggleLabels}
            style={{
              ...ctrlButtonStyle({ active: eyeShowLabels, minHeight: 40 }),
              padding: '0 10px',
              fontSize: 15,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            标注
          </button>
        </>
      )}
    </>
  );
}
