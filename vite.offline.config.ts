import { mergeConfig, type UserConfig } from 'vite';
import baseConfig from './vite.config';

/**
 * Single-file offline build (ADR-041).
 *
 * Same source, same Stage, same physics as `pnpm build` — the only difference
 * is that every runtime byte (JS chunks, CSS, the GLB, the font subsets) is
 * inlined into one HTML file that runs from file:// with zero network. The
 * three scenes are lazy-loaded in the normal build; here rollup folds them
 * into one chunk (`inlineDynamicImports`) so no fetch is ever needed, and the
 * GLB and font subsets ride in as data: URLs (`assetsInlineLimit`).
 *
 * `tools/media/build-offline-html.mjs` consumes this config and performs the
 * final HTML inlining; it also self-checks that no asset file or external URL
 * survives, so "100% offline" is machine-verified, not asserted.
 */
export default mergeConfig(baseConfig, {
  build: {
    outDir: 'dist-offline',
    assetsInlineLimit: 100_000_000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
} satisfies UserConfig);
