import { chromium } from '@playwright/test';
import { rendererFingerprint, startStaticServer } from '../runtime.mjs';

/**
 * Deterministic rasterization flags for the capture browser.
 *
 * Playwright already pins the engine version; what it does not pin is how the
 * host machine colors and glyphs are rasterized, which is the top source of
 * "same code, different PNG" across machines (docs/05 G7):
 *   - `--force-color-profile=srgb`: ignore the display's ICC profile (Windows
 *     wide-gamut/HDR machines otherwise skew every captured pixel);
 *   - `--disable-lcd-text` + `--disable-font-subpixel-positioning`: subpixel AA
 *     and glyph positioning depend on GPU/driver, grayscale metrics do not;
 *   - deliberately NOT `--use-angle=swiftshader`: frames must come from the
 *     real WebGL2 stack — a software-rendered look-alike is a false positive
 *     under docs/05's anti-misreporting clause.
 */
const DETERMINISTIC_LAUNCH_ARGS = [
  '--force-color-profile=srgb',
  '--disable-lcd-text',
  '--disable-font-subpixel-positioning',
];

/**
 * Start the static server plus Playwright's managed Chromium, hand them to
 * `run`, and always tear both down. Three pipeline scripts used to carry three
 * copies of this open/close dance; a leak in one copy stalled the whole chain
 * because the production lock was still held.
 */
export async function withCaptureBrowser(run) {
  const server = await startStaticServer();
  // Production review must not depend on a particular host-installed browser.
  // Playwright's managed Chromium is the reproducible renderer; multi-browser
  // checks remain a separate regression surface in `pnpm test:e2e`.
  const browser = await chromium.launch({ headless: true, args: DETERMINISTIC_LAUNCH_ARGS });
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/`;
    const renderer = rendererFingerprint(browser);
    return await run({ browser, baseUrl, renderer });
  } finally {
    await browser.close();
    server.close();
  }
}
