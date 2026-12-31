import { UI_CLASSROOM } from '../../design/tokens';
import {
  MAX_OCCLUDER_CARD_SIZE_CM,
  MIN_OCCLUDER_CARD_SIZE_CM,
  OCCLUDER_CARD_SIZE_STEP_CM,
  type OcclusionPresetId,
  type SourceKind,
} from '../../domain/optics/presets';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import { type ModeAInteractionContract, isPointBulbOccluderConflict } from './modeAContract';
import {
  BAR_DIVIDER_STYLE,
  ctrlButtonStyle,
  DROPDOWN_PANEL_STYLE,
  SOURCE_LABELS,
} from './constants';
export { ModeACandleProbePill } from './ModeACandleProbePill';
export { ModeAOccluderPill } from './ModeAOccluderPill';
export { ModeAScreenDropup } from './ModeAScreenDropup';
export { ModeASourceMoreDropup } from './ModeASourceMoreDropup';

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
  oneShapeRayTarget: 'silhouette' | 'source';
  contract: ModeAInteractionContract;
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
  onToggleOneShapeRayTarget: () => void;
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
    oneShapeRayTarget,
    contract,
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
    onToggleOneShapeRayTarget,
    onToggleSpatialSilhouette,
    onSnapShadow,
    onToggleAutoFocusShadow,
  } = props;

  const canSwitchOneShapeRayTarget = contract.canSwitchOneShapeRayTarget;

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
          ...ctrlButtonStyle({
            active: reversibilitySplitView,
            disabled: !canReversibilitySplit,
            minHeight: 38,
          }),
          minWidth: 84,
          padding: '0 9px',
          fontSize: 15,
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
          disabled={contract.occluderPresetsDisabled}
          aria-expanded={!contract.occluderPresetsDisabled && openMenu === 'occluder'}
          aria-pressed={!contract.occluderPresetsDisabled && occActiveKey !== null}
          title={
            contract.occluderPresetsDisabled
              ? '点光源下不可开启遮挡（挡板 / 1字屏），请先切换为蜡烛 / F灯 / 背光屏 / 平行光'
              : '选择挡板或1字屏遮挡'
          }
          onClick={() => {
            if (contract.occluderPresetsDisabled) return;
            onToggleMenu('occluder');
          }}
          style={{
            ...ctrlButtonStyle({
              active: !contract.occluderPresetsDisabled && (occActiveKey !== null || openMenu === 'occluder'),
              disabled: contract.occluderPresetsDisabled,
              minHeight: 38,
            }),
            minWidth: 84,
            padding: '0 9px',
            fontSize: 15,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          {occActiveKey ? OCC_SHORT_TRIGGER[occActiveKey] : '遮挡'} ▾
        </button>
        {!contract.occluderPresetsDisabled && openMenu === 'occluder' && (
          <div
            role="group"
            aria-label="遮挡类型"
            style={{ ...DROPDOWN_PANEL_STYLE, minWidth: 162, borderColor: 'rgba(56,189,248,0.48)' }}
          >
            {(['A', 'B1'] as const).map((pid) => {
              const active = occActiveKey === pid;
              const disabled = contract.occluderPresetsDisabled;
              const disabledReason = contract.activeOccPresetDisabledReason(pid);
              return (
                <button
                  key={pid}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  title={
                    disabledReason ??
                    (pid === 'A'
                      ? '紧贴透镜演示半遮挡变暗，拖离透镜观察残缺像与盲区；再次点击关闭'
                      : '点击启用或切换；再次点击已启用项即关闭遮挡')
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
                    border: active ? '1px solid #38bdf8' : '1px solid transparent',
                    background: active ? 'rgba(56,189,248,0.24)' : 'transparent',
                    color: disabled ? UI_CLASSROOM.disabledText : '#f8fafc',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: 1,
                    fontSize: 15,
                    fontWeight: active ? 700 : disabled ? 600 : 500,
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
              ? '1px solid rgba(56,189,248,0.48)'
              : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
          background:
            occluderMode === 1 ? 'rgba(56,189,248,0.14)' : UI_CLASSROOM.disabledBg,
          color: occluderMode === 1 ? '#e0f2fe' : UI_CLASSROOM.disabledText,
          opacity: 1,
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
            width: 112,
            accentColor: '#38bdf8',
            cursor: occluderMode === 1 ? 'pointer' : 'not-allowed',
            touchAction: 'pan-x',
          }}
        />
      </label>

      {/* 挡板右侧光路选择开关：仅在 1字屏 与 F灯/蜡烛 共存时启用 */}
      <button
        type="button"
        disabled={!canSwitchOneShapeRayTarget}
        aria-pressed={canSwitchOneShapeRayTarget && oneShapeRayTarget === 'source'}
        onClick={() => {
          if (!canSwitchOneShapeRayTarget) return;
          onToggleOneShapeRayTarget();
        }}
        title={
          canSwitchOneShapeRayTarget
            ? oneShapeRayTarget === 'source'
              ? '当前：光源成像光路（点击切换为 1字屏剪影光路）'
              : '当前：1字屏剪影光路（点击切换为光源成像光路）'
            : '仅在 1字屏 与 F灯/蜡烛 共存时可用'
        }
        style={{
          ...ctrlButtonStyle({
            active: canSwitchOneShapeRayTarget,
            disabled: !canSwitchOneShapeRayTarget,
            minHeight: 38,
          }),
          padding: '0 8px',
          fontSize: 15,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        {canSwitchOneShapeRayTarget
          ? oneShapeRayTarget === 'source'
            ? '光源光路'
            : '剪影光路'
          : '光路切换'}
      </button>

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
          ...ctrlButtonStyle({
            active: showSpatialSilhouette && canShowSpatialSilhouette,
            disabled: !canShowSpatialSilhouette,
            minHeight: 38,
          }),
          padding: '0 8px',
          fontSize: 15,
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
          border: canSnapShadow ? '1px solid rgba(148,163,184,0.38)' : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
          background: canSnapShadow ? 'rgba(30,41,59,0.82)' : UI_CLASSROOM.disabledBg,
          color: canSnapShadow ? '#f1f5f9' : UI_CLASSROOM.disabledText,
          cursor: canSnapShadow ? 'pointer' : 'not-allowed',
          opacity: 1,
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
        aria-label="追踪剪影"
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
            ? '1px solid #38bdf8'
            : canAutoFocusShadow
              ? '1px solid rgba(148,163,184,0.38)'
              : `1px dashed ${UI_CLASSROOM.disabledBorder}`,
          background: activeAutoFocusShadow
            ? 'rgba(56,189,248,0.24)'
            : canAutoFocusShadow
              ? 'rgba(30,41,59,0.82)'
              : UI_CLASSROOM.disabledBg,
          color: activeAutoFocusShadow ? '#e0f2fe' : canAutoFocusShadow ? '#f1f5f9' : UI_CLASSROOM.disabledText,
          cursor: canAutoFocusShadow ? 'pointer' : 'not-allowed',
          opacity: 1,
          fontSize: 15,
          fontWeight: activeAutoFocusShadow ? 700 : 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        追踪剪影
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
                ? '1px solid #38bdf8'
                : '1px solid rgba(148,163,184,0.34)',
            background:
              openMenu === 'special-source' || isSpecialSourceActive
                ? 'rgba(56,189,248,0.24)'
                : 'rgba(30,41,59,0.82)',
            color: openMenu === 'special-source' || isSpecialSourceActive ? '#e0f2fe' : '#f1f5f9',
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
          <div style={{ ...DROPDOWN_PANEL_STYLE, minWidth: 168, borderColor: 'rgba(56,189,248,0.48)' }}>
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
                    ? '1px solid #38bdf8'
                    : '1px solid transparent',
                background:
                  sourceKind === 'uniform-disk' && !collimatedParallel
                    ? 'rgba(56,189,248,0.24)'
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
        const disabled = isPointBulbOccluderConflict(sk, false, occluderMode);
        return (
          <button
            key={sk}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            title={
              disabled
                ? occluderMode === 1
                  ? '挡板模式下点光源已禁用'
                  : '1字屏模式下点光源已禁用'
                : SOURCE_LABELS[sk]
            }
            onClick={() => {
              if (disabled) return;
              onSelectSource(sk);
            }}
            style={{
              minHeight: 40,
              padding: '0 12px',
              borderRadius: 8,
              border: active
                ? '1px solid #38bdf8'
                : disabled
                  ? `1px dashed ${UI_CLASSROOM.disabledBorder}`
                  : `1px solid ${UI_CLASSROOM.borderSubtle}`,
              background: active
                ? 'rgba(56,189,248,0.24)'
                : disabled
                  ? UI_CLASSROOM.disabledBg
                  : 'rgba(30,41,59,0.82)',
              color: disabled ? UI_CLASSROOM.disabledText : active ? '#e0f2fe' : '#f1f5f9',
              opacity: 1,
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
