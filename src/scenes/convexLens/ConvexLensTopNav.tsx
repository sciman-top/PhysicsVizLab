import type { ReactNode, RefObject } from 'react';
import { BAR_DIVIDER_STYLE } from './constants';

export type ActiveLabTabId = 'mode-a' | 'eye-single' | 'eye-view' | 'mode-b';

export interface ConvexLensTopNavProps {
  readonly navRef: RefObject<HTMLElement | null>;
  readonly activeLabTab: ActiveLabTabId;
  readonly onSwitchLabTab: (tab: ActiveLabTabId) => void;
  readonly mergedTopbar: {
    readonly merged: boolean;
    readonly title?: string;
    readonly isFullscreen?: boolean;
    readonly toggleFullscreen?: () => void;
    readonly isLightTheme?: boolean;
    readonly toggleTheme?: () => void;
  };
  readonly middleSlot?: ReactNode;
  readonly onOpenNotes: () => void;
  readonly onCycleQuality: () => void;
  readonly qualityLabel: string;
}

const CORE_TABS: ReadonlyArray<readonly [ActiveLabTabId, string]> = [
  ['mode-a', '凸透镜成像'],
  ['eye-single', '眼睛与眼镜'],
];

const EXTENSION_TABS: ReadonlyArray<readonly [ActiveLabTabId, string]> = [
  ['eye-view', '眼观实像'],
  ['mode-b', '立体物的像'],
];

/**
 * 3-zone top scenario navigation bar for the convex-lens lesson:
 *   Left: standalone title (when merged) + core & extension mode tabs
 *   Middle: active-mode low-frequency equipment switches
 *   Right: notes modal, quality tier toggle, fullscreen toggle
 */
export function ConvexLensTopNav({
  navRef,
  activeLabTab,
  onSwitchLabTab,
  mergedTopbar,
  middleSlot,
  onOpenNotes,
  onCycleQuality,
  qualityLabel,
}: ConvexLensTopNavProps) {
  return (
    <nav
      ref={navRef}
      aria-label="凸透镜成像教学模式"
      style={{
        display: 'flex',
        flexWrap: 'nowrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        padding: '6px 10px',
        borderRadius: 12,
        border: '1px solid var(--pvl-bar-border)',
        background: 'var(--pvl-bar-bg)',
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 4, flexShrink: 0 }}>
        {mergedTopbar.merged && (
          <>
            <h1 className="standalone-title" style={{ marginRight: 4 }}>
              {mergedTopbar.title}
            </h1>
            <div style={{ ...BAR_DIVIDER_STYLE, margin: '0 2px' }} aria-hidden="true" />
          </>
        )}
        {CORE_TABS.map(([id, label]) => {
          const active = activeLabTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onSwitchLabTab(id)}
              style={{
                minHeight: 38,
                padding: '0 9px',
                borderRadius: 9,
                border: active ? '1px solid var(--pvl-control-active-border)' : '1px solid var(--pvl-control-border)',
                background: active ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                color: active ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
            >
              {label}
            </button>
          );
        })}
        <div style={{ ...BAR_DIVIDER_STYLE, margin: '0 1px' }} aria-hidden="true" />
        <span
          aria-hidden="true"
          title="超出初中课程标准的拓展探究内容"
          style={{
            padding: '0 2px',
            color: 'var(--pvl-control-muted)',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
        >
          拓展:
        </span>
        {EXTENSION_TABS.map(([id, label]) => {
          const active = activeLabTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onSwitchLabTab(id)}
              style={{
                minHeight: 38,
                padding: '0 9px',
                borderRadius: 9,
                border: active ? '1px solid var(--pvl-control-active-border)' : '1px solid var(--pvl-control-border)',
                background: active ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
                color: active ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 600,
                whiteSpace: 'nowrap',
                touchAction: 'manipulation',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flex: '1 1 auto',
          minWidth: 0,
          gap: 5,
          padding: '0 4px',
        }}
      >
        {middleSlot}
      </div>

      <div style={{ display: 'inline-flex', flexWrap: 'nowrap', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <button
          type="button"
          onClick={onOpenNotes}
          style={{
            minHeight: 40,
            padding: '0 12px',
            borderRadius: 9,
            border: '1px solid var(--accent)',
            background: 'var(--pvl-control-bg)',
            color: 'var(--accent)',
            cursor: 'pointer',
            fontSize: 15.5,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          原理说明
        </button>
        <button
          type="button"
          onClick={onCycleQuality}
          title="切换渲染画质档位"
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 9,
            border: '1px solid var(--pvl-control-border)',
            background: 'var(--pvl-control-bg)',
            color: 'var(--pvl-control-text)',
            cursor: 'pointer',
            fontSize: 15,
            whiteSpace: 'nowrap',
            touchAction: 'manipulation',
          }}
        >
          {qualityLabel}
        </button>
        {mergedTopbar.merged && mergedTopbar.toggleTheme && (
          <button
            type="button"
            aria-pressed={mergedTopbar.isLightTheme}
            data-testid="theme-toggle"
            title="切换暗色实验棚 / 明亮教室高对比外观"
            onClick={mergedTopbar.toggleTheme}
            style={{
              minHeight: 40,
              padding: '0 11px',
              borderRadius: 9,
              border: mergedTopbar.isLightTheme
                ? '1px solid var(--pvl-control-active-border)'
                : '1px solid var(--pvl-control-border)',
              background: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
              color: mergedTopbar.isLightTheme ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 15.5,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {mergedTopbar.isLightTheme ? '暗色主题' : '明亮教室'}
          </button>
        )}
        {mergedTopbar.merged && mergedTopbar.toggleFullscreen && (
          <button
            type="button"
            aria-pressed={mergedTopbar.isFullscreen}
            onClick={mergedTopbar.toggleFullscreen}
            style={{
              minHeight: 40,
              padding: '0 11px',
              borderRadius: 9,
              border: mergedTopbar.isFullscreen
                ? '1px solid var(--pvl-control-active-border)'
                : '1px solid var(--pvl-control-border)',
              background: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-bg)' : 'var(--pvl-control-bg)',
              color: mergedTopbar.isFullscreen ? 'var(--pvl-control-active-text)' : 'var(--pvl-control-text)',
              cursor: 'pointer',
              fontSize: 15.5,
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            {mergedTopbar.isFullscreen ? '退出全屏' : '全屏'}
          </button>
        )}
      </div>
    </nav>
  );
}
