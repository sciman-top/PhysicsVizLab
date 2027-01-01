import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';

export interface StandaloneTopbarState {
  readonly isStandalone: boolean;
  readonly isEmbedded: boolean;
  readonly title: string;
  readonly isFullscreen: boolean;
  readonly toggleFullscreen: () => void;
  readonly isLightTheme: boolean;
  readonly toggleTheme: () => void;
  readonly setHideOuterTopbar: (hide: boolean) => void;
}

const StandaloneTopbarContext = createContext<StandaloneTopbarState | null>(null);

export function StandaloneTopbarProvider(props: {
  value: StandaloneTopbarState;
  children: ReactNode;
}) {
  return (
    <StandaloneTopbarContext.Provider value={props.value}>
      {props.children}
    </StandaloneTopbarContext.Provider>
  );
}

/**
 * Allows lessons with their own top navigation bar (`ConvexLensLesson`, `RheostatLesson`, `SolenoidAmpereLesson`,
 * `ThickLensAberrationsLesson`) to merge the standalone shell header (title + theme + fullscreen toggle)
 * into their own topbar as a single row, while keeping the multi-lesson Web topbar and `#embed=1` catalog
 * iframe behavior untouched.
 */
export function useMergedStandaloneTopbar() {
  const ctx = useContext(StandaloneTopbarContext);
  const active = Boolean(ctx && ctx.isStandalone && !ctx.isEmbedded);

  useLayoutEffect(() => {
    if (!ctx || !active) return;
    ctx.setHideOuterTopbar(true);
    return () => {
      ctx.setHideOuterTopbar(false);
    };
  }, [ctx, active]);

  return {
    merged: active,
    title: ctx?.title ?? '',
    isFullscreen: ctx?.isFullscreen ?? false,
    toggleFullscreen: ctx?.toggleFullscreen,
    isLightTheme: ctx?.isLightTheme ?? false,
    toggleTheme: ctx?.toggleTheme,
  };
}
