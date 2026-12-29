import {
  EYE_GLASSES_TO_H_CM,
  EYE_VIEWING_LENS_PRESETS,
  type EyeViewingLensPreset,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import { BAR_DIVIDER_STYLE, DROPDOWN_PANEL_STYLE } from './constants';

/** Dual Comparison Floating Card: Original Object (25cm Ref) vs Retinal Image S'' vs Brain Perception. */
export function EyeViewingPerceptionCard({
  result,
  sourceKind = 'f-led',
  lensFocalLengthCm = 10,
  eyeXCm = 36,
  glassesEnabled = false,
  glassesFocalCm = -16.7,
  glassesXCm,
  rightOffsetPx = 22,
}: {
  result: EyeViewingLensResult;
  sourceKind?: 'f-led' | 'candle';
  lensFocalLengthCm?: number;
  eyeXCm?: number;
  glassesEnabled?: boolean;
  glassesFocalCm?: number;
  glassesXCm?: number;
  rightOffsetPx?: number;
}) {
  // Illustrative blur for the schematic icons: strictly 0 when sharply focused (100% sharpness / zero CoC),
  // monotonic in the physical blur radius when defocused, and unresolvable always blurs at least as much.
  const rawBlurPx = result.eyeResult.retinalBlurRadiusCm * 60;
  const blurPx =
    result.eyeResult.isSharpFocus || result.perceivedSharpnessPct >= 100 || rawBlurPx < 0.15
      ? 0
      : Math.min(30, rawBlurPx);
  const unresolvableBlurPx = Math.max(blurPx, 24);
  const unresolvable = result.isImageUnresolvable || result.perceivedOrientation === 'none';

  // Strict paraxial angular magnification M_θ = θ_eye / θ_25 (25 cm near-point naked-eye reference)
  const objHalfH = 0.9;
  const fSafe = Math.max(0.5, lensFocalLengthCm);
  const theta25 = objHalfH / 25;
  const xG = glassesXCm ?? eyeXCm - EYE_GLASSES_TO_H_CM;
  const dGH = Math.max(0.05, eyeXCm - xG);
  const useG = glassesEnabled && xG > 0.8 && dGH > 0.6 && Math.abs(glassesFocalCm) > 1e-3;
  const P_g = useG ? 1 / glassesFocalCm : 0;

  let mChiefAfterG: number;
  if (result.primaryImageType === 'none' || result.primaryImageXCm === null) {
    const mOut = -objHalfH / fSafe;
    const denomG = 1 - dGH * P_g;
    if (!useG || Math.abs(denomG) < 0.05) {
      mChiefAfterG = mOut;
    } else {
      const yG = (-dGH * mOut) / denomG;
      mChiefAfterG = mOut - yG * P_g;
    }
  } else {
    const v = result.primaryImageXCm;
    const yS = objHalfH * (result.primaryMagnification ?? -1);
    const d1 = xG - v;
    if (!useG) {
      const dxEye = eyeXCm - v;
      mChiefAfterG = Math.abs(dxEye) > 0.05 ? -yS / dxEye : 0;
    } else if (Math.abs(d1) < 0.05) {
      mChiefAfterG = -yS / dGH;
    } else {
      const denom = 1 + dGH / d1 - dGH * P_g;
      if (Math.abs(denom) < 0.05) {
        const dxEye = eyeXCm - v;
        mChiefAfterG = Math.abs(dxEye) > 0.05 ? -yS / dxEye : 0;
      } else {
        const yG = ((dGH / d1) * yS) / denom;
        const mBeforeG = (yG - yS) / d1;
        mChiefAfterG = mBeforeG - yG * P_g;
      }
    }
  }

  const angularMag = Math.abs(mChiefAfterG) / theta25;
  // Base scale 0.48 represents 1.00x (25 cm reference) inside the 134×134 box, leaving headroom up to ~2.8x unclipped
  const BASE_REF_SCALE = 0.48;
  const imgScale = Math.min(3.2, angularMag) * BASE_REF_SCALE;

  const retSign = result.retinaOrientation === 'inverted' ? -1 : 1;
  const brainSign = result.perceivedOrientation === 'inverted' ? -1 : 1;
  const refTransform = `scale(${BASE_REF_SCALE}, ${BASE_REF_SCALE})`;
  const retTransform = `scale(${(imgScale * retSign).toFixed(3)}, ${(imgScale * retSign).toFixed(3)})`;
  const brainTransform = `scale(${(imgScale * brainSign).toFixed(3)}, ${(imgScale * brainSign).toFixed(3)})`;

  const renderObjectSvg = (transform: string, color: string, blurOverridePx?: number, forceVisible = false) => {
    const effectiveBlurPx = blurOverridePx ?? blurPx;
    const svgFilter =
      !forceVisible && unresolvable
        ? undefined
        : effectiveBlurPx > 0.05
          ? `blur(${effectiveBlurPx.toFixed(1)}px)`
          : undefined;
    return (
      <svg width="128" height="128" viewBox="0 0 100 100" style={{ display: 'block', filter: svgFilter }}>
        {!forceVisible && unresolvable ? (
          <circle cx="50" cy="50" r="36" fill="rgba(251, 146, 60, 0.35)" style={{ filter: `blur(${unresolvableBlurPx.toFixed(1)}px)` }} />
        ) : sourceKind === 'candle' ? (
          <g transform={`translate(50 50) ${transform} translate(-50 -50)`}>
            <path d="M50 12 C60 32 70 46 68 64 C66 78 58 84 50 84 C42 84 34 78 32 64 C30 46 40 32 50 12 Z" fill="#ff7a00" />
            <path d="M50 28 C56 42 62 52 60 64 C59 73 55 78 50 78 C45 78 41 73 40 64 C38 52 44 42 50 28 Z" fill="#fff3b0" />
            <ellipse cx="50" cy="76" rx="9" ry="7" fill="#38bdf8" opacity="0.82" />
          </g>
        ) : (
          <g transform={`translate(50 50) ${transform} translate(-50 -50)`}>
            <rect x="28" y="14" width="14" height="72" rx="2" fill={color} />
            <rect x="28" y="14" width="46" height="13" rx="2" fill={color} />
            <rect x="28" y="45" width="36" height="12" rx="2" fill={color} />
          </g>
        )}
      </svg>
    );
  };

  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        right: rightOffsetPx,
        width: 548,
        background: 'rgba(15, 23, 42, 0.90)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        borderRadius: 14,
        padding: '10px 14px',
        color: '#f8fafc',
        pointerEvents: 'none',
        zIndex: 11,
        backdropFilter: 'blur(8px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
        {/* Reference: Original object at 25 cm near-point (1.00x) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#cbd5e1' }}>裸眼基准（25 cm）</div>
          <div
            style={{
              width: 134,
              height: 134,
              borderRadius: 12,
              background: '#0b1322',
              border: '2px solid rgba(148, 163, 184, 0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {renderObjectSvg(refTransform, '#ff4d4f', 0, true)}
          </div>
        </div>

        <div style={{ width: 1, height: 98, marginTop: 22, background: 'rgba(148, 163, 184, 0.28)', flexShrink: 0 }} />

        {/* Middle: Retina rounded-square window (orange rim, unified with Mode B) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#fed7aa' }}>
            视网膜（{unresolvable ? '散焦' : result.retinaOrientation === 'inverted' ? '倒立实像' : '正立实像'}）
          </div>
          <div
            style={{
              width: 134,
              height: 134,
              borderRadius: 12,
              background: '#1c0c08',
              border: '2px solid rgba(251, 146, 60, 0.88)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {renderObjectSvg(retTransform, '#ff4d4f')}
          </div>
        </div>

        <div style={{ color: '#7dd3fc', fontSize: 18, fontWeight: 800, paddingTop: 22 }}>→</div>

        {/* Right: Brain visual cortex rounded-square window (blue rim, unified with Mode B) */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#bae6fd' }}>
            大脑视觉（{unresolvable ? '看不见' : result.perceivedOrientation === 'upright' ? '正立像' : '倒立像'}）
          </div>
          <div
            style={{
              width: 134,
              height: 134,
              borderRadius: 12,
              background: '#0f172a',
              border: '2px solid rgba(56, 189, 248, 0.88)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {renderObjectSvg(brainTransform, '#ff4d4f')}
          </div>
        </div>
      </div>

      <div
        style={{
          fontSize: 15,
          color: '#e2e8f0',
          lineHeight: '22px',
          textAlign: 'center',
        }}
      >
        {result.diagnosisText}
      </div>
      <div
        style={{
          fontSize: 15,
          color: '#cbd5e1',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <span>视角放大率 {angularMag.toFixed(2)}× · 清晰度 {result.perceivedSharpnessPct}% · 约化眼近点 10 cm</span>
        {lensFocalLengthCm !== undefined && (
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>主镜 f = {lensFocalLengthCm.toFixed(1)} cm</span>
        )}
      </div>
    </div>
  );
}

/** Top-bar middle toolbar for 眼观实像: 典型情景 ▾ | 标注 */
export function EyeViewingTopToolbar(props: {
  eyeViewObjU: number;
  eyeViewEyeX: number;
  eyeViewGlassesEnabled: boolean;
  eyeViewGlassesFocalCm: number;
  eyeShowLabels: boolean;
  presetMenuOpen: boolean;
  onTogglePresetMenu: () => void;
  onClosePresetMenu: () => void;
  onChangeLensF: (f: number) => void;
  onChangeObjU: (u: number) => void;
  onChangeEyeX: (x: number) => void;
  onChangeGlassesEnabled: (enabled: boolean) => void;
  onChangeGlassesFocalCm: (f: number) => void;
  onApplyPreset?: (preset: EyeViewingLensPreset) => void;
  onToggleLabels: () => void;
}) {
  const {
    eyeViewObjU,
    eyeViewEyeX,
    eyeViewGlassesEnabled,
    eyeViewGlassesFocalCm,
    eyeShowLabels,
    presetMenuOpen,
    onTogglePresetMenu,
    onClosePresetMenu,
    onChangeLensF,
    onChangeObjU,
    onChangeEyeX,
    onChangeGlassesEnabled,
    onChangeGlassesFocalCm,
    onApplyPreset,
    onToggleLabels,
  } = props;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap' }}>
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={presetMenuOpen}
          onClick={onTogglePresetMenu}
          style={{
            minHeight: 38,
            padding: '0 12px',
            borderRadius: 8,
            border: presetMenuOpen ? '1px solid #2dd4bf' : '1px solid rgba(148,163,184,0.42)',
            background: presetMenuOpen ? 'rgba(45,212,191,0.28)' : 'rgba(30,41,59,0.88)',
            color: presetMenuOpen ? '#f8fafc' : '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          典型情景 ▾
        </button>
        {presetMenuOpen && (
          <div style={{ ...DROPDOWN_PANEL_STYLE, minWidth: 248, borderColor: 'rgba(45,212,191,0.5)' }}>
            {EYE_VIEWING_LENS_PRESETS.map((preset) => {
              const active =
                Math.abs(preset.objectDistanceCm - eyeViewObjU) < 0.05 &&
                Math.abs(preset.eyeXCm - eyeViewEyeX) < 0.05 &&
                preset.glassesEnabled === eyeViewGlassesEnabled &&
                (!preset.glassesEnabled || Math.abs(preset.glassesFocalCm - eyeViewGlassesFocalCm) < 0.2);
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={active}
                  title={preset.description}
                  onClick={() => {
                    if (onApplyPreset) {
                      onApplyPreset(preset);
                    } else {
                      onChangeLensF(preset.lensFocalLengthCm);
                      onChangeObjU(preset.objectDistanceCm);
                      onChangeEyeX(preset.eyeXCm);
                      onChangeGlassesFocalCm(preset.glassesFocalCm);
                      onChangeGlassesEnabled(preset.glassesEnabled);
                    }
                    onClosePresetMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid rgba(45,212,191,0.75)' : '1px solid transparent',
                    background: active ? 'rgba(45,212,191,0.22)' : 'transparent',
                    color: active ? '#ccfbf1' : '#f8fafc',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    fontSize: 15,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {preset.shortLabel}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <button
        type="button"
        aria-pressed={eyeShowLabels}
        onClick={onToggleLabels}
        style={{
          minHeight: 38,
          padding: '0 11px',
          borderRadius: 8,
          border: eyeShowLabels ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
          background: eyeShowLabels ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
          color: '#f8fafc',
          cursor: 'pointer',
          fontSize: 15,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        标注
      </button>
    </div>
  );
}

/** Bottom control bar slice for 眼观实像: F灯、蜡烛 | 凸透镜、凹透镜、透镜调节滑条、精准配镜 */
export function EyeViewingControlBarSlice(props: {
  eyeViewSourceKind: 'f-led' | 'candle';
  eyeViewGlassesEnabled: boolean;
  eyeViewGlassesFocalCm: number;
  eyeViewingResult: EyeViewingLensResult;
  onChangeSourceKind: (kind: 'f-led' | 'candle') => void;
  onChangeGlassesEnabled: (enabled: boolean) => void;
  onChangeGlassesFocalCm: (f: number) => void;
}) {
  const {
    eyeViewSourceKind,
    eyeViewGlassesEnabled,
    eyeViewGlassesFocalCm,
    eyeViewingResult,
    onChangeSourceKind,
    onChangeGlassesEnabled,
    onChangeGlassesFocalCm,
  } = props;

  return (
    <>
      {/* Group 1: Source selector (F灯 / 蜡烛) */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        {(
          [
            ['f-led', 'F灯'],
            ['candle', '蜡烛'],
          ] as const
        ).map(([k, lbl]) => {
          const active = eyeViewSourceKind === k;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeSourceKind(k)}
              style={{
                minHeight: 40,
                padding: '0 12px',
                borderRadius: 8,
                border: active ? '1px solid #fb923c' : '1px solid rgba(148,163,184,0.32)',
                background: active ? 'rgba(251,146,60,0.24)' : 'rgba(30,41,59,0.75)',
                color: active ? '#ffedd5' : '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: 凸透镜、凹透镜、透镜调节滑条、精准配镜 */}
      <button
        type="button"
        aria-pressed={eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0}
        onClick={() => {
          if (eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0) {
            onChangeGlassesEnabled(false);
          } else {
            const fOpt = eyeViewingResult.exactCorrectionGlassesFocalCm;
            onChangeGlassesFocalCm(
              fOpt !== null && fOpt > 0 ? Number(Math.max(5, Math.min(60, fOpt)).toFixed(1)) : 10.0,
            );
            onChangeGlassesEnabled(true);
          }
        }}
        style={{
          minHeight: 40,
          padding: '0 11px',
          borderRadius: 8,
          border:
            eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0
              ? '1px solid #fbbf24'
              : '1px solid rgba(148,163,184,0.38)',
          background:
            eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0
              ? 'rgba(251,191,36,0.24)'
              : 'rgba(30,41,59,0.75)',
          color: '#f8fafc',
          cursor: 'pointer',
          fontSize: 15,
          whiteSpace: 'nowrap',
        }}
      >
        {eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0 ? '摘凸镜' : '凸透镜'}
      </button>
      <button
        type="button"
        aria-pressed={eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0}
        onClick={() => {
          if (eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0) {
            onChangeGlassesEnabled(false);
          } else {
            const fOpt = eyeViewingResult.exactCorrectionGlassesFocalCm;
            onChangeGlassesFocalCm(
              fOpt !== null && fOpt < 0 ? Number(Math.max(-60, Math.min(-5, fOpt)).toFixed(1)) : -16.7,
            );
            onChangeGlassesEnabled(true);
          }
        }}
        style={{
          minHeight: 40,
          padding: '0 11px',
          borderRadius: 8,
          border:
            eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0
              ? '1px solid #38bdf8'
              : '1px solid rgba(148,163,184,0.38)',
          background:
            eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0
              ? 'rgba(56,189,248,0.24)'
              : 'rgba(30,41,59,0.75)',
          color: '#f8fafc',
          cursor: 'pointer',
          fontSize: 15,
          whiteSpace: 'nowrap',
        }}
      >
        {eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0 ? '摘凹镜' : '凹透镜'}
      </button>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 15,
          whiteSpace: 'nowrap',
          color: eyeViewGlassesEnabled ? (eyeViewGlassesFocalCm > 0 ? '#fde68a' : '#bae6fd') : '#cbd5e1',
          opacity: eyeViewGlassesEnabled ? 1 : 0.72,
        }}
        title={eyeViewGlassesEnabled ? '眼镜片度数' : '戴上凸透镜或凹透镜后可调'}
      >
        <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 74, display: 'inline-block' }}>
          {eyeViewGlassesEnabled
            ? `${eyeViewGlassesFocalCm > 0 ? '凸' : '凹'} ${Math.abs(eyeViewGlassesFocalCm) > 1e-3 ? Math.round(Math.abs(10000 / eyeViewGlassesFocalCm)) : 0} 度`
            : '未配镜'}
        </span>
        <input
          type="range"
          disabled={!eyeViewGlassesEnabled}
          min={eyeViewGlassesFocalCm > 0 ? 5 : -60}
          max={eyeViewGlassesFocalCm > 0 ? 60 : -5}
          step={0.1}
          value={eyeViewGlassesFocalCm}
          onChange={(e) => onChangeGlassesFocalCm(Number(e.target.value))}
          style={{ width: 156, touchAction: 'pan-x', cursor: eyeViewGlassesEnabled ? 'pointer' : 'not-allowed' }}
        />
      </label>
      <button
        type="button"
        disabled={eyeViewingResult.exactCorrectionGlassesFocalCm === null}
        onClick={() => {
          const fOpt = eyeViewingResult.exactCorrectionGlassesFocalCm;
          if (fOpt !== null) {
            const clamped =
              fOpt < 0
                ? Number(Math.max(-60, Math.min(-5, fOpt)).toFixed(1))
                : Number(Math.max(5, Math.min(60, fOpt)).toFixed(1));
            onChangeGlassesFocalCm(clamped);
            onChangeGlassesEnabled(true);
          }
        }}
        style={{
          minHeight: 40,
          padding: '0 12px',
          borderRadius: 8,
          border: eyeViewingResult.exactCorrectionGlassesFocalCm !== null ? '1px solid rgba(148,163,184,0.42)' : '1px dashed rgba(148,163,184,0.42)',
          background: eyeViewingResult.exactCorrectionGlassesFocalCm !== null ? 'rgba(30,41,59,0.88)' : 'rgba(15,23,42,0.55)',
          color: eyeViewingResult.exactCorrectionGlassesFocalCm !== null ? '#f1f5f9' : '#cbd5e1',
          cursor: eyeViewingResult.exactCorrectionGlassesFocalCm !== null ? 'pointer' : 'not-allowed',
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          opacity: eyeViewingResult.exactCorrectionGlassesFocalCm === null ? 0.72 : 1,
        }}
      >
        精准配镜
      </button>
    </>
  );
}
