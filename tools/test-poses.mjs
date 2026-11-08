import { chromium } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const htmlPath = path.join(repoRoot, 'deliverables', '变阻器-最终交付-01.html');
const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--use-gl=angle', '--use-angle=default']
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);

  // Switch to path mode
  await page.click('button[data-mode="path"]');
  await page.waitForTimeout(400);

  // Camera setup matching user screenshot in Image #1
  await page.evaluate(() => {
    window.__camera.position.set(-8.0, 3.5, 16.0);
    window.__controls.target.set(-3.0, 2.0, 0);
    window.__controls.update();
  });

  // Pose A: Current pos with z = 2.62 (sunken, user's reported bug)
  await page.evaluate(() => {
    const sched = window.__getPhysicalPathSchedule('AD', 0.5);
    const testTime = sched.t1 + sched.tCoil + sched.tSliderArm * 0.5;
    window.__updateRunnerPositionByTime(testTime);
  });
  await page.waitForTimeout(400);
  await page.locator('#app-container').screenshot({ path: path.join(repoRoot, 'deliverables', 'test-pose-A-sunken.png') });

  await browser.close();
  console.log('Poses captured!');
})();
