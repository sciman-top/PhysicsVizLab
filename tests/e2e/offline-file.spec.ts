import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
        catalog?: { label?: string; topicLabel?: string; renderEngine?: string; order?: number };
      };
      const label = raw.catalog?.label ?? raw.title;
      const topicLabel = raw.catalog?.topicLabel ?? topicDir.name;
      results.push({
        slug: slugDir.name,
        label,
        topicLabel,
        renderEngine: raw.catalog?.renderEngine ?? '2d',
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
const ARTIFACT_CONVEX_LENS = LESSON_BY_SLUG.get('convex-lens')!.artifactPath;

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
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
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
  await page.goto(`file:///${CATALOG_INDEX.replace(/\\/g, '/')}`);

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
    const raw = readFileSync(lesson.artifactPath, 'utf8');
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
      expect(raw).toContain('data-encoding="gzip-base64"');
      expect(raw).toContain('pvl-gz-asset:pvl-gz-asset-0');
    } else {
      expect(raw).not.toContain('WebGLRenderer');
      expect(raw).not.toContain('Rheostat_GLB');
    }
  }
  // Pre-baked 2D laser-etched PNG stamp is inlined as Base64 pixels
  expect(readFileSync(ARTIFACT_JOULE, 'utf8')).toContain('data:image/png;base64,');
  expect(readFileSync(ARTIFACT_RHEOSTAT, 'utf8')).toContain('data:image/png;base64,');
});

test('standalone offline rheostat runs from file:// with zero external requests', async ({ page }) => {
  test.setTimeout(120_000);
  // Standalone V3 Rheostat (in-repo same-source build, ADR-042 / T12)
  {
    const g = await offlineGuard(page);
    await page.goto(`file:///${ARTIFACT_RHEOSTAT.replace(/\\/g, '/')}`);
    await expect(page).toHaveTitle('滑动变阻器');
    await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
    await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();
    // Non-blank WebGL visual proof (compressed PNG of rendered 3D scene is well above flat blank canvas)
    await page.waitForTimeout(300);
    const rheoShot = await page.getByTestId('rheostat-v3-canvas').screenshot();
    expect(rheoShot.byteLength).toBeGreaterThan(10_000);

    // Minimalist guard (Pitfall 19): no redundant audio speaker or view-preset buttons
    await expect(page.getByRole('button', { name: /视角|音效|🔊|🔇/ })).toHaveCount(0);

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
    await expect(page.locator('aside[aria-label="课程水印"]')).toBeVisible();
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
    await page.goto(`file:///${ARTIFACT_JOULE.replace(/\\/g, '/')}`);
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
    await page.goto(`file:///${ARTIFACT_MOTOR.replace(/\\/g, '/')}`);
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
  // 4. Standalone Convex Lens (3D WebGL2 optical bench + 5 tabs + split view + robust input + offline Nezha GLB)
  expect(existsSync(ARTIFACT_CONVEX_LENS)).toBe(true);
  {
    const lensSource = readFileSync(ARTIFACT_CONVEX_LENS, 'utf-8');
    expect(lensSource).toContain('author');
    const g = await offlineGuard(page);
    await page.goto(`file:///${ARTIFACT_CONVEX_LENS.replace(/\\/g, '/')}`);
    await expect(page.getByTestId('convex-lens-3d-canvas')).toBeVisible();

    // Verify precise object-distance numeric input allows clearing, typing multi-digit value, committing on Enter,
    // and cancelling cleanly on Escape without committing the draft.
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

    // Regression guard: snapping to real image keeps the optical screen mounted (never hides it)
    await page.getByRole('button', { name: '对焦实像' }).click();
    await expect(page.getByTestId('mode-a-screen-trigger')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('mode-a-screen-trigger')).toContainText('光屏：黑屏');

    // Verify new point-bulb source menu item works cleanly and returns to F-LED
    await page.getByRole('button', { name: /光源：/ }).click();
    await page.getByRole('button', { name: /点光源/ }).click();
    await expect(page.getByRole('button', { name: /光源：点光源/ })).toBeVisible();
    await page.getByRole('button', { name: /光源：点光源/ }).click();
    await page.getByRole('button', { name: /F-LED/ }).click();

    // Verify movable occlusion card preset activates cleanly and clears back to no occlusion
    await page.getByRole('button', { name: /遮挡/ }).click();
    await page.getByRole('button', { name: '挡板', exact: true }).click();
    await expect(page.getByRole('button', { name: /遮挡板/ })).toBeVisible();
    await page.getByRole('button', { name: /遮挡板/ }).click();
    await page.getByRole('button', { name: '无遮挡' }).click();

    // Toggle reversibility split-view and verify both panes render cleanly and exit cleanly
    await page.getByRole('button', { name: '物屏互换' }).click();
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(2);
    await page.getByRole('button', { name: '退出双联' }).click();
    await expect(page.getByTestId('convex-lens-3d-canvas')).toHaveCount(1);

    // Switch across all 5 decoupled optical scenario tabs cleanly under file://
    await page.getByRole('button', { name: '立体物的像' }).click();
    // Mode B precise input preserves 5-decimal precision for State-2 strict-sphere tolerance
    const modeBUInput = page.getByLabel('精确物距 (cm)');
    await modeBUInput.click();
    await modeBUInput.fill('20.44031');
    await modeBUInput.press('Enter');
    await expect(modeBUInput).toHaveValue('20.44031');
    await page.getByRole('button', { name: '眼观实像' }).click();
    await page.getByRole('button', { name: '眼睛与眼镜' }).click();
    await page.getByRole('button', { name: '厚透镜像差' }).click();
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

test('all electricity standalone lessons lock 16:9 letterbox/pillarbox without clipping across aspect ratios', async ({ page }) => {
  test.setTimeout(180_000);
  const electricityLessons = discoverOfflineLessons().filter((item) => item.topicLabel === '电学');
  expect(electricityLessons.length).toBe(5);

  const viewports = [
    { name: '4:3', width: 1024, height: 768 },
    { name: '21:9', width: 1920, height: 800 },
    { name: '150%-dpi-1080p', width: 1280, height: 720 },
  ] as const;

  for (const lesson of electricityLessons) {
    expect(existsSync(lesson.artifactPath)).toBe(true);
    const g = await offlineGuard(page);
    await page.goto(`file:///${lesson.artifactPath.replace(/\\/g, '/')}`);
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
