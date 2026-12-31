import { UI_CLASSROOM } from '../../design/tokens';
import { stageCtaPillStyle } from './constants';

export interface StageQuickActionsBarProps {
  readonly labMode: 'mode-a' | 'mode-b' | 'mode-c';
  readonly modeBViewMode: '2d' | '3d';
  readonly modeBFocalLengthCm: number;
  readonly eyeSubMode: 'single-eye' | 'view-lens';
  readonly eyeViewGlassesEnabled: boolean;
  readonly showCandleProbeToggle: boolean;
  readonly candleProbeEnabled: boolean;
  readonly showAutoAccommodateToggle?: boolean;
  readonly autoAccommodateEnabled?: boolean;
  readonly autoAccommodateDisabled?: boolean;
  readonly showFrostedRearBtn: boolean;
  readonly onToggleCandleProbe: () => void;
  readonly onToggleAutoAccommodate?: () => void;
  readonly onFocusModeBEye: () => void;
  readonly onFocusStudioView?: () => void;
  readonly onResetView: () => void;
  readonly onResetAll: () => void;
  readonly onFocusFrostedRear: () => void;
}

const PILL_BTN_STYLE = {
  minHeight: 38,
  padding: '0 14px',
  borderRadius: 999,
  border: '1px solid rgba(148, 163, 184, 0.36)',
  background: 'linear-gradient(180deg, rgba(22, 34, 56, 0.88) 0%, rgba(12, 20, 36, 0.86) 100%)',
  boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 4px 14px rgba(2, 6, 18, 0.32)',
  color: '#e2e8f0',
  cursor: 'pointer',
  fontSize: 15,
  fontWeight: 600,
  backdropFilter: 'blur(8px)',
  touchAction: 'manipulation' as const,
};

export function StageQuickActionsBar({
  labMode,
  modeBViewMode,
  modeBFocalLengthCm,
  eyeSubMode,
  eyeViewGlassesEnabled,
  showCandleProbeToggle,
  candleProbeEnabled,
  showAutoAccommodateToggle = false,
  autoAccommodateEnabled = false,
  autoAccommodateDisabled = false,
  showFrostedRearBtn,
  onToggleCandleProbe,
  onToggleAutoAccommodate,
  onFocusModeBEye,
  onFocusStudioView,
  onResetView,
  onResetAll,
  onFocusFrostedRear,
}: StageQuickActionsBarProps) {
  const hintText =
    labMode === 'mode-b' && modeBViewMode === '2d'
      ? '拖 P/图形 · 拖空白平移 · 滚轮缩放 · 双击复原'
      : labMode === 'mode-c' && eyeSubMode === 'view-lens'
        ? eyeViewGlassesEnabled
          ? '左键拖元件/镜片/人眼或旋转 · 右键平移 · 滚轮缩放'
          : '左键拖元件/人眼或旋转 · 右键平移 · 滚轮缩放'
        : labMode === 'mode-c'
          ? '左键旋转 · 右键平移 · 滚轮缩放'
          : '左键拖元件/旋转 · 右键平移 · 滚轮缩放';

  return (
    <div
      style={{
        position: 'absolute',
        bottom: 14,
        left: 16,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-start',
        gap: 8,
        zIndex: 12,
      }}
    >
      {showCandleProbeToggle && (
        <button
          type="button"
          aria-pressed={candleProbeEnabled}
          onClick={onToggleCandleProbe}
          style={stageCtaPillStyle({ active: candleProbeEnabled })}
        >
          {candleProbeEnabled ? '移动火焰的发光点：开' : '移动火焰的发光点：关'}
        </button>
      )}
      {showAutoAccommodateToggle && (
        <button
          type="button"
          disabled={autoAccommodateDisabled}
          aria-pressed={!autoAccommodateDisabled && autoAccommodateEnabled}
          onClick={() => {
            if (autoAccommodateDisabled) return;
            onToggleAutoAccommodate?.();
          }}
          title={
            autoAccommodateDisabled
              ? '近视/远视模式下晶状体锁定为 1.70 cm；切换至「正常眼」或「老花眼」可演示看近看远自动调节'
              : '开启后，改变物距（看远/看近）时睫状体与晶状体自动变焦，演示人眼如何保证看清不同距离物体'
          }
          style={stageCtaPillStyle({
            active: !autoAccommodateDisabled && autoAccommodateEnabled,
            disabled: autoAccommodateDisabled,
          })}
        >
          {!autoAccommodateDisabled && autoAccommodateEnabled ? '自动调节：开' : '自动调节：关'}
        </button>
      )}
      {labMode === 'mode-b' && modeBViewMode === '3d' && modeBFocalLengthCm <= 2.2 && (
        <button
          type="button"
          title="切换至眼球特写"
          onClick={onFocusModeBEye}
          style={stageCtaPillStyle()}
        >
          眼球特写
        </button>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          title={
            labMode === 'mode-b' && modeBViewMode === '2d'
              ? '仅恢复 2D 视图默认缩放与居中，不改变实验参数'
              : '仅恢复默认视角（正视/默认机位），不改变实验参数'
          }
          onClick={onResetView}
          style={PILL_BTN_STYLE}
        >
          重置视角
        </button>
        {labMode === 'mode-a' && onFocusStudioView && (
          <button
            type="button"
            title="平滑切换至 3/4 棚拍立体视角，清晰观察透镜曲率、烛焰与金属质感"
            onClick={onFocusStudioView}
            style={PILL_BTN_STYLE}
          >
            立体视角
          </button>
        )}
        <button
          type="button"
          onClick={onResetAll}
          title="重置当前页面全部参数与视角（快捷键 R）"
          style={PILL_BTN_STYLE}
        >
          重置全部
        </button>
        {showFrostedRearBtn && (
          <button type="button" onClick={onFocusFrostedRear} style={PILL_BTN_STYLE}>
            磨砂屏后
          </button>
        )}
        <span
          style={{
            padding: '5px 12px',
            borderRadius: 999,
            border: `1px solid ${UI_CLASSROOM.borderSubtle}`,
            background: 'rgba(11, 18, 30, 0.88)',
            color: '#cbd5e1',
            fontSize: 15,
            lineHeight: '20px',
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            marginLeft: 4,
            backdropFilter: 'blur(6px)',
          }}
        >
          {hintText}
        </span>
      </div>
    </div>
  );
}
