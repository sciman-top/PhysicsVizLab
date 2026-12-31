import { test, expect, type Locator, type Page } from '@playwright/test';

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

/**
 * Scans normalized (xFrac, yFrac) points inside a canvas until `cursor === 'grab'`,
 * proving the real WebGL raycaster/hit-test actually detects the interactive 3D object.
 */
async function findGrabPoint(
  page: Page,
  canvas: Locator,
  xFracs: number[],
  yFracs: number[],
): Promise<{ x: number; y: number } | null> {
  const box = await canvas.boundingBox();
  if (!box) return null;
  for (const yf of yFracs) {
    for (const xf of xFracs) {
      const px = box.x + box.width * xf;
      const py = box.y + box.height * yf;
      await page.mouse.move(px, py);
      const cursor = await canvas.evaluate((el) => (el as HTMLElement).style.cursor);
      if (cursor === 'grab') {
        return { x: px, y: py };
      }
    }
  }
  return null;
}

test('ConvexLens Mode A & Mode B: real mouse drag moves 3D objects and updates u', async ({ page }) => {
  const g = await guard(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?scene=convex-lens');

  const canvas = page.locator('canvas').first();
  await expect(canvas).toBeVisible();
  await page.waitForFunction(() => {
    const director = (
      window as unknown as {
        __physicsvizlab_director?: { has?: (id: string) => boolean };
      }
    ).__physicsvizlab_director;
    return Boolean(director?.has?.('convex-lens'));
  });

  const readObjectDistanceU = async () =>
    page.evaluate(() => {
      const director = (
        window as unknown as {
          __physicsvizlab_director?: { getState?: (id: string) => { objectDistanceCm?: number } | null };
        }
      ).__physicsvizlab_director;
      return Number(director?.getState?.('convex-lens')?.objectDistanceCm ?? Number.NaN);
    });

  // Wait for initial 3D frame render & scene readiness
  await page.waitForTimeout(400);

  // 1. Mode A: find the light source on the left half and drag it horizontally
  const initialU_A = await readObjectDistanceU();
  expect(Number.isFinite(initialU_A)).toBe(true);
  const grabA = await findGrabPoint(
    page,
    canvas,
    [0.22, 0.25, 0.28, 0.31, 0.34, 0.37, 0.40],
    [0.50, 0.46, 0.54, 0.42],
  );
  expect(grabA).not.toBeNull();
  await page.mouse.move(grabA!.x, grabA!.y);
  await page.mouse.down();
  await page.mouse.move(grabA!.x - 70, grabA!.y, { steps: 8 });
  await page.mouse.up();
  const afterU_A = await readObjectDistanceU();
  expect(Math.abs(afterU_A - initialU_A)).toBeGreaterThan(0.5);

  // 2. Switch to Mode B (默认 2D 光路图) and drag the green 2D shape horizontally
  await page.getByRole('button', { name: '立体物的像' }).click();
  await page.waitForTimeout(300);
  const initialU_B2D = await readObjectDistanceU();
  expect(Number.isFinite(initialU_B2D)).toBe(true);
  const box2D = await page.locator('canvas').first().boundingBox();
  expect(box2D).not.toBeNull();
  // Green circle center is at x = 0.45 * width - initialU_B2D * pxPerCm (offset slightly left, away from point P)
  const pxPerCm2D = Math.max(8, Math.min(box2D!.width / 94, box2D!.height / 46));
  const circleCenterX = box2D!.x + box2D!.width * 0.45 - initialU_B2D * pxPerCm2D;
  const grabX2D = circleCenterX - 14;
  await page.mouse.move(grabX2D, box2D!.y + box2D!.height * 0.52);
  await page.mouse.down();
  await page.mouse.move(grabX2D + 80, box2D!.y + box2D!.height * 0.52, { steps: 8 });
  await page.mouse.up();
  const afterU_B2D = await readObjectDistanceU();
  expect(Math.abs(afterU_B2D - initialU_B2D)).toBeGreaterThan(0.5);

  // 3. Switch to 3D 立体像 and verify the 3D object can be grabbed & dragged
  await page.getByRole('button', { name: /2D 光路图/ }).click();
  await page.waitForTimeout(600);
  const canvas3D = page.locator('canvas').first();
  await expect(canvas3D).toBeVisible();
  const initialU_B3D = await readObjectDistanceU();
  const grabB = await findGrabPoint(
    page,
    canvas3D,
    [0.24, 0.27, 0.30, 0.33, 0.36, 0.39, 0.42, 0.45],
    [0.48, 0.52, 0.44, 0.56],
  );
  expect(grabB).not.toBeNull();
  await page.mouse.move(grabB!.x, grabB!.y);
  await page.mouse.down();
  await page.mouse.move(grabB!.x - 75, grabB!.y, { steps: 8 });
  await page.mouse.up();
  const afterU_B3D = await readObjectDistanceU();
  expect(Math.abs(afterU_B3D - initialU_B3D)).toBeGreaterThan(0.5);

  g.assertClean();
});

test('Rheostat 3D: real mouse drag grabs slider proxy and updates resistance', async ({ page }) => {
  const g = await guard(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?scene=rheostat');

  await page.getByRole('button', { name: '电阻变化' }).click();
  const canvas = page.getByTestId('rheostat-v3-canvas');
  await expect(canvas).toBeVisible();
  // Wait for async GLB load and sliderHitProxy attachment
  await page.waitForTimeout(700);

  const grabR = await findGrabPoint(
    page,
    canvas,
    [0.40, 0.44, 0.48, 0.50, 0.52, 0.56, 0.60],
    [0.36, 0.40, 0.44, 0.48],
  );
  expect(grabR).not.toBeNull();

  const resistanceCard = page.getByTestId('rheostat-v3-lesson');
  const beforeText = await resistanceCard.innerText();
  await page.mouse.move(grabR!.x, grabR!.y);
  await page.mouse.down();
  await page.mouse.move(grabR!.x + 90, grabR!.y, { steps: 8 });
  await page.mouse.up();
  const afterText = await resistanceCard.innerText();
  expect(afterText).not.toEqual(beforeText);

  g.assertClean();
});
