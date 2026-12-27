import {
  EYE_F_MAX_CM,
  EYE_F_MIN_CM,
  type AxialRefractionErrorMetrics,
} from '../../domain/optics/humanEyeEngine';
import { BAR_DIVIDER_STYLE } from './constants';

export interface SingleEyeControlBarProps {
  eyeObjectAtInfinity: boolean;
  eyeObjectDistCm: number;
  eyeAxialElongationCm: number;
  eyeFocalLengthCm: number;
  eyeGlassesEnabled: boolean;
  eyeGlassesFocalCm: number;
  eyeShowLabels: boolean;
  eyeRefraction: AxialRefractionErrorMetrics;
  exactGlassesFocalCm: number | null;
  onChangeObjectAtInfinity: (inf: boolean) => void;
  onChangeObjectDistCm: (d: number) => void;
  onChangeAxialElongationCm: (dl: number) => void;
  onChangeFocalLengthCm: (f: number) => void;
  onChangeGlassesEnabled: (enabled: boolean) => void;
  onChangeGlassesFocalCm: (f: number) => void;
  onToggleLabels: () => void;
}

/**
 * Full grouped main-window bottom bar for 眼睛与眼镜 (all controls moved out of the right drawer):
 *   眼型（正常眼 / 近视眼 / 远视眼）| 矫正（凹透镜 / 凸透镜 / 精准配镜）| 参数滑条 | 标注
 */
export function SingleEyeControlBarSlice(props: SingleEyeControlBarProps) {
  const {
    eyeObjectAtInfinity,
    eyeObjectDistCm,
    eyeAxialElongationCm,
    eyeFocalLengthCm,
    eyeGlassesEnabled,
    eyeGlassesFocalCm,
    eyeShowLabels,
    eyeRefraction,
    exactGlassesFocalCm,
    onChangeObjectAtInfinity,
    onChangeObjectDistCm,
    onChangeAxialElongationCm,
    onChangeFocalLengthCm,
    onChangeGlassesEnabled,
    onChangeGlassesFocalCm,
    onToggleLabels,
  } = props;

  return (
    <>
      {/* Group 1: Eye presets */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <button
          type="button"
          aria-pressed={eyeRefraction.kind === 'emmetropia'}
          onClick={() => {
            onChangeAxialElongationCm(0);
            onChangeFocalLengthCm(EYE_F_MAX_CM);
            onChangeObjectAtInfinity(true);
            onChangeGlassesEnabled(false);
          }}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border: eyeRefraction.kind === 'emmetropia' ? '1px solid #4ade80' : '1px solid rgba(148,163,184,0.28)',
            background: eyeRefraction.kind === 'emmetropia' ? 'rgba(74,222,128,0.22)' : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          正常眼
        </button>
        <button
          type="button"
          aria-pressed={eyeRefraction.kind === 'myopia'}
          onClick={() => {
            onChangeAxialElongationCm(0.32);
            onChangeFocalLengthCm(EYE_F_MAX_CM);
            onChangeObjectAtInfinity(true);
            onChangeGlassesEnabled(false);
          }}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border: eyeRefraction.kind === 'myopia' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
            background: eyeRefraction.kind === 'myopia' ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          近视眼
        </button>
        <button
          type="button"
          aria-pressed={eyeRefraction.kind === 'hyperopia'}
          onClick={() => {
            onChangeAxialElongationCm(-0.26);
            onChangeFocalLengthCm(EYE_F_MAX_CM);
            onChangeObjectAtInfinity(false);
            onChangeObjectDistCm(25);
            onChangeGlassesEnabled(false);
          }}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border: eyeRefraction.kind === 'hyperopia' ? '1px solid #fbbf24' : '1px solid rgba(148,163,184,0.28)',
            background: eyeRefraction.kind === 'hyperopia' ? 'rgba(251,191,36,0.22)' : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          远视眼
        </button>
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: Glasses correction */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <button
          type="button"
          aria-pressed={eyeGlassesEnabled && eyeGlassesFocalCm < 0}
          onClick={() => {
            if (eyeGlassesEnabled && eyeGlassesFocalCm < 0) {
              onChangeGlassesEnabled(false);
            } else {
              const fNeg =
                exactGlassesFocalCm !== null && exactGlassesFocalCm < 0
                  ? Number(Math.max(-100, Math.min(-6, exactGlassesFocalCm)).toFixed(1))
                  : -12.1;
              onChangeGlassesFocalCm(fNeg);
              onChangeGlassesEnabled(true);
            }
          }}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border:
              eyeGlassesEnabled && eyeGlassesFocalCm < 0
                ? '1px solid #38bdf8'
                : '1px solid rgba(148,163,184,0.28)',
            background:
              eyeGlassesEnabled && eyeGlassesFocalCm < 0
                ? 'rgba(56,189,248,0.24)'
                : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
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
              onChangeGlassesEnabled(false);
            } else {
              const fPos =
                exactGlassesFocalCm !== null && exactGlassesFocalCm > 0
                  ? Number(Math.max(6, Math.min(100, exactGlassesFocalCm)).toFixed(1))
                  : 11.8;
              onChangeGlassesFocalCm(fPos);
              onChangeGlassesEnabled(true);
            }
          }}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border:
              eyeGlassesEnabled && eyeGlassesFocalCm > 0
                ? '1px solid #fbbf24'
                : '1px solid rgba(148,163,184,0.28)',
            background:
              eyeGlassesEnabled && eyeGlassesFocalCm > 0
                ? 'rgba(251,191,36,0.24)'
                : 'rgba(30,41,59,0.75)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          {eyeGlassesEnabled && eyeGlassesFocalCm > 0 ? '摘凸镜' : '凸透镜'}
        </button>
        <button
          type="button"
          disabled={exactGlassesFocalCm === null}
          title={exactGlassesFocalCm === null ? '无需配镜' : `推荐 f = ${exactGlassesFocalCm > 0 ? '+' : ''}${exactGlassesFocalCm.toFixed(1)} cm`}
          onClick={() => {
            if (exactGlassesFocalCm !== null && Number.isFinite(exactGlassesFocalCm)) {
              const clamped =
                exactGlassesFocalCm < 0
                  ? Math.max(-100, Math.min(-6, exactGlassesFocalCm))
                  : Math.max(6, Math.min(100, exactGlassesFocalCm));
              onChangeGlassesFocalCm(Number(clamped.toFixed(1)));
              onChangeGlassesEnabled(true);
            }
          }}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 8,
            border: exactGlassesFocalCm === null ? '1px dashed rgba(148,163,184,0.42)' : '1px solid rgba(148,163,184,0.42)',
            background: exactGlassesFocalCm === null ? 'rgba(15,23,42,0.55)' : 'rgba(30,41,59,0.88)',
            color: exactGlassesFocalCm === null ? '#cbd5e1' : '#f1f5f9',
            cursor: exactGlassesFocalCm === null ? 'not-allowed' : 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            opacity: exactGlassesFocalCm === null ? 0.78 : 1,
          }}
        >
          精准配镜
        </button>
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 3: Parameters */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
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
                onChangeObjectAtInfinity(true);
              } else {
                onChangeObjectAtInfinity(false);
                onChangeObjectDistCm(val);
              }
            }}
            style={{ width: 96, touchAction: 'pan-x' }}
          />
        </label>
        <button
          type="button"
          onClick={() => {
            if (eyeObjectAtInfinity) {
              onChangeObjectAtInfinity(false);
              onChangeObjectDistCm(25);
            } else {
              onChangeObjectAtInfinity(true);
            }
          }}
          title={eyeObjectAtInfinity ? '切换至明视距离 25 cm（约化眼调节近点为 10 cm）' : '切换至远物无穷远 ∞'}
          style={{
            minHeight: 38,
            minWidth: 74,
            padding: '0 9px',
            borderRadius: 7,
            border: '1px solid rgba(148,163,184,0.34)',
            background: 'rgba(30,41,59,0.78)',
            color: '#bae6fd',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          {eyeObjectAtInfinity ? '看近25' : '看远∞'}
        </button>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 114, display: 'inline-block' }} title="眼球前后径伸长/缩短量">
          眼轴 ΔL {eyeAxialElongationCm > 0 ? '+' : ''}
          {eyeAxialElongationCm.toFixed(2)} cm
        </span>
        <input
          type="range"
          min={-0.36}
          max={0.42}
          step={0.01}
          value={eyeAxialElongationCm}
          onChange={(e) => onChangeAxialElongationCm(Number(e.target.value))}
          style={{ width: 86, touchAction: 'pan-x' }}
        />
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 120, display: 'inline-block' }} title="晶状体焦距（主动调节看近时变小）">
          晶状体 f {eyeFocalLengthCm.toFixed(2)} cm
        </span>
        <input
          type="range"
          min={Number(EYE_F_MIN_CM.toFixed(2))}
          max={EYE_F_MAX_CM}
          step={0.01}
          value={eyeFocalLengthCm}
          onChange={(e) => onChangeFocalLengthCm(Number(e.target.value))}
          style={{ width: 86, touchAction: 'pan-x' }}
        />
      </label>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 15,
          whiteSpace: 'nowrap',
          color: eyeGlassesEnabled ? (eyeGlassesFocalCm > 0 ? '#fde68a' : '#bae6fd') : '#cbd5e1',
          opacity: eyeGlassesEnabled ? 1 : 0.72,
        }}
        title={eyeGlassesEnabled ? '眼镜片焦距' : '戴上凹透镜或凸透镜后可调'}
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 102, display: 'inline-block' }}>
          镜 f {eyeGlassesEnabled ? `${eyeGlassesFocalCm > 0 ? '+' : ''}${eyeGlassesFocalCm.toFixed(1)} cm` : '未佩戴'}
        </span>
        <input
          type="range"
          disabled={!eyeGlassesEnabled}
          min={eyeGlassesFocalCm > 0 ? 6 : -100}
          max={eyeGlassesFocalCm > 0 ? 100 : -6}
          step={0.1}
          value={eyeGlassesFocalCm}
          onChange={(e) => onChangeGlassesFocalCm(Number(e.target.value))}
          style={{ width: 82, touchAction: 'pan-x', cursor: eyeGlassesEnabled ? 'pointer' : 'not-allowed' }}
        />
      </label>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 4: Labels toggle */}
      <button
        type="button"
        aria-pressed={eyeShowLabels}
        onClick={onToggleLabels}
        style={{
          minHeight: 40,
          padding: '0 11px',
          borderRadius: 8,
          border: eyeShowLabels ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
          background: eyeShowLabels ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
          color: '#f8fafc',
          cursor: 'pointer',
          fontSize: 15,
          whiteSpace: 'nowrap',
        }}
      >
        标注：{eyeShowLabels ? '开' : '关'}
      </button>
    </>
  );
}
