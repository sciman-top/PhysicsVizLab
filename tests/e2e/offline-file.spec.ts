import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const toFileUrl = (absPath: string, hash = ''): string =>
  `${pathToFileURL(absPath).href}${hash}`;

function readStandaloneWithDecompressedJs(htmlPath: string): { raw: string; combined: string } {
  const raw = readFileSync(htmlPath, 'utf8');
  const gzChunks = [
    ...raw.matchAll(
      /<script type="application\/octet-stream" id="pvl-gz-module-\d+" data-encoding="gzip-base64"[^>]*>\s*([A-Za-z0-9+/=\s]+?)\s*<\/script>/g,
    ),
  ];
  const decodedJs = gzChunks
    .map((m) => gunzipSync(Buffer.from(m[1]!.replace(/\s+/g, ''), 'base64')).toString('utf8'))
    .join('\n');
  return { raw, combined: `${raw}\n${decodedJs}` };
}

/**
 * Unified offline collection & standalone lesson gates (ADR-041 / ADR-044).
 *
 * Verifies from file:// with zero network:
 *   1. `deliverables/PhysicsVizLab合集/index.html` (lightweight catalog shell + on-demand iframe)
 *   2. `deliverables/PhysicsVizLab合集/电学/滑动变阻器.html` (standalone 3D V3 lesson, ADR-042 / T12)
 *   3. `deliverables/PhysicsVizLab合集/电学/焦耳定律.html` (standalone 2D, zero Three.js/GLB)
 *   4. `deliverables/PhysicsVizLab合集/电学/直流电动机.html` (standalone 3D GLB + Three.js WebGL2)
 *   5. Zero duplicate `.html` files left in `deliverables/` root.
 */
const CATALOG_INDEX = resolve('deliverables/PhysicsVizLab合集/index.html');
const REMOVED_BUNDLE = resolve('deliverables/PhysicsVizLab动画合集.html');

type DiscoveredLesson = {
  slug: string;
  label: string;
  topicLabel: string;
  renderEngine: string;
  hasGlbAssets: boolean;
  artifactPath: string;
};

function discoverOfflineLessons(): DiscoveredLesson[] {
  const scenesRoot = resolve('scenes');
  const results: DiscoveredLesson[] = [];
  const attribution = JSON.parse(readFileSync(resolve('src/design/attribution.json'), 'utf-8')) as {
    author: { legalName: string };
  };
  const suffix = `（${attribution.author.legalName}）`;
  for (const topicDir of readdirSync(scenesRoot, { withFileTypes: true })) {
    if (!topicDir.isDirectory()) continue;
    for (const slugDir of readdirSync(resolve(scenesRoot, topicDir.name), { withFileTypes: true })) {
      if (!slugDir.isDirectory()) continue;
      const manifestPath = resolve(scenesRoot, topicDir.name, slugDir.name, 'scene.json');
      if (!existsSync(manifestPath)) continue;
      const raw = JSON.parse(readFileSync(manifestPath, 'utf-8')) as {
        title: string;
        assets?: unknown[];
        catalog?: { label?: string; topicLabel?: string; renderEngine?: string; order?: number };
      };
      const label = raw.catalog?.label ?? raw.title;
      const topicLabel = raw.catalog?.topicLabel ?? topicDir.name;
      results.push({
        slug: slugDir.name,
        label,
        topicLabel,
        renderEngine: raw.catalog?.renderEngine ?? '2d',
        hasGlbAssets: Array.isArray(raw.assets) && raw.assets.length > 0,
        artifactPath: resolve('deliverables/PhysicsVizLab合集', topicLabel, `${label}${suffix}.html`),
      });
    }
  }
  return results;
}

const DISCOVERED_LESSONS = discoverOfflineLessons();
const LESSON_BY_SLUG = new Map(DISCOVERED_LESSONS.map((l) => [l.slug, l]));
const ARTIFACT_RHEOSTAT = LESSON_BY_SLUG.get('rheostat')!.artifactPath;
const ARTIFACT_JOULE = LESSON_BY_SLUG.get('joule')!.artifactPath;
const ARTIFACT_MOTOR = LESSON_BY_SLUG.get('dc-motor')!.artifactPath;
const ARTIFACT_MAGNETIC = LESSON_BY_SLUG.get('magnetic-field')!.artifactPath;
const ARTIFACT_SOLENOID = LESSON_BY_SLUG.get('solenoid-ampere')!.artifactPath;
const ARTIFACT_CONVEX_LENS = LESSON_BY_SLUG.get('convex-lens')!.artifactPath;
const ARTIFACT_THICK_LENS = LESSON_BY_SLUG.get('thick-lens-aberrations')!.artifactPath;

test.beforeAll(() => {
  if (process.env.PVL_SKIP_OFFLINE_BUILD === '1' && existsSync(CATALOG_INDEX)) {
    return;
  }
  execFileSync('node', ['tools/media/build-offline-html.mjs'], { stdio: 'inherit', timeout: 300_000 });
  execFileSync('node', ['tools/media/build-catalog-pack.mjs'], { stdio: 'inherit', timeout: 120_000 });
});

async function offlineGuard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    const txt = message.text();
    if (message.type() === 'error') {
      errors.push(`console.error: ${txt}`);
    } else if (
      message.type() === 'warning' &&
      /THREE\.WebGLProgram|Shader Error|GL_INVALID|INVALID_OPERATION/i.test(txt)
    ) {
      errors.push(`webgl.warning: ${txt}`);
    }
  });
  await page.route('http://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.route('https://**', (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  return {
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('offline catalog pack opens from file:// with zero network and loads standalone scenes on demand', async ({ page }) => {
  expect(existsSync(REMOVED_BUNDLE)).toBe(false);
  const rootHtmls = readdirSync(resolve('deliverables')).filter((name) => name.endsWith('.html'));
  expect(rootHtmls).toEqual([]);
  for (const requiredPackFile of ['LICENSE.txt', 'CC-BY-NC-SA-4.0.txt', 'CONTENT_LICENSE.md', 'THIRD_PARTY_NOTICES.md', 'BUILD_SHA256.json']) {
    expect(existsSync(resolve('deliverables/PhysicsVizLab合集/许可与校验', requiredPackFile))).toBe(true);
    expect(existsSync(resolve('deliverables/PhysicsVizLab合集', requiredPackFile))).toBe(false);
  }
  const g = await offlineGuard(page);
  await page.goto(toFileUrl(CATALOG_INDEX));

  const html = await page.content();
  expect(html).toContain('<meta name="renderer" content="webkit">');
  expect(html).toContain('<meta name="force-rendering" content="webkit">');
  expect(html).toContain('<meta name="author" content="广州番禺王耀强 (sciman逸居)">');
  expect(html).toContain('CC BY-NC-SA 4.0');
  expect(html).toContain('"@type": "Collection"');
  await expect(page.locator('.catalog-footer')).toContainText('广州番禺王耀强');
  await expect(page.locator('.catalog-footer')).toContainText('CC BY-NC-SA 4.0');

  await expect(page.locator('.card')).toHaveCount(DISCOVERED_LESSONS.length);
  await page.locator('.card', { hasText: '滑动变阻器' }).getByRole('button', { name: '打开动画' }).click();

  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('button', { name: '结构' })).toBeVisible();
  await expect(frame.getByRole('button', { name: '四种接法' })).toBeVisible();
  await expect(frame.locator('canvas').first()).toBeVisible();

  // Regression guard (Pitfall 17 & 18): common mode tabs never shift across 3D/2D switches,
  // and dragging on the canvas inside the catalog shell selects 0 characters.
  await frame.locator('button[data-mode="path"]').click();
  const pathTabLefts = await frame.locator('button[data-mode]').evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().left)),
  );
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(500, 320, { steps: 6 });
  await page.mouse.up();
  const outerSel = await page.evaluate(() => window.getSelection()?.toString() ?? '');
  const innerSel = await frame.locator('body').evaluate(() => window.getSelection()?.toString() ?? '');
  expect(outerSel).toBe('');
  expect(innerSel).toBe('');

  await frame.locator('button[data-mode="quad"]').click();
  const quadTabLefts = await frame.locator('button[data-mode]').evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().left)),
  );
  expect(quadTabLefts).toEqual(pathTabLefts);

  // Exit back to catalog and open Joule (embedded mode hides duplicate inner topbar)
  await page.getByRole('button', { name: /返回目录/ }).click();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.locator('.card', { hasText: '焦耳定律' }).getByRole('button', { name: '打开动画' }).click();
  await expect(frame.locator('header.topbar')).toHaveCount(0);
  await expect(frame.getByTestId('joule-drude-canvas')).toBeVisible();
  const embedBarClipped = await frame.locator('.standalone-bar').evaluate((el) => el.getBoundingClientRect().bottom - window.innerHeight);
  expect(embedBarClipped).toBeLessThanOrEqual(0);

  g.assertClean();
});

test('all auto-discovered standalone offline HTML deliverables satisfy static attribution and asset bundling', () => {
  // Static HTML attribution, zero-network, 2D tree-shaking, 3D out-of-script gzip GLB,
  // and complete bundled license checks across ALL auto-discovered standalone deliverables (ADR-051 / ADR-059)
  for (const lesson of DISCOVERED_LESSONS) {
    expect(existsSync(lesson.artifactPath), `missing offline artifact: ${lesson.artifactPath}`).toBe(true);
    const { raw, combined } = readStandaloneWithDecompressedJs(lesson.artifactPath);
    expect(raw).not.toMatch(/=\s*["']https?:\/\//i);
    expect(raw).toContain(`<title>${lesson.label}</title>`);
    expect(raw).toContain('<meta name="author" content="广州番禺王耀强 (sciman逸居)" />');
    expect(raw).toContain('Author: 广州番禺王耀强 (sciman逸居 / sciman-top)');
    expect(raw).toContain('type="application/ld+json"');
    expect(raw).toContain('"@type": "LearningResource"');
    expect(raw).toContain('id="pvl-license-bundle"');
    expect(raw).toContain('Permission is hereby granted, free of charge');
    expect(raw).toContain('CC BY-NC-SA 4.0');
    expect(raw).toContain('CC-BY-NC-SA-4.0');
    expect(raw).toContain('https://creativecommons.org/licenses/by-nc-sa/4.0/');
    expect(raw).toContain('THIRD-PARTY NOTICES');
    if (lesson.renderEngine === '3d') {
      if (lesson.hasGlbAssets) {
        expect(raw).toContain('data-encoding="gzip-base64"');
        expect(raw).toContain('pvl-gz-asset:pvl-gz-asset-0');
      }
    } else {
      expect(combined).not.toContain('WebGLRenderer');
      expect(combined).not.toContain('Rheostat_GLB');
    }
  }
  // Pre-baked 2D laser-etched PNG stamp is inlined as Base64 pixels inside the compressed module
  expect(readStandaloneWithDecompressedJs(ARTIFACT_JOULE).combined).toContain('data:image/png;base64,');
  expect(readStandaloneWithDecompressedJs(ARTIFACT_RHEOSTAT).combined).toContain('data:image/png;base64,');
});

test('standalone offline rheostat runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(120_000);
  // Standalone V3 Rheostat (in-repo same-source build, ADR-042 / T12)
  {
    const g = await offlineGuard(page);
    await page.goto(toFileUrl(ARTIFACT_RHEOSTAT));
    await expect(page).toHaveTitle('滑动变阻器');
    await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
    await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();
    // Non-blank WebGL visual proof (compressed PNG of rendered 3D scene is well above flat blank canvas)
    await page.waitForTimeout(300);
    const rheoShot = await page.getByTestId('rheostat-v3-canvas').screenshot();
    expect(rheoShot.byteLength).toBeGreaterThan(10_000);

    // Minimalist guard (Pitfall 19): no redundant audio speaker or multi-view preset buttons (allow single camera reset button)
    await expect(page.getByRole('button', { name: /^(?!视角复位$).*(?:视角|音效|🔊|🔇)/ })).toHaveCount(0);

    await page.getByRole('button', { name: '组装' }).click();
    await expect(page.getByText(/步骤 1: 绝缘圆柱白瓷筒引入/)).toBeVisible();
    await page.getByRole('button', { name: '下一步' }).click();
    await expect(page.getByText(/步骤 2: 沿瓷筒外壁密绕漆包电阻线圈/)).toBeVisible();

    await page.getByRole('button', { name: '电流路径' }).click();
    await expect(page.getByText(/圈数:/)).toBeVisible();

    await page.getByRole('button', { name: '电阻变化' }).click();
    await page.getByRole('button', { name: '显示有效电阻' }).click();
    await expect(page.getByText(/有效电阻：10\.0 Ω/)).toBeVisible();

    await page.getByRole('button', { name: '等效' }).click();
    await expect(page.getByTestId('rheostat-equiv-canvas')).toBeVisible();

    await page.getByRole('button', { name: '四种接法' }).click();
    await expect(page.getByTestId('rheostat-quad-canvas')).toBeVisible();

    // Persistent 3D keep-alive: switching back from 2D quad -> 3D assembly keeps canvas mounted & state synced
    await page.getByRole('button', { name: '组装' }).click();
    await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();

    // On-demand scientific notes modal (ADR-047) & attribution notice (ADR-051)
    await expect(page.getByTestId('watermark')).toBeVisible();
    await page.getByRole('button', { name: '原理说明' }).click();
    const rheoDialog = page.getByRole('dialog', { name: '原理与模型说明' });
    await expect(rheoDialog).toBeVisible();
    await expect(rheoDialog).toContainText('小人分速是概念隐喻');
    await expect(rheoDialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
    await expect(rheoDialog.getByTestId('lesson-attribution-note')).toContainText('CC BY-NC-SA 4.0');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }
});

test('standalone offline joule runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(90_000);
  // Standalone Joule
  {
    const g = await offlineGuard(page);
    await page.goto(toFileUrl(ARTIFACT_JOULE));
    await expect(page).toHaveTitle('焦耳定律');
    await expect(page.getByRole('heading', { name: '焦耳定律' })).toBeVisible();
    await expect(page.locator('.scene-tabs')).toHaveCount(0);
    await expect(page.locator('.control-card')).toHaveCount(0);
    await expect(page.locator('.lesson-hero')).toHaveCount(0);
    await expect(page.getByTestId('stage-frame')).toHaveAttribute('data-stage-contract', '16:9');
    await expect(page.getByRole('button', { name: /音效|🔊|🔇/ })).toHaveCount(0);

    const ratio = await page.getByTestId('stage-frame').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.width / Math.max(1, r.height);
    });
    expect(Math.abs(ratio - 16 / 9)).toBeLessThan(0.015);

    // Paused drag updates canvas immediately AND paused state burns 0 idle redraws
    await page.getByLabel('电流').fill('5');
    await page.getByLabel('电阻').fill('10');
    await page.getByRole('button', { name: '暂停' }).click();
    await page.waitForTimeout(100);
    const before = await page.getByTestId('joule-drude-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL('image/png'));
    const idleRedraws = await page.evaluate(() => new Promise<number>((res) => {
      let count = 0;
      const c = document.querySelector('canvas');
      const ctx = c?.getContext('2d');
      if (!ctx) return res(0);
      const orig = ctx.fillRect.bind(ctx);
      ctx.fillRect = (...args: Parameters<CanvasRenderingContext2D['fillRect']>) => {
        count += 1;
        return orig(...args);
      };
      setTimeout(() => {
        ctx.fillRect = orig;
        res(count);
      }, 300);
    }));
    expect(idleRedraws).toBe(0);
    await page.getByLabel('电流').fill('0');
    await page.getByLabel('电阻').fill('1');
    await page.waitForTimeout(120);
    const after = await page.getByTestId('joule-drude-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL('image/png'));
    expect(after).not.toBe(before);

    // On-demand scientific notes modal (ADR-047, three-no-mix audit) & attribution notice (ADR-051)
    await expect(page.getByTestId('watermark')).toBeVisible();
    await page.getByRole('button', { name: '原理说明' }).click();
    const jouleDialog = page.getByRole('dialog', { name: '原理与模型说明' });
    await expect(jouleDialog).toBeVisible();
    await expect(jouleDialog).toContainText('伪彩色热度编码');
    await expect(jouleDialog).toContainText('恒定固有频率');
    await expect(jouleDialog).toContainText('量子费米分布');
    await expect(jouleDialog).not.toContainText('热色温');
    await expect(jouleDialog).not.toContainText('相同热态');
    await expect(jouleDialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
    await expect(jouleDialog.getByTestId('lesson-attribution-note')).toContainText('CC BY-NC-SA 4.0');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }
});

test('standalone offline dc-motor runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(120_000);
  // Standalone DC Motor
  {
    const g = await offlineGuard(page);
    await page.goto(toFileUrl(ARTIFACT_MOTOR));
    await expect(page).toHaveTitle('直流电动机');
    await expect(page.getByRole('heading', { name: '直流电动机' })).toBeVisible();
    await expect(page.locator('.scene-tabs')).toHaveCount(0);
    await expect(page.locator('.control-card')).toHaveCount(0);
    await expect(page.locator('.lesson-hero')).toHaveCount(0);
    await expect(page.getByTestId('stage-frame')).toHaveAttribute('data-stage-contract', '16:9');
    await expect(page.getByRole('button', { name: /音效|🔊|🔇/ })).toHaveCount(0);

    const ratio = await page.getByTestId('stage-frame').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.width / Math.max(1, r.height);
    });
    expect(Math.abs(ratio - 16 / 9)).toBeLessThan(0.015);

    // Standalone 3D DC Motor renders GLB cleanly and blocks drag text selection (Pitfall 17)
    const motorCanvas = page.getByTestId('motor-canvas');
    await expect(motorCanvas).toHaveAttribute('data-render-evidence', 'drawn', { timeout: 15_000 });
    const motorShot = await motorCanvas.screenshot();
    expect(motorShot.byteLength).toBeGreaterThan(8_000);
    // ADR-060 keeps the classroom stage free of retired recorder controls.
    await expect(page.getByTestId('record-data-btn')).toHaveCount(0);
    const box = await motorCanvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.42, { steps: 6 });
      await page.mouse.up();
    }
    const motorSel = await page.evaluate(() => window.getSelection()?.toString() ?? '');
    expect(motorSel).toBe('');

    // Speed slider supports wide slow-to-fast range, and step forward/back + translucent mode work cleanly
    const speedSlider = page.getByLabel('电动机播放速度');
    await expect(speedSlider).toBeVisible();
    await speedSlider.fill('1');

    const thetaInitial = Number(await motorCanvas.getAttribute('data-theta'));
    await page.getByRole('button', { name: '步进' }).click();
    const thetaSteppedFwd = Number(await motorCanvas.getAttribute('data-theta'));
    expect(thetaSteppedFwd - thetaInitial).toBeCloseTo(Math.PI / 12, 3);
    await page.getByRole('button', { name: '步退' }).click();
    const thetaSteppedBack = Number(await motorCanvas.getAttribute('data-theta'));
    expect(thetaSteppedBack).toBeCloseTo(thetaInitial, 3);

    const translucentBtn = page.getByRole('button', { name: '半透明' });
    await translucentBtn.click();
    await expect(translucentBtn).toHaveAttribute('aria-pressed', 'true');
    await translucentBtn.click();
    await expect(translucentBtn).toHaveAttribute('aria-pressed', 'false');

    // Exact 3 mode buttons only (no redundant second manual-swap toggle button!)
    await expect(page.getByRole('button', { name: '换接演示' })).toHaveCount(1);
    await page.getByRole('button', { name: '换接演示' }).click();
    await expect(page.getByRole('button', { name: '换接演示' })).toHaveCount(1);
    await expect(page.getByTestId('motor-swap-hint')).toBeVisible();
    const barClipped = await page.locator('.standalone-bar').evaluate((el) => el.getBoundingClientRect().bottom - window.innerHeight);
    expect(barClipped).toBeLessThanOrEqual(0);

    // Original legacy manual_swap auto-swaps leads across vertical equilibrium (0°):
    // stepping 6 × 15° from -90° lands cleanly on exact 0° equilibrium, and +15° flips current direction
    for (let i = 0; i < 6; i += 1) {
      await page.getByRole('button', { name: '步进' }).click();
    }
    await expect(motorCanvas).toHaveAttribute('data-theta', '0.000000');
    const currentBeforeCross = Number(await motorCanvas.getAttribute('data-current-direction'));
    await page.getByRole('button', { name: '步进' }).click();
    await expect(motorCanvas).toHaveAttribute('data-current-direction', String(-currentBeforeCross));

    // On-demand scientific notes modal (ADR-047) & attribution notice (ADR-051)
    await expect(page.getByTestId('watermark')).toBeVisible();
    await page.getByRole('button', { name: '原理说明' }).click();
    const motorDialog = page.getByRole('dialog', { name: '原理与模型说明' });
    await expect(motorDialog).toBeVisible();
    await expect(motorDialog).toContainText('换向器自动换向');
    await expect(motorDialog).toContainText('3D 立体模型');
    await expect(motorDialog).toContainText('实时连续机电动力学');
    await expect(motorDialog).toContainText('定性箭头与教学参数');
    await expect(motorDialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
    await expect(motorDialog.getByTestId('lesson-attribution-note')).toContainText('CC BY-NC-SA 4.0');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }
});

test('standalone offline convex-lens runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(240_000);
  // 4. Standalone Convex Lens (3D WebGL2 optical bench + tabs + split view + robust input)
  expect(existsSync(ARTIFACT_CONVEX_LENS)).toBe(true);
  {
    const g = await offlineGuard(page);
    await page.goto(toFileUrl(ARTIFACT_CONVEX_LENS));
    await expect(page.getByTestId('convex-lens-3d-canvas')).toBeVisible();

    // Verify precise object-distance numeric input inside 「其它 ▴」 menu allows clearing, typing multi-digit value,
    // committing on Enter, and cancelling cleanly on Escape without closing the menu or committing the draft.
    const bar = page.getByRole('region', { name: '凸透镜成像控制栏' });
    await bar.getByRole('button', { name: /其它/ }).click();
    const uInput = page.getByLabel('精确物距 (cm)');
    await uInput.click();
    await uInput.fill('');
    await uInput.type('15');
    await uInput.press('Enter');
    await expect(uInput).toHaveValue('15');

    await uInput.click();
    await uInput.fill('42');
    await uInput.press('Escape');
    await expect(uInput).toHaveValue('15');
    await bar.getByRole('button', { name: /其它/ }).click();

    // Regression guard: snapping to real image keeps the optical screen mounted (never hides it)
    await page.getByRole('button', { name: '对焦实像' }).click();
    await expect(page.getByTestId('mode-a-screen-trigger')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('mode-a-screen-trigger')).toContainText('光屏：黑屏');

    // Verify direct source buttons in bottom bar switch cleanly between 点光源 and F灯
    const modeNav = page.getByRole('navigation', { name: '凸透镜成像教学模式' });
    await bar.getByRole('button', { name: '点光源', exact: true }).click();
    await expect(bar.getByRole('button', { name: '点光源', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: 'F灯', exact: true }).click();
    await expect(bar.getByRole('button', { name: 'F灯', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Verify movable occlusion card preset activates cleanly and 1字屏 enables BOTH 对焦实像 and 对焦剪影;
    // 无遮挡 is removed and 挡板 / 1字屏 / 右侧软阴影 act as a mutually exclusive toggle group.
    await modeNav.getByRole('button', { name: /遮挡/ }).click();
    await expect(modeNav.getByRole('button', { name: '无遮挡' })).toHaveCount(0);
    await modeNav.getByRole('button', { name: '挡板', exact: true }).click();
    await expect(modeNav.getByRole('button', { name: /挡板/ })).toBeVisible();
    await modeNav.getByRole('button', { name: /挡板/ }).click();
    await modeNav.getByRole('button', { name: '1字屏', exact: true }).click();
    await expect(bar.getByRole('button', { name: '对焦实像' })).toBeEnabled();
    await expect(modeNav.getByRole('button', { name: '对焦剪影' })).toBeEnabled();
    await bar.getByRole('button', { name: '对焦实像' }).click();
    await modeNav.getByRole('button', { name: '对焦剪影' }).click();
    await modeNav.getByRole('button', { name: /1字屏/ }).click();
    await modeNav.getByRole('button', { name: '1字屏', exact: true }).click();
    await expect(modeNav.getByRole('button', { name: /遮挡/ })).toBeVisible();

    // Verify candle-probe toggle above 重置视角 (shown only for 蜡烛, hidden for other sources) & 其它 dropup
    await bar.getByRole('button', { name: '蜡烛', exact: true }).click();
    await bar.getByRole('button', { name: /其它/ }).click();
    await expect(bar.getByRole('button', { name: '光源在主光轴上方', exact: true })).toBeVisible();
    await bar.getByRole('button', { name: /其它/ }).click();
    const probeBtn = page.getByRole('button', { name: /移动火焰的发光点：/ });
    await expect(probeBtn).toBeVisible();
    await expect(probeBtn).toHaveText('移动火焰的发光点：关');
    await probeBtn.click();
    await expect(probeBtn).toHaveText('移动火焰的发光点：开');
    await expect(page.getByTestId('mode-a-candle-probe-pill')).toBeVisible();
    await page.getByTestId('mode-a-candle-probe-pill').getByRole('button', { name: '关闭' }).click();
    await expect(page.getByTestId('mode-a-candle-probe-pill')).toBeHidden();
    await expect(probeBtn).toHaveText('移动火焰的发光点：关');
    await expect(page.getByRole('button', { name: '重置全部', exact: true })).toBeVisible();

    // Verify F灯 preset (no rays active, black screen, spatial image off, u=30) + probe button hidden + per-source reset
    await bar.getByRole('button', { name: 'F灯', exact: true }).click();
    await expect(probeBtn).toHaveCount(0);
    await expect(bar.getByRole('button', { name: '二线', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(bar.getByRole('button', { name: '三线', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(bar.getByRole('button', { name: '五线', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(bar.getByRole('button', { name: '空中像', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(bar.getByTestId('mode-a-screen-trigger')).toContainText('黑屏');
    await page.getByRole('button', { name: '重置全部', exact: true }).click();
    await expect(bar.getByRole('button', { name: 'F灯', exact: true })).toHaveAttribute('aria-pressed', 'true');

    // Verify dual bench ruler scale toggle (-50~+50 default <-> 0~100) inside 「其它 ▴」 menu
    await bar.getByRole('button', { name: /其它/ }).click();
    const rulerBtn = bar.getByRole('button', { name: /标尺/ });
    await expect(rulerBtn).toHaveText('标尺：-50 ~ +50 cm');
    await rulerBtn.click();
    await expect(rulerBtn).toHaveText('标尺：0 ~ 100 cm');
    await rulerBtn.click();
    await expect(rulerBtn).toHaveText('标尺：-50 ~ +50 cm');
    await bar.getByRole('button', { name: /其它/ }).click();

    // Switch back to 蜡烛 and verify multi-ray animation preserves 五线 & independent 光锥 toggle
    await bar.getByRole('button', { name: '蜡烛', exact: true }).click();
    await expect(bar.getByRole('button', { name: '全显', exact: true })).toHaveCount(0);
    await expect(modeNav.getByRole('button', { name: /特殊光源/ })).toBeVisible();
    await bar.getByRole('button', { name: '五线', exact: true }).click();
    await expect(bar.getByRole('button', { name: '五线', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await bar.getByRole('button', { name: '光线动画', exact: true }).click();
    await expect(bar.getByRole('button', { name: '五线', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const coneBtn = bar.getByRole('button', { name: '光锥', exact: true });
    if ((await coneBtn.getAttribute('aria-pressed')) !== 'true') {
      await coneBtn.click();
    }
    await expect(coneBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(bar.getByRole('button', { name: '五线', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // Clicking the active ray level button again turns rays off while keeping the independent cone on
    await bar.getByRole('button', { name: '五线', exact: true }).click();
    await expect(bar.getByRole('button', { name: '五线', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await expect(coneBtn).toHaveAttribute('aria-pressed', 'true');
    await coneBtn.click();
    await expect(coneBtn).toHaveAttribute('aria-pressed', 'false');
    await bar.getByRole('button', { name: '二线', exact: true }).click();

    // Verify Mode A topbar and bottom bar never overflow horizontally on 1920x1080 logical canvas
    const topOverflow = await modeNav.evaluate((el) => el.scrollWidth - el.clientWidth);
    const barOverflow = await bar.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(topOverflow, 'Mode A topbar overflowed horizontally').toBeLessThanOrEqual(1);
    expect(barOverflow, 'Mode A bottom bar overflowed horizontally').toBeLessThanOrEqual(1);

    // Toggle reversibility split-view (single-canvas dual viewport) and verify controls & clean exit
    await page.getByRole('button', { name: '物屏互换' }).click();
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(1);
    await expect(page.getByRole('button', { name: '逆向光路' })).toBeVisible();
    await page.getByRole('button', { name: '退出双联' }).click();
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(1);
    const lensCanvasShot = await page.getByTestId('convex-lens-3d-canvas').screenshot();
    expect(lensCanvasShot.byteLength, 'convex-lens offline WebGL canvas must render non-blank pixels').toBeGreaterThan(
      8_000,
    );
    await expect(page.getByRole('button', { name: '逆向光路' })).toHaveCount(0);

    // Switch across all 4 decoupled optical scenario tabs cleanly under file://
    await page.getByRole('button', { name: '立体物的像' }).click();
    // Mode B defaults to 2D locus view and unmounts the 3D WebGL canvas to save VRAM; toggling to 3D restores it
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(0);
    await bar.getByRole('button', { name: /2D 光路图/ }).click();
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(1);
    await page.getByRole('button', { name: '眼观实像' }).click();
    await page.getByRole('button', { name: '眼睛与眼镜' }).click();
    // Regression guard: presbyopia auto-accommodates to its hardened limit f=1.69 cm at 25 cm
    await bar.getByRole('button', { name: '老花眼', exact: true }).click();
    await expect(bar).toContainText('晶状体 f');
    await expect(bar).toContainText('1.69 cm');
    await page.getByRole('button', { name: '凸透镜成像' }).click();

    await expect(page.getByTestId('watermark')).toBeVisible();
    await page.getByRole('button', { name: '原理说明' }).click();
    const lensDialog = page.getByRole('dialog', { name: '凸透镜成像 · 原理与动画导学' });
    await expect(lensDialog).toBeVisible();
    await expect(lensDialog).toContainText('一焦分虚实');
    await expect(lensDialog).toContainText('光路可逆');
    await expect(lensDialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
    await expect(lensDialog.getByTestId('lesson-attribution-note')).toContainText('CC BY-NC-SA 4.0');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Verify 16:9 letterbox/pillarbox without clipping across 4:3, 21:9, and 150%-dpi viewports
    const canvasRoot = page.locator('.pvl-fixed-canvas');
    for (const vp of [
      { name: '4:3', width: 1024, height: 768 },
      { name: '21:9', width: 1920, height: 800 },
      { name: '150%-dpi-1080p', width: 1280, height: 720 },
    ] as const) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      const metrics = await canvasRoot.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const bar = el.querySelector('.standalone-bar, footer');
        const barRect = bar ? bar.getBoundingClientRect() : null;
        return {
          ratio: r.width / Math.max(1, r.height),
          barInside: barRect ? (barRect.bottom <= r.bottom + 2 && barRect.right <= r.right + 2) : true,
        };
      });
      expect(Math.abs(metrics.ratio - 16 / 9), `凸透镜成像 @ ${vp.name} ratio`).toBeLessThan(0.015);
      expect(metrics.barInside, `凸透镜成像 @ ${vp.name} barInside`).toBe(true);
    }

    g.assertClean();
  }
});

test('standalone offline thick-lens-aberrations runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(120_000);
  expect(existsSync(ARTIFACT_THICK_LENS)).toBe(true);
  const g = await offlineGuard(page);
  await page.goto(toFileUrl(ARTIFACT_THICK_LENS));
  await expect(page).toHaveTitle('厚透镜像差');
  await expect(page.getByTestId('stage-frame')).toHaveAttribute('data-stage-contract', '16:9');
  await expect(page.getByTestId('watermark')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();

  const nav = page.getByRole('navigation', { name: '厚透镜像差导航' });
  await expect(nav.getByRole('button', { name: '全屏' })).toBeVisible();
  await nav.getByRole('button', { name: '色差' }).click();
  await nav.getByRole('button', { name: '像散' }).click();
  await nav.getByRole('button', { name: '畸变' }).click();
  await nav.getByRole('button', { name: '球差' }).click();

  await nav.getByRole('button', { name: '原理说明' }).click();
  const dialog = page.getByRole('dialog', { name: '厚透镜像差 · 真实球面折射与六类像差导学' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  g.assertClean();
});

test('standalone magnetic-field offline HTML runs 3D GLB + WMM2025 from file:// with zero network', async ({ page }) => {
  test.setTimeout(150_000);
  expect(existsSync(ARTIFACT_MAGNETIC)).toBe(true);
  const g = await offlineGuard(page);
  await page.goto(toFileUrl(ARTIFACT_MAGNETIC));

  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('magnetic-phase-hint')).toBeVisible();

  await page.getByRole('button', { name: '地球磁场' }).click();
  await expect(page.getByTestId('wmm-readout')).toBeVisible();
  await expect(page.getByTestId('wmm-readout')).toContainText('WMM2025');

  await page.getByRole('button', { name: '原理说明' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  g.assertClean();
});

test('standalone solenoid-ampere offline HTML runs 3D GLB and projects N/S poles from file:// with zero network', async ({ page }) => {
  test.setTimeout(150_000);
  expect(existsSync(ARTIFACT_SOLENOID)).toBe(true);
  const g = await offlineGuard(page);
  await page.goto(toFileUrl(ARTIFACT_SOLENOID, '#stage=single&case=1&poles=1'));

  const left = page.getByTestId('solenoid-tag-main-L');
  const right = page.getByTestId('solenoid-tag-main-R');
  await expect(left).toBeVisible({ timeout: 60_000 });
  await expect(left).toHaveText('S');
  await expect(right).toHaveText('N');

  await page.getByRole('button', { name: '原理说明' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('lesson-attribution-note')).toContainText('广州番禺王耀强');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  g.assertClean();
});

test('all electricity standalone lessons lock 16:9 letterbox/pillarbox without clipping across aspect ratios', async ({ page }) => {
  test.setTimeout(180_000);
  const electricityLessons = discoverOfflineLessons().filter((item) => item.topicLabel === '电学');
  expect(electricityLessons.length).toBeGreaterThanOrEqual(5);

  const viewports = [
    { name: '4:3', width: 1024, height: 768 },
    { name: '21:9', width: 1920, height: 800 },
    { name: '150%-dpi-1080p', width: 1280, height: 720 },
  ] as const;

  for (const lesson of electricityLessons) {
    expect(existsSync(lesson.artifactPath)).toBe(true);
    const g = await offlineGuard(page);
    await page.goto(toFileUrl(lesson.artifactPath));
    const canvasRoot = page.locator('.pvl-fixed-canvas');
    await expect(canvasRoot).toBeVisible();

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(80);
      const metrics = await canvasRoot.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const bar = el.querySelector('.standalone-bar, footer');
        const barRect = bar ? bar.getBoundingClientRect() : null;
        const buttons = bar ? Array.from(bar.querySelectorAll('button, select')) : [];
        const overflowBtn = buttons.some((b) => {
          const br = b.getBoundingClientRect();
          return br.width > 0 && (br.right > r.right + 2 || br.bottom > r.bottom + 2 || br.left < r.left - 2);
        });
        return {
          width: r.width,
          height: r.height,
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          ratio: r.width / Math.max(1, r.height),
          barInside: barRect ? (barRect.bottom <= r.bottom + 2 && barRect.right <= r.right + 2) : true,
          overflowBtn,
        };
      });

      expect(Math.abs(metrics.ratio - 16 / 9), `${lesson.label} @ ${vp.name} ratio`).toBeLessThan(0.015);
      expect(metrics.left, `${lesson.label} @ ${vp.name} left`).toBeGreaterThanOrEqual(-1.5);
      expect(metrics.top, `${lesson.label} @ ${vp.name} top`).toBeGreaterThanOrEqual(-1.5);
      expect(metrics.right, `${lesson.label} @ ${vp.name} right`).toBeLessThanOrEqual(vp.width + 1.5);
      expect(metrics.bottom, `${lesson.label} @ ${vp.name} bottom`).toBeLessThanOrEqual(vp.height + 1.5);
      expect(metrics.barInside, `${lesson.label} @ ${vp.name} barInside`).toBe(true);
      expect(metrics.overflowBtn, `${lesson.label} @ ${vp.name} overflowBtn`).toBe(false);
    }

    g.assertClean();
  }
});
