/**
 * Build standalone single-file offline HTML deliverables (ADR-041 / ADR-044 / ADR-045).
 *
 * Scene metadata is auto-discovered from `scenes/<topic>/<scene>/scene.json`
 * and `storyboard/shots.json` via `./discover-scenes.mjs`.
 *
 * Canonical deliverable structure (`corepack pnpm build:deliverables`):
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
import { COLLECTION_DIR, discoverScenes } from './discover-scenes.mjs';

const ATTRIBUTION = JSON.parse(readFileSync('src/design/attribution.json', 'utf-8'));
const escapeHtmlAttr = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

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
  await rm(COLLECTION_DIR, { recursive: true, force: true });
}

async function buildLesson({
  onlyScene,
  useSystemFonts = true,
  outOverride = '',
  previousArtifacts = new Map(),
}) {
  if (!onlyScene || !VALID_SCENES.has(onlyScene)) {
    console.error(`[OFFLINE] Unsupported --scene "${onlyScene || ''}". Expected one of: ${[...VALID_SCENES].join(', ')}`);
    process.exit(1);
  }

  const sceneMeta = SCENE_BY_SLUG.get(onlyScene);
  const OUT_DIR = join('dist-offline', onlyScene);
  const ARTIFACT = outOverride || join(COLLECTION_DIR, sceneMeta.topicLabel, `${sceneMeta.label}.html`);

  const startedAt = Date.now();

  rmSync(OUT_DIR, { recursive: true, force: true });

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

  const scriptBanner = [
    '/*!',
    ` * ${ATTRIBUTION.projectName} — ${sceneMeta.label}`,
    ` * Author: ${ATTRIBUTION.author.copyrightHolder}`,
    ` * ${ATTRIBUTION.licenses.dualSummary}`,
    ' */',
  ].join('\n');

  html = html.replace(
    /<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>/g,
    (_match, file) => `<script type="module">\n${scriptBanner}\n${inlineFor('assets')(file).replace(/<\/script/gi, '<\\/script')}\n</script>`,
  );

  html = html.replace(/<link rel="modulepreload"[^>]*>\n?/g, '');
  // Strip any root index.html attribution metas before re-injecting from the single source of truth
  html = html.replace(/^\s*<meta name="(?:author|copyright|license)"[^>]*\/>\r?\n/gm, '');

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'LearningResource',
    name: `${ATTRIBUTION.projectName} — ${sceneMeta.label}`,
    inLanguage: 'zh-CN',
    educationalLevel: '初中物理',
    author: {
      '@type': 'Person',
      name: ATTRIBUTION.author.displayName,
      alternateName: [ATTRIBUTION.author.brandName, ATTRIBUTION.author.githubHandle],
      url: ATTRIBUTION.repositoryUrl,
    },
    copyrightHolder: {
      '@type': 'Person',
      name: ATTRIBUTION.author.copyrightHolder,
    },
    license: ATTRIBUTION.licenses.content.url,
    isBasedOn: ATTRIBUTION.repositoryUrl,
  }, null, 2).replace(/<\/script/gi, '<\\/script');

  const WEBKIT_METAS = `    <meta name="renderer" content="webkit" />
    <meta name="force-rendering" content="webkit" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />
    <meta name="author" content="${escapeHtmlAttr(ATTRIBUTION.author.metaAuthor)}" />
    <meta name="copyright" content="${escapeHtmlAttr(ATTRIBUTION.licenses.metaCopyright)}" />
    <meta name="license" content="${escapeHtmlAttr(ATTRIBUTION.licenses.dualSummary)}" />
    <script type="application/ld+json">
${jsonLd}
    </script>`;
  html = html.replace(/(<meta charset="UTF-8" \/>)/, `$1\n${WEBKIT_METAS}`);
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${sceneMeta.label}</title>`);

  // Embed full local license texts (MIT + CONTENT_LICENSE + THIRD_PARTY_NOTICES)
  // so every standalone single-file HTML carries complete licensing terms even when
  // distributed individually outside the repository or catalog folder (zero external URLs).
  const licenseBundleText = [
    '=== CODE LICENSE (MIT) ===',
    readFileSync('LICENSE', 'utf-8').trim(),
    '',
    '=== CONTENT & 3D ASSET LICENSE (CC BY-NC-SA 4.0) ===',
    readFileSync('CONTENT_LICENSE.md', 'utf-8').trim(),
    '',
    '=== THIRD-PARTY NOTICES ===',
    readFileSync('THIRD_PARTY_NOTICES.md', 'utf-8').trim(),
  ].join('\n').replace(/<\/script/gi, '<\\/script');
  html = html.replace(
    '</body>',
    `<script type="text/plain" id="pvl-license-bundle">\n${licenseBundleText}\n</script>\n</body>`,
  );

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

  const expectsNo3D = sceneMeta.renderEngine !== '3d';
  if (expectsNo3D) {
    if (
      html.includes('WebGLRenderer')
      || html.includes('Rheostat_GLB')
      || html.includes('data:model/gltf-binary')
      || html.includes('data:application/octet-stream')
    ) {
      console.error('[OFFLINE] self-check failed: 2D/2.5D artifact unexpectedly bundled Three.js or GLB bytes.');
      process.exit(1);
    }
  }
  if (useSystemFonts && html.includes('data:font/woff2')) {
    console.error('[OFFLINE] self-check failed: system-fonts artifact unexpectedly inlined WOFF2 fonts.');
    process.exit(1);
  }

  // Attribution & complete bundled licensing self-check (ADR-051)
  const requiredMetaSnippets = [
    `<title>${sceneMeta.label}</title>`,
    `<meta name="author" content="${escapeHtmlAttr(ATTRIBUTION.author.metaAuthor)}" />`,
    `Author: ${ATTRIBUTION.author.copyrightHolder}`,
    'id="pvl-license-bundle"',
    'type="application/ld+json"',
    '"@type": "LearningResource"',
    'Permission is hereby granted, free of charge',
    ATTRIBUTION.licenses.content.name,
    ATTRIBUTION.licenses.content.spdx,
    ATTRIBUTION.licenses.content.url,
    'THIRD-PARTY NOTICES',
    ATTRIBUTION.author.displayName,
    ATTRIBUTION.author.brandName,
  ];
  for (const snippet of requiredMetaSnippets) {
    if (!html.includes(snippet)) {
      console.error(`[OFFLINE] self-check failed: missing required attribution/metadata snippet "${snippet}".`);
      process.exit(1);
    }
  }

  const previousHtml = previousArtifacts.get(ARTIFACT)
    ?? (existsSync(ARTIFACT) ? readFileSync(ARTIFACT, 'utf-8') : null);
  if (previousHtml) {
    archiveIfChanged(sceneMeta.topicLabel, sceneMeta.label, previousHtml, html);
  }
  mkdirSync(join(ARTIFACT, '..'), { recursive: true });
  writeFileSync(ARTIFACT, html, 'utf-8');
  const bytes = Buffer.byteLength(html, 'utf-8');
  const sha256 = createHash('sha256').update(html, 'utf-8').digest('hex');
  console.log(`[OFFLINE] ${ARTIFACT}`);
  console.log(
    `[OFFLINE] scene=${onlyScene} · ${(bytes / 1024 / 1024).toFixed(2)} MB (${Math.round(bytes / 1024)} KiB) · `
    + `sha256 ${sha256.slice(0, 16)}… · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
  if (bytes > SINGLE_FILE_WARN_BYTES) {
    console.warn(
      `[OFFLINE] WARNING: ${ARTIFACT} exceeds ${(SINGLE_FILE_WARN_BYTES / 1024 / 1024).toFixed(0)} MB `
      + `(${(bytes / 1024 / 1024).toFixed(2)} MB).`,
    );
  }
}

if (process.argv.includes('--clean')) {
  await cleanDeliverables();
  console.log('[OFFLINE] cleaned deliverables/*.html and deliverables/PhysicsVizLab合集/');
  process.exit(0);
}

const { hasFlag, flagValue } = parseArgv(process.argv.slice(2), {
  flagsWithValue: ['--scene', '--out'],
});
const onlyScene = flagValue('--scene', '');
const outOverride = flagValue('--out', '');
const embedFonts = hasFlag('--embed-fonts');

if (onlyScene) {
  await buildLesson({ onlyScene, useSystemFonts: !embedFonts, outOverride });
} else {
  const previousArtifacts = new Map();
  for (const scene of DISCOVERED_SCENES) {
    const artifactPath = join(COLLECTION_DIR, scene.topicLabel, `${scene.label}.html`);
    if (existsSync(artifactPath)) {
      previousArtifacts.set(artifactPath, readFileSync(artifactPath, 'utf-8'));
    }
  }
  await cleanDeliverables();
  for (const scene of DISCOVERED_SCENES) {
    // Standalone classroom lessons (ADR-045/ADR-047) use minimal DOM chrome with zero
    // Chinese canvas text; omit the ~1 MB film-reproducibility WOFF2 corpus to cut
    // standalone 2D HTML size by ~78% (~270 KB vs 1.23 MB). The `?render=1` media
    // capture pipeline still bundles self-hosted fonts via `vite.config.ts`.
    await buildLesson({ onlyScene: scene.slug, useSystemFonts: !embedFonts, previousArtifacts });
  }
}
