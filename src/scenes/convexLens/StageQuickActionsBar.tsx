export interface StageQuickActionsBarProps {
  readonly labMode: 'mode-a' | 'mode-b' | 'mode-c';
  readonly modeBViewMode: '2d' | '3d';
  readonly modeBFocalLengthCm: number;
  readonly eyeSubMode: 'single-eye' | 'view-lens';
  readonly eyeViewGlassesEnabled: boolean;
  readonly showCandleProbeToggle: boolean;
  readonly candleProbeEnabled: boolean;
  readonly showFrostedRearBtn: boolean;
  readonly onToggleCandleProbe: () => void;
  readonly onFocusModeBEye: () => void;
  readonly onResetView: () => void;
  readonly onResetAll: () => void;
  readonly onFocusFrostedRear: () => void;
}

const PILL_BTN_STYLE = {
  minHeight: 38,
  padding: '0 14px',
  borderRadius: 999,
  border: '1px solid rgba(148, 163, 184, 0.38)',
  background: 'rgba(15, 23, 42, 0.84)',
  color: '#e2e8f0',
  cursor: 'pointer',
  fontSize: 15,
  fontWeight: 600,
  backdropFilter: 'blur(6px)',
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
  showFrostedRearBtn,
  onToggleCandleProbe,
  onFocusModeBEye,
  onResetView,
  onResetAll,
  onFocusFrostedRear,
}: StageQuickActionsBarProps) {
  const hintText =
    labMode === 'mode-b' && modeBViewMode === '2d'
      ? '拖拽 P 或图形 · 拖拽空白平移 · 滚轮缩放 · 双击复原'
      : labMode === 'mode-c' && eyeSubMode === 'view-lens'
        ? eyeViewGlassesEnabled
          ? '左键拖动物体/透镜/镜片/人眼 / 旋转 · 右键平移 · 滚轮缩放'
          : '左键拖动物体/透镜/人眼 / 旋转 · 右键平移 · 滚轮缩放'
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
          style={{
            minHeight: 38,
            padding: '0 14px',
            borderRadius: 999,
            border: candleProbeEnabled
              ? '1.5px solid #facc15'
              : '1.5px solid rgba(250, 204, 21, 0.85)',
            background: candleProbeEnabled
              ? 'rgba(250, 204, 21, 0.28)'
              : 'rgba(15, 23, 42, 0.86)',
            color: candleProbeEnabled ? '#fef9c3' : '#fde047',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 700,
            backdropFilter: 'blur(6px)',
            touchAction: 'manipulation',
          }}
        >
          {candleProbeEnabled ? '移动火焰的发光点：开' : '移动火焰的发光点：关'}
        </button>
      )}
      {labMode === 'mode-b' && modeBViewMode === '3d' && modeBFocalLengthCm <= 2.2 && (
        <button
          type="button"
          title="切换至眼球特写"
          onClick={onFocusModeBEye}
          style={{
            minHeight: 38,
            padding: '0 14px',
            borderRadius: 999,
            border: '1.5px solid rgba(250, 204, 21, 0.85)',
            background: 'rgba(15, 23, 42, 0.86)',
            color: '#fde047',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 700,
            backdropFilter: 'blur(6px)',
            touchAction: 'manipulation',
          }}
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
            border: '1px solid rgba(148, 163, 184, 0.24)',
            background: 'rgba(11, 18, 30, 0.82)',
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
