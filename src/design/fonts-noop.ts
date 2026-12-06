/**
 * Lightweight font stub used when `PVL_SYSTEM_FONTS=1` is enabled for
 * standalone classroom offline HTML builds (ADR-047), where host OS fonts are
 * preferred over inlining ~1 MB of WOFF2 subsets. Never used by the canonical
 * film or media capture pipeline.
 */
export const FONT_FAMILY_SANS = 'system-ui';
export const FONT_FAMILY_CJK = '"Microsoft YaHei", "PingFang SC", sans-serif';

export async function ensureFontsReady(_text = ''): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    await document.fonts.ready;
  }
}
