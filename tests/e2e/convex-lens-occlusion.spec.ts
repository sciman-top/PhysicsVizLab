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
    const text = message.text();
    if (message.type() === 'error') {
      errors.push(`console.error: ${text}`);
    } else if (
      message.type() === 'warning' &&
      /THREE\.WebGLProgram|Shader Error|GL_INVALID|INVALID_OPERATION|CONTEXT_LOST/i.test(text)
    ) {
      errors.push(`console.warn(webgl): ${text}`);
    }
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
  test.setTimeout(120_000);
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
    const pngBuf = await page.screenshot({ clip: box!, animations: 'disabled' });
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

test('convex-lens cross-mode closure, eye-mode orbit contract & render-loop candle probe scan', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  // Disable continuous background candle flicker so SwiftShader CPU rendering does not starve pointer/click checks
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const ctx = await setupGuardedConvexLens(page);

  const sampleCanvasHash = async (): Promise<string> => {
    const box = await page.locator('canvas').first().boundingBox();
    expect(box).not.toBeNull();
    // Clip to central 3D viewport ROI to avoid top/bottom floating DOM pills causing false-positive hash diffs
    const pngBuf = await page.screenshot({
      clip: {
        x: box!.x + box!.width * 0.15,
        y: box!.y + box!.height * 0.2,
        width: box!.width * 0.7,
        height: box!.height * 0.6,
      },
      animations: 'disabled',
    });
    let xor = 0;
    for (let i = 0; i < pngBuf.length; i += 17) {
      xor = ((xor * 31) ^ pngBuf[i]!) >>> 0;
    }
    return xor.toString(16);
  };

  const modeNav = page.getByRole('navigation', { name: '凸透镜成像教学模式' });

  // 1. Cross-mode state transition closure: Mode A -> 眼睛与眼镜 -> 眼观实像 -> 立体物的像 -> Mode A
  for (const label of ['眼睛与眼镜', '眼观实像', '立体物的像'] as const) {
    const tab = modeNav.getByRole('button', { name: label, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('canvas').first()).toBeVisible();
    await page.waitForTimeout(250);

    // 2. OrbitControls contract in 眼观实像 (guards against invisible dragHitbox blocking rotation)
    if (label === '眼观实像') {
      const canvas = page.locator('canvas').first();
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      const beforeOrbitHash = await sampleCanvasHash();
      const startX = box!.x + box!.width * 0.18;
      const startY = box!.y + box!.height * 0.25;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX + 140, startY + 50, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(250);
      const afterOrbitHash = await sampleCanvasHash();
      expect(afterOrbitHash).not.toBe(beforeOrbitHash);
    }
  }

  // Return to Mode A and verify render-loop candle probe auto-scan runs cleanly
  const modeATab = modeNav.getByRole('button', { name: '凸透镜成像', exact: true });
  await modeATab.click();
  await expect(modeATab).toHaveAttribute('aria-pressed', 'true');
  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'candle',
    occluderMode: 0,
    objectDistanceCm: 30,
    screenDistanceCm: 15,
    focalLengthCm: 10,
  });

  const probeToggle = page.getByRole('button', { name: /移动火焰的发光点/ });
  await probeToggle.click();
  const scanBtn = page.getByRole('button', { name: '▶ 自动扫描' });
  await expect(scanBtn).toBeVisible();
  const beforeScanHash = await sampleCanvasHash();
  await scanBtn.click();
  await expect(page.getByRole('button', { name: '⏸ 暂停扫描' })).toBeVisible();
  await page.waitForTimeout(350);
  const afterScanHash = await sampleCanvasHash();
  expect(afterScanHash).not.toBe(beforeScanHash);
  await page.getByRole('button', { name: '⏸ 暂停扫描' }).click();
  await expect(page.getByRole('button', { name: '▶ 自动扫描' })).toBeVisible();

  ctx.assertClean();
});

interface RoiPixelStats {
  meanLuma: number;
  maxLuma: number;
  crimsonMeanRed: number;
  crimsonRedExcess: number;
  crimsonCount: number;
  crimsonUpperCount: number;
  crimsonLowerCount: number;
  brightCount: number;
  darkCount: number;
}

/**
 * Decodes a Playwright PNG screenshot inside the browser via native createImageBitmap + 2D canvas
 * and computes optical RGB / luminance / orientation statistics inside a normalized [x0,y0,x1,y1] ROI.
 */
async function analyzeCanvasRoi(
  page: Page,
  pngBuf: Buffer,
  roi: { x0: number; y0: number; x1: number; y1: number },
): Promise<RoiPixelStats> {
  const b64 = pngBuf.toString('base64');
  return page.evaluate(
    async ({ base64, r }) => {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const c = document.createElement('canvas');
      c.width = bitmap.width;
      c.height = bitmap.height;
      const g = c.getContext('2d')!;
      g.drawImage(bitmap, 0, 0);
      bitmap.close();

      const px0 = Math.max(0, Math.floor(r.x0 * c.width));
      const py0 = Math.max(0, Math.floor(r.y0 * c.height));
      const px1 = Math.min(c.width, Math.ceil(r.x1 * c.width));
      const py1 = Math.min(c.height, Math.ceil(r.y1 * c.height));
      const w = Math.max(1, px1 - px0);
      const h = Math.max(1, py1 - py0);
      const midY = Math.floor(h * 0.5);
      const data = g.getImageData(px0, py0, w, h).data;

      let lumaSum = 0;
      let crimsonRedSum = 0;
      let crimsonRedExcess = 0;
      let maxLuma = 0;
      let crimsonCount = 0;
      let crimsonUpperCount = 0;
      let crimsonLowerCount = 0;
      let brightCount = 0;
      let darkCount = 0;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          const R = data[idx]!;
          const G = data[idx + 1]!;
          const B = data[idx + 2]!;
          const luma = 0.2126 * R + 0.7152 * G + 0.0722 * B;
          lumaSum += luma;
          if (luma > maxLuma) maxLuma = luma;
          if (luma > 155) brightCount++;
          if (luma < 55) darkCount++;
          if (R > 85 && R > G * 1.65 && R > B * 1.65) {
            crimsonCount++;
            crimsonRedSum += R;
            crimsonRedExcess += R - Math.max(G, B);
            if (y < midY) crimsonUpperCount++;
            else crimsonLowerCount++;
          }
        }
      }

      return {
        meanLuma: lumaSum / (w * h),
        maxLuma,
        crimsonMeanRed: crimsonCount > 0 ? crimsonRedSum / crimsonCount : 0,
        crimsonRedExcess,
        crimsonCount,
        crimsonUpperCount,
        crimsonLowerCount,
        brightCount,
        darkCount,
      };
    },
    { base64: b64, r: roi },
  );
}

test('convex-lens through-lens WebGL optical invariants (orientation flip, collimated glare, backlit 1-screen & real/virtual silhouettes)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const ctx = await setupGuardedConvexLens(page);

  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();

  // Remove the physical screen via the classroom UI menu so the convex lens aperture is unobstructed
  await page.locator('[data-testid="mode-a-screen-trigger"]').click();
  await page.locator('[data-menu-id="screen"] button').nth(1).click();
  await page.waitForTimeout(200);

  const setPose = async (pos: [number, number, number], target: [number, number, number]) => {
    const applied = await page.evaluate(
      ({ p, t }) => {
        const w = window as unknown as {
          __physicsvizlab_director?: {
            setCameraPose: (
              id: string,
              pos: [number, number, number],
              target: [number, number, number],
              smooth?: boolean,
            ) => boolean;
          };
        };
        return w.__physicsvizlab_director?.setCameraPose('convex-lens', p, t, false) ?? false;
      },
      { p: pos, t: target },
    );
    expect(applied, 'setCameraPose must be registered on convex-lens director').toBe(true);
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
  };

  // Place camera strictly on the optical axis (+X) looking dead center through the convex lens (0,0,0),
  // so the optical axis splits canvas Y = 0.50 with exact vertical symmetry.
  await setPose([36, 0, 0], [0, 0, 0]);

  const lensCenterRoi = { x0: 0.36, y0: 0.25, x1: 0.64, y1: 0.75 };

  // 1. Virtual image (u = 6 < f = 10): upright magnified F-LED -> 18/23 chips sit in UPPER half
  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'f-led',
    focalLengthCm: 10,
    objectDistanceCm: 6,
    occluderMode: 0,
    rayDisplayLevel: 0,
  });
  const virtualBuf = await canvas.screenshot({ animations: 'disabled' });
  const virtualStats = await analyzeCanvasRoi(page, virtualBuf, lensCenterRoi);
  expect(virtualStats.crimsonCount, 'virtual F-LED must visibly glow crimson inside lens aperture').toBeGreaterThan(25);
  expect(
    virtualStats.crimsonUpperCount,
    'upright virtual F-LED must have more crimson chips in upper half than lower half',
  ).toBeGreaterThan(virtualStats.crimsonLowerCount * 1.4);

  // 2. Real image beyond near point (u = 25 -> v = 16.67, eye at x = 36 > v + 10 cm): inverted F-LED -> flips to LOWER half
  await ctx.apply({ objectDistanceCm: 25 });
  const realBuf = await canvas.screenshot({ animations: 'disabled' });
  const realStats = await analyzeCanvasRoi(page, realBuf, lensCenterRoi);
  expect(realStats.crimsonCount, 'inverted real F-LED must visibly glow crimson inside lens aperture').toBeGreaterThan(15);
  expect(
    realStats.crimsonLowerCount,
    'inverted real F-LED must flip crimson chip majority into lower half',
  ).toBeGreaterThan(realStats.crimsonUpperCount * 1.3);

  // 3. Real-image blind plane (u = 20 -> v = 20, eye right at x = 20): full-aperture bright crimson flood (zero backface blackout!)
  await ctx.apply({ objectDistanceCm: 20 });
  await setPose([20.0, 0, 0], [0, 0, 0]);
  const blindBuf = await canvas.screenshot({ animations: 'disabled' });
  const blindStats = await analyzeCanvasRoi(page, blindBuf, { x0: 0.42, y0: 0.36, x1: 0.58, y1: 0.64 });
  expect(blindStats.crimsonCount, 'real-image blind plane D==v must flood lens aperture brightly instead of blacking out').toBeGreaterThan(200);

  // 4. Collimated parallel beam: bright focal glare spot visible inside lens exit cone
  await setPose([28, 0, 0], [0, 0, 0]);
  await ctx.apply({
    collimatedParallel: true,
    occluderMode: 0,
    focalLengthCm: 10,
    rayDisplayLevel: 0,
  });
  const collimatedBuf = await canvas.screenshot({ animations: 'disabled' });
  const collimatedStats = await analyzeCanvasRoi(page, collimatedBuf, {
    x0: 0.42,
    y0: 0.36,
    x1: 0.58,
    y1: 0.64,
  });
  expect(collimatedStats.maxLuma, 'collimated parallel beam must render bright focal glare').toBeGreaterThan(165);

  // 5. Backlit 1-shape screen inside focal length (u_occ = 6 < f = 10 -> upright magnified virtual silhouette through lens)
  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'uniform-disk',
    objectDistanceCm: 25,
    focalLengthCm: 10,
    occluderMode: 2,
    occluderXCm: -6,
    rayDisplayLevel: 0,
  });
  const backlitOneBuf = await canvas.screenshot({ animations: 'disabled' });
  const backlitOneStats = await analyzeCanvasRoi(page, backlitOneBuf, lensCenterRoi);
  expect(backlitOneStats.brightCount, 'backlit 1-shape virtual silhouette must transmit bright white aperture').toBeGreaterThan(100);
  expect(backlitOneStats.darkCount, 'backlit 1-shape virtual silhouette must show dark opaque "1" stroke').toBeGreaterThan(40);

  // 6. Real vs. Virtual 3D aerial silhouette visual contrast (deterministic side-2d camera)
  await setPose([0, 0, 62], [0, 0, 0]);
  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'uniform-disk',
    objectDistanceCm: 25,
    focalLengthCm: 10,
    occluderMode: 2,
    occluderXCm: -20,
    rayDisplayLevel: 0,
  });
  const silBtn = page.getByRole('button', { name: '空中剪影' });
  if ((await silBtn.getAttribute('aria-pressed')) !== 'true') {
    await silBtn.click();
    await page.waitForTimeout(200);
  }
  const realSilBuf = await canvas.screenshot({ animations: 'disabled' });
  // Real silhouette sits on the right side (+20 cm); virtual silhouette sits on the left side (-15 cm)
  const realSilStats = await analyzeCanvasRoi(page, realSilBuf, { x0: 0.56, y0: 0.30, x1: 0.80, y1: 0.70 });

  await ctx.apply({ occluderXCm: -6 });
  const virtualSilBuf = await canvas.screenshot({ animations: 'disabled' });
  const virtualSilStats = await analyzeCanvasRoi(page, virtualSilBuf, { x0: 0.20, y0: 0.30, x1: 0.44, y1: 0.70 });

  expect(realSilStats.maxLuma, 'real 3D silhouette must render visibly brighter than dark background').toBeGreaterThan(120);
  expect(virtualSilStats.maxLuma, 'virtual 3D silhouette must remain clearly visible').toBeGreaterThan(60);
  expect(
    realSilStats.brightCount,
    'opaque real silhouette must have more high-luma pixels than airy translucent virtual silhouette',
  ).toBeGreaterThan(virtualSilStats.brightCount);

  ctx.assertClean();
});

test('convex-lens Mode A screen projection, Mode C eye-viewing (3D+2D), and Mode B 3D refraction WebGL pixel invariants', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const ctx = await setupGuardedConvexLens(page);

  const setPose = async (pos: [number, number, number], target: [number, number, number]) => {
    const applied = await page.evaluate(
      ({ p, t }) => {
        const w = window as unknown as {
          __physicsvizlab_director?: {
            setCameraPose: (
              id: string,
              pos: [number, number, number],
              target: [number, number, number],
              smooth?: boolean,
            ) => boolean;
          };
        };
        return w.__physicsvizlab_director?.setCameraPose('convex-lens', p, t, false) ?? false;
      },
      { p: pos, t: target },
    );
    expect(applied, 'setCameraPose must be registered').toBe(true);
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
  };

  const centerRoi = { x0: 0.34, y0: 0.24, x1: 0.66, y1: 0.76 };

  // === PART 1: Mode A Optical Screen Projection Invariants ===
  // Place camera past +F (x=10) at x=11.2 looking straight at the screen front face (x=18.33) with zero beacons in front
  await ctx.apply({
    collimatedParallel: false,
    sourceKind: 'f-led',
    focalLengthCm: 10,
    objectDistanceCm: 22,
    screenDistanceCm: 18.33,
    screenMaterial: 'black-matte',
    occluderMode: 0,
    rayDisplayLevel: 0,
  });
  await setPose([11.2, 0, 0], [18.33, 0, 0]);
  const canvasA = page.locator('canvas').first();
  const fullScreenBuf = await canvasA.screenshot({ animations: 'disabled' });
  const fullScreenStats = await analyzeCanvasRoi(page, fullScreenBuf, centerRoi);
  expect(fullScreenStats.crimsonCount, 'focused F-LED real image must project crimson onto optical screen').toBeGreaterThan(200);
  expect(
    fullScreenStats.crimsonLowerCount,
    'inverted F-LED on optical screen must have crimson majority in lower half',
  ).toBeGreaterThan(fullScreenStats.crimsonUpperCount * 1.3);

  // Half-lens attached baffle: image stays COMPLETE in both upper & lower halves, while brightness dims noticeably
  await ctx.apply({ occluderMode: 1, occluderXCm: 0 });
  const halfScreenBuf = await canvasA.screenshot({ animations: 'disabled' });
  const halfScreenStats = await analyzeCanvasRoi(page, halfScreenBuf, centerRoi);
  expect(halfScreenStats.crimsonUpperCount, 'half-lens occluded screen image must keep upper part intact').toBeGreaterThan(60);
  expect(halfScreenStats.crimsonLowerCount, 'half-lens occluded screen image must keep lower part intact').toBeGreaterThan(140);
  expect(
    halfScreenStats.crimsonMeanRed,
    'half-lens attached baffle must measurably dim F-LED crimson brightness compared to unobstructed lens',
  ).toBeLessThan(fullScreenStats.crimsonMeanRed * 0.85);

  // Backlit 1-shape screen sharp real silhouette on screen (u_occ = 20 -> v_occ = 20)
  await ctx.apply({
    sourceKind: 'uniform-disk',
    objectDistanceCm: 25,
    focalLengthCm: 10,
    occluderMode: 2,
    occluderXCm: -20,
    screenDistanceCm: 20,
    rayDisplayLevel: 0,
  });
  await setPose([10.5, 0, 5], [20, 0, 0]);
  const oneScreenBuf = await canvasA.screenshot({ animations: 'disabled' });
  const oneScreenStats = await analyzeCanvasRoi(page, oneScreenBuf, centerRoi);
  expect(oneScreenStats.brightCount, 'backlit 1-shape real silhouette on screen must illuminate circular window').toBeGreaterThan(150);
  expect(oneScreenStats.darkCount, 'backlit 1-shape real silhouette on screen must project crisp dark "1"').toBeGreaterThan(40);

  // === PART 2: Mode C 眼观实像 (Wang Yaoqiang Figs. 7–9) 3D + 2D Consistency ===
  const modeNav = page.getByRole('navigation', { name: '凸透镜成像教学模式' });
  await modeNav.getByRole('button', { name: '眼观实像', exact: true }).click();
  await page.waitForTimeout(300);

  // Hide 3D text labels so floating sprites never overlap the lens aperture ROI
  const labelsBtn = page.getByRole('button', { name: '标注', exact: true });
  if ((await labelsBtn.getAttribute('aria-pressed')) === 'true') {
    await labelsBtn.click();
    await page.waitForTimeout(150);
  }

  const selectEyePreset = async (shortLabel: string) => {
    await page.getByRole('button', { name: '典型情景 ▾' }).click();
    await page.locator('[data-menu-id="eye-preset"]').getByRole('button', { name: shortLabel }).click();
    await page.waitForTimeout(220);
  };

  // 2a. Eye behind real image (eyeX = 36 > v = 20): 2D card says 清晰倒立 + 3D lens shows inverted crimson F
  await selectEyePreset('像后看实像（清晰倒立）');
  await expect(page.getByText('大脑视觉（倒立像）')).toBeVisible();
  await expect(page.getByText(/清晰倒立/).first()).toBeVisible();
  await setPose([34, 0, 0], [0, 0, 0]);
  const canvasC = page.locator('canvas').first();
  const eyeInvertedBuf = await canvasC.screenshot({ animations: 'disabled' });
  const eyeInvertedStats = await analyzeCanvasRoi(page, eyeInvertedBuf, centerRoi);
  expect(eyeInvertedStats.crimsonCount, 'Mode C far-real 3D lens view must show crimson F').toBeGreaterThan(20);
  expect(
    eyeInvertedStats.crimsonLowerCount,
    'Mode C far-real 3D lens view must show inverted F matching 2D card',
  ).toBeGreaterThan(eyeInvertedStats.crimsonUpperCount * 1.25);

  // 2b. Eye at real image blind spot (eyeX = 20 == v): 2D card says 看不见 + 3D lens floods brightly (zero blackout)
  await selectEyePreset('眼在实像处（看不见）');
  await expect(page.getByText('大脑视觉（看不见）')).toBeVisible();
  await setPose([19.8, 0, 0], [0, 0, 0]);
  const eyeBlindBuf = await canvasC.screenshot({ animations: 'disabled' });
  const eyeBlindStats = await analyzeCanvasRoi(page, eyeBlindBuf, { x0: 0.42, y0: 0.36, x1: 0.58, y1: 0.64 });
  expect(eyeBlindStats.crimsonCount, 'Mode C blind-spot 3D lens view must flood brightly instead of blacking out').toBeGreaterThan(150);

  // 2c. Eye in front of real image with concave glasses (Wang Fig. 9, eyeX = 10, f_g = -11.6): 2D card says 清晰“正立” + 3D lens shows upright crimson F
  await selectEyePreset('像前戴凹镜（清晰正立）');
  await expect(page.getByText('大脑视觉（正立像）')).toBeVisible();
  await expect(page.getByText(/清晰“?正立”?/).first()).toBeVisible();
  // Slight Z offset (0.6 cm, well inside 1.75 cm glasses radius) shifts the z=0 ray tubes rightward;
  // sample the clean left-of-ray F region [0.38..0.495] to verify the upright top/middle bars vs bare lower stem.
  await setPose([9.8, 0, 0.6], [0, 0, 0]);
  const eyeFig9Buf = await canvasC.screenshot({ animations: 'disabled' });
  const eyeFig9Stats = await analyzeCanvasRoi(page, eyeFig9Buf, { x0: 0.38, y0: 0.32, x1: 0.495, y1: 0.68 });
  expect(eyeFig9Stats.crimsonCount, 'Mode C Fig. 9 concave-glasses 3D lens view must show crimson F').toBeGreaterThan(100);
  expect(
    eyeFig9Stats.crimsonUpperCount,
    'Mode C Fig. 9 concave-glasses 3D lens view must restore upright F matching 2D card',
  ).toBeGreaterThan(eyeFig9Stats.crimsonLowerCount * 1.4);

  // === PART 3: Mode B 立体物的像 3D Refraction (thinLensRefractionPass) ===
  await modeNav.getByRole('button', { name: '立体物的像', exact: true }).click();
  await page.waitForTimeout(250);
  const toggle3DBtn = page.getByRole('button', { name: /2D 光路图/ });
  if (await toggle3DBtn.isVisible()) {
    await toggle3DBtn.click();
    await page.waitForTimeout(350);
  }
  await setPose([34, 0, 0], [0, 0, 0]);
  const canvasB = page.locator('canvas').first();
  const modeBCenterRoi = { x0: 0.42, y0: 0.38, x1: 0.58, y1: 0.62 };
  const modeBOuterApertureRoi = { x0: 0.44, y0: 0.32, x1: 0.56, y1: 0.40 };

  await ctx.apply({ focalLengthCm: 10, objectDistanceCm: 35 });
  const modeBRealBuf = await canvasB.screenshot({ animations: 'disabled' });
  const modeBRealCenter = await analyzeCanvasRoi(page, modeBRealBuf, modeBCenterRoi);
  const modeBRealOuter = await analyzeCanvasRoi(page, modeBRealBuf, modeBOuterApertureRoi);

  await ctx.apply({ focalLengthCm: 10, objectDistanceCm: 6 });
  const modeBVirtBuf = await canvasB.screenshot({ animations: 'disabled' });
  const modeBVirtCenter = await analyzeCanvasRoi(page, modeBVirtBuf, modeBCenterRoi);
  const modeBVirtOuter = await analyzeCanvasRoi(page, modeBVirtBuf, modeBOuterApertureRoi);

  expect(modeBRealCenter.maxLuma, 'Mode B 3D lens refraction (u=35) must render bright 3D object').toBeGreaterThan(100);
  expect(modeBVirtCenter.maxLuma, 'Mode B 3D lens refraction (u=6 virtual magnified) must render bright 3D object').toBeGreaterThan(100);
  expect(
    modeBVirtOuter.meanLuma,
    'Mode B magnified virtual 3D sphere (u=6) must fill the outer lens aperture far more brightly than shrunk real sphere (u=35)',
  ).toBeGreaterThan(modeBRealOuter.meanLuma * 1.35);

  ctx.assertClean();
});
