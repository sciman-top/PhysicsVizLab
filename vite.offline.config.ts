import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeConfig, type UserConfig } from 'vite';
import baseConfig from './vite.config.ts';
import { discoverScenes } from './tools/media/discover-scenes.mjs';

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

/**
 * Compile-time XOR + FNV-1a encoder for `src/design/attribution.json` in
 * standalone offline builds. Keeps `attribution.json` as the human-readable
 * SSOT in source while removing plaintext author/brand/QQ literals from the
 * shipped JS bundle (zero runtime overhead: decoded once at module init).
 */
function createOfflineAttributionPlugin() {
  const jsonPath = resolve(REPO_ROOT, 'src/design/attribution.json');
  const tsPath = resolve(REPO_ROOT, 'src/design/attribution.ts').replaceAll('\\', '/');
  return {
    name: 'pvl-offline-attribution-codec',
    enforce: 'pre' as const,
    load(this: { addWatchFile?: (id: string) => void }, id: string) {
      const normalized = id.split('?')[0].replaceAll('\\', '/').toLowerCase();
      if (normalized !== tsPath.toLowerCase()) return null;
      this.addWatchFile?.(jsonPath);
      const raw = JSON.parse(readFileSync(jsonPath, 'utf-8'));
      const payload = {
        a: {
          displayName: raw.author.displayName,
          wechatOfficialAccount: raw.author.wechatOfficialAccount,
          qqGroup: raw.author.qqGroup,
        },
        l: {
          codeName: raw.licenses.code.name,
          contentName: raw.licenses.content.name,
        },
        w: raw.watermarkLines,
      };
      const canonical = JSON.stringify(payload);
      const seed = 0x5a37;
      const encoded: number[] = [];
      let fnv = 0x811c9dc5;
      for (let i = 0; i < canonical.length; i += 1) {
        const code = canonical.charCodeAt(i);
        fnv ^= code;
        fnv = Math.imul(fnv, 0x01000193) >>> 0;
        const mask = (seed ^ ((i * 131 + 17) & 0xffff)) & 0xffff;
        encoded.push((code ^ mask) & 0xffff);
      }
      return [
        `const _d = new Uint16Array([${encoded.join(',')}]);`,
        `const _s = ${seed};`,
        `let _h = 0x811c9dc5, _o = '';`,
        `for (let i = 0; i < _d.length; i += 1) {`,
        `  const c = (_d[i] ^ ((_s ^ ((i * 131 + 17) & 0xffff)) & 0xffff)) & 0xffff;`,
        `  _h = Math.imul(_h ^ c, 0x01000193) >>> 0;`,
        `  _o += String.fromCharCode(c);`,
        `}`,
        `if (_h !== ${fnv}) throw new Error('Attribution integrity check failed');`,
        `const _p = JSON.parse(_o);`,
        `export const ATTRIBUTION_AUTHOR = Object.freeze(_p.a);`,
        `export const ATTRIBUTION_LICENSES = Object.freeze(_p.l);`,
        `export const AUTHOR_WATERMARK_LINES = Object.freeze(_p.w);`,
      ].join('\n');
    },
  };
}

/**
 * Standalone offline single-file HTML build (ADR-041 / ADR-044 / ADR-045).
 *
 * Driven by `tools/media/build-offline-html.mjs` via env flags:
 *   - `PVL_ONLY_SCENE=<slug>`: tree-shakes out all other scenes so 2D/2.5D
 *     lessons carry zero Three.js or GLB bytes.
 *   - `PVL_SYSTEM_FONTS=1`: swaps the ~1 MB film-reproducibility WOFF2 subsets
 *     for a no-op stub when building standalone classroom HTML deliverables.
 */
const useSystemFonts = process.env.PVL_SYSTEM_FONTS === '1';
const onlyScene = process.env.PVL_ONLY_SCENE || null;
const onlySceneMeta = onlyScene ? discoverScenes().find((s) => s.slug === onlyScene) : null;
const skipOfflineHdr = Boolean(onlySceneMeta && onlySceneMeta.offlineHdr === false);

export default mergeConfig(baseConfig, {
  publicDir: false,
  define: {
    __PVL_ONLY_SCENE__: JSON.stringify(onlyScene),
    __PVL_OFFLINE__: JSON.stringify(true),
  },
  plugins: [
    createOfflineAttributionPlugin(),
    ...(useSystemFonts
      ? [
          {
            name: 'pvl-system-fonts-stub',
            enforce: 'pre' as const,
            resolveId(source: string) {
              if (source === './design/fonts' || source.endsWith('/design/fonts') || source.endsWith('/design/fonts.ts')) {
                return resolve('src/design/fonts-noop.ts');
              }
              return null;
            },
          },
        ]
      : []),
    ...(skipOfflineHdr
      ? [
          {
            name: 'pvl-offline-hdr-stub',
            enforce: 'pre' as const,
            resolveId(source: string) {
              if (source.endsWith('studio-512.hdr?url')) {
                return '\0pvl-no-hdr';
              }
              if (source === 'three/examples/jsm/loaders/HDRLoader.js') {
                return '\0pvl-no-hdr-loader';
              }
              return null;
            },
            load(id: string) {
              if (id === '\0pvl-no-hdr') {
                return 'export default "";';
              }
              if (id === '\0pvl-no-hdr-loader') {
                return 'export class HDRLoader { parse() { throw new Error("HDR disabled for offline scene with offlineHdr=false"); } }';
              }
              return null;
            },
          },
        ]
      : []),
  ],
  build: {
    outDir: process.env.PVL_OFFLINE_OUT_DIR || 'dist-offline',
    assetsInlineLimit: 100_000_000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
} satisfies UserConfig);
