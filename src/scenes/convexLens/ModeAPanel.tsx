import { computeLensPlaneOpenFraction } from '../../domain/optics/apertureIntegration';
import { clampOccluderXCm } from '../../domain/optics/occlusionModel';
import {
  BENCH_SAFE_MIN_X_CM,
  DEFAULT_LENS_RADIUS_CM,
  MAX_OCCLUDER_CARD_SIZE_CM,
  MIN_OCCLUDER_CARD_SIZE_CM,
  OCCLUDER_CARD_SIZE_STEP_CM,
  type OcclusionPresetId,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import { BAR_DIVIDER_STYLE, DROPDOWN_PANEL_STYLE, DROPUP_PANEL_STYLE, SOURCE_LABELS } from './constants';

export type ModeAMenuId = 'screen' | 'occluder' | 'special-source' | 'source-more' | null;

export interface ModeATopLowFreqGroupProps {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  reversibilitySplitView: boolean;
  canReversibilitySplit: boolean;
  activeOccPreset: OcclusionPresetId | null;
  occluderMode: GpuOccluderMode;
  occluderCardSizeCm: number;
  canSnapShadow: boolean;
  openMenu: ModeAMenuId;
  onToggleMenu: (menu: Exclude<ModeAMenuId, null>) => void;
  onCloseMenu: () => void;
  onSelectSource: (kind: SourceKind) => void;
  onSelectCollimatedParallel: () => void;
  onToggleReversibilitySplit: () => void;
  onToggleOcclusionPreset: (id: OcclusionPresetId) => void;
  onChangeOccluderCardSize: (sizeCm: number) => void;
  onSnapShadow: () => void;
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
 *   物屏互换 | 遮挡 ▾ | 对焦黑影 | 特殊光源 ▾ (均匀背光屏 / 平行光源)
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
    canSnapShadow,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    onSelectSource,
    onSelectCollimatedParallel,
    onToggleReversibilitySplit,
    onToggleOcclusionPreset,
    onChangeOccluderCardSize,
    onSnapShadow,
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
      <div style={{ position: 'relative' }}>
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

      {/* 对焦黑影紧邻遮挡右侧（1字屏 / 平行光专属） */}
      <button
        type="button"
        disabled={!canSnapShadow}
        onClick={onSnapShadow}
        title={canSnapShadow ? '将光屏对焦至“1”字屏清晰黑影面（可与底栏“对焦实像”对比）' : '启用左侧“1”字遮挡或平行光后可用'}
        style={{
          minHeight: 38,
          padding: '0 8px',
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
        对焦黑影
      </button>

      {/* 特殊光源独立下拉（移至遮挡后） */}
      <div style={{ position: 'relative' }}>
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

/** Candle / F-LED extra controls dropup placed in Mode A bottom bar immediately after 等高对齐. */
export function ModeASourceMoreDropup(props: {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  waxHeightCm: number;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onPlaceAboveAxis: () => void;
  onChangeWaxHeightCm: (h: number) => void;
}) {
  const {
    sourceKind,
    collimatedParallel,
    waxHeightCm,
    open,
    onToggle,
    onClose,
    onPlaceAboveAxis,
    onChangeWaxHeightCm,
  } = props;
  const hasMoreOptions = (sourceKind === 'f-led' || sourceKind === 'candle') && !collimatedParallel;

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        disabled={!hasMoreOptions}
        aria-expanded={hasMoreOptions && open}
        title={
          hasMoreOptions
            ? '光源在主光轴上方与蜡烛燃短'
            : '选择蜡烛或 F 灯后可用'
        }
        onClick={() => {
          if (!hasMoreOptions) return;
          onToggle();
        }}
        style={{
          minHeight: 40,
          minWidth: 74,
          padding: '0 9px',
          borderRadius: 8,
          border:
            !hasMoreOptions
              ? '1px dashed rgba(148,163,184,0.42)'
              : open
                ? '1px solid #38bdf8'
                : '1px solid rgba(148,163,184,0.42)',
          background:
            !hasMoreOptions
              ? 'rgba(15,23,42,0.55)'
              : open
                ? 'rgba(56,189,248,0.24)'
                : 'rgba(30,41,59,0.88)',
          color: !hasMoreOptions ? '#cbd5e1' : open ? '#e0f2fe' : '#f1f5f9',
          cursor: hasMoreOptions ? 'pointer' : 'not-allowed',
          opacity: hasMoreOptions ? 1 : 0.72,
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        其它 ▴
      </button>
      {hasMoreOptions && open && (
        <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 214, borderColor: 'rgba(56,189,248,0.48)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
            {sourceKind === 'candle' && (
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  marginTop: 2,
                  paddingTop: 6,
                  borderTop: '1px solid rgba(148,163,184,0.2)',
                  fontSize: 15,
                  color: '#fde68a',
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
    <div style={{ position: 'relative' }}>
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
  occluderXCm: number;
  occluderOffsetYCm: number;
  occluderCardSizeCm: number;
  objectDistanceCm: number;
  collimatedParallel: boolean;
  lensXCm: number;
  showBlindZone: boolean;
  onChangeOccluderOffsetY: (y: number) => void;
  onChangeOccluderX: (x: number) => void;
  onToggleShowBlindZone: () => void;
  onClearOcclusion: () => void;
}) {
  const {
    occluderXCm,
    occluderOffsetYCm,
    occluderCardSizeCm,
    objectDistanceCm,
    collimatedParallel,
    lensXCm,
    showBlindZone,
    onChangeOccluderOffsetY,
    onChangeOccluderX,
    onToggleShowBlindZone,
    onClearOcclusion,
  } = props;

  const blockedFrac =
    1 -
    computeLensPlaneOpenFraction(DEFAULT_LENS_RADIUS_CM, {
      kind: 'half-lens-top',
      xCm: 0,
      cutEdgeYCm: occluderOffsetYCm,
      cardSizeCm: occluderCardSizeCm,
    });
  const blockedPct = Math.round(blockedFrac * 100);
  const minRailLocalX = BENCH_SAFE_MIN_X_CM - lensXCm;
  const minCardX = Number(
    Math.min(0, collimatedParallel ? minRailLocalX : Math.max(minRailLocalX, -objectDistanceCm + 1.5)).toFixed(1),
  );
  const cardX = clampOccluderXCm({
    occluderMode: 1,
    occluderXCm,
    objectDistanceCm,
    screenDistanceCm: 20,
    screenRemoved: false,
    collimatedParallel,
    lensXCm,
  });
  const isAtLensPlane = Math.abs(cardX) <= 0.05;
  const normCardX = Math.abs(cardX) < 0.05 ? 0 : cardX;
  const normOffsetY = Math.abs(occluderOffsetYCm) < 0.05 ? 0 : occluderOffsetYCm;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        width: 276,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.88)',
        border: '1px solid rgba(244, 63, 94, 0.45)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 15, color: '#fda4af' }}>挡板调节</strong>
        <button
          type="button"
          onClick={onClearOcclusion}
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
          撤除
        </button>
      </div>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, color: '#fed7aa' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {isAtLensPlane
            ? `透镜遮挡 ${blockedPct}%`
            : `下沿高度 ${normOffsetY >= 0 ? '+' : ''}${normOffsetY.toFixed(1)} cm`}
        </span>
        <input
          type="range"
          min={Math.min(-(DEFAULT_LENS_RADIUS_CM - 0.2), occluderOffsetYCm)}
          max={Math.max(DEFAULT_LENS_RADIUS_CM, occluderOffsetYCm)}
          step={0.1}
          value={occluderOffsetYCm}
          onChange={(e) => onChangeOccluderOffsetY(Number(e.target.value))}
          style={{ width: 122, touchAction: 'pan-x', direction: 'rtl' }}
        />
      </label>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, color: '#e9d5ff' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>位置 {normCardX.toFixed(1)} cm</span>
        <input
          type="range"
          min={minCardX}
          max={0}
          step={0.5}
          value={cardX}
          onChange={(e) => onChangeOccluderX(Number(e.target.value))}
          style={{ width: 124, touchAction: 'pan-x' }}
        />
      </label>
      <button
        type="button"
        aria-pressed={showBlindZone}
        onClick={onToggleShowBlindZone}
        style={{
          minHeight: 38,
          borderRadius: 8,
          border: showBlindZone ? '1px solid #c084fc' : '1px solid rgba(148,163,184,0.28)',
          background: showBlindZone ? 'rgba(192,132,252,0.22)' : 'rgba(30,41,59,0.75)',
          color: '#f3e8ff',
          cursor: 'pointer',
          fontSize: 15,
        }}
      >
        盲区边界
      </button>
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
        width: 286,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.9)',
        border: '1px solid rgba(250, 204, 21, 0.5)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 15, color: '#fef08a' }}>移动火焰的发光点</strong>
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
          gap: 2,
          fontSize: 15,
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1.35,
        }}
      >
        <span style={{ color: '#fde68a' }}>发光点 y={fmtY(probeYCm)}</span>
        <span style={{ color: imageType === 'virtual' ? '#7dd3fc' : '#86efac' }}>{imgLabel}</span>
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
