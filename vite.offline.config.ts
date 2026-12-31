import { resolve } from 'node:path';
import { mergeConfig, type UserConfig } from 'vite';
import baseConfig from './vite.config.ts';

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

export default mergeConfig(baseConfig, {
  publicDir: false,
  define: {
    __PVL_ONLY_SCENE__: JSON.stringify(onlyScene),
    __PVL_OFFLINE__: JSON.stringify(true),
  },
  plugins: [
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
    ...(onlyScene === 'convex-lens'
      ? [
          {
            name: 'pvl-offline-convex-lens-hdr-stub',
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
                return 'export class HDRLoader { parse() { throw new Error("HDR disabled in offline convex-lens"); } }';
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
