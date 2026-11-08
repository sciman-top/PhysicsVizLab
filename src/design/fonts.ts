/**
 * Self-hosted typefaces — the film must not depend on the host machine's fonts.
 *
 * Why this file exists: the three scenes previously asked for `system-ui` and
 * `"JetBrains Mono"` (which was never installed anywhere), so every frame fell
 * back to whatever the render machine happened to ship. Concretely, `motor-*`
 * frames rendered Chinese in a serif-leaning face while `joule-*` frames
 * rendered the same language in a sans face, *in the same film*. `context.font`
 * silently falls back when a family is missing, so nothing failed — it just
 * looked wrong and could not be reproduced on another machine.
 *
 * The contract (docs/05 G7 "media reproducibility"):
 *   - every glyph in a delivered frame comes from a font inside this repository;
 *   - no CDN, no `@import url(https://...)`;
 *   - the capture path awaits `document.fonts.ready` before screenshotting, so
 *     a font file can never load after a frame is taken.
 *
 * Inter is variable (one 47 KB latin file covers every weight the film uses).
 * Noto Sans SC is subset to the repository's own text corpus (about 150 KB per
 * weight, four weights) by `tools/fonts/build-subset.py`, so the film never
 * depends on the host's glyph coverage and never ships the 75 MB family. Both
 * are OFL-1.1; see THIRD_PARTY_NOTICES.md.
 */

// Generated `@font-face` rules pointing at the committed `.woff2` subsets.
import './fonts/fonts.css';

/**
 * Families as registered by the `@font-face` rules above. These strings are the
 * only legal way to name a typeface in `CanvasRenderingContext2D.font` or CSS;
 * `src/design/tokens.ts` composes the full stacks from them.
 */
export const FONT_FAMILY_SANS = 'Inter Variable';
export const FONT_FAMILY_CJK = 'Noto Sans SC Variable';

/**
 * Resolve once every declared face is loaded, so a capture can never race the
 * network. `document.fonts.ready` alone is not enough on a cold cache: it
 * resolves when the *currently requested* faces settle, so a first frame that
 * has not drawn yet would resolve immediately. `load()` is called explicitly
 * for the exact text each renderer is about to draw.
 */
export async function ensureFontsReady(text = ''): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const samples = text.trim();
  const probes = ['400', '600', '700', '800'].flatMap((weight) => [
    `${weight} 16px "${FONT_FAMILY_SANS}"`,
    `${weight} 16px "${FONT_FAMILY_CJK}"`,
  ]);
  await Promise.all(
    probes.map(async (font) => {
      try {
        if (samples) await document.fonts.load(font, samples);
        else await document.fonts.load(font);
      } catch {
        // A missing face is a rendering defect, not a crash: the capture gate
        // compares pixels, and docs/05 G7 requires the failure to be visible as
        // a wrong frame rather than a silent exception.
      }
    }),
  );
  await document.fonts.ready;
}
