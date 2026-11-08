import { chromium } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const htmlPath = path.join(repoRoot, 'deliverables', '变阻器-最终交付-01.html');
const outDir = path.join(repoRoot, 'deliverables');
const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--enable-webgl', '--use-gl=angle', '--use-angle=default']
  });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1
  });
  const page = await context.newPage();
  page.on('console', msg => console.log('PAGE LOG:', msg.text()));
  page.on('pageerror', err => console.error('PAGE ERROR STACK:', err.stack || err.message));
  console.log('Loading:', fileUrl);
  await page.goto(fileUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  const container = page.locator('#app-container');

  // 1. Mode 1 Front
  console.log('Capturing Mode 1 Front...');
  await container.screenshot({ path: path.join(outDir, 'v05-mode1-front.png') });

  // 2. Mode 1 Oblique (Look up from underneath to see A & B connected leads)
  console.log('Capturing Mode 1 Oblique...');
  await page.evaluate(() => {
    window.__camera.position.set(10, -11, 23);
    window.__controls.target.set(0, -0.5, 0);
    window.__controls.update();
  });
  await page.waitForTimeout(800);
  await container.screenshot({ path: path.join(outDir, 'v05-mode1-oblique.png') });

  // 2.0 Bottom Inspection (Direct underside view matching user inspection angle)
  console.log('Capturing Mode 1 Bottom Inspection...');
  await page.evaluate(() => {
    window.__camera.position.set(0, -18, 9);
    window.__controls.target.set(0, -2.2, 0);
    window.__controls.update();
  });
  await page.waitForTimeout(800);
  await container.screenshot({ path: path.join(outDir, 'v05-mode1-bottom-inspection.png') });

  // Reset camera by clicking reset button
  await page.locator('#resetCamBtn').click();
  await page.waitForTimeout(600);

  // 2.1 Mode 1 Dragging Slider P Badge test
  console.log('Testing Mode 1 Slider P drag...');
  await page.evaluate(() => {
    // Programmatically move slider to 75% in structure mode to verify badge tracking
    window.dispatchEvent(new CustomEvent('test-drag', { detail: 0.75 }));
  });

  // 3. Mode 2 Assembly
  console.log('Capturing Mode 2 Assembly...');
  await page.locator('.nav-btn[data-mode="assembly"]').click();
  await page.waitForTimeout(600);
  await page.locator('#asmNextBtn').click();
  await page.waitForTimeout(400);
  await page.locator('#asmNextBtn').click();
  await page.waitForTimeout(600);
  await container.screenshot({ path: path.join(outDir, 'v05-mode2-assembly.png') });

  // 4. Mode 3 Path (Runner)
  console.log('Capturing Mode 3 Runner...');
  await page.locator('.nav-btn[data-mode="path"]').click();
  await page.waitForTimeout(600);
  // Set character time so it runs on the coil wire
  await page.evaluate(() => {
    window.__camera.position.set(0, 2.5, 28);
    window.__controls.target.set(0, 0.4, 0);
    window.__controls.update();
    // Trigger runner update at t = 3.6s (on the coil wire)
    const event = new Event('input');
    const slider = document.getElementById('pathSlider');
    slider.value = 55;
    slider.dispatchEvent(event);
  });
  // Start and advance into coil
  await page.locator('#runnerPlayBtn').click();
  await page.waitForTimeout(3200);
  await page.locator('#runnerPlayBtn').click();
  await page.waitForTimeout(500);
  await container.screenshot({ path: path.join(outDir, 'v05-mode3-runner.png') });

  // Zoom in on the chibi explorer to inspect details
  console.log('Capturing Mode 3 Chibi Character Close-up...');
  await page.evaluate(() => {
    window.__camera.position.set(-2.5, 1.8, 8.5);
    window.__controls.target.set(-2.5, 0.5, 2.5);
    window.__controls.update();
  });
  await page.waitForTimeout(600);
  await container.screenshot({ path: path.join(outDir, 'v05-mode3-chibi-zoom.png') });

  // Reset camera before Mode 5
  await page.locator('#resetCamBtn').click();
  await page.waitForTimeout(600);

  // 5. Mode 5 Quad Comparison
  console.log('Capturing Mode 5 Quad Comparison...');
  await page.locator('.nav-btn[data-mode="quad"]').click();
  await page.waitForTimeout(1200);
  await container.screenshot({ path: path.join(outDir, 'v05-mode5-quad.png') });

  // Zoom in on the high-fidelity SPST switch in Quadrant 1
  console.log('Capturing Mode 5 Switch Close-up...');
  await page.screenshot({
    path: path.join(outDir, 'v05-mode5-switch-zoom.png'),
    clip: { x: 560, y: 360, width: 220, height: 120 }
  });

  await browser.close();
  console.log('All screenshots captured successfully!');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
