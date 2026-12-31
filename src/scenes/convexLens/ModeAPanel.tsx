import type { MutableRefObject } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  MAX_OCCLUDER_CARD_SIZE_CM,
  MIN_OCCLUDER_CARD_SIZE_CM,
  OCCLUDER_CARD_SIZE_STEP_CM,
  type OcclusionPresetId,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import type { BenchRulerMode } from '../../render/optics/opticalBenchBuilder';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import {
  BAR_DIVIDER_STYLE,
  DROPDOWN_PANEL_STYLE,
  DROPUP_PANEL_STYLE,
  SOURCE_LABELS,
  TYPICAL_FOCAL_LENGTHS_CM,
} from './constants';

export type ModeAMenuId = 'screen' | 'occluder' | 'special-source' | 'source-more' | null;

export interface ModeATopLowFreqGroupProps {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  reversibilitySplitView: boolean;
  canReversibilitySplit: boolean;
  activeOccPreset: OcclusionPresetId | null;
  occluderMode: GpuOccluderMode;
  occluderCardSizeCm: number;
  showSpatialSilhouette: boolean;
  canShowSpatialSilhouette: boolean;
  spatialSilhouetteKind: 'real' | 'virtual' | null;
  canSnapShadow: boolean;
  canAutoFocusShadow: boolean;
  activeAutoFocusShadow: boolean;
  openMenu: ModeAMenuId;
  onToggleMenu: (menu: Exclude<ModeAMenuId, null>) => void;
  onCloseMenu: () => void;
  onSelectSource: (kind: SourceKind) => void;
  onSelectCollimatedParallel: () => void;
  onToggleReversibilitySplit: () => void;
  onToggleOcclusionPreset: (id: OcclusionPresetId) => void;
  onChangeOccluderCardSize: (sizeCm: number) => void;
  onToggleSpatialSilhouette: () => void;
  onSnapShadow: () => void;
  onToggleAutoFocusShadow: () => void;
}

const OCC_LABELS: Record<OcclusionPresetId, string> = {
  A: '挡板',
  A2: '残缺遮挡',
  B1: '1字屏',
  B2: '右侧软阴影',
  B3: '平行光黑影',
};

const OCC_SHORT_TRIGGER: Record<OcclusionPresetId, string> = {
  A: '挡板',
  A2: '残缺像',
  B1: '1字屏',
  B2: '右阴影',
  B3: '平行影',
};

const SCREEN_SHORT_TRIGGER: Record<ScreenMaterialKind, string> = {
  'black-matte': '黑屏',
  'white-matte': '白屏',
  'frosted-glass': '磨砂',
};

/**
 * Mode A top-bar low-frequency dropdown cluster:
 *   物屏互换 | 遮挡 ▾ | 挡板滑条 | 空中剪影 | 对焦剪影 | 自动对焦 | 特殊光源 ▾ (均匀背光屏 / 平行光源)
 */
export function ModeATopLowFreqGroup(props: ModeATopLowFreqGroupProps) {
  const {
    sourceKind,
    collimatedParallel,
    reversibilitySplitView,
    canReversibilitySplit,
    activeOccPreset,
    occluderMode,
    occluderCardSizeCm,
    showSpatialSilhouette,
    canShowSpatialSilhouette,
    spatialSilhouetteKind,
    canSnapShadow,
    canAutoFocusShadow,
    activeAutoFocusShadow,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    onSelectSource,
    onSelectCollimatedParallel,
    onToggleReversibilitySplit,
    onToggleOcclusionPreset,
    onChangeOccluderCardSize,
    onToggleSpatialSilhouette,
    onSnapShadow,
    onToggleAutoFocusShadow,
  } = props;

  const occActiveKey: OcclusionPresetId | null =
    occluderMode !== 0 &&
    (activeOccPreset === 'A' ||
      activeOccPreset === 'B1' ||
      activeOccPreset === 'B2' ||
      activeOccPreset === 'B3')
      ? activeOccPreset
      : occluderMode !== 0 && activeOccPreset === 'A2'
        ? 'A'
        : null;

  const isSpecialSourceActive = collimatedParallel || sourceKind === 'uniform-disk';
  const specialSourceLabel = collimatedParallel
    ? '平行光'
    : sourceKind === 'uniform-disk'
      ? '背光屏'
      : '特殊光源';

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'nowrap' }}>
      {/* 物屏互换（位于顶栏遮挡前） */}
      <button
        type="button"
        aria-pressed={reversibilitySplitView}
        disabled={!canReversibilitySplit}
        onClick={() => {
          if (!canReversibilitySplit) return;
          onToggleReversibilitySplit();
        }}
        title={
          canReversibilitySplit
            ? reversibilitySplitView
              ? '退出物屏互换双联对照'
              : '开启上下双联视图对比光路可逆性'
            : collimatedParallel
              ? '平行光模式下物距为无穷远，不可进行物屏互换'
              : '1字屏模式下已禁用物屏互换'
        }
        style={{
          minHeight: 38,
          minWidth: 84,
          padding: '0 9px',
          borderRadius: 8,
          border: reversibilitySplitView
            ? '1px solid #38bdf8'
            : canReversibilitySplit
              ? '1px solid rgba(148,163,184,0.34)'
              : '1px dashed rgba(148,163,184,0.42)',
          background: reversibilitySplitView
            ? 'rgba(56,189,248,0.24)'
            : canReversibilitySplit
              ? 'rgba(30,41,59,0.78)'
              : 'rgba(15,23,42,0.55)',
          color: reversibilitySplitView ? '#e0f2fe' : canReversibilitySplit ? '#f1f5f9' : '#cbd5e1',
          cursor: canReversibilitySplit ? 'pointer' : 'not-allowed',
          opacity: canReversibilitySplit ? 1 : 0.72,
          fontSize: 15,
          fontWeight: 600,
          textAlign: 'center',
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        {reversibilitySplitView ? '退出双联' : '物屏互换'}
      </button>

      {/* 遮挡下拉（挡板 / 1字屏两项互斥开关为一组，再次点击即关闭） */}
      <div data-menu-id="occluder" style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'occluder'}
          aria-pressed={occActiveKey !== null}
          onClick={() => onToggleMenu('occluder')}
          style={{
            minHeight: 38,
            minWidth: 84,
            padding: '0 9px',
            borderRadius: 8,
            border:
              occActiveKey !== null || openMenu === 'occluder'
                ? '1px solid #f43f5e'
                : '1px solid rgba(148,163,184,0.34)',
            background:
              occActiveKey !== null || openMenu === 'occluder'
                ? 'rgba(244,63,94,0.24)'
                : 'rgba(30,41,59,0.78)',
            color: '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: occActiveKey !== null ? 700 : 500,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          {occActiveKey ? OCC_SHORT_TRIGGER[occActiveKey] : '遮挡'} ▾
        </button>
        {openMenu === 'occluder' && (
          <div
            role="group"
            aria-label="遮挡类型"
            style={{ ...DROPDOWN_PANEL_STYLE, minWidth: 162, borderColor: 'rgba(244,63,94,0.5)' }}
          >
            {(['A', 'B1'] as const).map((pid) => {
              const active = occActiveKey === pid;
              const disabled = pid === 'B1' && !collimatedParallel && sourceKind === 'point-bulb';
              return (
                <button
                  key={pid}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  title={
                    disabled
                      ? '点光源下不能选择1字屏'
                      : pid === 'A'
                        ? '紧贴透镜演示半遮挡变暗，拖离透镜观察残缺像与盲区；再次点击关闭'
                        : '点击启用或切换；再次点击已启用项即关闭遮挡'
                  }
                  onClick={() => {
                    if (disabled) return;
                    onToggleOcclusionPreset(pid);
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid #f43f5e' : '1px solid transparent',
                    background: active ? 'rgba(244,63,94,0.24)' : 'transparent',
                    color: disabled ? '#94a3b8' : '#f8fafc',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.5 : 1,
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {OCC_LABELS[pid]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 正方形挡板大小滑条（位于遮挡下拉右侧，选择挡板时可调节） */}
      <label
        title={
          occluderMode === 1
            ? `调节正方形挡板边长（${occluderCardSizeCm.toFixed(1)} × ${occluderCardSizeCm.toFixed(1)} cm），演示遮挡面变化`
            : '选择「挡板」后可调节正方形挡板大小'
        }
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          minHeight: 38,
          padding: '0 8px',
          borderRadius: 8,
          border:
            occluderMode === 1
              ? '1px solid rgba(244,63,94,0.48)'
              : '1px dashed rgba(148,163,184,0.35)',
          background:
            occluderMode === 1 ? 'rgba(244,63,94,0.14)' : 'rgba(15,23,42,0.55)',
          color: occluderMode === 1 ? '#ffe4e6' : '#94a3b8',
          opacity: occluderMode === 1 ? 1 : 0.62,
          cursor: occluderMode === 1 ? 'default' : 'not-allowed',
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span>挡板 {occluderCardSizeCm.toFixed(1)}</span>
        <input
          type="range"
          aria-label="正方形挡板大小"
          disabled={occluderMode !== 1}
          min={MIN_OCCLUDER_CARD_SIZE_CM}
          max={MAX_OCCLUDER_CARD_SIZE_CM}
          step={OCCLUDER_CARD_SIZE_STEP_CM}
          value={occluderCardSizeCm}
          onChange={(e) => onChangeOccluderCardSize(Number(e.target.value))}
          style={{
            width: 68,
            accentColor: '#f43f5e',
            cursor: occluderMode === 1 ? 'pointer' : 'not-allowed',
            touchAction: 'pan-x',
          }}
        />
      </label>

      {/* 空中剪影开关（紧邻对焦剪影左侧，独立控制挡板/1字屏的剪影实像与剪影虚像） */}
      <button
        type="button"
        aria-pressed={showSpatialSilhouette && canShowSpatialSilhouette}
        disabled={!canShowSpatialSilhouette}
        onClick={() => {
          if (!canShowSpatialSilhouette) return;
          onToggleSpatialSilhouette();
        }}
        title={
          !canShowSpatialSilhouette
            ? '启用左侧挡板或1字屏后可显示空中剪影实像/虚像'
            : spatialSilhouetteKind === 'real'
              ? '显示/隐藏遮挡物经凸透镜在空中所成的倒立剪影实像'
              : spatialSilhouetteKind === 'virtual'
                ? '显示/隐藏遮挡物经凸透镜所成的正立放大剪影虚像（撤去光屏从右侧透过透镜可见）'
                : '当前遮挡物位于焦点附近或像距超界，移动遮挡物离开焦点即可显示空中剪影'
        }
        style={{
          minHeight: 38,
          padding: '0 8px',
          borderRadius: 8,
          border:
            showSpatialSilhouette && canShowSpatialSilhouette
              ? '1px solid #38bdf8'
              : canShowSpatialSilhouette
                ? '1px solid rgba(56,189,248,0.48)'
                : '1px dashed rgba(148,163,184,0.42)',
          background:
            showSpatialSilhouette && canShowSpatialSilhouette
              ? 'rgba(56,189,248,0.24)'
              : canShowSpatialSilhouette
                ? 'rgba(15,23,42,0.78)'
                : 'rgba(15,23,42,0.55)',
          color:
            showSpatialSilhouette && canShowSpatialSilhouette
              ? '#e0f2fe'
              : canShowSpatialSilhouette
                ? '#bae6fd'
                : '#cbd5e1',
          cursor: canShowSpatialSilhouette ? 'pointer' : 'not-allowed',
          opacity: canShowSpatialSilhouette ? 1 : 0.72,
          fontSize: 15,
          fontWeight: showSpatialSilhouette && canShowSpatialSilhouette ? 700 : 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        空中剪影
      </button>

      {/* 对焦剪影紧邻空中剪影右侧 */}
      <button
        type="button"
        disabled={!canSnapShadow}
        onClick={onSnapShadow}
        title={
          canSnapShadow
            ? occluderMode === 1
              ? '将光屏对焦至遮挡板清晰剪影实像面（可与底栏“对焦实像”对比）'
              : '将光屏对焦至“1”字屏清晰剪影实像面（可与底栏“对焦实像”对比）'
            : '启用左侧遮挡（x < -f）或平行光后可用'
        }
        style={{
          minHeight: 38,
          padding: '0 7px',
          borderRadius: 8,
          border: canSnapShadow ? '1px solid rgba(244,63,94,0.55)' : '1px dashed rgba(148,163,184,0.42)',
          background: canSnapShadow ? 'rgba(244,63,94,0.18)' : 'rgba(15,23,42,0.55)',
          color: canSnapShadow ? '#ffe4e6' : '#cbd5e1',
          cursor: canSnapShadow ? 'pointer' : 'not-allowed',
          opacity: canSnapShadow ? 1 : 0.72,
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        对焦剪影
      </button>

      {/* 剪影自动对焦紧邻对焦剪影右侧（与底栏光源自动对焦互斥） */}
      <button
        type="button"
        aria-label="自动对焦剪影"
        aria-pressed={activeAutoFocusShadow}
        disabled={!canAutoFocusShadow}
        onClick={() => {
          if (!canAutoFocusShadow) return;
          onToggleAutoFocusShadow();
        }}
        title={
          canAutoFocusShadow
            ? activeAutoFocusShadow
              ? '关闭剪影自动对焦（手动拖动光屏也会自动关闭）'
              : '开启后拖动挡板/1字屏或调整焦距时，光屏自动追踪清晰剪影实像面'
            : '装上光屏且左侧挡板/1字屏成可触达剪影实像（x < -f 且像距在行程内）时可用'
        }
        style={{
          minHeight: 38,
          padding: '0 7px',
          borderRadius: 8,
          border: activeAutoFocusShadow
            ? '1px solid #f43f5e'
            : canAutoFocusShadow
              ? '1px solid rgba(244,63,94,0.48)'
              : '1px dashed rgba(148,163,184,0.42)',
          background: activeAutoFocusShadow
            ? 'rgba(244,63,94,0.28)'
            : canAutoFocusShadow
              ? 'rgba(30,41,59,0.78)'
              : 'rgba(15,23,42,0.55)',
          color: activeAutoFocusShadow ? '#fff1f2' : canAutoFocusShadow ? '#ffe4e6' : '#cbd5e1',
          cursor: canAutoFocusShadow ? 'pointer' : 'not-allowed',
          opacity: canAutoFocusShadow ? 1 : 0.72,
          fontSize: 15,
          fontWeight: activeAutoFocusShadow ? 700 : 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        自动对焦
      </button>

      {/* 特殊光源独立下拉（移至遮挡后） */}
      <div data-menu-id="special-source" style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'special-source'}
          aria-pressed={isSpecialSourceActive}
          title="均匀背光屏、平行光源"
          onClick={() => onToggleMenu('special-source')}
          style={{
            minHeight: 38,
            minWidth: 92,
            padding: '0 9px',
            borderRadius: 8,
            border:
              openMenu === 'special-source' || isSpecialSourceActive
                ? '1px solid #f59e0b'
                : '1px solid rgba(148,163,184,0.34)',
            background:
              openMenu === 'special-source' || isSpecialSourceActive
                ? 'rgba(245,158,11,0.22)'
                : 'rgba(30,41,59,0.78)',
            color: openMenu === 'special-source' || isSpecialSourceActive ? '#fef3c7' : '#e2e8f0',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: isSpecialSourceActive ? 700 : 500,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          {specialSourceLabel} ▾
        </button>
        {openMenu === 'special-source' && (
          <div style={{ ...DROPDOWN_PANEL_STYLE, minWidth: 168, borderColor: 'rgba(245,158,11,0.5)' }}>
            <button
              type="button"
              aria-pressed={sourceKind === 'uniform-disk' && !collimatedParallel}
              onClick={() => {
                onSelectSource('uniform-disk');
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border:
                  sourceKind === 'uniform-disk' && !collimatedParallel
                    ? '1px solid #f59e0b'
                    : '1px solid transparent',
                background:
                  sourceKind === 'uniform-disk' && !collimatedParallel
                    ? 'rgba(245,158,11,0.24)'
                    : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: sourceKind === 'uniform-disk' && !collimatedParallel ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              {SOURCE_LABELS['uniform-disk']}
            </button>
            <button
              type="button"
              aria-pressed={collimatedParallel}
              onClick={() => {
                onSelectCollimatedParallel();
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: collimatedParallel ? '1px solid #38bdf8' : '1px solid transparent',
                background: collimatedParallel ? 'rgba(56,189,248,0.24)' : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: collimatedParallel ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              平行光源
            </button>
          </div>
        )}
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
    </div>
  );
}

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
          minHeight: 40,
          minWidth: 74,
          padding: '0 9px',
          borderRadius: 8,
          border: open ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
          background: open ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.88)',
          color: open ? '#e0f2fe' : '#f1f5f9',
          cursor: 'pointer',
          fontSize: 15,
          fontWeight: 600,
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
            minWidth: 248,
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
                  borderBottom: '1px solid rgba(148,163,184,0.2)',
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
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: '1px solid rgba(148,163,184,0.28)',
                    background: 'rgba(30,41,59,0.75)',
                    color: '#f8fafc',
                    cursor: 'pointer',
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
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: showAxisAndFocal ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                background: showAxisAndFocal ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
                color: showAxisAndFocal ? '#e0f2fe' : '#cbd5e1',
                cursor: 'pointer',
                fontSize: 15,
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
                borderTop: '1px solid rgba(148,163,184,0.2)',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  fontSize: 15,
                  color: '#e2e8f0',
                }}
              >
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                  焦距 f = {focalLengthCm.toFixed(1)} cm
                </span>
                <input
                  type="range"
                  aria-label="焦距 f (cm)"
                  min={BENCH_FOCAL_MIN_CM}
                  max={BENCH_FOCAL_MAX_CM}
                  step={BENCH_FOCAL_STEP_CM}
                  value={focalLengthCm}
                  onChange={(e) => onChangeFocalLengthCm(Number(e.target.value))}
                  style={{ width: '100%', touchAction: 'pan-x' }}
                />
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {TYPICAL_FOCAL_LENGTHS_CM.map((fVal) => {
                  const isActive = Math.abs(focalLengthCm - fVal) < 0.08;
                  return (
                    <button
                      key={fVal}
                      type="button"
                      onClick={() => onChangeFocalLengthCm(fVal)}
                      style={{
                        minHeight: 38,
                        padding: '0 8px',
                        borderRadius: 6,
                        border: isActive ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.24)',
                        background: isActive ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.6)',
                        color: isActive ? '#e0f2fe' : '#e2e8f0',
                        cursor: 'pointer',
                        fontSize: 15,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {fVal}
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
                borderTop: '1px solid rgba(148,163,184,0.2)',
                fontSize: 15,
                whiteSpace: 'nowrap',
                opacity: isCollimatedInfiniteU ? 0.72 : 1,
              }}
            >
              <span style={{ color: '#e2e8f0' }}>物距 u</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <input
                  type="number"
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
                  value={uDraft ?? String(Number(objectDistanceCm.toFixed(2)))}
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
                    width: 72,
                    height: 40,
                    padding: '0 6px',
                    borderRadius: 6,
                    border: '1px solid rgba(56, 189, 248, 0.45)',
                    background: 'rgba(15, 23, 42, 0.85)',
                    color: '#f8fafc',
                    fontSize: 15,
                    fontVariantNumeric: 'tabular-nums',
                    textAlign: 'right',
                  }}
                />
                <span style={{ color: '#cbd5e1', fontSize: 15 }}>cm</span>
              </span>
            </label>

            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                marginTop: 2,
                paddingTop: 8,
                borderTop: '1px solid rgba(148,163,184,0.2)',
              }}
            >
              {hasSourceExtras && sourceKind === 'candle' && (
                <label
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: 15,
                    color: '#e2e8f0',
                    paddingBottom: 6,
                    borderBottom: '1px solid rgba(148,163,184,0.2)',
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
                    style={{ width: '100%', touchAction: 'pan-x' }}
                  />
                </label>
              )}
              <button
                type="button"
                aria-pressed={benchRulerMode === 'zero-to-100'}
                title="切换光具座标尺刻度：-50 ~ +50 cm（默认）或 0 ~ 100 cm"
                onClick={onToggleBenchRulerMode}
                style={{
                  minHeight: 38,
                  padding: '4px 10px',
                  borderRadius: 7,
                  border:
                    benchRulerMode === 'zero-to-100'
                      ? '1px solid #38bdf8'
                      : '1px solid rgba(148,163,184,0.28)',
                  background:
                    benchRulerMode === 'zero-to-100'
                      ? 'rgba(56,189,248,0.22)'
                      : 'rgba(30,41,59,0.75)',
                  color: benchRulerMode === 'zero-to-100' ? '#e0f2fe' : '#f8fafc',
                  cursor: 'pointer',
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

/** Screen material selector dropup placed in Mode A bottom bar immediately before 对焦实像. */
export function ModeAScreenDropup(props: {
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelectScreenMaterial: (mat: ScreenMaterialKind) => void;
  onRemoveScreen: () => void;
}) {
  const { screenMaterial, screenRemoved, open, onToggle, onClose, onSelectScreenMaterial, onRemoveScreen } = props;
  return (
    <div data-menu-id="screen" style={{ position: 'relative' }}>
      <button
        type="button"
        aria-expanded={open}
        aria-pressed={!screenRemoved}
        data-testid="mode-a-screen-trigger"
        onClick={onToggle}
        style={{
          minHeight: 40,
          minWidth: 108,
          padding: '0 9px',
          borderRadius: 8,
          border:
            open
              ? '1px solid #10b981'
              : !screenRemoved
                ? '1px solid rgba(16,185,129,0.55)'
                : '1px solid rgba(148,163,184,0.42)',
          background:
            open
              ? 'rgba(16,185,129,0.24)'
              : !screenRemoved
                ? 'rgba(16,185,129,0.16)'
                : 'rgba(30,41,59,0.88)',
          color: open || !screenRemoved ? '#d1fae5' : '#f1f5f9',
          cursor: 'pointer',
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        光屏：{screenRemoved ? '无' : SCREEN_SHORT_TRIGGER[screenMaterial]} ▴
      </button>
      {open && (
        <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 204, borderColor: 'rgba(16,185,129,0.5)' }}>
          <button
            type="button"
            onClick={() => {
              onRemoveScreen();
              onClose();
            }}
            style={{
              minHeight: 38,
              padding: '4px 10px',
              borderRadius: 7,
              border: screenRemoved ? '1px solid #94a3b8' : '1px solid transparent',
              background: screenRemoved ? 'rgba(148,163,184,0.22)' : 'transparent',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: screenRemoved ? 700 : 500,
              textAlign: 'left',
              whiteSpace: 'nowrap',
            }}
          >
            取下光屏（无屏）
          </button>
          {(
            [
              ['black-matte', '黑底哑光屏（高对比）'],
              ['white-matte', '白色哑光屏（真实实验）'],
              ['frosted-glass', '磨砂玻璃屏（透射）'],
            ] as const
          ).map(([mat, lbl]) => {
            const active = !screenRemoved && screenMaterial === mat;
            return (
              <button
                key={mat}
                type="button"
                onClick={() => {
                  onSelectScreenMaterial(mat);
                  onClose();
                }}
                style={{
                  minHeight: 38,
                  padding: '4px 10px',
                  borderRadius: 7,
                  border: active ? '1px solid #10b981' : '1px solid transparent',
                  background: active ? 'rgba(16,185,129,0.24)' : 'transparent',
                  color: '#f8fafc',
                  cursor: 'pointer',
                  fontSize: 15,
                  fontWeight: active ? 700 : 500,
                  textAlign: 'left',
                  whiteSpace: 'nowrap',
                }}
              >
                {lbl}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** High-frequency direct source selector placed at the left of Mode A bottom bar: 点光源 | 蜡烛 | F灯 */
export function ModeADirectSourcesGroup(props: {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  occluderMode: GpuOccluderMode;
  onSelectSource: (kind: SourceKind) => void;
}) {
  const { sourceKind, collimatedParallel, occluderMode, onSelectSource } = props;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="常用光源">
      {(
        [
          ['point-bulb', '点光源'],
          ['candle', '蜡烛'],
          ['f-led', 'F灯'],
        ] as const
      ).map(([sk, lbl]) => {
        const active = sourceKind === sk && !collimatedParallel;
        const disabled = sk === 'point-bulb' && occluderMode === 2;
        return (
          <button
            key={sk}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={disabled ? '1字屏模式下点光源已禁用' : SOURCE_LABELS[sk]}
            onClick={() => {
              if (disabled) return;
              onSelectSource(sk);
            }}
            style={{
              minHeight: 40,
              padding: '0 12px',
              borderRadius: 8,
              border: active
                ? '1px solid #f59e0b'
                : disabled
                  ? '1px dashed rgba(148,163,184,0.42)'
                  : '1px solid rgba(148,163,184,0.42)',
              background: active
                ? 'rgba(245,158,11,0.24)'
                : disabled
                  ? 'rgba(15,23,42,0.55)'
                  : 'rgba(30,41,59,0.88)',
              color: disabled ? '#cbd5e1' : active ? '#fef3c7' : '#f1f5f9',
              opacity: disabled ? 0.72 : 1,
              cursor: disabled ? 'not-allowed' : 'pointer',
              fontSize: 15,
              fontWeight: active ? 700 : 600,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {lbl}
          </button>
        );
      })}
    </div>
  );
}

/** Compact contextual card shown inside the top-right flex stack while a movable occlusion card is active (mode 1). */
export function ModeAOccluderPill(props: {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  showBlindZone: boolean;
  showUmbraZone: boolean;
  collapsed: boolean;
  onToggleShowBlindZone: () => void;
  onToggleShowUmbraZone: () => void;
  onToggleCollapsed: () => void;
}) {
  const {
    sourceKind,
    collimatedParallel,
    showBlindZone,
    showUmbraZone,
    collapsed,
    onToggleShowBlindZone,
    onToggleShowUmbraZone,
    onToggleCollapsed,
  } = props;
  const supportsBlindZone = !collimatedParallel;
  const supportsUmbraZone =
    collimatedParallel || sourceKind === 'uniform-disk' || sourceKind === 'point-bulb';

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        title="展开挡板显示面板（成像盲区 / 本影区域）"
        style={{
          minHeight: 38,
          padding: '0 12px',
          borderRadius: 10,
          border: '1px solid rgba(244, 63, 94, 0.55)',
          background: 'rgba(15, 23, 42, 0.88)',
          color: '#fda4af',
          cursor: 'pointer',
          fontSize: 15,
          fontWeight: 700,
          backdropFilter: 'blur(8px)',
          pointerEvents: 'auto',
          whiteSpace: 'nowrap',
        }}
      >
        挡板显示 ▾
      </button>
    );
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        width: 248,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.88)',
        border: '1px solid rgba(244, 63, 94, 0.45)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 17, color: '#fda4af' }}>挡板显示</strong>
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="收起此面板（不撤除挡板，可随时重新展开）"
          style={{
            minHeight: 38,
            padding: '0 10px',
            borderRadius: 6,
            border: '1px solid rgba(148,163,184,0.35)',
            background: 'rgba(30,41,59,0.8)',
            color: '#e2e8f0',
            cursor: 'pointer',
            fontSize: 15,
          }}
        >
          收起
        </button>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {supportsBlindZone && (
          <button
            type="button"
            aria-pressed={showBlindZone}
            onClick={onToggleShowBlindZone}
            style={{
              flex: 1,
              minHeight: 38,
              borderRadius: 8,
              border: showBlindZone ? '1px solid #c084fc' : '1px solid rgba(148,163,184,0.28)',
              background: showBlindZone ? 'rgba(192,132,252,0.22)' : 'rgba(30,41,59,0.75)',
              color: '#f3e8ff',
              cursor: 'pointer',
              fontSize: 15,
            }}
          >
            成像盲区
          </button>
        )}
        {supportsUmbraZone && (
          <button
            type="button"
            aria-pressed={showUmbraZone}
            onClick={onToggleShowUmbraZone}
            style={{
              flex: 1,
              minHeight: 38,
              borderRadius: 8,
              border: showUmbraZone ? '1px solid #fb7185' : '1px solid rgba(148,163,184,0.28)',
              background: showUmbraZone ? 'rgba(251,113,133,0.22)' : 'rgba(30,41,59,0.75)',
              color: '#ffe4e6',
              cursor: 'pointer',
              fontSize: 15,
            }}
          >
            本影区域
          </button>
        )}
      </div>
    </div>
  );
}

/** Compact contextual card inside the top-right flex stack for moving a luminous point along the candle flame centerline. */
export function ModeACandleProbePill(props: {
  probeFrac: number;
  probeYCm: number;
  imageYCm: number | null;
  imageType: 'real' | 'virtual' | 'none';
  autoScan: boolean;
  onChangeProbeFrac: (frac: number) => void;
  onToggleAutoScan: () => void;
  onClose: () => void;
}) {
  const {
    probeFrac,
    probeYCm,
    imageYCm,
    imageType,
    autoScan,
    onChangeProbeFrac,
    onToggleAutoScan,
    onClose,
  } = props;

  const fmtY = (val: number) => {
    const norm = Math.abs(val) < 0.05 ? 0 : val;
    return `${norm >= 0 ? '+' : ''}${norm.toFixed(1)} cm`;
  };
  const imgLabel =
    imageYCm === null || imageType === 'none'
      ? '平行出射（无像点）'
      : `${imageType === 'virtual' ? '虚像点' : '实像点'} y'=${fmtY(imageYCm)}`;

  return (
    <div
      data-testid="mode-a-candle-probe-pill"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        width: 316,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.9)',
        border: '1px solid rgba(250, 204, 21, 0.5)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 17, color: '#fef08a' }}>移动火焰的发光点</strong>
        <button
          type="button"
          onClick={onClose}
          style={{
            minHeight: 38,
            padding: '0 10px',
            borderRadius: 6,
            border: '1px solid rgba(148,163,184,0.35)',
            background: 'rgba(30,41,59,0.8)',
            color: '#e2e8f0',
            cursor: 'pointer',
            fontSize: 15,
          }}
        >
          关闭
        </button>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
          fontSize: 17,
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.35,
        }}
      >
        <span style={{ color: '#fde68a', whiteSpace: 'nowrap' }}>发光点 y = {fmtY(probeYCm)}</span>
        <span style={{ color: imageType === 'virtual' ? '#7dd3fc' : '#86efac', whiteSpace: 'nowrap' }}>{imgLabel}</span>
      </div>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          fontSize: 15,
          color: '#e2e8f0',
        }}
      >
        <span style={{ whiteSpace: 'nowrap' }}>焰心→焰尖</span>
        <input
          type="range"
          aria-label="火焰发光点位置"
          min={0}
          max={1}
          step={0.01}
          value={probeFrac}
          onChange={(e) => onChangeProbeFrac(Number(e.target.value))}
          style={{ width: 156, touchAction: 'pan-x' }}
        />
      </label>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          type="button"
          aria-pressed={autoScan}
          onClick={onToggleAutoScan}
          style={{
            flex: 1,
            minHeight: 38,
            borderRadius: 8,
            border: autoScan ? '1px solid #facc15' : '1px solid rgba(148,163,184,0.3)',
            background: autoScan ? 'rgba(250,204,21,0.22)' : 'rgba(30,41,59,0.78)',
            color: autoScan ? '#fef08a' : '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          {autoScan ? '⏸ 暂停扫描' : '▶ 自动扫描'}
        </button>
        {(
          [
            [0.05, '焰底'],
            [0.5, '焰心'],
            [0.98, '焰尖'],
          ] as const
        ).map(([frac, lbl]) => (
          <button
            key={lbl}
            type="button"
            onClick={() => onChangeProbeFrac(frac)}
            style={{
              minHeight: 38,
              padding: '0 8px',
              borderRadius: 8,
              border: '1px solid rgba(148,163,184,0.3)',
              background: 'rgba(30,41,59,0.78)',
              color: '#e2e8f0',
              cursor: 'pointer',
              fontSize: 15,
            }}
          >
            {lbl}
          </button>
        ))}
      </div>
    </div>
  );
}
