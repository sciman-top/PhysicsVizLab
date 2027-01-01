import {
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
} from '../../domain/optics/humanEyeEngine';
import { Sym, Var } from '../../ui/PhysMath';
import { BAR_DIVIDER_STYLE, ctrlButtonStyle } from './constants';

export type SingleEyePresetMode = 'emmetropia' | 'myopia' | 'hyperopia' | 'presbyopia';

export interface SingleEyeControlBarProps {
  eyePresetMode: SingleEyePresetMode;
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  eyeAxialElongationCm: number;
  eyeFocalLengthCm: number;
  eyeGlassesEnabled: boolean;
  eyeGlassesFocalCm: number;
  exactGlassesFocalCm: number | null;
  eyeShowLabels?: boolean;
  onToggleLabels?: () => void;
  onApplyPreset: (mode: SingleEyePresetMode) => void;
  onChangeObjectTarget: (atInfinity: boolean, distCm?: number) => void;
  onChangeAxialElongationCm: (dl: number) => void;
  onChangeFocalLengthCm: (f: number) => void;
  onChangeGlasses: (enabled?: boolean, focalCm?: number) => void;
}

/**
 * Bottom control bar for 眼睛与眼镜:
 *   正常眼 / 近视眼 / 远视眼 | 眼轴 ΔL / 晶状体 f / 物距 | 凹透镜 / 凸透镜 / 镜 f / 精准配镜
 */
export function SingleEyeControlBarSlice(props: SingleEyeControlBarProps) {
  const {
    eyePresetMode,
    eyeObjectAtInfinity,
    eyeObjectDistCm,
    eyeAxialElongationCm,
    eyeFocalLengthCm,
    eyeGlassesEnabled,
    eyeGlassesFocalCm,
    exactGlassesFocalCm,
    eyeShowLabels = true,
    onToggleLabels,
    onApplyPreset,
    onChangeObjectTarget,
    onChangeAxialElongationCm,
    onChangeFocalLengthCm,
    onChangeGlasses,
  } = props;

  const axialLocked = eyePresetMode === 'presbyopia';
  const crystalLocked = eyePresetMode === 'myopia' || eyePresetMode === 'hyperopia';
  const axialMin = eyePresetMode === 'myopia' ? 0.1 : -0.36;
  const axialMax = eyePresetMode === 'hyperopia' ? -0.1 : 0.42;
  const crystalMin =
    eyePresetMode === 'presbyopia' ? 1.64 : Number(EYE_F_MIN_CM.toFixed(2));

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
          title="晶状体硬化、调节力下降：眼轴正常（ΔL = 0），看 18 cm 近物时晶状体仅能变凸至 1.64~1.70 cm（默认 1.68 cm，像明显落在视网膜后，约需 +540 度老花镜；看远时无需佩戴老花镜）"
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
            ? '老花眼眼轴正常（锁定 0.00 cm），成因主要是晶状体硬化'
            : eyePresetMode === 'myopia'
              ? '近视眼眼轴偏长（+0.10 ~ +0.42 cm）'
              : eyePresetMode === 'hyperopia'
                ? '远视眼眼轴偏短（-0.36 ~ -0.10 cm）'
                : '可自由调节眼轴（-0.36 ~ +0.42 cm），演示正常眼如何演变为近视或远视'
        }
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 116, display: 'inline-block' }}>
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
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 15.5,
          whiteSpace: 'nowrap',
          color: crystalLocked ? 'var(--pvl-disabled-text)' : 'var(--pvl-control-text)',
          cursor: crystalLocked ? 'not-allowed' : 'default',
        }}
        title={
          crystalLocked
            ? '当前模式下晶状体锁定为 1.70 cm，以鲜明演示近视/远视主要由眼轴长短引起'
            : eyePresetMode === 'presbyopia'
              ? '老花眼晶状体硬化，最短焦距退化至 1.64 cm（无法像正常人那样变凸到 1.45 cm）'
              : '晶状体焦距（主动调节看近时变小，范围 1.45 ~ 1.70 cm）'
        }
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 122, display: 'inline-block' }}>
          晶状体 <Var>f</Var> {eyeFocalLengthCm.toFixed(2)} cm
        </span>
        <input
          type="range"
          disabled={crystalLocked}
          min={crystalMin}
          max={EYE_F_MAX_CM}
          step={0.01}
          value={Math.max(crystalMin, eyeFocalLengthCm)}
          onChange={(e) => onChangeFocalLengthCm(Number(e.target.value))}
          style={{ width: 96, minHeight: 40, height: 40, touchAction: 'pan-x', cursor: crystalLocked ? 'not-allowed' : 'pointer' }}
        />
      </label>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 15.5, color: 'var(--pvl-control-text)', whiteSpace: 'nowrap' }}>
          <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 82 }}>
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
              onChangeGlasses(true, -20.0);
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
              onChangeGlasses(true, 25.0);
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
          <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 96, display: 'inline-block' }}>
            {eyeGlassesEnabled
              ? `${eyeGlassesFocalCm > 0 ? '凸' : '凹'} ${Math.round(Math.abs(10000 / eyeGlassesFocalCm))} 度`
              : '未佩戴镜片'}
          </span>
          <input
            type="range"
            aria-label="眼镜片度数"
            disabled={!eyeGlassesEnabled}
            min={100}
            max={1650}
            step={25}
            value={
              Math.abs(eyeGlassesFocalCm) > 1e-3
                ? Math.max(100, Math.min(1650, Math.round(Math.abs(10000 / eyeGlassesFocalCm))))
                : 100
            }
            onChange={(e) => {
              const deg = Math.max(100, Math.min(1650, Number(e.target.value)));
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
                  ? Math.max(-100, Math.min(-6.06, exactGlassesFocalCm))
                  : Math.max(6.06, Math.min(100, exactGlassesFocalCm));
              onChangeGlasses(true, Number(clamped.toFixed(2)));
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
