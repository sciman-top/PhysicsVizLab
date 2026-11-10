/**
 * Build the offline single-file HTML deliverable (ADR-041).
 *
 * Why this exists: the delivery contract now carries two HTML forms from the
 * SAME canonical build — the multi-file dist (preview / normal web) and one
 * self-contained HTML that runs from file:// on an air-gapped classroom
 * machine. The old pre-ADR-039 single files were rejected because they carried
 * a SECOND physics implementation and procedural geometry; this pipeline has
 * no such second implementation — it inlines the very bytes `pnpm build`
 * produced, so both forms share one model, one TOPOLOGY table and one Stage.
 *
 * Steps: vite build (vite.offline.config.ts) → inline the emitted JS/CSS into
 * index.html → inject the dual-core `renderer: webkit` metas → self-check that
 * no asset file and no external URL survives → write the artifact and print
 * its size and SHA256 (the receipt is the console line; the artifact itself is
 * a generated deliverable and is gitignored, like the MP4/GIF media).
 *
 * Usage: `pnpm build:offline`
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { build } from 'vite';

const OUT_DIR = 'dist-offline';
const ARTIFACT = join('deliverables', '物理动画-离线单文件.html');

const startedAt = Date.now();
await build({ configFile: 'vite.offline.config.ts', logLevel: 'info' });

// Everything must have been inlined by assetsInlineLimit: if a binary asset
// still sits in assets/, the "runs with the network cable pulled" claim is
// already broken and we stop before writing a lie to deliverables/.
const assetsDir = join(OUT_DIR, 'assets');
const leftovers = readdirSync(assetsDir).filter((name) => !name.endsWith('.js') && !name.endsWith('.css'));
if (leftovers.length > 0) {
  console.error(`[OFFLINE] assets still carry unbaked files: ${leftovers.join(', ')}`);
  console.error('[OFFLINE] assetsInlineLimit failed to inline them — aborting instead of shipping a file that needs the network.');
  process.exit(1);
}

let html = readFileSync(join(OUT_DIR, 'index.html'), 'utf-8');

// Inlining replaces attribute references with the file contents. Replacer
// FUNCTIONS (not template strings) are mandatory: minified bundles contain
// `$&`-style sequences that String.replace would treat as patterns, and
// `</script>` inside the bundle would close the tag early — the classic
// escape for that is `<\/script>`, which parses back to the same string.
const inlineFor = (dir) => (tag) => {
  const file = join(OUT_DIR, dir, tag);
  return readFileSync(file, 'utf-8');
};

html = html.replace(
  /<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+\.css)"[^>]*>/g,
  (match, file) => `<style>\n${inlineFor('assets')(file).replace(/<\/style/gi, '<\\/style')}\n</style>`,
);

html = html.replace(
  /<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>/g,
  (match, file) => `<script type="module">\n${inlineFor('assets')(file).replace(/<\/script/gi, '<\\/script')}\n</script>`,
);

// All chunks are folded into one (inlineDynamicImports), so these prefetch
// hints reference nothing and must not survive into the artifact.
html = html.replace(/<link rel="modulepreload"[^>]*>\n?/g, '');

// Dual-core browsers (Qihoo/QQ/360) otherwise fall back to their IE engine on
// file:// pages — the user-set delivery spec's requirement №3.
const WEBKIT_METAS = `    <meta name="renderer" content="webkit" />
    <meta name="force-rendering" content="webkit" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" />`;
html = html.replace(/(<meta charset="UTF-8" \/>)/, `$1\n${WEBKIT_METAS}`);

// Self-check: the artifact may reference no asset files and no external URLs
// in attribute position. URLs inside code comments (license headers) do not
// fetch anything and are fine — the e2e gate proves the stronger claim by
// actually loading the file with the network routes aborting everything.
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

writeFileSync(ARTIFACT, html, 'utf-8');
const bytes = Buffer.byteLength(html, 'utf-8');
const sha256 = createHash('sha256').update(html, 'utf-8').digest('hex');
console.log(`[OFFLINE] ${ARTIFACT}`);
console.log(`[OFFLINE] ${(bytes / 1024 / 1024).toFixed(2)} MB · sha256 ${sha256.slice(0, 16)}… · built in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
