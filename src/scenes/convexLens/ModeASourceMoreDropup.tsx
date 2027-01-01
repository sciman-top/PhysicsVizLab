import type { MutableRefObject } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  type SourceKind,
} from '../../domain/optics/presets';
import type { BenchRulerMode } from '../../render/optics/opticalBenchBuilder';
import { Var } from '../../ui/PhysMath';
import { ctrlButtonStyle, DROPUP_PANEL_STYLE, TYPICAL_FOCAL_LENGTHS_CM } from './constants';

/** Mode A "其它" dropup: axis/F/2F toggle, bench ruler, focal length, object distance, plus source-specific extras. */
export function ModeASourceMoreDropup(props: {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  waxHeightCm: number;
  showAxisAndFocal: boolean;
  benchRulerMode: BenchRulerMode;
  focalLengthCm: number;
  objectDistanceCm: number;
  isCollimatedInfiniteU: boolean;
  uMinCm: number;
  uMaxCm: number;
  uDraft: string | null;
  cancelUDraftRef: MutableRefObject<boolean>;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onToggleAxisAndFocal: () => void;
  onToggleBenchRulerMode: () => void;
  onChangeFocalLengthCm: (f: number) => void;
  onChangeObjectDistanceCm: (u: number) => void;
  onChangeUDraft: (val: string | null) => void;
  onPlaceAboveAxis: () => void;
  onChangeWaxHeightCm: (h: number) => void;
}) {
  const {
    sourceKind,
    collimatedParallel,
    waxHeightCm,
    showAxisAndFocal,
    benchRulerMode,
    focalLengthCm,
    objectDistanceCm,
    isCollimatedInfiniteU,
    uMinCm,
    uMaxCm,
    uDraft,
    cancelUDraftRef,
    open,
    onToggle,
    onClose,
    onToggleAxisAndFocal,
    onToggleBenchRulerMode,
    onChangeFocalLengthCm,
    onChangeObjectDistanceCm,
    onChangeUDraft,
    onPlaceAboveAxis,
    onChangeWaxHeightCm,
  } = props;
  const hasSourceExtras = (sourceKind === 'f-led' || sourceKind === 'candle') && !collimatedParallel;

  return (
    <div data-menu-id="source-more" style={{ position: 'relative' }}>
      <button
        type="button"
        aria-expanded={open}
        title="主光轴与 F/2F 显隐、标尺刻度、焦距 f、物距 u 及光源附加选项"
        onClick={onToggle}
        style={{
          ...ctrlButtonStyle({ active: open, minHeight: 40 }),
          minWidth: 74,
          padding: '0 9px',
          fontSize: 15,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        其它 ▴
      </button>
      {open && (
        <div
          style={{
            ...DROPUP_PANEL_STYLE,
            minWidth: 272,
            borderColor: 'rgba(56,189,248,0.48)',
            padding: 10,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {hasSourceExtras && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  paddingBottom: 8,
                  marginBottom: 2,
                  borderBottom: '1px solid rgba(148,163,184,0.34)',
                }}
              >
                <button
                  type="button"
                  title="将当前光源底部对齐至主光轴上方（一次性定位）"
                  onClick={() => {
                    onPlaceAboveAxis();
                    onClose();
                  }}
                  style={{
                    ...ctrlButtonStyle({ minHeight: 38, menuItem: true }),
                    padding: '4px 10px',
                    fontSize: 15,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  光源在主光轴上方
                </button>
              </div>
            )}

            <button
              type="button"
              aria-pressed={showAxisAndFocal}
              title="显示或隐藏主光轴与 F/2F 焦点/二倍焦点标志"
              onClick={onToggleAxisAndFocal}
              style={{
                ...ctrlButtonStyle({ active: showAxisAndFocal, minHeight: 38, menuItem: true }),
                padding: '4px 10px',
                fontSize: 16,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              主光轴与 F/2F：{showAxisAndFocal ? '显示' : '隐藏'}
            </button>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                marginTop: 2,
                paddingTop: 8,
                borderTop: '1px solid var(--pvl-group-border)',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: 16,
                  fontWeight: 600,
                  color: 'var(--pvl-control-text)',
                }}
              >
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                  焦距 <Var>f</Var> = {focalLengthCm.toFixed(1)} cm
                </span>
                <input
                  type="range"
                  aria-label="焦距 f (cm)"
                  min={BENCH_FOCAL_MIN_CM}
                  max={BENCH_FOCAL_MAX_CM}
                  step={BENCH_FOCAL_STEP_CM}
                  value={focalLengthCm}
                  onChange={(e) => onChangeFocalLengthCm(Number(e.target.value))}
                  style={{ width: '100%', minHeight: 40, height: 40, touchAction: 'pan-x' }}
                />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {TYPICAL_FOCAL_LENGTHS_CM.map((fVal) => {
                  const isActive = Math.abs(focalLengthCm - fVal) < 0.08;
                  return (
                    <button
                      key={fVal}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => onChangeFocalLengthCm(fVal)}
                      style={{
                        minHeight: 40,
                        padding: '0 8px',
                        borderRadius: 8,
                        border: isActive
                          ? '1px solid var(--pvl-control-active-border)'
                          : '1px solid var(--pvl-control-border)',
                        background: isActive ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                        color: isActive ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
                        cursor: 'pointer',
                        fontSize: 16,
                        fontWeight: isActive ? 700 : 600,
                        fontVariantNumeric: 'tabular-nums',
                        whiteSpace: 'nowrap',
                        touchAction: 'manipulation',
                      }}
                    >
                      {fVal} cm
                    </button>
                  );
                })}
              </div>
            </div>

            <label
              title={
                isCollimatedInfiniteU
                  ? '平行光模式下物距为无穷远 (u = ∞)，切回普通光源后可调'
                  : '输入精确物距 u（cm），回车确认；日常可直接拖动3D舞台中的物体'
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginTop: 2,
                paddingTop: 8,
                borderTop: '1px solid var(--pvl-group-border)',
                fontSize: 16,
                fontWeight: 600,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ color: isCollimatedInfiniteU ? 'var(--pvl-disabled-text)' : 'var(--pvl-control-text)' }}>
                物距 <Var>u</Var>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <input
                  type={isCollimatedInfiniteU ? 'text' : 'number'}
                  disabled={isCollimatedInfiniteU}
                  aria-label="精确物距 (cm)"
                  title={
                    isCollimatedInfiniteU
                      ? '平行光模式下物距为无穷远 (u = ∞)'
                      : '输入精确物距 (cm)，回车确认'
                  }
                  min={uMinCm}
                  max={uMaxCm}
                  step={0.1}
                  value={isCollimatedInfiniteU ? '∞' : (uDraft ?? String(Number(objectDistanceCm.toFixed(2))))}
                  onChange={(e) => {
                    cancelUDraftRef.current = false;
                    onChangeUDraft(e.target.value);
                  }}
                  onBlur={() => {
                    if (cancelUDraftRef.current) {
                      cancelUDraftRef.current = false;
                      onChangeUDraft(null);
                      return;
                    }
                    if (uDraft === null) return;
                    const trimmed = uDraft.trim();
                    onChangeUDraft(null);
                    if (trimmed === '') return;
                    const parsed = Number(trimmed);
                    if (!Number.isFinite(parsed)) return;
                    const clamped = Number(Math.max(uMinCm, Math.min(uMaxCm, parsed)).toFixed(2));
                    onChangeObjectDistanceCm(clamped);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      cancelUDraftRef.current = false;
                      (e.currentTarget as HTMLInputElement).blur();
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      cancelUDraftRef.current = true;
                      onChangeUDraft(null);
                      (e.currentTarget as HTMLInputElement).blur();
                    }
                  }}
                  style={{
                    width: 82,
                    height: 40,
                    padding: '0 8px',
                    borderRadius: 8,
                    border: isCollimatedInfiniteU
                      ? '1px dashed var(--pvl-disabled-border)'
                      : '1px solid var(--pvl-control-active-border)',
                    background: isCollimatedInfiniteU ? 'var(--pvl-disabled-bg)' : 'var(--pvl-control-bg)',
                    color: isCollimatedInfiniteU ? 'var(--pvl-disabled-text)' : 'var(--pvl-control-text)',
                    fontSize: 16,
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    textAlign: 'right',
                  }}
                />
                <span style={{ color: 'var(--pvl-control-muted)', fontSize: 15.5 }}>cm</span>
              </span>
            </label>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                marginTop: 2,
                paddingTop: 8,
                borderTop: '1px solid var(--pvl-group-border)',
              }}
            >
              {hasSourceExtras && sourceKind === 'candle' && (
                <label
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: 16,
                    fontWeight: 600,
                    color: 'var(--pvl-control-text)',
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--pvl-group-border)',
                  }}
                >
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                    蜡烛燃短（蜡长 {waxHeightCm.toFixed(1)} cm）
                  </span>
                  <input
                    type="range"
                    aria-label="蜡烛燃短蜡长"
                    min={2.0}
                    max={4.6}
                    step={0.2}
                    value={waxHeightCm}
                    onChange={(e) => onChangeWaxHeightCm(Number(e.target.value))}
                    style={{ width: '100%', minHeight: 40, height: 40, touchAction: 'pan-x' }}
                  />
                </label>
              )}
              <button
                type="button"
                aria-pressed={benchRulerMode === 'zero-to-100'}
                title="切换光具座标尺刻度：-50 ~ +50 cm（默认）或 0 ~ 100 cm"
                onClick={onToggleBenchRulerMode}
                style={{
                  ...ctrlButtonStyle({
                    active: benchRulerMode === 'zero-to-100',
                    minHeight: 38,
                    menuItem: true,
                  }),
                  padding: '4px 10px',
                  fontSize: 15,
                  fontVariantNumeric: 'tabular-nums',
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                }}
              >
                标尺：{benchRulerMode === 'centered' ? '-50 ~ +50 cm' : '0 ~ 100 cm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
