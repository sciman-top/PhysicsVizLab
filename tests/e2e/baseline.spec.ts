import { test, expect, type Locator, type Page } from '@playwright/test';

/**
 * Unified single-track multi-scene web E2E baseline (ADR-056 / P1-6).
 *
 * Verifies every auto-discovered physics lesson in the built `dist/` app with
 * all external network requests aborted (zero-CDN invariant).
 */
async function guard(page: Page) {
  const errors: string[] = [];
  const external: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  await page.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url());
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') {
      external.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  return {
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('3D rheostat loads by default with all six modes and zero external requests', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');

  await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
  for (const label of ['结构', '组装', '电流路径', '电阻变化', '等效', '四种接法']) {
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }
  await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();

  await page.getByRole('button', { name: '组装' }).click();
  await expect(page.getByText(/步骤 1/)).toBeVisible();
  g.assertClean();
});

test('Joule Drude 2D lesson updates P = I^2 R interactively', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳定律' }).click();

  await expect(page.getByTestId('joule-boundary-hint')).toBeVisible();
  const power = page.getByLabel('电热功率');
  await page.getByRole('slider', { name: '电流' }).fill('2');
  await page.getByRole('slider', { name: '电阻' }).fill('5');
  await expect(power).toContainText('20.0');

  await page.getByRole('slider', { name: '电流' }).fill('3');
  await expect(power).toContainText('45.0');
  g.assertClean();
});

test('3D DC motor lesson switches commutation modes and B/I/F layers cleanly', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '直流电动机' }).click();

  await expect(page.getByTestId('motor-phase-hint')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();

  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();
  await page.getByRole('button', { name: '暂停' }).click();

  await page.getByRole('button', { name: '无换向器', exact: true }).click();
  await page.getByRole('button', { name: '换接演示', exact: true }).click();
  await page.getByRole('button', { name: '有换向器', exact: true }).click();

  await page.getByLabel('反转磁极').check();
  await page.getByLabel('反转电源').check();
  g.assertClean();
});

test.describe('prefers-reduced-motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('drops the page entrance animation while the lesson stays usable', async ({ page }) => {
    const g = await guard(page);
    await page.goto('/?scene=joule');

    await expect(page.getByTestId('joule-boundary-hint')).toBeVisible();
    await expect(page.locator('.lesson-page')).toHaveCSS('animation-name', 'none');
    g.assertClean();
  });

  test('3D camera reset lands on the default view without a page error', async ({ page }) => {
    const g = await guard(page);
    await page.goto('/');
    await page.getByRole('button', { name: '直流电动机' }).click();

    await expect(page.getByTestId('motor-phase-hint')).toBeVisible();
    await page.getByRole('button', { name: '复位' }).click();
    await expect(page.getByTestId('motor-phase-hint')).toBeVisible();
    g.assertClean();
  });
});

test('page entrance animation still runs when motion is not restricted', async ({ page }) => {
  await page.goto('/?scene=joule');

  await expect(page.locator('.lesson-page')).toHaveCSS('animation-name', 'reveal');
});

test('catalog modal (Ctrl+K) searches scenes and watermark toggle persists across reloads', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');

  await page.getByRole('button', { name: '目录' }).click();
  await expect(page.getByRole('dialog', { name: '动画目录与快速检索' })).toBeVisible();
  await page.getByLabel('搜索动画').fill('焦耳');
  await expect(page.locator('.catalog-card')).toHaveCount(1);
  await page.locator('.catalog-card').first().click();
  await expect(page.getByLabel('电热功率')).toBeVisible();

  const watermark = page.getByTestId('watermark');
  await expect(watermark).toBeVisible();
  await expect(watermark).toContainText('广州番禺王耀强');
  await expect(watermark).toContainText('公众号:sciman逸居');
  await expect(watermark).toContainText('初中物理教研”Q群:323728546');

  const toggle = page.getByRole('checkbox', { name: '水印', exact: true });
  await toggle.uncheck();
  await expect(watermark).toBeHidden();

  await page.reload();
  await expect(page.getByTestId('watermark')).toBeHidden();
  await page.getByRole('checkbox', { name: '水印', exact: true }).check();
  await expect(page.getByTestId('watermark')).toBeVisible();
  g.assertClean();
});

test('principle dialog contains keyboard focus and restores its trigger', async ({ page }) => {
  await page.goto('/?scene=joule');
  const trigger = page.getByRole('button', { name: '原理说明' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '原理与模型说明' });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    // Native dialog may move focus to body at the wrap sentinel, but cannot focus background controls.
    expect(await page.evaluate(() => document.activeElement === document.body
      || !!document.activeElement?.closest('dialog'))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('URL query and hash presets reach target physics states without retired data controls', async ({ page }) => {
  test.setTimeout(120_000);
  const g = await guard(page);

  await page.goto('/?scene=joule&I=3&R=4');
  await expect(page.getByLabel('电热功率')).toContainText('36.0');

  await expect(page.getByTestId('record-data-btn')).toHaveCount(0);
  await page.getByRole('slider', { name: '电流' }).fill('4');
  await expect(page.getByLabel('电热功率')).toContainText('64.0');

  await page.goto('/?scene=rheostat&mode=path&conn=BC&p=0.25');
  await expect(page.getByTestId('rheostat-v3-lesson')).toHaveAttribute('data-v3-mode', 'path');

  await page.goto('/?scene=convex-lens&f=10&u=25&v=16.5&rays=1&cone=1');
  await expect(page.getByTestId('convex-lens-3d-canvas')).toBeVisible();
  const modeNav = page.getByRole('navigation', { name: '凸透镜成像教学模式' });
  await expect(modeNav.getByRole('button', { name: '凸透镜成像' })).toBeVisible();
  await modeNav.getByRole('button', { name: '立体物的像' }).click();
  await modeNav.getByRole('button', { name: '眼观实像' }).click();
  await modeNav.getByRole('button', { name: '眼睛与眼镜' }).click();
  await modeNav.getByRole('button', { name: '凸透镜成像' }).click();

  await page.goto('/?scene=thick-lens-aberrations&aberration=chromatic');
  const thickNav = page.getByRole('navigation', { name: '厚透镜像差导航' });
  await expect(thickNav.getByRole('button', { name: '色差' })).toHaveAttribute('aria-pressed', 'true');
  await thickNav.getByRole('button', { name: '球差' }).click();

  g.assertClean();
});

test('convex-lens Mode B keeps top-bar & bottom-bar anchor controls stationary across view, object and preset toggles', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/?scene=convex-lens');
  await expect(page.getByTestId('convex-lens-3d-canvas')).toBeVisible();

  const modeNav = page.getByRole('navigation', { name: '凸透镜成像教学模式' });
  await modeNav.getByRole('button', { name: '立体物的像' }).click();

  const bar = page.getByRole('region', { name: '凸透镜成像控制栏' });
  const measureAnchors = async () => {
    const bottomAnchors = await bar.evaluate((el) => {
      const out: Record<string, number> = {};
      for (const btn of el.querySelectorAll('button')) {
        const text = (btn.textContent ?? '').trim();
        const rect = btn.getBoundingClientRect();
        if (rect.width === 0) continue;
        if (text.includes('光路图') || text.includes('立体像')) out.viewToggle = rect.x;
        else if (text === '人眼') out.eyeToggle = rect.x;
        else if (text === '足球') out.sphere = rect.x;
        else if (text === '正方体') out.cube = rect.x;
        else if (text === '圆锥') out.cone = rect.x;
        else if (text.startsWith('f =')) out.focalBtn = rect.x;
      }
      return out;
    });
    return bottomAnchors;
  };

  const samples: Array<Record<string, number>> = [];
  samples.push(await measureAnchors());

  await bar.getByRole('button', { name: '正方形' }).click();
  samples.push(await measureAnchors());
  await bar.getByRole('button', { name: '等边三角形' }).click();
  samples.push(await measureAnchors());

  // Switch from 2D to 3D and sweep across all objects, sphere presets and eye-view toggle
  await bar.getByRole('button', { name: /2D 光路图/ }).click();
  samples.push(await measureAnchors());

  for (const objName of ['足球', '正方体', '圆锥', '足球'] as const) {
    await bar.getByRole('button', { name: objName, exact: true }).click();
    samples.push(await measureAnchors());
  }

  await bar.getByRole('button', { name: '人眼', exact: true }).click();
  samples.push(await measureAnchors());
  await bar.getByRole('button', { name: '人眼', exact: true }).click();
  samples.push(await measureAnchors());

  for (const key of ['viewToggle', 'eyeToggle', 'sphere', 'cube', 'cone'] as const) {
    const xs = samples.map((s) => s[key]).filter((v): v is number => typeof v === 'number');
    expect(xs.length, `expected samples for anchor "${key}"`).toBeGreaterThanOrEqual(2);
    expect(Math.max(...xs) - Math.min(...xs), `anchor "${key}" drifted horizontally`).toBeLessThanOrEqual(0.5);
  }

  g.assertClean();
});

test('Web precache opens a previously unvisited lesson after the network goes offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const worker = registration.active;
    if (!worker) throw new Error('worker not active');
    if (worker.state !== 'activated') {
      await new Promise<void>((resolve) => {
        worker.addEventListener('statechange', () => { if (worker.state === 'activated') resolve(); });
      });
    }
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }));
    }
  });
  // Installation must populate lazy lesson chunks and both GLBs before claiming offline readiness.
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();
    await page.getByRole('button', { name: '直流电动机', exact: true }).click();
    await expect(page.getByTestId('motor-canvas')).toHaveAttribute('data-render-evidence', 'drawn');
  } finally {
    await context.setOffline(false);
  }
});

test('parameter import rejects an entire invalid patch and applies valid presets consistently', async ({ page }) => {
  await page.goto('/?scene=joule&I=3&R=4');
  await expect(page.getByLabel('电热功率')).toContainText('36.0');
  await page.getByRole('button', { name: '参数预设', exact: true }).click();
  const json = page.getByRole('textbox', { name: '场景状态 JSON' });
  const preset = JSON.parse(await json.inputValue());
  await json.fill(JSON.stringify({ ...preset, state: { ...preset.state, currentA: 100, resistanceOhm: 8 } }));
  await page.getByRole('button', { name: '导入并应用' }).click();
  await expect(page.locator('.snapshot-status')).toContainText('导入失败');
  await expect(page.getByLabel('电热功率')).toContainText('36.0');
  await expect(page.getByRole('slider', { name: '电阻', exact: true })).toHaveValue('4');
  await json.fill(JSON.stringify({ ...preset, state: { ...preset.state, currentA: 2, resistanceOhm: 5 } }));
  await page.getByRole('button', { name: '导入并应用' }).click();
  await expect(page.getByLabel('电热功率')).toContainText('20.0');
});

test.describe('model load failure injection', () => {
test.use({ serviceWorkers: 'block' });
test('motor GLB load failure is visible and never reports ready', async ({ page }) => {
  await page.route('**/assets/dc-motor-*.glb', (route) => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: 'invalid GLB' }));
  await page.goto('/?scene=dc-motor');
  await expect(page.getByTestId('motor-canvas')).toHaveAttribute('data-render-evidence', 'error');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as {
    __physicsvizlab_director?: { getReadyStatus: (id: string) => { ready: boolean } };
  }).__physicsvizlab_director?.getReadyStatus('dc-motor').ready)).toBe(false);
});
});

test('solenoid ampere lesson anchors N/S poles to the physical ends across winding and camera flips', async ({ page }) => {
  // Two GLB-backed loads under software WebGL; keep well inside the per-test budget.
  test.setTimeout(150_000);
  const g = await guard(page);
  // Projected badges are positioned by the renderer with translate3d(x, y, 0) in stage px.
  const tagX = (tag: Locator) => tag.evaluate((el) => {
    const match = /translate3d\(([-\d.]+)px/.exec(el.style.transform);
    return match ? Number(match[1]) : Number.NaN;
  });

  // Case 1 (winding A, left +): S on the left end, N on the right end, field lines and compasses on.
  await page.goto('/?scene=solenoid-ampere&case=1&current=1&lines=1&compass=1&poles=1');
  const left = page.getByTestId('solenoid-tag-main-L');
  const right = page.getByTestId('solenoid-tag-main-R');
  // Badges are only projected once the GLB rigs exist, so visibility doubles as the ready signal.
  await expect(left).toBeVisible({ timeout: 60_000 });
  await expect(left).toHaveText('S');
  await expect(right).toHaveText('N');
  expect(await tagX(left)).toBeLessThan(await tagX(right));
  await expect(page.getByTestId('solenoid-boundary-hint')).toContainText('光点仅示方向');

  // Same battery, opposite winding: the poles swap ends.
  await page.getByLabel('选择绕线与电流组合').selectOption('2');
  await expect(left).toHaveText('N');
  await expect(right).toHaveText('S');

  // Orbiting to the back mirrors the screen positions but never the physical ends.
  await page.getByRole('button', { name: '背面', exact: true }).click();
  await expect.poll(async () => (await tagX(left)) - (await tagX(right)), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(left).toHaveText('N');
  await expect(right).toHaveText('S');

  // The top view exists so the overhead compass needle can be read from above.
  await page.getByRole('button', { name: '俯视', exact: true }).click();
  await expect(page.locator('canvas').first()).toBeVisible();

  // Dual comparison: same battery, opposite windings -> left rig S|N, right rig N|S.
  await page.goto('/?scene=solenoid-ampere&stage=compare-winding&poles=1');
  await expect(page.getByTestId('solenoid-tag-left-L')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('solenoid-tag-left-L')).toHaveText('S');
  await expect(page.getByTestId('solenoid-tag-left-R')).toHaveText('N');
  await expect(page.getByTestId('solenoid-tag-right-L')).toHaveText('N');
  await expect(page.getByTestId('solenoid-tag-right-R')).toHaveText('S');
  g.assertClean();
});

test('magnetic field lesson switches bar, horseshoe, and WMM2025 Earth scenes cleanly', async ({ page }) => {
  test.setTimeout(150_000);
  const g = await guard(page);
  await page.goto('/?scene=magnetic-field');

  await expect(page.locator('canvas').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('magnetic-phase-hint')).toBeVisible();
  await expect(page.getByTestId('wmm-readout')).toHaveCount(0);

  // Switch to horseshoe magnet
  await page.getByRole('button', { name: '蹄形磁体' }).click();
  await expect(page.getByTestId('magnetic-phase-hint')).toContainText('蹄形');

  // Switch to Earth geomagnetic scene and verify live WMM2025 readout appears
  await page.getByRole('button', { name: '地球磁场' }).click();
  await expect(page.getByTestId('wmm-readout')).toBeVisible();
  await expect(page.getByTestId('wmm-readout')).toContainText('WMM2025');

  // Verify keyboard reset shortcut (R) and principle notes dialog work without errors
  await page.keyboard.press('r');
  await page.getByRole('button', { name: '原理说明' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  g.assertClean();
});
