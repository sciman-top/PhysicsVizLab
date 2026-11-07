import { chromium } from '@playwright/test';
import { rendererFingerprint, startStaticServer } from '../runtime.mjs';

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
  const browser = await chromium.launch({ headless: true });
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}/`;
    const renderer = rendererFingerprint(browser);
    return await run({ browser, baseUrl, renderer });
  } finally {
    await browser.close();
    server.close();
  }
}
