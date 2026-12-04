/**
 * Build offline single-file HTML deliverables (ADR-041 / ADR-043).
 *
 * Variants built from the SAME canonical source:
 *   1. Full 3-scene offline HTML (default):
 *        `pnpm build:offline` -> `deliverables/物理动画-离线单文件.html`
 *   2. Ultra-light no-3D offline HTML (`--lite`):
 *        `pnpm build:offline:lite` -> `deliverables/物理动画-轻量无3D离线版.html`
 *        Tree-shakes out Three.js and rheostat.glb completely; uses the
 *        same-source 2D `RheostatLiteCanvas` plus Joule (2D) & DC Motor (2.5D).
 *   3. Single-scene focused offline HTML (`--scene <rheostat|joule|dc-motor> [--lite]`):
 *        `node tools/media/build-offline-html.mjs --scene joule`
 *        Bundles only one lesson for minimal size and instant classroom launch.
 *
 * Every variant runs from file:// with zero network requests and is machine
 * self-checked for zero leftover asset URLs, zero external http(s) attributes,
 * and (in --lite or 2D-only scene builds) zero Three.js WebGLRenderer residue.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { build } from 'vite';
import { parseArgv } from '../storyboard/lib/cli.mjs';

const VALID_SCENES = new Set(['rheostat', 'joule', 'dc-motor']);
const SCENE_CN = {
  rheostat: '滑动变阻器',
  joule: '焦耳热',
  'dc-motor': '直流电动机',
};

const { hasFlag, flagValue } = parseArgv(process.argv.slice(2), {
  flagsWithValue: ['--scene', '--out'],
});

const isUltraLite = hasFlag('--ultra-lite');
const isLite = isUltraLite || hasFlag('--lite');
const useSystemFonts = isUltraLite || hasFlag('--system-fonts');
const onlyScene = flagValue('--scene', '');
if (onlyScene && !VALID_SCENES.has(onlyScene)) {
  console.error(`[OFFLINE] Unsupported --scene "${onlyScene}". Expected one of: ${[...VALID_SCENES].join(', ')}`);
  process.exit(1);
}

const variantSlug = [onlyScene || 'all', isUltraLite ? 'ultra-lite' : isLite ? 'lite' : 'full'].join('-');
const OUT_DIR = join('dist-offline', variantSlug);
const suffix = isUltraLite ? '-极简无3D' : isLite ? '-轻量无3D' : '';
const defaultArtifactName = onlyScene
  ? `物理动画-${SCENE_CN[onlyScene]}${suffix}-离线版.html`
  : isUltraLite
    ? '物理动画-极简无3D离线版.html'
    : isLite
      ? '物理动画-轻量无3D离线版.html'
      : '物理动画-离线单文件.html';
const ARTIFACT = flagValue('--out', join('deliverables', defaultArtifactName));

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

const inlineFor = (dir) => (tag) => {
  const file = join(OUT_DIR, dir, tag);
  return readFileSync(file, 'utf-8');
};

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

mkdirSync(join(ARTIFACT, '..'), { recursive: true });
writeFileSync(ARTIFACT, html, 'utf-8');
const bytes = Buffer.byteLength(html, 'utf-8');
const sha256 = createHash('sha256').update(html, 'utf-8').digest('hex');
console.log(`[OFFLINE] ${ARTIFACT}`);
console.log(
  `[OFFLINE] variant=${variantSlug} · ${(bytes / 1024 / 1024).toFixed(2)} MB (${Math.round(bytes / 1024)} KiB) · `
  + `sha256 ${sha256.slice(0, 16)}… · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
);
