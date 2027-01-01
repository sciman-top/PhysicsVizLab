import { useId, useState } from 'react';
import {
  computeEyeViewingPerceptionMetrics,
  EYE_GLASSES_TO_H_CM,
  EYE_VIEWING_LENS_PRESETS,
  EYE_VIEWING_MAIN_LENS_RADIUS_CM,
  type EyeViewingLensPreset,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import {
  computeEyeViewingMinEyeXCm,
  computeEyeViewingMinGlassesGapCm,
  EYE_VIEWING_MIN_GLASSES_TO_EYE_CM,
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
  const [collapsed, setCollapsed] = useState(false);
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

  if (collapsed) {
    return (
      <div
        style={{
          position: 'absolute',
          top: 18,
          right: rightOffsetPx,
          zIndex: 11,
          pointerEvents: 'auto',
        }}
      >
        <button
          type="button"
          aria-expanded={false}
          onClick={() => setCollapsed(false)}
          style={{
            minHeight: 40,
            padding: '0 15px',
            borderRadius: 10,
            border: '1px solid rgba(56, 189, 248, 0.52)',
            background: 'var(--pvl-pill-bg)',
            color: 'var(--pvl-pill-text)',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
            backdropFilter: 'blur(8px)',
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          视觉成像对比 ▾
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        right: rightOffsetPx,
        width: 632,
        background: 'var(--pvl-pill-bg)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        borderRadius: 14,
        padding: '12px 16px',
        color: 'var(--pvl-pill-text)',
        pointerEvents: 'none',
        zIndex: 11,
        backdropFilter: 'blur(8px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <button
        type="button"
        aria-label="收起视觉成像对比卡片"
        aria-expanded={true}
        onClick={() => setCollapsed(true)}
        title="收起视觉对比卡片以便观察右侧光路与人眼"
        style={{
          position: 'absolute',
          top: 8,
          right: 10,
          minHeight: 36,
          height: 36,
          padding: '0 12px',
          borderRadius: 8,
          border: '1px solid var(--pvl-control-border)',
          background: 'var(--pvl-control-bg)',
          color: 'var(--pvl-control-text)',
          fontSize: 15,
          fontWeight: 700,
          cursor: 'pointer',
          pointerEvents: 'auto',
          touchAction: 'manipulation',
        }}
      >
        收起
      </button>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        {/* Reference: Original object at 25 cm near-point (1.00x) */}
        <div style={{ width: 176, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: 'var(--pvl-pill-sub)', whiteSpace: 'nowrap', textAlign: 'center' }}>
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
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: 'var(--pvl-pill-text)', whiteSpace: 'nowrap', textAlign: 'center' }}>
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

        <div style={{ width: 18, flexShrink: 0, textAlign: 'center', color: 'var(--pvl-control-active-border)', fontSize: 18, fontWeight: 800, paddingTop: 24 }}>→</div>

        {/* Right: Brain visual cortex rounded-square window (blue rim, unified with Mode B) */}
        <div style={{ width: 176, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div style={{ height: 26, lineHeight: '26px', fontSize: 18, fontWeight: 700, color: 'var(--pvl-pill-text)', whiteSpace: 'nowrap', textAlign: 'center' }}>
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
          fontWeight: 600,
          color: 'var(--pvl-pill-text)',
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
          color: 'var(--pvl-pill-sub)',
          display: 'flex',
          justifyContent: 'space-between',
          gap: 10,
          whiteSpace: 'nowrap',
        }}
      >
        <span>
          <strong
            style={{
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
              color: result.perceivedSharpnessPct >= 85 ? 'var(--accent)' : 'var(--warm)',
            }}
          >
            清晰度 {result.perceivedSharpnessPct}%
          </strong>
          {' · '}视角放大率 {angularMag.toFixed(2)}× · 近点 10 cm
        </span>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>主镜 <Var>f</Var> = {lensFocalLengthCm.toFixed(1)} cm</span>
      </div>
      {inSituObjDistCm !== null && (
        <div
          style={{
            fontSize: 16,
            color: 'var(--pvl-pill-sub)',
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
  eyeViewGlassesX?: number;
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
  onChangeGlassesEnabled: (enabled: boolean, recomputeMode?: 'convex' | 'concave' | 'auto') => void;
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
    eyeViewGlassesX,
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
                ...ctrlButtonStyle({ active, minHeight: 40 }),
                padding: '0 12px',
                fontSize: 15,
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
            onChangeGlassesEnabled(true, 'convex');
          }
        }}
        style={{
          ...ctrlButtonStyle({ active: eyeViewGlassesEnabled && eyeViewGlassesFocalCm > 0, minHeight: 40 }),
          padding: '0 11px',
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
            onChangeGlassesEnabled(true, 'concave');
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
          fontSize: 15.5,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          color: eyeViewGlassesEnabled ? 'var(--pvl-control-text)' : 'var(--pvl-disabled-text)',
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
          if (eyeViewingResult.exactCorrectionGlassesFocalCm !== null) {
            onChangeGlassesEnabled(true, 'auto');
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
            ...ctrlButtonStyle({ active: presetMenuOpen, minHeight: 40 }),
            padding: '0 12px',
            fontSize: 15,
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
              const presetMinGap = computeEyeViewingMinGlassesGapCm(
                preset.lensFocalLengthCm,
                EYE_VIEWING_MAIN_LENS_RADIUS_CM,
              );
              const presetMinEyeX = computeEyeViewingMinEyeXCm(
                preset.lensFocalLengthCm,
                preset.glassesEnabled,
                EYE_VIEWING_MAIN_LENS_RADIUS_CM,
              );
              const expectedEyeX = Number(Math.max(presetMinEyeX, Math.min(50, preset.eyeXCm)).toFixed(1));
              const expectedGlassesX = Number(
                Math.max(
                  presetMinGap,
                  Math.min(expectedEyeX - EYE_VIEWING_MIN_GLASSES_TO_EYE_CM, expectedEyeX - EYE_GLASSES_TO_H_CM),
                ).toFixed(2),
              );
              const active =
                (eyeViewLensF === undefined || Math.abs(preset.lensFocalLengthCm - eyeViewLensF) < 0.05) &&
                Math.abs(preset.objectDistanceCm - eyeViewObjU) < 0.05 &&
                Math.abs(expectedEyeX - eyeViewEyeX) < 0.05 &&
                preset.glassesEnabled === eyeViewGlassesEnabled &&
                (!preset.glassesEnabled ||
                  (Math.abs(preset.glassesFocalCm - eyeViewGlassesFocalCm) < 0.2 &&
                    (eyeViewGlassesX === undefined || Math.abs(expectedGlassesX - eyeViewGlassesX) < 0.25)));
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
                    ...ctrlButtonStyle({ active, minHeight: 38, menuItem: true }),
                    padding: '4px 10px',
                    fontSize: 15,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {active && <span aria-hidden="true">✓ </span>}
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
