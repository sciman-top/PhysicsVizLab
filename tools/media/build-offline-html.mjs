/**
 * Build standalone single-file offline HTML deliverables (ADR-041 / ADR-044 / ADR-045 / ADR-059).
 *
 * Scene metadata is auto-discovered from `scenes/<topic>/<scene>/scene.json`
 * via `./discover-scenes.mjs`.
 *
 * Canonical deliverable structure (`corepack pnpm build:deliverables`):
 *   `deliverables/PhysicsVizLab合集/`
 *     ├── `index.html` — lightweight on-demand offline catalog entry
 *     ├── `许可与校验/` — bundled licenses + BUILD_SHA256.json
 *     ├── `PPT联动工具/` — borderless PPT/WPS fullscreen launcher + guide
 *     └── `<专题>/<中文名>.html` — standalone 16:9 single-file offline lessons
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { COLLECTION_DIR, discoverScenes } from './discover-scenes.mjs';

const CACHE_DIR = join('.tools', 'offline-cache');

function isUnrelatedSceneFile(relNorm, sceneMeta, allSceneEntryFiles, allSceneSlugs = new Set()) {
  // Skip other scenes' Lesson TSX files so editing one lesson does not bust all sibling caches.
  if (relNorm.startsWith('src/scenes/') && relNorm.endsWith('.tsx')) {
    const ownEntry = sceneMeta.entry ? `src/scenes/${sceneMeta.entry.replace(/^\.\//, '')}.tsx` : '';
    if (allSceneEntryFiles.has(relNorm) && relNorm !== ownEntry) return true;
  }
  // Skip scene-dedicated render subfolders (`src/render/<slug>/` or `src/render/<slug>-*/`) for other scenes.
  const renderSubMatch = relNorm.match(/^src\/render\/([a-z0-9-]+?)(?:-v\d+)?\//u);
  if (renderSubMatch) {
    const folderKey = renderSubMatch[1];
    if ((folderKey === 'rheostat' || allSceneSlugs.has(folderKey)) && sceneMeta.slug !== folderKey) {
      return true;
    }
  }
  // Skip optics subtrees for non-optics scenes so editing optics does not bust non-optics sibling caches.
  const isOpticsScene =
    sceneMeta.topic === 'optics' ||
    sceneMeta.slug === 'convex-lens' ||
    sceneMeta.slug === 'thick-lens-aberrations';
  if (
    !isOpticsScene &&
    (relNorm.startsWith('src/scenes/convexLens/') ||
      relNorm.startsWith('src/render/optics/') ||
      relNorm.startsWith('src/domain/optics/') ||
      relNorm === 'src/render/ConvexLensCanvas.tsx')
  ) {
    return true;
  }
  // Skip thick-lens dedicated files when hashing convex-lens cache key.
  if (
    sceneMeta.slug === 'convex-lens' &&
    (relNorm === 'src/domain/optics/snellThickLens.ts' ||
      relNorm === 'src/render/optics/thickLensRig.ts' ||
      relNorm === 'src/render/optics/ModeDCanvas.tsx' ||
      relNorm === 'src/scenes/convexLens/ThickLensPanel.tsx' ||
      relNorm === 'src/scenes/convexLens/useModeDState.ts')
  ) {
    return true;
  }
  // Skip legacy scene-dedicated renderers for unrelated scenes.
  if (sceneMeta.slug !== 'dc-motor' && (relNorm === 'src/render/Motor3DCanvas.tsx' || relNorm === 'src/render/motor3dVisuals.ts')) return true;
  if (sceneMeta.slug !== 'joule' && relNorm === 'src/render/JouleDrudeCanvas.tsx') return true;
  if (sceneMeta.slug !== 'solenoid-ampere' && relNorm === 'src/render/SolenoidAmpere3DCanvas.tsx') return true;
  if (sceneMeta.slug !== 'magnetic-field' && (relNorm === 'src/render/MagneticField3DCanvas.tsx' || relNorm === 'src/render/magneticEarthTextures.ts')) return true;
  return false;
}

function computeSceneBuildKey(sceneMeta, useSystemFonts, allSceneEntryFiles, allSceneSlugs = new Set()) {
  const roots = [
    'src',
    'scenes', // the virtual registry imports metadata from every scene
    'assets/nameplates',
    ...(sceneMeta.assets ?? []).map((a) => a.uri),
    ...(sceneMeta.modelSpec ? [sceneMeta.modelSpec] : []),
    'index.html',
    'public/icon.svg',
    'vite.config.ts',
    'vite.offline.config.ts',
    'tools/vite/scenes-virtual-plugin.mjs',
    'tools/media/build-offline-html.mjs',
    'tools/media/discover-scenes.mjs',
    'package.json',
    'pnpm-lock.yaml',
    'LICENSE',
    'CONTENT_LICENSE.md',
    'LICENSES/CC-BY-NC-SA-4.0.txt',
    'THIRD_PARTY_NOTICES.md',
  ];
  const files = [];
  const walk = (relPath) => {
    if (!existsSync(relPath)) return;
    const st = statSync(relPath);
    if (st.isDirectory()) {
      for (const name of readdirSync(relPath).sort()) {
        if (name === '__pycache__' || name.endsWith('.test.ts') || name.endsWith('.test.tsx')) continue;
        walk(join(relPath, name));
      }
    } else if (st.isFile()) {
      const relNorm = relPath.replaceAll('\\', '/');
      if (isUnrelatedSceneFile(relNorm, sceneMeta, allSceneEntryFiles, allSceneSlugs)) return;
      files.push(relNorm);
    }
  };
  for (const r of roots) walk(r);
  const hash = createHash('sha256');
  hash.update(`scene=${sceneMeta.slug}|sysFonts=${useSystemFonts ? '1' : '0'}|gzGlb=1|gzJs=1|b64Img=1\n`);
  for (const f of [...new Set(files)].sort()) {
    hash.update(f);
    hash.update('\0');
    hash.update(readFileSync(f));
    hash.update('\n');
  }
  return hash.digest('hex');
}

function parseArgv(argv, { flagsWithValue = [] } = {}) {
  const valueFlags = new Set(flagsWithValue);
  const values = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    if (valueFlags.has(token)) {
      values.set(token, argv[i + 1] ?? '');
      i += 1;
    } else {
      flags.add(token);
    }
  }
  return {
    hasFlag: (name) => flags.has(name),
    flagValue: (name, fallback = '') => values.get(name) ?? fallback,
  };
}

const ATTRIBUTION = JSON.parse(readFileSync('src/design/attribution.json', 'utf-8'));
const escapeHtmlAttr = (value) => value
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');

const VERSIONS_DIR = join('_external', 'versions');
const SINGLE_FILE_TARGET_BYTES = 1.5 * 1024 * 1024;
const SINGLE_FILE_WARN_BYTES = 8 * 1024 * 1024;
/**
 * Threshold above which an inlined ES module script is stored as a gzip-base64
 * `<script type="application/octet-stream">` payload and decoded on demand via
 * browser-native `DecompressionStream('gzip')` (zero WASM, `file://`-safe).
 * Set to 0 so every standalone offline lesson benefits from both smaller file
 * size and resistance against casual plaintext search-and-replace tampering.
 */
const GZIP_MODULE_THRESHOLD_BYTES = 0;

function buildGzipModuleBootstrap({ id, scriptBanner }) {
  return `<script type="module">
${scriptBanner}
let errShown = false;
const showBootErr = (msg) => {
  if (errShown) return;
  errShown = true;
  const root = document.getElementById('root');
  if (root) {
    root.innerHTML = '<div style="padding:24px;color:#f8fafc;font-family:sans-serif;line-height:1.6">' + msg + '</div>';
  }
};
(async () => {
  const el = document.getElementById(${JSON.stringify(id)});
  if (!el) throw new Error('[OFFLINE] Missing compressed module payload: ${id}');
  if (typeof DecompressionStream !== 'function') {
    showBootErr('当前浏览器内核不支持 DecompressionStream，请升级至 Chrome 80+ / Edge 80+。');
    throw new Error('[OFFLINE] DecompressionStream unavailable');
  }
  const b64 = (el.textContent || '').replace(/\\s+/g, '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const decompressed = await new Response(
    new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
  ).arrayBuffer();
  const url = URL.createObjectURL(new Blob([decompressed], { type: 'text/javascript' }));
  try {
    await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
})().catch((err) => {
  console.error('[OFFLINE] Module bootstrap failed:', err);
  showBootErr('离线课件脚本解压或初始化失败，请使用 Chrome / Edge 浏览器重新打开此文件。');
});
</script>`;
}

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
const ALL_SCENE_ENTRY_FILES = new Set(
  DISCOVERED_SCENES.filter((s) => s.entry).map((s) => `src/scenes/${s.entry.replace(/^\.\//, '')}.tsx`),
);

/**
 * Extract large inlined GLB / Radiance HDR / WebP base64 literals out of
 * `<script type="module">` into dedicated `<script type="application/octet-stream">`
 * blocks (ADR-059).
 * - GLB & HDR payloads are gzip-compressed (`data-encoding="gzip-base64"`) and
 *   decoded via `DecompressionStream` (`pvl-gz-asset:<id>`).
 * - Already-compressed large WebP images (>= 16 KiB) are extracted as single-pass
 *   `data-encoding="base64"` blocks (`pvl-b64-asset:<id>`) so they avoid double
 *   base64+gzip inflation inside the compressed JS module payload.
 */
function extractOfflineBinaryPayloads(jsSource) {
  const gzPayloads = [];
  const b64Payloads = [];
  const gzPattern = /(["'`])data:(?:application\/octet-stream|model\/gltf-binary|image\/vnd\.radiance);base64,([A-Za-z0-9+/=]{16384,})\1/g;
  let transformed = jsSource.replace(gzPattern, (fullMatch, quote, b64) => {
    const raw = Buffer.from(b64, 'base64');
    // Verify payload magic before transforming: GLB ("glTF") or Radiance HDR
    // ("#?RADIANCE", the CC0 studio environment inlined for offline 3D lessons).
    const isGlb =
      raw.byteLength >= 12 && raw[0] === 0x67 && raw[1] === 0x6c && raw[2] === 0x54 && raw[3] === 0x46;
    const isRadianceHdr = raw.byteLength >= 12 && raw[0] === 0x23 && raw[1] === 0x3f && raw[2] === 0x52 && raw[3] === 0x41;
    if (!isGlb && !isRadianceHdr) {
      return fullMatch;
    }
    const gz = gzipSync(raw, { level: 9 });
    const gzB64 = gz.toString('base64');
    const id = `pvl-gz-asset-${gzPayloads.length}`;
    gzPayloads.push({
      id,
      rawBytes: raw.byteLength,
      gzBytes: gz.byteLength,
      origChars: b64.length,
      gzChars: gzB64.length,
      gzB64,
    });
    return `${quote}pvl-gz-asset:${id}${quote}`;
  });
  const webpPattern = /(["'`])data:(image\/webp);base64,([A-Za-z0-9+/=]{16384,})\1/g;
  transformed = transformed.replace(webpPattern, (fullMatch, quote, mime, b64) => {
    const raw = Buffer.from(b64, 'base64');
    // Verify WebP RIFF....WEBP header before extracting.
    const isWebp =
      raw.byteLength >= 12
      && raw[0] === 0x52 && raw[1] === 0x49 && raw[2] === 0x46 && raw[3] === 0x46
      && raw[8] === 0x57 && raw[9] === 0x45 && raw[10] === 0x42 && raw[11] === 0x50;
    if (!isWebp) {
      return fullMatch;
    }
    const id = `pvl-b64-asset-${b64Payloads.length}`;
    b64Payloads.push({
      id,
      mime,
      rawBytes: raw.byteLength,
      b64,
    });
    return `${quote}pvl-b64-asset:${id}${quote}`;
  });
  return { js: transformed, gzPayloads, b64Payloads };
}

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
  forceRebuild = false,
  previousArtifacts = new Map(),
}) {
  if (!onlyScene || !VALID_SCENES.has(onlyScene)) {
    console.error(`[OFFLINE] Unsupported --scene "${onlyScene || ''}". Expected one of: ${[...VALID_SCENES].join(', ')}`);
    process.exit(1);
  }

  const sceneMeta = SCENE_BY_SLUG.get(onlyScene);
  const OUT_DIR = join('dist-offline', onlyScene);
  const targetCollectionDir = process.env.PVL_COLLECTION_DIR_OVERRIDE || COLLECTION_DIR;
  const ARTIFACT = outOverride || join(targetCollectionDir, sceneMeta.topicLabel, sceneMeta.fileName);
  const startedAt = Date.now();
  const buildKey = computeSceneBuildKey(sceneMeta, useSystemFonts, ALL_SCENE_ENTRY_FILES, VALID_SCENES);
  const cacheMetaPath = join(CACHE_DIR, `${onlyScene}.json`);
  const cacheHtmlPath = join(CACHE_DIR, `${onlyScene}.html`);

  const prevSnapshotPath = process.env.PVL_PREV_SNAPSHOT_DIR
    ? join(process.env.PVL_PREV_SNAPSHOT_DIR, `${onlyScene}.html`)
    : '';
  const readPreviousHtml = () => {
    if (previousArtifacts.has(ARTIFACT)) return previousArtifacts.get(ARTIFACT);
    if (prevSnapshotPath && existsSync(prevSnapshotPath)) return readFileSync(prevSnapshotPath, 'utf-8');
    if (existsSync(ARTIFACT)) return readFileSync(ARTIFACT, 'utf-8');
    return null;
  };

  if (!forceRebuild && existsSync(cacheMetaPath) && existsSync(cacheHtmlPath)) {
    try {
      const cached = JSON.parse(readFileSync(cacheMetaPath, 'utf-8'));
      if (cached.buildKey === buildKey) {
        const html = readFileSync(cacheHtmlPath, 'utf-8');
        const previousHtml = readPreviousHtml();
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
          + `sha256 ${sha256.slice(0, 16)}… · CACHE HIT (${Date.now() - startedAt}ms)`,
        );
        return;
      }
    } catch {
      // Cache unreadable; fall through to fresh build.
    }
  }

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

  const sanitizeComment = (value) => String(value).replaceAll('*/', '*\\/');
  const scriptBanner = [
    '/*!',
    ` * ${sanitizeComment(ATTRIBUTION.projectName)} — ${sanitizeComment(sceneMeta.label)}`,
    ` * Author: ${sanitizeComment(ATTRIBUTION.author.copyrightHolder)}`,
    ` * ${sanitizeComment(ATTRIBUTION.licenses.dualSummary)}`,
    ' */',
  ].join('\n');

  const extractedGlbPayloads = [];
  const extractedB64Payloads = [];
  const extractedJsPayloads = [];
  const rawJsBundles = [];
  html = html.replace(
    /<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>/g,
    (_match, file) => {
      let jsContent = inlineFor('assets')(file);
      rawJsBundles.push(jsContent);
      if (sceneMeta.renderEngine === '3d') {
        const extracted = extractOfflineBinaryPayloads(jsContent);
        jsContent = extracted.js;
        extractedGlbPayloads.push(...extracted.gzPayloads);
        extractedB64Payloads.push(...extracted.b64Payloads);
      }
      const rawJsBytes = Buffer.byteLength(jsContent, 'utf-8');
      if (rawJsBytes > GZIP_MODULE_THRESHOLD_BYTES) {
        const gz = gzipSync(Buffer.from(jsContent, 'utf-8'), { level: 9 });
        const id = `pvl-gz-module-${extractedJsPayloads.length}`;
        extractedJsPayloads.push({
          id,
          rawBytes: rawJsBytes,
          gzBytes: gz.byteLength,
          gzB64: gz.toString('base64'),
        });
        return buildGzipModuleBootstrap({ id, scriptBanner });
      }
      const safeJs = jsContent.replace(/(\\*)(<\/script)/gi, (_m, slashes, tag) =>
        slashes.length % 2 === 0 ? `${slashes}<\\${tag.slice(1)}` : `${slashes}${tag}`,
      );
      return `<script type="module">\n${scriptBanner}\n${safeJs}\n</script>`;
    },
  );

  html = html.replace(/<link rel="(?:modulepreload|manifest)"[^>]*>\n?/g, '');
  if (existsSync('public/icon.svg')) {
    const iconB64 = readFileSync('public/icon.svg').toString('base64');
    html = html.replace(
      /<link rel="icon"[^>]*href="\.\/icon\.svg"[^>]*>/g,
      `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${iconB64}" />`,
    );
  } else {
    html = html.replace(/<link rel="icon"[^>]*>\n?/g, '');
  }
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
  }, null, 2).replace(/</g, '\\u003c');

  const WEBKIT_METAS = `    <meta name="renderer" content="webkit" />
    <meta name="force-rendering" content="webkit" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />
    <meta name="author" content="${escapeHtmlAttr(ATTRIBUTION.author.metaAuthor)}" />
    <meta name="copyright" content="${escapeHtmlAttr(ATTRIBUTION.licenses.metaCopyright)}" />
    <meta name="license" content="${escapeHtmlAttr(ATTRIBUTION.licenses.dualSummary)}" />
    <script type="application/ld+json">
${jsonLd}
    </script>`;
  const escapedTitle = escapeHtmlAttr(sceneMeta.label);
  html = html.replace(/<meta\s+charset=["']?utf-8["']?\s*\/?>/i, (m) => `${m}\n${WEBKIT_METAS}`);
  html = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapedTitle}</title>`);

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
  const gzAssetTags = [
    ...extractedGlbPayloads.map(
      (p) =>
        `<script type="application/octet-stream" id="${p.id}" data-asset-ref="pvl-gz-asset:${p.id}" data-encoding="gzip-base64" data-raw-bytes="${p.rawBytes}">\n${p.gzB64}\n</script>`,
    ),
    ...extractedB64Payloads.map(
      (p) =>
        `<script type="application/octet-stream" id="${p.id}" data-asset-ref="pvl-b64-asset:${p.id}" data-encoding="base64" data-mime="${p.mime}" data-raw-bytes="${p.rawBytes}">\n${p.b64}\n</script>`,
    ),
    ...extractedJsPayloads.map(
      (p) =>
        `<script type="application/octet-stream" id="${p.id}" data-encoding="gzip-base64" data-raw-bytes="${p.rawBytes}">\n${p.gzB64}\n</script>`,
    ),
  ].join('\n');
  const bodyCloseIdx = html.toLowerCase().lastIndexOf('</body>');
  if (bodyCloseIdx === -1) {
    console.error('[OFFLINE] self-check failed: missing closing </body> tag.');
    process.exit(1);
  }
  const injectedTail = `${gzAssetTags ? `${gzAssetTags}\n` : ''}<script type="text/plain" id="pvl-license-bundle">\n${licenseBundleText}\n</script>\n`;
  html = `${html.slice(0, bodyCloseIdx)}${injectedTail}${html.slice(bodyCloseIdx)}`;

  // Strip inert metadata/license text blocks before scanning for live external URLs
  const executableHtml = html
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/gi, '')
    .replace(/<script type="text\/plain" id="pvl-license-bundle">[\s\S]*?<\/script>/gi, '');
  const attributeUrlPatterns = [
    [/\b(?:src|href|action|poster)\s*=\s*["'](?:https?:)?\/\//gi, 'external http(s) or protocol-relative attribute'],
    [/url\(\s*["']?(?:https?:)?\/\//gi, 'external CSS url(...)'],
    [/\b(?:src|href|action|poster)\s*=\s*["']\.\//gi, 'leftover relative file reference'],
  ];
  for (const [pattern, label] of attributeUrlPatterns) {
    const hits = executableHtml.match(pattern);
    if (hits) {
      console.error(`[OFFLINE] self-check failed: ${hits.length} × ${label}`);
      process.exit(1);
    }
  }

  if (/<script\b[^>]*\bsrc\s*=/i.test(executableHtml) || /<link rel="stylesheet"/.test(html)) {
    console.error('[OFFLINE] self-check failed: a module script or stylesheet link was not inlined.');
    process.exit(1);
  }
  if (rawJsBundles.length === 0) {
    console.error('[OFFLINE] self-check failed: no JS module bundle was inlined for inspection.');
    process.exit(1);
  }

  // Inspect both final HTML and uncompressed JS bundles so gzip-base64 module
  // wrapping cannot hide accidental Three.js, GLB, WOFF2, or live external fetch leaks.
  const rawJsCombined = rawJsBundles.join('\n');
  if (
    extractedB64Payloads.length > 0 &&
    (!rawJsCombined.includes('pvl-b64-asset:') || !rawJsCombined.includes('dataset.mime'))
  ) {
    console.error('[OFFLINE] self-check failed: extracted base64 WebP payloads but bundle lacks active resolveOfflineImageUrl decoder.');
    process.exit(1);
  }
  const combinedUncompressed = `${html}\n${rawJsCombined}`;
  const liveExternalJsFetch = rawJsCombined.match(/\bfetch\(\s*["'`](?:https?:)?\/\//g);
  if (liveExternalJsFetch) {
    console.error(`[OFFLINE] self-check failed: ${liveExternalJsFetch.length} × live external fetch(...) in JS bundle.`);
    process.exit(1);
  }
  const expectsNo3D = sceneMeta.renderEngine !== '3d';
  if (expectsNo3D) {
    if (
      combinedUncompressed.includes('WebGLRenderer')
      || combinedUncompressed.includes('Rheostat_GLB')
      || combinedUncompressed.includes('data:model/gltf-binary')
      || combinedUncompressed.includes('data:application/octet-stream')
    ) {
      console.error('[OFFLINE] self-check failed: 2D/2.5D artifact unexpectedly bundled Three.js or GLB bytes.');
      process.exit(1);
    }
  }
  if (useSystemFonts && combinedUncompressed.includes('data:font/woff2')) {
    console.error('[OFFLINE] self-check failed: system-fonts artifact unexpectedly inlined WOFF2 fonts.');
    process.exit(1);
  }

  // Attribution & complete bundled licensing self-check (ADR-051)
  const requiredMetaSnippets = [
    `<title>${escapedTitle}</title>`,
    `<meta name="author" content="${escapeHtmlAttr(ATTRIBUTION.author.metaAuthor)}" />`,
    `Author: ${sanitizeComment(ATTRIBUTION.author.copyrightHolder)}`,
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

  const previousHtml = readPreviousHtml();
  if (previousHtml) {
    archiveIfChanged(sceneMeta.topicLabel, sceneMeta.label, previousHtml, html);
  }
  mkdirSync(join(ARTIFACT, '..'), { recursive: true });
  writeFileSync(ARTIFACT, html, 'utf-8');
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(cacheHtmlPath, html, 'utf-8');
  writeFileSync(cacheMetaPath, `${JSON.stringify({ slug: onlyScene, buildKey, builtAt: new Date().toISOString() }, null, 2)}\n`, 'utf-8');
  const bytes = Buffer.byteLength(html, 'utf-8');
  const sha256 = createHash('sha256').update(html, 'utf-8').digest('hex');
  console.log(`[OFFLINE] ${ARTIFACT}`);
  const gzSummaryParts = [];
  if (extractedGlbPayloads.length > 0) {
    gzSummaryParts.push(
      `gz-glb=${extractedGlbPayloads.map((p) => `${(p.rawBytes / 1024).toFixed(0)}→${(p.gzBytes / 1024).toFixed(0)} KiB`).join(',')}`,
    );
  }
  if (extractedJsPayloads.length > 0) {
    gzSummaryParts.push(
      `gz-js=${extractedJsPayloads.map((p) => `${(p.rawBytes / 1024).toFixed(0)}→${(p.gzBytes / 1024).toFixed(0)} KiB`).join(',')}`,
    );
  }
  const gzSummary = gzSummaryParts.length > 0 ? ` · ${gzSummaryParts.join(' · ')}` : '';
  console.log(
    `[OFFLINE] scene=${onlyScene} · ${(bytes / 1024 / 1024).toFixed(2)} MB (${Math.round(bytes / 1024)} KiB)${gzSummary} · `
    + `sha256 ${sha256.slice(0, 16)}… · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`,
  );
  if (bytes > SINGLE_FILE_WARN_BYTES) {
    console.warn(
      `[OFFLINE] WARNING: ${ARTIFACT} exceeds ${(SINGLE_FILE_WARN_BYTES / 1024 / 1024).toFixed(0)} MB `
      + `(${(bytes / 1024 / 1024).toFixed(2)} MB).`,
    );
  } else if (bytes > SINGLE_FILE_TARGET_BYTES) {
    console.warn(
      `[OFFLINE] NOTE: ${ARTIFACT} exceeds ${(SINGLE_FILE_TARGET_BYTES / 1024 / 1024).toFixed(1)} MB target `
      + `(${(bytes / 1024 / 1024).toFixed(2)} MB).`,
    );
  }
}

if (process.argv.includes('--clean')) {
  await cleanDeliverables();
  console.log('[OFFLINE] cleaned deliverables/*.html and deliverables/PhysicsVizLab合集/');
  process.exit(0);
}

const SELF_PATH = fileURLToPath(import.meta.url);

function runSceneWorker(slug, embedFonts, forceRebuild) {
  return new Promise((resolvePromise, rejectPromise) => {
    const workerArgs = [SELF_PATH, '--scene', slug];
    if (embedFonts) workerArgs.push('--embed-fonts');
    if (forceRebuild) workerArgs.push('--force');
    const child = spawn(process.execPath, workerArgs, {
      stdio: 'inherit',
      env: process.env,
    });
    child.on('error', rejectPromise);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else rejectPromise(new Error(`[OFFLINE] worker for "${slug}" exited with code ${code}`));
    });
  });
}

async function runPool(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      await worker(items[idx]);
    }
  });
  await Promise.all(runners);
}

async function renameDirWithRetry(src, dst) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      renameSync(src, dst);
      return;
    } catch (err) {
      if (attempt === 5) throw err;
      await sleep(150 * (attempt + 1));
    }
  }
}

async function swapCollectionDirAtomically(stagingDir) {
  const backupDir = join('dist-offline', '.collection-prev');
  rmSync(backupDir, { recursive: true, force: true });
  // Remove legacy root-level standalone HTML copies if present
  if (existsSync('deliverables')) {
    for (const name of readdirSync('deliverables')) {
      if (name.endsWith('.html')) {
        await rm(join('deliverables', name), { force: true });
      }
    }
  }
  const hadPrevious = existsSync(COLLECTION_DIR);
  if (hadPrevious) {
    await renameDirWithRetry(COLLECTION_DIR, backupDir);
  }
  try {
    await renameDirWithRetry(stagingDir, COLLECTION_DIR);
  } catch (err) {
    if (hadPrevious && existsSync(backupDir) && !existsSync(COLLECTION_DIR)) {
      try {
        await renameDirWithRetry(backupDir, COLLECTION_DIR);
      } catch {
        // Keep backupDir intact for manual recovery if rollback also hits a lock.
      }
    }
    throw err;
  }
  if (hadPrevious) {
    rmSync(backupDir, { recursive: true, force: true });
  }
}

const { hasFlag, flagValue } = parseArgv(process.argv.slice(2), {
  flagsWithValue: ['--scene', '--out'],
});
const onlyScene = flagValue('--scene', '');
const outOverride = flagValue('--out', '');
const embedFonts = hasFlag('--embed-fonts');
const forceRebuild = hasFlag('--force');

if (onlyScene) {
  await buildLesson({ onlyScene, useSystemFonts: !embedFonts, outOverride, forceRebuild });
} else {
  const startedAll = Date.now();
  const prevSnapshotDir = join('dist-offline', '.prev-snapshots');
  const stagingCollectionDir = join('dist-offline', '.collection-staging');
  rmSync(prevSnapshotDir, { recursive: true, force: true });
  rmSync(stagingCollectionDir, { recursive: true, force: true });
  mkdirSync(stagingCollectionDir, { recursive: true });
  let hasPrevSnapshots = false;
  for (const scene of DISCOVERED_SCENES) {
    const artifactPath = join(COLLECTION_DIR, scene.topicLabel, scene.fileName);
    if (existsSync(artifactPath)) {
      if (!hasPrevSnapshots) {
        mkdirSync(prevSnapshotDir, { recursive: true });
        hasPrevSnapshots = true;
      }
      writeFileSync(join(prevSnapshotDir, `${scene.slug}.html`), readFileSync(artifactPath, 'utf-8'), 'utf-8');
    }
  }
  if (hasPrevSnapshots) {
    process.env.PVL_PREV_SNAPSHOT_DIR = prevSnapshotDir;
  }
  process.env.PVL_COLLECTION_DIR_OVERRIDE = stagingCollectionDir;
  const concurrency = Math.max(1, Math.min(4, cpus().length));
  try {
    await runPool(DISCOVERED_SCENES, concurrency, (scene) => runSceneWorker(scene.slug, embedFonts, forceRebuild));
    await swapCollectionDirAtomically(stagingCollectionDir);
  } finally {
    delete process.env.PVL_PREV_SNAPSHOT_DIR;
    delete process.env.PVL_COLLECTION_DIR_OVERRIDE;
    rmSync(prevSnapshotDir, { recursive: true, force: true });
    rmSync(stagingCollectionDir, { recursive: true, force: true });
  }
  console.log(
    `[OFFLINE] Built ${DISCOVERED_SCENES.length} scene(s) with concurrency=${concurrency} in `
    + `${((Date.now() - startedAll) / 1000).toFixed(1)}s`,
  );
}
