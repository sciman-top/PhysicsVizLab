import { resolve } from 'node:path';
import { mergeConfig, type UserConfig } from 'vite';
import baseConfig from './vite.config.ts';

/**
 * Single-file offline build (ADR-041 / ADR-043).
 *
 * Supports four same-source offline variants controlled by env flags:
 *   - Full 3-scene offline HTML (default): real 3D WebGL2 + GLB + all 3 scenes.
 *   - Lightweight no-3D offline HTML (`PVL_LITE=1`): tree-shakes out `three`
 *     and `rheostat.glb`, replacing the 3D canvas with the same-source 2D
 *     `RheostatLiteCanvas` while keeping all 3 scenes interactive & bundled fonts.
 *   - Ultra-light offline HTML (`PVL_LITE=1 PVL_SYSTEM_FONTS=1`): additionally
 *     omits the ~1 MB inlined WOFF2 subsets and relies on host OS fonts (~320 KB).
 *   - Single-scene focused offline HTML (`PVL_ONLY_SCENE=<id>`): bundles only
 *     the requested lesson for minimal size and instant classroom launch.
 */
const isLite = process.env.PVL_LITE === '1';
const useSystemFonts = process.env.PVL_SYSTEM_FONTS === '1';
const onlyScene = process.env.PVL_ONLY_SCENE || null;

export default mergeConfig(baseConfig, {
  define: {
    __PVL_LITE__: JSON.stringify(isLite),
    __PVL_ONLY_SCENE__: JSON.stringify(onlyScene),
    __PVL_OFFLINE__: JSON.stringify(true),
  },
  ...(useSystemFonts
    ? {
        plugins: [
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
        ],
      }
    : {}),
  build: {
    outDir: process.env.PVL_OFFLINE_OUT_DIR || 'dist-offline',
    assetsInlineLimit: 100_000_000,
    rolldownOptions: { output: { codeSplitting: false } },
  },
} satisfies UserConfig);
