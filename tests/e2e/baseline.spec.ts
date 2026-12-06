import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/**
 * Debug captures from e2e runs are pipeline by-products, not evidence: they are
 * written to the ignored `test-results/` area so a test run can never leave
 * unreviewed PNGs inside the tracked `evidence/` tree. Intentional evidence is
 * produced by the storyboard pipeline and reviewed through its own gates.
 */
const CAPTURE_ROOT = 'test-results/e2e-artifacts';

/** Collect page faults and fail on any external request (local-asset invariant). */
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
    errors,
    external,
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('native V3 rheostat loads by default with all six modes', async ({ page }, testInfo) => {
  const g = await guard(page);
  await page.goto('/');

  await expect(page.getByTestId('rheostat-v3-lesson')).toBeVisible();
  await expect(page.getByRole('button', { name: '结构' })).toBeVisible();
  await expect(page.getByRole('button', { name: '组装' })).toBeVisible();
  await expect(page.getByRole('button', { name: '电流路径' })).toBeVisible();
  await expect(page.getByRole('button', { name: '电阻变化' })).toBeVisible();
  await expect(page.getByRole('button', { name: '等效' })).toBeVisible();
  await expect(page.getByRole('button', { name: '四种接法' })).toBeVisible();
  await expect(page.getByTestId('rheostat-v3-canvas')).toBeVisible();

  await page.getByRole('button', { name: '组装' }).click();
  await expect(page.getByText(/步骤 1/)).toBeVisible();

  mkdirSync(`${CAPTURE_ROOT}/T03`, { recursive: true });
  await page.screenshot({ path: `${CAPTURE_ROOT}/T03/e2e-${testInfo.project.name}-initial.png`, fullPage: true });
  g.assertClean();
});

test('render-only stage loads real GLB in WebGL2 cleanly', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/?render=1&scene=rheostat');
  const host = page.getByTestId('webgl-panel');
  await expect(host).toHaveAttribute('data-renderer-backend', 'webgl2');
  await expect(host).toHaveAttribute('data-model-loaded', 'true');
  await expect(host).toHaveAttribute('data-model-name', 'Rheostat_GLB');
  await expect(host).toHaveAttribute('data-render-evidence', 'drawn');
  g.assertClean();
});

test('deterministic Joule scene is reachable from the animation workbench', async ({ page }, testInfo) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳热' }).click();
  await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();
  mkdirSync(`${CAPTURE_ROOT}/T01`, { recursive: true });
  for (const time of [0, 3, 6, 9, 12]) {
    await page.getByRole('slider', { name: '教学时间' }).fill(String(time));
    await page.screenshot({ path: `${CAPTURE_ROOT}/T01/joule-${testInfo.project.name}-t${time}.png`, fullPage: true });
  }
  // t = 12 s is the end of the three-phase programme: 1 A·2 Ω for 4 s,
  // 2 A·2 Ω for 4 s, 2 A·4 Ω for 4 s = 8 + 32 + 64 = 104 J.
  await expect(page.getByText('104.0 J', { exact: true }).first()).toBeVisible();
  g.assertClean();
});

/**
 * docs/01 F05: pause / resume / seek must rebuild the same state at the same
 * teaching instant. This asserts it in the real built artifact, not just in the
 * unit tests, because the previous per-scene rAF/interval loops satisfied the
 * unit tests while drifting in the browser.
 */
test('teaching clock rebuilds the same state after pause, resume and seek', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳热' }).click();
  await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();

  const timeSlider = page.getByRole('slider', { name: '教学时间' });
  const energy = page.locator('.state-facts div').filter({ hasText: '焦耳热' }).locator('dd');
  const timeValue = page.locator('.state-facts div').filter({ hasText: '时间' }).locator('dd');

  await timeSlider.fill('6');
  await expect(timeValue).toHaveText('6.0 s');
  const atSix = await energy.innerText();

  // play, pause, step, jump away, come back
  await page.getByRole('button', { name: '播放' }).click();
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: '暂停' }).click();
  await page.getByRole('button', { name: '单步 +0.5 s' }).click();
  await timeSlider.fill('11');
  await timeSlider.fill('6');

  await expect(timeValue).toHaveText('6.0 s');
  await expect(energy).toHaveText(atSix);
  g.assertClean();
});

/**
 * F02: the physical model must be parameterised in the UI, not only in the pure
 * function. Before this test the lesson hard-coded I = 1 A / R = 2 ohm, so the
 * "same time, more resistance" control students need did not exist.
 *
 * The sliders are now an *override* of the film programme (docs/02: one
 * implementation of the law). Touching one pins the current pair so a
 * comparison frame holds an input fixed; that is what makes these ratios
 * observable in a single frame.
 */
test('Joule scene exposes current and resistance as real physics inputs', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳热' }).click();
  const joules = page.locator('.state-facts div').filter({ hasText: '焦耳热' }).locator('dd');
  const timeSlider = page.getByRole('slider', { name: '教学时间' });

  // Pin a clean baseline first. Touching either slider pins the *other* one to
  // the programme's current value, so set R before I to land on 1 A · 2 Ω.
  await timeSlider.fill('10');
  await page.getByRole('slider', { name: '电阻' }).fill('2');
  await page.getByRole('slider', { name: '电流' }).fill('1');
  await expect(joules).toHaveText('20.0 J');

  // Q = I²Rt doubles with R at fixed I and t: 2 -> 4 ohm doubles 20 J to 40 J.
  await page.getByRole('slider', { name: '电阻' }).fill('4');
  await expect(joules).toHaveText('40.0 J');

  // Tripling I multiplies Q by 9: 1 -> 3 A at R = 4 ohm, t = 10 s gives 360 J.
  await page.getByRole('slider', { name: '电流' }).fill('3');
  await expect(joules).toHaveText('360.0 J');

  // Handing the stage back to the programme must restore the film's own values,
  // otherwise a pinned comparison silently contaminates the delivered shot.
  // At t = 10 s the programme has released 8 J (1 A·2 Ω, 0–4 s) + 32 J
  // (2 A·2 Ω, 4–8 s) + P·Δt = (2 A)²×4 Ω × 2 s = 32 J (8–10 s) = 72 J.
  await page.getByRole('button', { name: '恢复成片参数程序' }).click();
  await expect(joules).toHaveText('72.0 J');
  g.assertClean();
});

test('DC motor preserves manual switching and B/I/F layers', async ({ page }, testInfo) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '直流电动机' }).click();
  await expect(page.getByRole('heading', { name: '直流电动机：电流在磁场中受到力' })).toBeVisible();
  const motor = page.getByTestId('motor-canvas');
  await expect(motor).toBeVisible();
  await expect(motor).toHaveAttribute('data-mode', 'commutator');

  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('button', { name: '暂停' })).toBeVisible();
  await page.getByRole('button', { name: '暂停' }).click();
  await page.getByRole('button', { name: '换接演示', exact: true }).click();
  await expect(motor).toHaveAttribute('data-mode', 'manual_swap');
  const beforeSwap = Number(await motor.getAttribute('data-current-direction'));
  await page.getByRole('button', { name: '手动换接：改变电流方向' }).click();
  const afterSwap = Number(await motor.getAttribute('data-current-direction'));
  expect(afterSwap).toBe(-beforeSwap);

  // Leaving manual-swap mode must clear its latched state before the next
  // storyboard frame or interactive comparison is rendered.
  await page.getByRole('button', { name: '有换向器', exact: true }).click();
  await expect(motor).toHaveAttribute('data-mode', 'commutator');
  await expect(motor).toHaveAttribute('data-manual-swap', 'false');

  await page.getByLabel('显示 B').uncheck();
  await page.getByLabel('显示 I').uncheck();
  await page.getByLabel('显示 F').uncheck();
  await page.getByLabel('反转磁极').check();
  await page.getByLabel('反转电源').check();
  mkdirSync(`${CAPTURE_ROOT}/T05`, { recursive: true });
  await page.screenshot({ path: `${CAPTURE_ROOT}/T05/motor-${testInfo.project.name}.png`, fullPage: true });
  g.assertClean();
});

test('built artifact issues zero external requests across load and reload', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: '结构' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '结构' })).toBeVisible();
  for (let cycle = 0; cycle < 3; cycle += 1) {
    await page.getByRole('button', { name: '焦耳热' }).click();
    await expect(page.getByRole('heading', { name: '电流热效应：热量由什么决定？' })).toBeVisible();
    await page.getByRole('button', { name: '滑动变阻器' }).click();
    await expect(page.getByRole('button', { name: '结构' })).toBeVisible();
  }
  g.assertClean();
});

test('canonical render stage is exact 16:9 and contains no workbench controls', async ({ page }) => {
  const g = await guard(page);
  // 1280×720 is the review size; 1920×1080 is the production capture size the
  // keyframe and media gates use, so both must be pixel-exact.
  for (const [captureWidth, captureHeight] of [[1280, 720], [1920, 1080]] as const) {
    for (const scene of ['rheostat', 'joule', 'dc-motor']) {
      await page.goto(`/?render=1&scene=${scene}&captureWidth=${captureWidth}&captureHeight=${captureHeight}`);
      const stage = page.getByTestId('stage-frame');
      await expect(stage).toBeVisible();
      await expect(stage).toHaveAttribute('data-stage-contract', '16:9');
      await expect(page.locator('.topbar')).toHaveCount(0);
      await expect(stage.locator('button')).toHaveCount(0);
      const box = await stage.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.width).toBeCloseTo(captureWidth, 0);
      expect(box?.height).toBeCloseTo(captureHeight, 0);
    }
  }
  await page.goto('/?render=1&scene=motor');
  await expect(page.getByRole('alert')).toContainText('Unknown scene');
  await expect(page.getByTestId('stage-frame')).toHaveCount(0);
  g.assertClean();
});

/**
 * docs/01「水印」: three author-written lines, shown by default, toggleable,
 * shared across topics. The exact glyphs are asserted so no future edit can
 * silently rewrite the author's content.
 */
test('watermark shows the three authored lines and can be toggled', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/');
  await page.getByRole('button', { name: '焦耳热' }).click();
  const watermark = page.getByTestId('watermark');
  await expect(watermark).toBeVisible();
  await expect(watermark).toContainText('广州番禺王耀强');
  await expect(watermark).toContainText('公众号:sciman逸居');
  await expect(watermark).toContainText('初中物理教研”Q群:323728546');

  // Role-scoped: `getByLabel('水印')` also matches the <aside aria-label="课程水印">.
  const toggle = page.getByRole('checkbox', { name: '水印', exact: true });
  await toggle.uncheck();
  await expect(watermark).toBeHidden();

  // Preference is shared across topics and survives a reload.
  await page.getByRole('button', { name: '直流电动机' }).click();
  await expect(page.getByTestId('watermark')).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: '焦耳热' }).click();
  await expect(page.getByTestId('watermark')).toBeHidden();

  await page.getByRole('checkbox', { name: '水印', exact: true }).check();
  await expect(page.getByTestId('watermark')).toBeVisible();
  g.assertClean();
});
