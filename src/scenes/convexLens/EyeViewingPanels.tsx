import { useId } from 'react';
import {
  computeEyeViewingPerceptionMetrics,
  EYE_VIEWING_LENS_PRESETS,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
  type EyeViewingLensPreset,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import {
  F_LED_CENTER_Y_CM,
  F_LED_CHIPS,
  F_LED_HALF_SPAN_CM,
} from '../../domain/optics/presets';
import { Var } from '../../ui/PhysMath';
import { BAR_DIVIDER_STYLE, ctrlButtonStyle, DROPUP_PANEL_STYLE } from './constants';

const F_LED_SVG_DOTS = F_LED_CHIPS.map((c) => ({
  cx: Number((50 - (c.z / F_LED_HALF_SPAN_CM) * 36).toFixed(2)),
  cy: Number((50 - ((c.y - F_LED_CENTER_Y_CM) / F_LED_HALF_SPAN_CM) * 36).toFixed(2)),
}));

/** Dual Comparison Floating Card: Original Object (25cm Ref) vs Retinal Image S'' vs Brain Perception. */
export function EyeViewingPerceptionCard({
  result,
  sourceKind = 'f-led',
  lensFocalLengthCm = 10,
  objectDistanceCm,
  eyeXCm = 36,
  glassesEnabled = false,
  glassesFocalCm = -16.7,
  glassesXCm,
  rightOffsetPx = 22,
}: {
  result: EyeViewingLensResult;
  sourceKind?: 'f-led' | 'candle';
  lensFocalLengthCm?: number;
  objectDistanceCm?: number;
  eyeXCm?: number;
  glassesEnabled?: boolean;
  glassesFocalCm?: number;
  glassesXCm?: number;
  rightOffsetPx?: number;
}) {
  const clipIdBase = useId();
  const retinaClipId = `${clipIdBase}-retina-aperture-clip`;
  const brainClipId = `${clipIdBase}-brain-aperture-clip`;
  // Physically calibrated blur: proportional to retinal blur radius so Wang Yaoqiang Fig. 8
  // (blurR ≈ 0.056 cm vs ~0.30 cm retinal F height) shows realistic overlapping LED bokeh,
  // while sharply focused states remain strictly 0 px and blur stays strictly monotone.
  const rawBlurPx = result.eyeResult.retinalBlurRadiusCm * 155;
  const blurPx =
    result.eyeResult.isSharpFocus || result.perceivedSharpnessPct >= 100 || rawBlurPx < 0.15
      ? 0
      : Math.min(28, rawBlurPx);
  const unresolvableBlurPx = Math.max(blurPx, 18);
  const unresolvable = result.isImageUnresolvable || result.perceivedOrientation === 'none';

  // Paraxial angular magnification & main-lens field-stop aperture (single source of truth in humanEyeEngine.ts)
  const { angularMagnification: angularMag } =
    computeEyeViewingPerceptionMetrics({
      result,
      lensFocalLengthCm,
      eyeXCm,
      glassesEnabled,
      glassesFocalCm,
      glassesXCm,
      mainLensRadiusCm: EYE_VIEWING_MAIN_LENS_RADIUS_CM,
    });
  // Base scale 0.48 represents 1.00x (25 cm reference) inside the 134×134 box; allow up to 8x expansion
  // inside the circular lens aperture clip so approaching S' visibly overflows the lens rim (Wang Yaoqiang Figs. 6–9).
  const BASE_REF_SCALE = 0.48;
  const imgScale = Math.min(8.0, angularMag) * BASE_REF_SCALE;

  // Fixed circular lens frame radius in 100×100 SVG space (represents the physical lens rim,
  // always visible, always crisp, and constant size regardless of magnification or defocus).
  const LENS_FRAME_RADIUS_SVG = 44;
  const floodFillColor =
    sourceKind === 'candle' ? 'rgba(251, 166, 60, 0.68)' : 'rgba(255, 34, 40, 0.64)';

  const retSign = result.retinaOrientation === 'inverted' ? -1 : 1;
  const brainSign = result.perceivedOrientation === 'inverted' ? -1 : 1;
  const refTransform = `scale(${BASE_REF_SCALE}, ${BASE_REF_SCALE})`;
  const retTransform = `scale(${(imgScale * retSign).toFixed(3)}, ${(imgScale * retSign).toFixed(3)})`;
  const brainTransform = `scale(${(imgScale * brainSign).toFixed(3)}, ${(imgScale * brainSign).toFixed(3)})`;

  const renderObjectSvg = (
    transform: string,
    color: string,
    clipId: string | null,
    blurOverridePx?: number,
    forceVisible = false,
  ) => {
    const effectiveBlurPx = blurOverridePx ?? blurPx;
    const contentFilter =
      !forceVisible && unresolvable
        ? undefined
        : effectiveBlurPx > 0.05
          ? `blur(${effectiveBlurPx.toFixed(1)}px)`
          : undefined;
    const drawContent = () =>
      !forceVisible && unresolvable ? (
        <circle
          cx="50"
          cy="50"
          r={LENS_FRAME_RADIUS_SVG}
          fill={floodFillColor}
          style={{ filter: `blur(${unresolvableBlurPx.toFixed(1)}px)` }}
        />
      ) : sourceKind === 'candle' ? (
        <g transform={`translate(50 50) ${transform} translate(-50 -50)`}>
          <path d="M50 12 C60 32 70 46 68 64 C66 78 58 84 50 84 C42 84 34 78 32 64 C30 46 40 32 50 12 Z" fill="#ff7a00" />
          <path d="M50 28 C56 42 62 52 60 64 C59 73 55 78 50 78 C45 78 41 73 40 64 C38 52 44 42 50 28 Z" fill="#fff3b0" />
          <ellipse cx="50" cy="76" rx="9" ry="7" fill="#38bdf8" opacity="0.82" />
        </g>
      ) : (
        <g transform={`translate(50 50) ${transform} translate(-50 -50)`}>
          {F_LED_SVG_DOTS.map((dot, idx) => (
            <circle key={idx} cx={dot.cx} cy={dot.cy} r="3.45" fill={color} />
          ))}
        </g>
      );

    return (
      <svg width="128" height="128" viewBox="0 0 100 100" style={{ display: 'block' }}>
        {clipId !== null ? (
          <>
            <defs>
              <clipPath id={clipId}>
                <circle cx="50" cy="50" r={LENS_FRAME_RADIUS_SVG} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              <svg width="100" height="100" viewBox="0 0 100 100" style={{ filter: contentFilter }}>
                {drawContent()}
              </svg>
            </g>
            <circle
              cx="50"
              cy="50"
              r={LENS_FRAME_RADIUS_SVG}
              fill="none"
              stroke="rgba(148, 163, 184, 0.52)"
              strokeWidth="1.5"
            />
          </>
        ) : (
          drawContent()
        )}
      </svg>
    );
  };

  const inSituObjDistCm =
    objectDistanceCm !== undefined && Number.isFinite(objectDistanceCm)
      ? objectDistanceCm + eyeXCm
      : null;
  const imgToEyeDistText =
    result.primaryImageXCm === null
      ? '像在无穷远'
      : `像距眼 ${Math.abs(eyeXCm - result.primaryImageXCm).toFixed(1)} cm`;
  const linearMagText =
    result.primaryMagnification !== null
      ? ` · 线度 ${Math.abs(result.primaryMagnification).toFixed(2)}×`
      : '';

  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        right: rightOffsetPx,
        width: 632,
        background: 'rgba(15, 23, 42, 0.90)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        borderRadius: 14,
        padding: '12px 16px',
        color: '#f8fafc',
        pointerEvents: 'none',
        zIndex: 11,
        backdropFilter: 'blur(8px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        {/* Reference: Original object at 25 cm near-point (1.00x) */}
        <div style={{ width: 176, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: '#cbd5e1', whiteSpace: 'nowrap', textAlign: 'center' }}>
            裸眼基准（25 cm）
          </div>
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
            {renderObjectSvg(refTransform, '#ff3036', null, 0, true)}
          </div>
        </div>

        <div style={{ width: 1, height: 98, marginTop: 24, background: 'rgba(148, 163, 184, 0.28)', flexShrink: 0 }} />

        {/* Middle: Retina rounded-square window (orange rim, unified with Mode B) */}
        <div style={{ width: 176, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: '#fed7aa', whiteSpace: 'nowrap', textAlign: 'center' }}>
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
            {renderObjectSvg(retTransform, '#ff3036', retinaClipId)}
          </div>
        </div>

        <div style={{ width: 18, flexShrink: 0, textAlign: 'center', color: '#7dd3fc', fontSize: 18, fontWeight: 800, paddingTop: 24 }}>→</div>

        {/* Right: Brain visual cortex rounded-square window (blue rim, unified with Mode B) */}
        <div style={{ width: 176, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: '#bae6fd', whiteSpace: 'nowrap', textAlign: 'center' }}>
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
            {renderObjectSvg(brainTransform, '#ff3036', brainClipId)}
          </div>
        </div>
      </div>

      <div
        style={{
          fontSize: 18,
          color: '#e2e8f0',
          lineHeight: '26px',
          minHeight: 26,
          textAlign: 'center',
        }}
      >
        {result.diagnosisText}
      </div>
      <div
        style={{
          fontSize: 17,
          color: '#cbd5e1',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 10,
          whiteSpace: 'nowrap',
        }}
      >
        <span>视角放大率 {angularMag.toFixed(2)}× · 清晰度 {result.perceivedSharpnessPct}% · 近点 10 cm</span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>主镜 <Var>f</Var> = {lensFocalLengthCm.toFixed(1)} cm</span>
      </div>
      {inSituObjDistCm !== null && (
        <div
          style={{
            fontSize: 15,
            color: '#94a3b8',
            display: 'flex',
            justifyContent: 'space-between',
            gap: 10,
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <span>原位裸眼距原物 {inSituObjDistCm.toFixed(1)} cm</span>
          <span>
            {imgToEyeDistText}
            {linearMagText}
          </span>
        </div>
      )}
    </div>
  );
}

/** Bottom control bar slice for 眼观实像: F灯、蜡烛 | 凸透镜、凹透镜、透镜调节滑条、精准配镜 | 典型情景 ▴ */
export function EyeViewingControlBarSlice(props: {
  eyeViewSourceKind: 'f-led' | 'candle';
  eyeViewLensF?: number;
  eyeViewObjU: number;
  eyeViewEyeX: number;
  eyeViewGlassesEnabled: boolean;
  eyeViewGlassesFocalCm: number;
  eyeViewingResult: EyeViewingLensResult;
  eyeShowLabels?: boolean;
  onToggleLabels?: () => void;
  presetMenuOpen: boolean;
  onTogglePresetMenu: () => void;
  onClosePresetMenu: () => void;
  onChangeLensF: (f: number) => void;
  onChangeObjU: (u: number) => void;
  onChangeEyeX: (x: number) => void;
  onChangeSourceKind: (kind: 'f-led' | 'candle') => void;
  onChangeGlassesEnabled: (enabled: boolean) => void;
  onChangeGlassesFocalCm: (f: number) => void;
  onApplyPreset?: (preset: EyeViewingLensPreset) => void;
}) {
  const {
    eyeViewSourceKind,
    eyeViewLensF,
    eyeViewObjU,
    eyeViewEyeX,
    eyeViewGlassesEnabled,
    eyeViewGlassesFocalCm,
    eyeViewingResult,
    eyeShowLabels = true,
    onToggleLabels,
    presetMenuOpen,
    onTogglePresetMenu,
    onClosePresetMenu,
    onChangeLensF,
    onChangeObjU,
    onChangeEyeX,
    onChangeSourceKind,
    onChangeGlassesEnabled,
    onChangeGlassesFocalCm,
    onApplyPreset,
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
                border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
                background: active ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
                color: active ? '#e0f2fe' : '#f1f5f9',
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
              fOpt !== null && fOpt > 0 ? Number(Math.max(2, Math.min(66.67, fOpt)).toFixed(2)) : 10.0,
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
              ? '1px solid #38bdf8'
              : '1px solid rgba(148,163,184,0.34)',
          background:
            eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0
              ? 'rgba(56,189,248,0.24)'
              : 'rgba(30,41,59,0.82)',
          color: eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0 ? '#e0f2fe' : '#f1f5f9',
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
              fOpt !== null && fOpt < 0 ? Number(Math.max(-66.67, Math.min(-2, fOpt)).toFixed(2)) : -16.67,
            );
            onChangeGlassesEnabled(true);
          }
        }}
        style={{
          ...ctrlButtonStyle({ active: eyeViewGlassesEnabled && eyeViewGlassesFocalCm < 0, minHeight: 40 }),
          padding: '0 11px',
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
          aria-label="眼镜片度数"
          disabled={!eyeViewGlassesEnabled}
          min={150}
          max={5000}
          step={1}
          value={
            Math.abs(eyeViewGlassesFocalCm) > 1e-3
              ? Math.max(150, Math.min(5000, Math.round(Math.abs(10000 / eyeViewGlassesFocalCm))))
              : 150
          }
          onChange={(e) => {
            const deg = Math.max(150, Math.min(5000, Number(e.target.value)));
            const sign = eyeViewGlassesFocalCm < 0 ? -1 : 1;
            onChangeGlassesFocalCm(Number((sign * (10000 / deg)).toFixed(2)));
          }}
          style={{ width: 156, minHeight: 40, height: 40, touchAction: 'pan-x', cursor: eyeViewGlassesEnabled ? 'pointer' : 'not-allowed' }}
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
                ? Number(Math.max(-66.67, Math.min(-2, fOpt)).toFixed(2))
                : Number(Math.max(2, Math.min(66.67, fOpt)).toFixed(2));
            onChangeGlassesFocalCm(clamped);
            onChangeGlassesEnabled(true);
          }
        }}
        style={{
          ...ctrlButtonStyle({ disabled: eyeViewingResult.exactCorrectionGlassesFocalCm === null, minHeight: 40 }),
          padding: '0 12px',
          fontSize: 15,
          whiteSpace: 'nowrap',
        }}
      >
        精准配镜
      </button>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div data-menu-id="eye-preset" style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={presetMenuOpen}
          onClick={onTogglePresetMenu}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 8,
            border: presetMenuOpen ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
            background: presetMenuOpen ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.82)',
            color: presetMenuOpen ? '#e0f2fe' : '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          典型情景 ▴
        </button>
        {presetMenuOpen && (
          <div
            style={{
              ...DROPUP_PANEL_STYLE,
              left: 'auto',
              right: 0,
              minWidth: 248,
              borderColor: 'rgba(56,189,248,0.48)',
            }}
          >
            {EYE_VIEWING_LENS_PRESETS.map((preset) => {
              const active =
                (eyeViewLensF === undefined || Math.abs(preset.lensFocalLengthCm - eyeViewLensF) < 0.05) &&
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
                    border: active ? '1px solid #38bdf8' : '1px solid transparent',
                    background: active ? 'rgba(56,189,248,0.24)' : 'transparent',
                    color: active ? '#e0f2fe' : '#f8fafc',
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
