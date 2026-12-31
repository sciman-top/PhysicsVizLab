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
            ...ctrlButtonStyle({ minHeight: 38 }),
            padding: '0 10px',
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
              minHeight: 38,
              borderRadius: 8,
              border: showUmbraZone ? '1px solid #fb7185' : '1px solid rgba(148,163,184,0.28)',
              background: showUmbraZone ? 'rgba(251,113,133,0.22)' : 'rgba(30,41,59,0.75)',
              color: '#ffe4e6',
              cursor: 'pointer',
              fontSize: 15,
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
