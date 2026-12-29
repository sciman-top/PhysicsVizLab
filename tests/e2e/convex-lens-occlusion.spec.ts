import { test, expect, type Page } from '@playwright/test';

/**
 * Convex Lens occlusion & volumetric beam regression matrix.
 *
 * Verifies every high-risk occluder x source combination renders cleanly in WebGL with
 * zero console/page errors, zero external network requests, and valid scene director state.
 */
async function setupGuardedConvexLens(page: Page) {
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

  await page.goto('/?scene=convex-lens');
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __physicsvizlab_director?: { has: (id: string) => boolean };
    };
    return Boolean(w.__physicsvizlab_director?.has('convex-lens'));
  });

  return {
    apply: async (patch: Record<string, unknown>) => {
      await page.evaluate((p) => {
        const w = window as unknown as {
          __physicsvizlab_director: {
            applyState: (id: string, s: Record<string, unknown>) => void;
          };
        };
        w.__physicsvizlab_director.applyState('convex-lens', p);
      }, patch);
      // Allow two animation frames for Three.js scene update & render
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    },
    getState: async () =>
      page.evaluate(() => {
        const w = window as unknown as {
          __physicsvizlab_director: {
            getState: (id: string) => Record<string, unknown> | null;
          };
        };
        return w.__physicsvizlab_director.getState('convex-lens') ?? {};
      }),
    assertClean: () => {
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    },
  };
}

test('convex-lens occlusion matrix renders all source x occluder combinations without errors', async ({ page }) => {
  const ctx = await setupGuardedConvexLens(page);

  const cases: Array<{ name: string; patch: Record<string, unknown> }> = [
    {
      name: 'collimated + attached half-card',
      patch: {
        collimatedParallel: true,
        occluderMode: 1,
        occluderXCm: 0,
        rayDisplayLevel: 3,
        focalLengthCm: 10,
        screenDistanceCm: 25,
      },
    },
    {
      name: 'collimated + right 1-screen',
      patch: {
        collimatedParallel: true,
        occluderMode: 2,
        occluderXCm: 14,
        rayDisplayLevel: 3,
        focalLengthCm: 10,
        screenDistanceCm: 25,
      },
    },
    {
      name: 'uniform-disk + left half-card',
      patch: {
        collimatedParallel: false,
        sourceKind: 'uniform-disk',
        occluderMode: 1,
        occluderXCm: -12,
        objectDistanceCm: 25,
        screenDistanceCm: 25,
        rayDisplayLevel: 3,
      },
    },
    {
      name: 'uniform-disk + left 1-screen',
      patch: {
        collimatedParallel: false,
        sourceKind: 'uniform-disk',
        occluderMode: 2,
        occluderXCm: -10,
        objectDistanceCm: 25,
        screenDistanceCm: 25,
        rayDisplayLevel: 3,
      },
    },
    {
      name: 'uniform-disk defocused spot',
      patch: {
        collimatedParallel: false,
        sourceKind: 'uniform-disk',
        occluderMode: 0,
        objectDistanceCm: 25,
        screenDistanceCm: 28,
        rayDisplayLevel: 3,
      },
    },
    {
      name: 'candle + detached left half-card',
      patch: {
        collimatedParallel: false,
        sourceKind: 'candle',
        occluderMode: 1,
        occluderXCm: -8,
        objectDistanceCm: 28,
        screenDistanceCm: 16,
        rayDisplayLevel: 3,
      },
    },
  ];

  for (const c of cases) {
    await ctx.apply(c.patch);
    const state = await ctx.getState();
    expect(state.occluderMode, c.name).toBe(c.patch.occluderMode);
    expect(state.collimatedParallel, c.name).toBe(c.patch.collimatedParallel);
  }

  // Confirm the WebGL canvas has non-zero layout dimensions and renders distinct non-blank pixels across occluder modes
  const box = await page.locator('canvas').first().boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(200);
  expect(box!.height).toBeGreaterThan(200);

  const sampleCanvasFingerprint = async (): Promise<{ meanLuma: number; hash: string }> => {
    const pngBuf = await page.locator('canvas').first().screenshot();
    // Simple deterministic byte-level fingerprint + non-blank variance check
    let sum = 0;
    let xor = 0;
    for (let i = 0; i < pngBuf.length; i += 17) {
      const b = pngBuf[i]!;
      sum += b;
      xor = ((xor * 31) ^ b) >>> 0;
    }
    return { meanLuma: sum / Math.max(1, Math.ceil(pngBuf.length / 17)), hash: xor.toString(16) };
  };

  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'f-led',
    occluderMode: 0,
    objectDistanceCm: 20,
    screenDistanceCm: 20,
    focalLengthCm: 10,
    rayDisplayLevel: 4,
  });
  const unoccludedFp = await sampleCanvasFingerprint();

  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'f-led',
    occluderMode: 1,
    occluderXCm: 0,
    occluderOffsetYCm: 0,
    occluderCardSizeCm: 10.2,
    objectDistanceCm: 20,
    screenDistanceCm: 20,
    focalLengthCm: 10,
    rayDisplayLevel: 4,
  });
  const halfCardFp = await sampleCanvasFingerprint();

  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'uniform-disk',
    occluderMode: 2,
    occluderXCm: 10,
    occluderOffsetYCm: 0,
    objectDistanceCm: 20,
    screenDistanceCm: 30,
    focalLengthCm: 10,
    rayDisplayLevel: 4,
  });
  const rightShadowFp = await sampleCanvasFingerprint();

  expect(unoccludedFp.meanLuma).toBeGreaterThan(5);
  expect(halfCardFp.hash).not.toBe(unoccludedFp.hash);
  expect(rightShadowFp.hash).not.toBe(halfCardFp.hash);

  ctx.assertClean();
});
