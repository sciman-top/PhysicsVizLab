import type { SourceKind } from '../../domain/optics/presets';
import { ctrlButtonStyle } from './constants';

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
  const supportsUmbraZone = collimatedParallel || sourceKind === 'uniform-disk';

  if (collapsed) {
    return (
      <button
        type="button"
        data-video-chrome="hide"
        onClick={onToggleCollapsed}
        title="展开挡板显示面板（成像盲区 / 本影区域）"
        style={{
          minHeight: 40,
          padding: '0 14px',
          borderRadius: 10,
          border: '1px solid rgba(244, 63, 94, 0.55)',
          background: 'var(--pvl-pill-bg)',
          color: 'var(--pvl-pill-text)',
          cursor: 'pointer',
          fontSize: 16,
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
      data-video-chrome="hide"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        width: 260,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'var(--pvl-pill-bg)',
        border: '1px solid rgba(244, 63, 94, 0.45)',
        backdropFilter: 'blur(8px)',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 18, color: 'var(--pvl-pill-text)' }}>挡板显示</strong>
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="收起此面板（不撤除挡板，可随时重新展开）"
          style={{
            ...ctrlButtonStyle({ minHeight: 38 }),
            padding: '0 12px',
            fontSize: 15.5,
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
              minHeight: 40,
              borderRadius: 8,
              border: showBlindZone ? '1px solid #c084fc' : '1px solid var(--pvl-control-border)',
              background: showBlindZone ? 'rgba(192,132,252,0.22)' : 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 16,
              fontWeight: showBlindZone ? 700 : 600,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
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
              minHeight: 40,
              borderRadius: 8,
              border: showUmbraZone ? '1px solid #fb7185' : '1px solid var(--pvl-control-border)',
              background: showUmbraZone ? 'rgba(251,113,133,0.22)' : 'var(--pvl-control-bg)',
              color: 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 16,
              fontWeight: showUmbraZone ? 700 : 600,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            本影区域
          </button>
        )}
      </div>
    </div>
  );
}
