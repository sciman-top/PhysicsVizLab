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
 *   4. `deliverables/PhysicsVizLab合集/电学/直流电动机.html` (standalone 2.5D, zero Three.js/GLB)
 *   5. Zero duplicate `.html` files left in `deliverables/` root.
 */
const CATALOG_INDEX = resolve('deliverables/PhysicsVizLab合集/index.html');
const ARTIFACT_RHEOSTAT = resolve('deliverables/PhysicsVizLab合集/电学/滑动变阻器.html');
const ARTIFACT_JOULE = resolve('deliverables/PhysicsVizLab合集/电学/焦耳定律.html');
const ARTIFACT_MOTOR = resolve('deliverables/PhysicsVizLab合集/电学/直流电动机.html');
const REMOVED_BUNDLE = resolve('deliverables/PhysicsVizLab动画合集.html');

test.beforeAll(() => {
  execFileSync('node', ['tools/media/build-offline-html.mjs', '--matrix'], { stdio: 'inherit', timeout: 300_000 });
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
  const g = await offlineGuard(page);
  await page.goto(`file:///${CATALOG_INDEX.replace(/\\/g, '/')}`);

  const html = await page.content();
  expect(html).toContain('<meta name="renderer" content="webkit">');
  expect(html).toContain('<meta name="force-rendering" content="webkit">');

  await expect(page.locator('.card')).toHaveCount(3);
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

test('three standalone offline HTML deliverables run from file:// with zero external requests', async ({ page }) => {
  expect(existsSync(ARTIFACT_RHEOSTAT)).toBe(true);
  expect(readFileSync(ARTIFACT_RHEOSTAT, 'utf8')).not.toMatch(/=\s*["']https?:\/\//i);

  for (const no3dPath of [ARTIFACT_JOULE, ARTIFACT_MOTOR]) {
    const raw = readFileSync(no3dPath, 'utf8');
    expect(raw).not.toContain('WebGLRenderer');
    expect(raw).not.toContain('Rheostat_GLB');
  }

  // Standalone V3 Rheostat (in-repo same-source build, ADR-042 / T12)
  {
    const g = await offlineGuard(page);
    await page.goto(`file:///${ARTIFACT_RHEOSTAT.replace(/\\/g, '/')}`);
    await expect(page).toHaveTitle('滑动变阻器');
    await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
    await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();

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

    // On-demand scientific notes modal (ADR-047)
    await page.getByRole('button', { name: '原理说明' }).click();
    await expect(page.getByRole('dialog', { name: '原理与模型说明' })).toBeVisible();
    await expect(page.getByText(/小人分速是概念隐喻/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }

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

    // On-demand scientific notes modal (ADR-047, three-no-mix audit)
    await page.getByRole('button', { name: '原理说明' }).click();
    const jouleDialog = page.getByRole('dialog', { name: '原理与模型说明' });
    await expect(jouleDialog).toBeVisible();
    await expect(jouleDialog).toContainText('伪彩色热度编码');
    await expect(jouleDialog).toContainText('恒定固有频率');
    await expect(jouleDialog).toContainText('量子费米分布');
    await expect(jouleDialog).not.toContainText('热色温');
    await expect(jouleDialog).not.toContainText('相同热态');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }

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

    // Manual-swap button must stay compact inline without overflowing viewport
    await page.getByRole('button', { name: '手动换接' }).click();
    const barClipped = await page.locator('.standalone-bar').evaluate((el) => el.getBoundingClientRect().bottom - window.innerHeight);
    expect(barClipped).toBeLessThanOrEqual(0);

    // Live manual commutation preserves rotor angle (no teleportation back through t = 0)
    await page.getByRole('button', { name: '运行' }).click();
    await page.waitForTimeout(350);
    await page.getByRole('button', { name: '暂停' }).click();
    const motorCanvas = page.getByTestId('motor-canvas');
    const thetaBeforeSwap = Number(await motorCanvas.getAttribute('data-theta'));
    const currentBeforeSwap = Number(await motorCanvas.getAttribute('data-current-direction'));
    expect(Math.abs(thetaBeforeSwap - (-Math.PI / 2))).toBeGreaterThan(0.02);
    await page.locator('button.manual-swap').click();
    const thetaAfterSwap = Number(await motorCanvas.getAttribute('data-theta'));
    const currentAfterSwap = Number(await motorCanvas.getAttribute('data-current-direction'));
    expect(thetaAfterSwap).toBeCloseTo(thetaBeforeSwap, 5);
    expect(currentAfterSwap).toBe(-currentBeforeSwap);

    // On-demand scientific notes modal (ADR-047)
    await page.getByRole('button', { name: '原理说明' }).click();
    const motorDialog = page.getByRole('dialog', { name: '原理与模型说明' });
    await expect(motorDialog).toBeVisible();
    await expect(motorDialog).toContainText('换向器自动换向');
    await expect(motorDialog).toContainText('实时连续机电动力学');
    await expect(motorDialog).toContainText('定性箭头与教学参数');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    g.assertClean();
  }
});
