import {
  EYE_VIEWING_LENS_PRESETS,
  type EyeViewingLensResult,
} from '../../domain/optics/humanEyeEngine';
import { BAR_DIVIDER_STYLE, DROPUP_PANEL_STYLE, EYE_VIEW_DEFAULT_F_CM, EYE_VIEW_DEFAULT_U_CM } from './constants';

/** Dual Comparison Floating Card: Retinal Physical Image S'' vs Brain Subjective Visual Perception. */
export function EyeViewingPerceptionCard({
  result,
  sourceKind = 'f-led',
  rightOffsetPx = 22,
}: {
  result: EyeViewingLensResult;
  sourceKind?: 'f-led' | 'candle';
  rightOffsetPx?: number;
}) {
  // Illustrative blur for the schematic icons: monotonic in the physical blur radius so that worse focus
  // always looks worse, and the unresolvable case blurs at least as much as every resolvable one.
  const blurPx = Math.min(30, Math.max(0.6, result.eyeResult.retinalBlurRadiusCm * 60));
  const unresolvableBlurPx = Math.max(blurPx, 24);
  const unresolvable = result.isImageUnresolvable || result.perceivedOrientation === 'none';
  const retTransform = result.retinaOrientation === 'inverted' ? 'scale(-1, -1)' : 'scale(1, 1)';
  const brainTransform = result.perceivedOrientation === 'inverted' ? 'scale(-1, -1)' : 'scale(1, 1)';

  const renderObjectSvg = (transform: string, color: string) => (
    <svg width="78" height="78" viewBox="0 0 100 100" style={{ display: 'block' }}>
      {unresolvable ? (
        <circle cx="50" cy="50" r="36" fill="rgba(251, 146, 60, 0.35)" style={{ filter: `blur(${unresolvableBlurPx.toFixed(1)}px)` }} />
      ) : sourceKind === 'candle' ? (
        <g
          transform={`translate(50 50) ${transform} translate(-50 -50)`}
          style={{ filter: `blur(${blurPx.toFixed(1)}px)` }}
        >
          <path d="M50 12 C60 32 70 46 68 64 C66 78 58 84 50 84 C42 84 34 78 32 64 C30 46 40 32 50 12 Z" fill="#ff7a00" />
          <path d="M50 28 C56 42 62 52 60 64 C59 73 55 78 50 78 C45 78 41 73 40 64 C38 52 44 42 50 28 Z" fill="#fff3b0" />
          <ellipse cx="50" cy="76" rx="9" ry="7" fill="#38bdf8" opacity="0.82" />
        </g>
      ) : (
        <g
          transform={`translate(50 50) ${transform} translate(-50 -50)`}
          style={{ filter: `blur(${blurPx.toFixed(1)}px)` }}
        >
          <rect x="28" y="14" width="14" height="72" rx="2" fill={color} />
          <rect x="28" y="14" width="46" height="13" rx="2" fill={color} />
          <rect x="28" y="45" width="36" height="12" rx="2" fill={color} />
        </g>
      )}
    </svg>
  );

  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        right: rightOffsetPx,
        width: 568,
        background: 'rgba(11, 21, 38, 0.90)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        borderRadius: 14,
        padding: '12px 14px',
        color: '#f8fafc',
        pointerEvents: 'none',
        zIndex: 11,
        backdropFilter: 'blur(8px)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div
          style={{
            background: 'rgba(30, 41, 59, 0.72)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 82,
              height: 82,
              borderRadius: '50%',
              background: '#051f14',
              border: '2px solid rgba(34, 255, 136, 0.85)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {renderObjectSvg(retTransform, '#ff2228')}
          </div>
          <div style={{ fontSize: 15, lineHeight: 1.45 }}>
            <div style={{ fontWeight: 700, color: '#bbf7d0', display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                aria-hidden="true"
                style={{ width: 10, height: 10, borderRadius: '50%', background: '#d946ef', display: 'inline-block' }}
              />
              视网膜实像 S&apos;&apos;
            </div>
            <div style={{ color: '#cbd5e1', fontSize: 15 }}>
              {unresolvable
                ? '满屏散焦光斑'
                : result.retinaOrientation === 'inverted'
                  ? '倒立实像'
                  : '正立实像'}
            </div>
          </div>
        </div>
        <div
          style={{
            background: 'rgba(30, 41, 59, 0.72)',
            borderRadius: 10,
            padding: '8px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 82,
              height: 82,
              borderRadius: 10,
              background: '#0f172a',
              border: '2px solid rgba(56, 189, 248, 0.7)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {renderObjectSvg(brainTransform, '#ff2228')}
          </div>
          <div style={{ fontSize: 15, lineHeight: 1.45 }}>
            <div style={{ fontWeight: 700, color: '#bae6fd' }}>大脑主观视觉</div>
            <div style={{ color: '#cbd5e1', fontSize: 15 }}>
              {unresolvable
                ? '看不见像'
                : result.perceivedOrientation === 'upright'
                  ? '看到“正立”像'
                  : '看到倒立像'}
            </div>
          </div>
        </div>
      </div>
      <div
        style={{
          fontSize: 15,
          color: '#e2e8f0',
          lineHeight: '22px',
          minHeight: 44,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {result.diagnosisText}
      </div>
    </div>
  );
}

/** Bottom control bar slice for 眼观实像 (all controls grouped on main bottom bar, zero right drawer). */
export function EyeViewingControlBarSlice(props: {
  eyeViewSourceKind: 'f-led' | 'candle';
  eyeViewLensF: number;
  eyeViewObjU: number;
  eyeViewEyeX: number;
  eyeViewGlassesEnabled: boolean;
  eyeViewGlassesFocalCm: number;
  eyeShowLabels: boolean;
  eyeViewingResult: EyeViewingLensResult;
  presetMenuOpen: boolean;
  onTogglePresetMenu: () => void;
  onClosePresetMenu: () => void;
  onChangeSourceKind: (kind: 'f-led' | 'candle') => void;
  onChangeLensF: (f: number) => void;
  onChangeObjU: (u: number) => void;
  onChangeEyeX: (x: number) => void;
  onChangeGlassesEnabled: (enabled: boolean) => void;
  onChangeGlassesFocalCm: (f: number) => void;
  onToggleLabels: () => void;
}) {
  const {
    eyeViewSourceKind,
    eyeViewLensF,
    eyeViewObjU,
    eyeViewEyeX,
    eyeViewGlassesEnabled,
    eyeViewGlassesFocalCm,
    eyeShowLabels,
    eyeViewingResult,
    presetMenuOpen,
    onTogglePresetMenu,
    onClosePresetMenu,
    onChangeSourceKind,
    onChangeLensF,
    onChangeObjU,
    onChangeEyeX,
    onChangeGlassesEnabled,
    onChangeGlassesFocalCm,
    onToggleLabels,
  } = props;

  return (
    <>
      {/* Group 0: Source switcher (F灯 / 蜡烛) */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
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
              onClick={() => onChangeSourceKind(k)}
              style={{
                minHeight: 40,
                padding: '0 10px',
                borderRadius: 8,
                border: active ? '1px solid #fb923c' : '1px solid rgba(148,163,184,0.32)',
                background: active ? 'rgba(251,146,60,0.24)' : 'rgba(30,41,59,0.75)',
                color: active ? '#ffedd5' : '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      {/* Group 1: Presets */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={presetMenuOpen}
          onClick={onTogglePresetMenu}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 8,
            border: presetMenuOpen ? '1px solid #2dd4bf' : '1px solid rgba(45,212,191,0.5)',
            background: presetMenuOpen ? 'rgba(45,212,191,0.28)' : 'rgba(45,212,191,0.14)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          典型情景 ▴
        </button>
        {presetMenuOpen && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 240, borderColor: 'rgba(45,212,191,0.5)' }}>
            {EYE_VIEWING_LENS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                onClick={() => {
                  onChangeLensF(preset.lensFocalLengthCm);
                  onChangeObjU(preset.objectDistanceCm);
                  onChangeEyeX(preset.eyeXCm);
                  onChangeGlassesFocalCm(preset.glassesFocalCm);
                  onChangeGlassesEnabled(preset.glassesEnabled);
                  onClosePresetMenu();
                }}
                style={{
                  minHeight: 38,
                  padding: '4px 10px',
                  borderRadius: 7,
                  border: '1px solid transparent',
                  background: 'transparent',
                  color: '#f8fafc',
                  cursor: 'pointer',
                  fontSize: 15,
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                }}
              >
                {preset.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 2: Position sliders */}
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>物距 {eyeViewObjU.toFixed(1)} cm</span>
        <input
          type="range"
          min={4}
          max={35}
          step={0.5}
          value={eyeViewObjU}
          onChange={(e) => onChangeObjU(Number(e.target.value))}
          style={{ width: 120, touchAction: 'pan-x' }}
        />
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 15, whiteSpace: 'nowrap' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>眼位 {eyeViewEyeX.toFixed(1)} cm</span>
        <input
          type="range"
          min={3}
          max={50}
          step={0.5}
          value={eyeViewEyeX}
          onChange={(e) => onChangeEyeX(Number(e.target.value))}
          style={{ width: 130, touchAction: 'pan-x' }}
        />
      </label>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 3: Glasses correction */}
      <button
        type="button"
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
      <button
        type="button"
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
          border: '1px solid #4ade80',
          background: 'rgba(74,222,128,0.18)',
          color: '#dcfce7',
          cursor: eyeViewingResult.exactCorrectionGlassesFocalCm !== null ? 'pointer' : 'not-allowed',
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          opacity: eyeViewingResult.exactCorrectionGlassesFocalCm === null ? 0.5 : 1,
        }}
      >
        一键配清像
      </button>
      {eyeViewGlassesEnabled && (
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 15,
            whiteSpace: 'nowrap',
            color: eyeViewGlassesFocalCm > 0 ? '#fde68a' : '#bae6fd',
          }}
        >
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>
            {eyeViewGlassesFocalCm > 0 ? '凸' : '凹'}{' '}
            {Math.abs(eyeViewGlassesFocalCm) > 1e-3 ? Math.round(Math.abs(10000 / eyeViewGlassesFocalCm)) : 0}°
          </span>
          <input
            type="range"
            min={eyeViewGlassesFocalCm > 0 ? 5 : -60}
            max={eyeViewGlassesFocalCm > 0 ? 60 : -5}
            step={0.1}
            value={eyeViewGlassesFocalCm}
            onChange={(e) => onChangeGlassesFocalCm(Number(e.target.value))}
            style={{ width: 96, touchAction: 'pan-x' }}
          />
        </label>
      )}

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      {/* Group 4: Helpers */}
      <button
        type="button"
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
      {(eyeViewObjU !== EYE_VIEW_DEFAULT_U_CM || eyeViewLensF !== EYE_VIEW_DEFAULT_F_CM) && (
        <button
          type="button"
          onClick={() => {
            onChangeLensF(EYE_VIEW_DEFAULT_F_CM);
            onChangeObjU(EYE_VIEW_DEFAULT_U_CM);
          }}
          style={{
            minHeight: 40,
            padding: '0 10px',
            borderRadius: 8,
            border: '1px solid rgba(56,189,248,0.45)',
            background: 'rgba(56,189,248,0.16)',
            color: '#bae6fd',
            cursor: 'pointer',
            fontSize: 15,
            whiteSpace: 'nowrap',
          }}
        >
          重置物镜
        </button>
      )}
    </>
  );
}
