import { createHash } from 'node:crypto';
import {
  closeSync,
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import http from 'node:http';
import { basename, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { EASING_NAMES, ease } from '../../src/domain/easing.ts';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const DIST = join(ROOT, 'dist');
export const SHOTS_FILE = join(ROOT, 'storyboard', 'shots.json');
export const SHOTS_SCHEMA = join(ROOT, 'storyboard', 'shots.schema.json');
export const STORYBOARD_SCHEMA = join(ROOT, 'storyboard', 'storyboard.schema.json');
export const SAMPLE_ENDPOINT_POLICY = 'closed-interval-end-hold';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

export function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function assertJsonSchema(data, schemaPath, label) {
  const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });
  const validate = ajv.compile(readJson(schemaPath));
  if (!validate(data)) {
    throw new Error(`${label} failed schema validation: ${JSON.stringify(validate.errors, null, 2)}`);
  }
}

export function loadShotPlan() {
  const plan = readJson(SHOTS_FILE);
  assertJsonSchema(plan, SHOTS_SCHEMA, 'storyboard/shots.json');
  if (plan.stage.aspectRatio !== '16:9') {
    throw new Error('storyboard/shots.json must declare aspectRatio "16:9"');
  }
  if (Math.abs(plan.stage.width / plan.stage.height - 16 / 9) > 0.02) {
    throw new Error('storyboard/shots.json stage is not 16:9');
  }
  if (plan.sampling?.endpointPolicy !== SAMPLE_ENDPOINT_POLICY) {
    throw new Error(
      `storyboard/shots.json sampling.endpointPolicy must be "${SAMPLE_ENDPOINT_POLICY}"`,
    );
  }
  const media = plan.profiles?.media;
  if (!media || media.width !== plan.stage.width || media.height !== plan.stage.height || media.fps !== plan.stage.fps) {
    throw new Error('storyboard/shots.json profiles.media must match the canonical stage');
  }
  for (const [sceneId, scene] of Object.entries(plan.scenes)) {
    validateSceneManifestBinding(sceneId, scene);
    validateSceneParams(sceneId, scene.setup, `${sceneId} setup`);
    const shotTotal = scene.shots.reduce((sum, shot) => sum + shot.durationSeconds, 0);
    if (Math.abs(shotTotal - scene.durationSeconds) > 1e-9) {
      throw new Error(`${sceneId}: shot durations ${shotTotal} do not equal scene duration ${scene.durationSeconds}`);
    }
    const frameCount = scene.durationSeconds * media.fps;
    if (Math.abs(frameCount - Math.round(frameCount)) > 1e-9) {
      throw new Error(`${sceneId}: durationSeconds × media fps must be an integer, got ${frameCount}`);
    }
  }
  return plan;
}

export function loadStoryboard(plan, scene) {
  const sceneSpec = plan.scenes[scene];
  if (!sceneSpec) throw new Error(`Unknown scene "${scene}"`);
  const file = sceneSpec.storyboard.startsWith('storyboard/')
    ? join(ROOT, sceneSpec.storyboard)
    : join(ROOT, 'storyboard', sceneSpec.storyboard);
  if (!existsSync(file)) throw new Error(`Missing storyboard: ${file}`);
  const board = readJson(file);
  assertJsonSchema(board, STORYBOARD_SCHEMA, sceneSpec.storyboard);
  if (board.scene !== scene) {
    throw new Error(`${sceneSpec.storyboard} declares scene "${board.scene}", expected "${scene}"`);
  }
  const frameIds = new Set();
  const allowed = PARAM_KEYS[scene];
  const shotIds = new Set(sceneSpec.shots.map((shot) => shot.id));
  for (const frame of board.frames) {
    if (frameIds.has(frame.id)) throw new Error(`${sceneSpec.storyboard} repeats frame id "${frame.id}"`);
    frameIds.add(frame.id);
    const unknown = Object.keys(frame.params).filter((key) => !allowed.has(key));
    if (unknown.length > 0) throw new Error(`${sceneSpec.storyboard}/${frame.id} has unsupported parameter(s): ${unknown.join(', ')}`);
    if (frame.anchor && !shotIds.has(frame.anchor.shotId)) {
      throw new Error(`${sceneSpec.storyboard}/${frame.id} references unknown shot "${frame.anchor.shotId}"`);
    }
    const effective = { ...sceneSpec.setup, ...frame.params };
    validateSceneParams(scene, effective, `${sceneSpec.storyboard}/${frame.id}`);
    if (scene === 'dc-motor' && effective.manualSwap === true && effective.mode !== 'manual_swap') {
      throw new Error(`${sceneSpec.storyboard}/${frame.id} sets manualSwap=true outside mode "manual_swap"`);
    }
  }
  return { file, board };
}

const SCENE_INPUT_ALIASES = {
  rheostat: { sliderP: 'sliderPosition' },
  joule: { t: 'timeSeconds' },
  'dc-motor': {},
};

function sceneManifestPath(scene) {
  return join(ROOT, 'scenes', 'electricity', scene, 'scene.json');
}

function validateSceneManifestBinding(scene, shotSpec) {
  const manifestPath = sceneManifestPath(scene);
  if (!existsSync(manifestPath)) throw new Error(`${scene}: missing scene manifest ${manifestPath}`);
  const manifest = readJson(manifestPath);
  if (manifest.id !== shotSpec.manifestId) {
    throw new Error(`${scene}: shot manifestId=${shotSpec.manifestId} does not match ${manifest.id}`);
  }
}

function validateSceneParams(scene, params, label) {
  const manifest = readJson(sceneManifestPath(scene));
  const inputs = new Map((manifest.inputs ?? []).map((input) => [input.id, input]));
  const aliases = SCENE_INPUT_ALIASES[scene] ?? {};
  for (const [key, value] of Object.entries(params ?? {})) {
    const inputId = aliases[key] ?? key;
    const input = inputs.get(inputId);
    // Visual-only controls (pathProgress, powered, showB/I/F) are part of the
    // shot contract but intentionally do not pretend to be physics inputs.
    if (!input) continue;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new Error(`${label}.${key} must be finite`);
      if (input.min !== undefined && value < input.min - 1e-9) {
        throw new Error(`${label}.${key}=${value} is below manifest minimum ${input.min}`);
      }
      if (input.max !== undefined && value > input.max + 1e-9) {
        throw new Error(`${label}.${key}=${value} is above manifest maximum ${input.max}`);
      }
      if (input.step !== undefined && input.min !== undefined) {
        const steps = (value - input.min) / input.step;
        if (Math.abs(steps - Math.round(steps)) > 1e-7) {
          throw new Error(`${label}.${key}=${value} does not align to manifest step ${input.step}`);
        }
      }
    } else if (input.enum && !input.enum.map(String).includes(String(value))) {
      throw new Error(`${label}.${key}=${value} is outside manifest enum ${input.enum.join(', ')}`);
    }
  }
}

export function sha256(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function contractSha256(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

export function storyboardFrameContractSha256(plan, scene, frame, board = null) {
  return contractSha256({
    scene,
    sceneManifestSha256: sha256(sceneManifestPath(scene)),
    shotPlan: plan.scenes[scene],
    storyboard: board
      ? { title: board.title, designIntent: board.designIntent, note: board.note ?? null }
      : null,
    frame: {
      id: frame.id,
      kind: frame.kind,
      reason: frame.reason,
      params: frame.params,
      expect: frame.expect,
      anchor: frame.anchor ?? null,
    },
  });
}

export function pngSize(filePath) {
  const bytes = readFileSync(filePath);
  if (bytes.toString('ascii', 1, 4) !== 'PNG') throw new Error(`${filePath} is not a PNG`);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  return { width, height, aspect: Math.round((width / height) * 1000) / 1000 };
}

export function startStaticServer() {
  if (!existsSync(join(DIST, 'index.html'))) {
    throw new Error('dist/index.html is missing; run pnpm build first.');
  }
  const server = http.createServer((request, response) => {
    let urlPath;
    try {
      urlPath = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    } catch {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Malformed request path');
      return;
    }
    // The server is only a local production helper, but it still must not let
    // a malformed URL make the capture process read outside dist/. Windows
    // treats backslashes as separators, so reject them before resolve().
    const relativePath = urlPath === '/' ? 'index.html' : urlPath.slice(1);
    if (relativePath.includes('\\')) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Invalid request path');
      return;
    }
    const filePath = resolve(DIST, relativePath);
    const distRoot = resolve(DIST);
    if (filePath !== distRoot && !filePath.startsWith(`${distRoot}${sep}`)) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Invalid request path');
      return;
    }
    let servedPath = filePath;
    if (!existsSync(servedPath)) {
      // History fallback is valid for extensionless SPA routes only. A missing
      // script, stylesheet, GLB or image must be a visible 404, not an HTML
      // response that produces a misleading "healthy" capture.
      if (extname(relativePath)) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Asset not found');
        return;
      }
      servedPath = join(DIST, 'index.html');
    } else if (statSync(servedPath).isDirectory()) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Path is a directory');
      return;
    }
    response.writeHead(200, { 'Content-Type': MIME[extname(servedPath)] ?? 'application/octet-stream' });
    createReadStream(servedPath).pipe(response);
  });
  return new Promise((resolveServer, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolveServer(server));
  });
}

/**
 * Prevent two production captures from clearing and rewriting the same
 * storyboard/media directories at once. The lock is intentionally local and
 * short lived; a process exit removes it, while a live lock fails visibly.
 */
export function acquireProductionLock(name) {
  const lockRoot = join(ROOT, '.tools', 'locks');
  mkdirSync(lockRoot, { recursive: true });
  const lockPath = join(lockRoot, `${name}.lock`);
  const writeOwner = (ownerFd) => {
    writeSync(ownerFd, Buffer.from(`${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), name })}\n`));
    closeSync(ownerFd);
  };
  const ownerIsAlive = () => {
    try {
      const owner = JSON.parse(readFileSync(lockPath, 'utf8'));
      const pid = Number(owner?.pid);
      if (!Number.isInteger(pid) || pid <= 0) return false;
      process.kill(pid, 0);
      return true;
    } catch (error) {
      // ESRCH means the process that created the lock is gone. Any other
      // error keeps the lock conservative so a live owner is never bypassed.
      return error?.code !== 'ESRCH';
    }
  };

  let fd;
  try {
    fd = openSync(lockPath, 'wx');
    writeOwner(fd);
  } catch (error) {
    if (fd !== undefined) closeSync(fd);
    if (error?.code !== 'EEXIST') {
      throw new Error(`Unable to acquire production capture lock ${lockPath}`, { cause: error });
    }

    if (ownerIsAlive()) {
      throw new Error(`Production capture lock is held: ${lockPath}`, { cause: error });
    }

    // A crashed or forcibly terminated renderer cannot run its exit handler.
    // Reclaim only a lock whose recorded owner is definitely gone, then retry
    // the atomic create so concurrent captures still fail closed.
    try {
      unlinkSync(lockPath);
      fd = openSync(lockPath, 'wx');
      writeOwner(fd);
    } catch (retryError) {
      if (fd !== undefined) closeSync(fd);
      throw new Error(`Unable to reclaim production capture lock ${lockPath}`, { cause: retryError });
    }
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    try { unlinkSync(lockPath); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  };
  process.once('exit', release);
  return release;
}

export function rendererFingerprint(browser) {
  const browserType = browser.browserType();
  return {
    engine: browserType.name(),
    browserVersion: browser.version(),
    executable: basename(browserType.executablePath()),
    headless: true,
    deviceScaleFactor: 1,
    os: process.platform,
    nodeVersion: process.version,
    locale: Intl.DateTimeFormat().resolvedOptions().locale,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/**
 * Shot easing, imported from the one implementation in `src/domain/easing.ts`.
 *
 * This module used to carry its own `easingValue()`, while `src/domain/easing.ts`
 * was referenced by nothing but its own test. Two consequences, both real:
 * `pnpm storyboard:animatic` used the copy that no test covered, and editing the
 * documented source of truth changed nothing in the delivered film. Node 24
 * loads TypeScript directly, so the tool can import the module the app uses.
 */
export function easedShotProgress(value, durationSeconds, shots = [], easeFn = ease) {
  if (!shots.length) return Math.min(1, Math.max(0, value));
  const global = Math.min(1, Math.max(0, value)) * durationSeconds;
  let start = 0;
  for (const shot of shots) {
    const end = start + shot.durationSeconds;
    if (global <= end || shot === shots[shots.length - 1]) {
      const local = shot.durationSeconds > 0 ? (global - start) / shot.durationSeconds : 1;
      if (!EASING_NAMES.includes(shot.easing)) {
        throw new Error(`Unsupported storyboard easing "${shot.easing}"`);
      }
      const eased = easeFn(shot.easing, local);
      return (start + eased * shot.durationSeconds) / durationSeconds;
    }
    start = end;
  }
  return 1;
}

export async function waitForStableFrame(page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

export async function normalizeCaptureState(page) {
  await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (document.fonts?.ready) await document.fonts.ready;
  });
  await waitForStableFrame(page);
}

async function fillIfEnabled(locator, value, label) {
  if (!(await locator.count())) {
    throw new Error(`Declared ${label} parameter has no matching control`);
  }
  if (await locator.isDisabled()) {
    const control = await locator.getAttribute('aria-label');
    throw new Error(`Declared ${label} parameter cannot be applied: ${control ?? 'control'} is disabled`);
  }
  await locator.fill(String(value));
}

const PARAM_KEYS = {
  rheostat: new Set(['connection', 'sliderP', 'pathProgress', 'powered']),
  joule: new Set(['t', 'currentA', 'resistanceOhm']),
  'dc-motor': new Set([
    'mode', 'manualSwap', 'showB', 'showI', 'showF',
    'reverseMagnetic', 'reversePower', 'timeSeconds',
  ]),
};

/**
 * Drive explicit scene parameters through the same controls exposed in the
 * workbench. There is deliberately no hidden "set any state" escape hatch.
 */
export async function applySceneParams(page, scene, params) {
  const allowed = PARAM_KEYS[scene];
  if (!allowed) throw new Error(`Unknown scene "${scene}"`);
  const unknown = Object.keys(params).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    throw new Error(`${scene}: unsupported storyboard parameter(s): ${unknown.join(', ')}`);
  }
  if (scene === 'rheostat') {
    if (params.connection !== undefined) {
      await page.getByLabel('接线端子').selectOption(String(params.connection));
    }
    if (params.sliderP !== undefined) {
      await fillIfEnabled(page.getByRole('slider', { name: '滑片位置' }), params.sliderP, 'sliderP');
    }
    if (params.pathProgress !== undefined) {
      await fillIfEnabled(page.getByLabel('路径追踪进度'), params.pathProgress, 'pathProgress');
    }
    if (params.powered !== undefined) {
      const toggle = page.getByLabel('显示“接通教学电源”后的电流');
      if (params.powered) await toggle.check();
      else await toggle.uncheck();
    }
  } else if (scene === 'joule') {
    // Joule's I/R are an *override* of the film programme, not a fixed input.
    // A keyframe that pins them (parameter comparison) must hand the stage back
    // to the programme before the next frame, otherwise the pinned values leak
    // forward and the following "end of film" frame renders with a frozen I/R
    // that the delivered film never has.
    const unpin = page.getByLabel('恢复成片参数程序');
    if (await unpin.count()) await unpin.click();
    if (params.t !== undefined) await fillIfEnabled(page.getByRole('slider', { name: '教学时间' }), params.t, 't');
    if (params.currentA !== undefined) await fillIfEnabled(page.getByRole('slider', { name: '电流' }), params.currentA, 'currentA');
    if (params.resistanceOhm !== undefined) await fillIfEnabled(page.getByRole('slider', { name: '电阻' }), params.resistanceOhm, 'resistanceOhm');
  } else {
    if (params.mode !== undefined) {
      const labels = { basic: '无换向器', manual_swap: '手动换接', commutator: '有换向器' };
      await page.getByRole('button', { name: labels[params.mode], exact: true }).click();
    }
    if (params.manualSwap !== undefined) {
      const swap = page.getByRole('button', { name: '手动换接：改变电流方向' });
      if (params.manualSwap && !(await swap.count())) {
        throw new Error('Declared manualSwap=true cannot be applied: manual_swap mode is not active');
      }
      if (await swap.count()) {
        const pressed = await swap.getAttribute('aria-pressed');
        if (params.manualSwap && pressed !== 'true') await swap.click();
        if (!params.manualSwap && pressed === 'true') await swap.click();
      }
    }
    for (const [key, label] of [['showB', '显示 B'], ['showI', '显示 I'], ['showF', '显示 F']]) {
      if (params[key] !== undefined) {
        const box = page.getByLabel(label);
        if (params[key]) await box.check();
        else await box.uncheck();
      }
    }
    for (const [key, label] of [['reverseMagnetic', '反转磁极'], ['reversePower', '反转电源']]) {
      if (params[key] !== undefined) {
        const box = page.getByLabel(label);
        if (params[key]) {
          if (!(await box.isChecked())) await box.check();
        } else if (await box.isChecked()) {
          await box.uncheck();
        }
      }
    }
    // Setup changes (mode, pole and supply direction) reset the teaching clock
    // in the UI. Apply the requested timeline instant last so the rendered frame
    // cannot silently become t=0.
    if (params.timeSeconds !== undefined) {
      await fillIfEnabled(page.getByRole('slider', { name: '电动机教学时间' }), params.timeSeconds, 'timeSeconds');
    }
  }
  await normalizeCaptureState(page);
}

/**
 * Evaluate a frame's optional machine-checkable `assert` list against the live
 * stage state.
 *
 * Why this exists: `expect` is prose for the human reviewer, and it was the only
 * description of what a keyframe must show. Nothing failed when a frame did not
 * match it, so the whole "risk coverage" contract rested on someone reading
 * carefully. `assert` makes the subset of expectations that are *about model
 * state* actually enforced.
 *
 * Deliberately narrow: assertions read the state a scene publishes in
 * `data-*` attributes (numbers only), never pixels. Pixel comparison across
 * machines is exactly what docs/05 says not to promise, and the filmstrip
 * already covers "does it look right" for a human.
 *
 * @param {object} frame - storyboard frame; `assert` is optional.
 * @param {(metric: string) => number|string|boolean|undefined} readMetric
 */
export function evaluateFrameAssertions(frame, readMetric) {
  const list = frame.assert ?? [];
  const evaluated = [];
  const failures = [];
  for (const rule of list) {
    const actual = readMetric(rule.metric);
    const label = `${frame.id}.${rule.metric} ${rule.op} ${rule.value}`;
    if (actual === undefined) {
      failures.push(`${label}: metric "${rule.metric}" is not published by the stage`);
      evaluated.push({ ...rule, actual: null, ok: false });
      continue;
    }
    let ok;
    switch (rule.op) {
      case 'eq': {
        // `data-*` attributes arrive as strings, so `0 === "0"` is false and an
        // equality assertion on any numeric state could never pass. Compare
        // numerically when both sides look numeric, otherwise compare as text.
        const numeric = Number(actual);
        const wanted = Number(rule.value);
        ok = Number.isFinite(numeric) && Number.isFinite(wanted) && typeof rule.value !== 'boolean' && typeof actual !== 'boolean'
          ? numeric === wanted
          : String(actual) === String(rule.value);
        break;
      }
      case 'lt': ok = Number(actual) < Number(rule.value); break;
      case 'lte': ok = Number(actual) <= Number(rule.value); break;
      case 'gt': ok = Number(actual) > Number(rule.value); break;
      case 'gte': ok = Number(actual) >= Number(rule.value); break;
      case 'close': {
        const tolerance = rule.tolerance ?? 1e-6;
        ok = Math.abs(Number(actual) - Number(rule.value)) <= tolerance;
        break;
      }
      default: ok = false;
    }
    evaluated.push({ ...rule, actual, ok });
    if (!ok) failures.push(`${label}, actual ${String(actual)}`);
  }
  return { evaluated, failures };
}

/** Read `data-*` metrics from the canonical stage; numeric values are coerced. */
export async function readStageMetrics(page) {
  const raw = await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage-frame"]');
    const out = {};
    if (!stage) return out;
    const nodes = [stage, ...stage.querySelectorAll('[data-testid]')];
    for (const node of nodes) {
      for (const attribute of node.getAttributeNames()) {
        if (!attribute.startsWith('data-') || attribute === 'data-testid') continue;
        const key = attribute.slice(5).replaceAll('-', '_');
        const value = node.getAttribute(attribute);
        if (value === null) continue;
        // Numeric-looking metrics are stored as numbers up front (the previous
        // `if (out[key] === undefined …)` guard could never fire, so the
        // conversion only happened implicitly inside evaluateFrameAssertions).
        out[key] = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
      }
    }
    return out;
  });
  return raw;
}

/** Resolve `a.b.1.c` against a nested object, returning undefined when absent. */
export function resolveMetric(metrics, metric) {
  const parts = metric.split('.');
  let cursor = metrics;
  for (const part of parts) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') return undefined;
    cursor = cursor[part];
  }
  return cursor;
}

export function renderUrl(baseUrl, scene, width, height) {
  const params = new URLSearchParams({
    render: '1',
    scene,
    captureWidth: String(width),
    captureHeight: String(height),
  });
  return `${baseUrl}?${params.toString()}`;
}

export async function openRenderScene(page, baseUrl, scene, width, height) {
  await page.goto(renderUrl(baseUrl, scene, width, height), { waitUntil: 'networkidle' });
  await page.getByTestId('stage-frame').waitFor();
  if (scene === 'rheostat') {
    await page.waitForFunction(
      () => document.querySelector('[data-testid="webgl-panel"]')?.getAttribute('data-render-evidence') === 'drawn',
      undefined,
      { timeout: 30_000 },
    );
  }
  await normalizeCaptureState(page);
}

export async function captureStage(page, outputPath, expectedWidth, expectedHeight) {
  await normalizeCaptureState(page);
  const webgl = page.getByTestId('webgl-panel');
  if (await webgl.count()) {
    const state = await webgl.evaluate((element) => ({
      contextLost: element.getAttribute('data-context-lost'),
      modelLoaded: element.getAttribute('data-model-loaded'),
      renderEvidence: element.getAttribute('data-render-evidence'),
    }));
    if (state.contextLost === 'true' || state.modelLoaded !== 'true' || state.renderEvidence !== 'drawn') {
      throw new Error(`WebGL capture state is not renderable: ${JSON.stringify(state)}`);
    }
  }
  const stage = page.getByTestId('stage-frame');
  const interactiveCount = await stage.locator('button, input, select, textarea, nav, [role="button"]').count();
  if (interactiveCount > 0) {
    throw new Error(`stage-frame contains ${interactiveCount} interactive control(s); capture boundary is not clean`);
  }
  const box = await stage.boundingBox();
  if (!box) throw new Error('stage-frame has no layout box');
  if (Math.abs(box.width - expectedWidth) > 1 || Math.abs(box.height - expectedHeight) > 1) {
    throw new Error(
      `stage-frame is ${box.width}×${box.height}, expected ${expectedWidth}×${expectedHeight}`,
    );
  }
  await stage.screenshot({ path: outputPath, animations: 'disabled', caret: 'hide', scale: 'css' });
  const size = pngSize(outputPath);
  if (size.width !== expectedWidth || size.height !== expectedHeight) {
    throw new Error(
      `captured PNG is ${size.width}×${size.height}, expected ${expectedWidth}×${expectedHeight}`,
    );
  }
  return size;
}

export function sampleNormalizedProgress(index, frameCount, endpointPolicy = SAMPLE_ENDPOINT_POLICY) {
  if (!Number.isInteger(index) || index < 0 || !Number.isInteger(frameCount) || frameCount < 2) {
    throw new Error(`Invalid frame sample index=${index}, frameCount=${frameCount}`);
  }
  if (index >= frameCount) throw new Error(`Frame sample index ${index} is outside ${frameCount} frames`);
  if (endpointPolicy === 'closed-interval-end-hold') return index / (frameCount - 1);
  if (endpointPolicy === 'half-open') return index / frameCount;
  throw new Error(`Unsupported endpoint policy "${endpointPolicy}"`);
}

/**
 * Seek a scene to a normalised progress in [0, 1].
 *
 * Values must respect each control's `step`, or `fill()` rejects them with
 * "Malformed value". With a 150-frame film, 1/149 = 0.006711… is not a multiple
 * of the rheostat slider's 0.001 step, so 4-decimal rounding still fails.
 * Round to the step each slider actually declares.
 */
async function fillRangeByStep(locator, value) {
  const min = Number((await locator.getAttribute('min')) ?? 0);
  const step = Number((await locator.getAttribute('step')) ?? 1);
  const aligned = min + Math.round((value - min) / step) * step;
  const decimals = Math.max(0, (String(step).split('.')[1] ?? '').length);
  await locator.fill(String(Number(aligned.toFixed(decimals))));
}

export async function setNormalizedProgress(page, scene, value, durationSeconds, shots = []) {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error(`setNormalizedProgress needs the scene's durationSeconds, got ${durationSeconds}`);
  }
  const clamped = Math.min(1, Math.max(0, value));
  const eased = easedShotProgress(clamped, durationSeconds, shots);
  if (scene === 'rheostat') {
    await fillRangeByStep(page.getByLabel('路径追踪进度'), eased);
  } else if (scene === 'joule') {
    await fillRangeByStep(page.getByRole('slider', { name: '教学时间' }), eased * durationSeconds);
  } else {
    await fillRangeByStep(page.getByRole('slider', { name: '电动机教学时间' }), eased * durationSeconds);
  }
}
