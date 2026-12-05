/**
 * Build offline single-file HTML deliverables (ADR-041 / ADR-043 / ADR-044).
 *
 * Scene metadata is auto-discovered from `scenes/<topic>/<scene>/scene.json`
 * and `storyboard/shots.json` so adding new lessons does not require editing
 * hardcoded scene lists.
 *
 * Canonical deliverable structure (`npm run build:deliverables`):
 *   `deliverables/PhysicsVizLab合集/`
 *     ├── `index.html` — lightweight (~13 KiB) on-demand offline catalog entry
 *     └── `<专题>/` (e.g. `电学/`)
 *           ├── `滑动变阻器.html` — standalone 3D V3 offline lesson (ADR-042 / T12)
 *           ├── `焦耳定律.html` — standalone 2D offline lesson (zero Three.js/GLB)
 *           └── `直流电动机.html` — standalone 2.5D offline lesson (zero Three.js/GLB)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { build } from 'vite';
import { parseArgv } from '../storyboard/lib/cli.mjs';

const COLLECTION_DIR = join('deliverables', 'PhysicsVizLab合集');
const LEGACY_CATALOG_DIR = join('deliverables', 'PhysicsVizLab离线目录包');
const VERSIONS_DIR = join('_external', 'versions');
const SINGLE_FILE_WARN_BYTES = 8 * 1024 * 1024;

function formatArchiveStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function archiveIfChanged(topicLabel, label, previousHtml, nextHtml) {
  if (!previousHtml || previousHtml === nextHtml) return;
  const dir = join(VERSIONS_DIR, topicLabel, label);
  mkdirSync(dir, { recursive: true });
  const archivePath = join(dir, `${formatArchiveStamp()}.html`);
  writeFileSync(archivePath, previousHtml, 'utf-8');
  console.log(`[ARCHIVE] ${archivePath}`);
}

function discoverScenes() {
  const shotsRaw = JSON.parse(readFileSync(join('storyboard', 'shots.json'), 'utf-8'));
  const shotsScenes = shotsRaw.scenes ?? {};
  const scenesRoot = 'scenes';
  const discovered = new Map();

  for (const topicDir of readdirSync(scenesRoot, { withFileTypes: true })) {
    if (!topicDir.isDirectory()) continue;
    const topicPath = join(scenesRoot, topicDir.name);
    for (const sceneDir of readdirSync(topicPath, { withFileTypes: true })) {
      if (!sceneDir.isDirectory()) continue;
      const manifestPath = join(topicPath, sceneDir.name, 'scene.json');
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      const slug = sceneDir.name;
      const label = manifest.catalog?.label ?? shotsScenes[slug]?.label ?? manifest.title ?? slug;
      discovered.set(slug, {
        slug,
        label,
        topic: manifest.catalog?.topic ?? topicDir.name,
        topicLabel: manifest.catalog?.topicLabel ?? topicDir.name,
      });
    }
  }

  const ordered = [];
  for (const slug of Object.keys(shotsScenes)) {
    if (discovered.has(slug)) {
      ordered.push(discovered.get(slug));
      discovered.delete(slug);
    }
  }
  for (const entry of discovered.values()) ordered.push(entry);
  return ordered;
}

const DISCOVERED_SCENES = discoverScenes();
const SCENE_BY_SLUG = new Map(DISCOVERED_SCENES.map((s) => [s.slug, s]));
const VALID_SCENES = new Set(DISCOVERED_SCENES.map((s) => s.slug));

async function cleanDeliverables() {
  mkdirSync('deliverables', { recursive: true });
  for (const name of readdirSync('deliverables')) {
    if (name.endsWith('.html')) {
      await rm(join('deliverables', name), { force: true });
    }
  }
  await rm(LEGACY_CATALOG_DIR, { recursive: true, force: true });
  await rm(COLLECTION_DIR, { recursive: true, force: true });
}

async function buildVariant({
  onlyScene = '',
  isLite = false,
  isUltraLite = false,
  useSystemFonts = false,
  outOverride = '',
  previousArtifacts = new Map(),
}) {
  if (onlyScene && !VALID_SCENES.has(onlyScene)) {
    console.error(`[OFFLINE] Unsupported --scene "${onlyScene}". Expected one of: ${[...VALID_SCENES].join(', ')}`);
    process.exit(1);
  }

  const variantSlug = [onlyScene || 'all', isUltraLite ? 'ultra-lite' : isLite ? 'lite' : 'full'].join('-');
  const OUT_DIR = join('dist-offline', variantSlug);
  const suffix = isUltraLite ? '-极简无3D' : isLite ? '-轻量无3D' : '';
  const sceneMeta = onlyScene ? SCENE_BY_SLUG.get(onlyScene) : null;
  const defaultArtifactPath = sceneMeta
    ? join(COLLECTION_DIR, sceneMeta.topicLabel, `${sceneMeta.label}${suffix}.html`)
    : join('deliverables', `PhysicsVizLab动画合集${suffix}.html`);
  const ARTIFACT = outOverride || defaultArtifactPath;

  const startedAt = Date.now();

  rmSync(OUT_DIR, { recursive: true, force: true });

  process.env.PVL_LITE = isLite ? '1' : '0';
  process.env.PVL_SYSTEM_FONTS = useSystemFonts ? '1' : '0';
  process.env.PVL_ONLY_SCENE = onlyScene;
  process.env.PVL_OFFLINE_OUT_DIR = OUT_DIR;

  await build({ configFile: 'vite.offline.config.ts', logLevel: 'info' });

  const assetsDir = join(OUT_DIR, 'assets');
  const leftovers = readdirSync(assetsDir).filter((name) => !name.endsWith('.js') && !name.endsWith('.css'));
  if (leftovers.length > 0) {
    console.error(`[OFFLINE] assets still carry unbaked files: ${leftovers.join(', ')}`);
    console.error('[OFFLINE] assetsInlineLimit failed to inline them — aborting instead of shipping a file that needs the network.');
    process.exit(1);
  }

  let html = readFileSync(join(OUT_DIR, 'index.html'), 'utf-8');
  const inlineFor = (dir) => (tag) => readFileSync(join(OUT_DIR, dir, tag), 'utf-8');

  html = html.replace(
    /<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+\.css)"[^>]*>/g,
    (_match, file) => `<style>\n${inlineFor('assets')(file).replace(/<\/style/gi, '<\\/style')}\n</style>`,
  );

  html = html.replace(
    /<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>/g,
    (_match, file) => `<script type="module">\n${inlineFor('assets')(file).replace(/<\/script/gi, '<\\/script')}\n</script>`,
  );

  html = html.replace(/<link rel="modulepreload"[^>]*>\n?/g, '');

  const WEBKIT_METAS = `    <meta name="renderer" content="webkit" />
    <meta name="force-rendering" content="webkit" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />`;
  html = html.replace(/(<meta charset="UTF-8" \/>)/, `$1\n${WEBKIT_METAS}`);

  const attributeUrlPatterns = [
    [/=\s*["']https?:\/\//gi, 'external http(s) attribute'],
    [/=\s*["']\.\/assets\//gi, 'leftover asset reference'],
  ];
  for (const [pattern, label] of attributeUrlPatterns) {
    const hits = html.match(pattern);
    if (hits) {
      console.error(`[OFFLINE] self-check failed: ${hits.length} × ${label}`);
      process.exit(1);
    }
  }

  if (/<script type="module" src=/.test(html) || /<link rel="stylesheet"/.test(html)) {
    console.error('[OFFLINE] self-check failed: a module script or stylesheet link was not inlined.');
    process.exit(1);
  }

  const expectsNo3D = isLite || onlyScene === 'joule' || onlyScene === 'dc-motor';
  if (expectsNo3D) {
    if (
      html.includes('WebGLRenderer')
      || html.includes('Rheostat_GLB')
      || html.includes('data:model/gltf-binary')
      || html.includes('data:application/octet-stream')
    ) {
      console.error('[OFFLINE] self-check failed: no-3D lite/2D artifact unexpectedly bundled Three.js or GLB bytes.');
      process.exit(1);
    }
  }
  if (useSystemFonts && html.includes('data:font/woff2')) {
    console.error('[OFFLINE] self-check failed: --ultra-lite / --system-fonts artifact unexpectedly inlined WOFF2 fonts.');
    process.exit(1);
  }

  const previousHtml = previousArtifacts.get(ARTIFACT)
    ?? (existsSync(ARTIFACT) ? readFileSync(ARTIFACT, 'utf-8') : null);
  if (sceneMeta && previousHtml) {
    archiveIfChanged(sceneMeta.topicLabel, sceneMeta.label, previousHtml, html);
  }
  mkdirSync(join(ARTIFACT, '..'), { recursive: true });
  writeFileSync(ARTIFACT, html, 'utf-8');
  const bytes = Buffer.byteLength(html, 'utf-8');
  const sha256 = createHash('sha256').update(html, 'utf-8').digest('hex');
  console.log(`[OFFLINE] ${ARTIFACT}`);
  console.log(
    `[OFFLINE] variant=${variantSlug} · ${(bytes / 1024 / 1024).toFixed(2)} MB (${Math.round(bytes / 1024)} KiB) · `
    + `sha256 ${sha256.slice(0, 16)}… · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
  if (bytes > SINGLE_FILE_WARN_BYTES) {
    console.warn(
      `[OFFLINE] WARNING: ${ARTIFACT} exceeds ${(SINGLE_FILE_WARN_BYTES / 1024 / 1024).toFixed(0)} MB `
      + `(${(bytes / 1024 / 1024).toFixed(2)} MB). Prefer \`deliverables/PhysicsVizLab合集/\` for large collections.`,
    );
  }
}

if (process.argv.includes('--clean')) {
  await cleanDeliverables();
  console.log('[OFFLINE] cleaned deliverables/*.html and deliverables/PhysicsVizLab合集/');
  process.exit(0);
}

if (process.argv.includes('--matrix')) {
  const previousArtifacts = new Map();
  for (const scene of DISCOVERED_SCENES) {
    const artifactPath = join(COLLECTION_DIR, scene.topicLabel, `${scene.label}.html`);
    if (existsSync(artifactPath)) {
      previousArtifacts.set(artifactPath, readFileSync(artifactPath, 'utf-8'));
    }
  }
  await cleanDeliverables();
  for (const onlyScene of DISCOVERED_SCENES.map((s) => s.slug)) {
    // Standalone classroom lessons (ADR-045/ADR-047) use minimal DOM chrome with zero
    // Chinese canvas text; omit the ~1 MB film-reproducibility WOFF2 corpus to cut
    // standalone 2D HTML size by ~78% (~270 KB vs 1.23 MB). The `?render=1` media
    // capture pipeline still bundles self-hosted fonts via `vite.config.ts`.
    await buildVariant({ onlyScene, useSystemFonts: true, previousArtifacts });
  }
} else {
  const { hasFlag, flagValue } = parseArgv(process.argv.slice(2), {
    flagsWithValue: ['--scene', '--out'],
  });
  const isUltraLite = hasFlag('--ultra-lite');
  const isLite = isUltraLite || hasFlag('--lite');
  const useSystemFonts = isUltraLite || hasFlag('--system-fonts');
  const onlyScene = flagValue('--scene', '');
  const outOverride = flagValue('--out', '');
  await buildVariant({ onlyScene, isLite, isUltraLite, useSystemFonts, outOverride });
}
