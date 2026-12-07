import { defineConfig } from 'vitest/config';
import { scenesVirtualPlugin } from './tools/vite/scenes-virtual-plugin.mjs';

export default defineConfig({
  plugins: [scenesVirtualPlugin()],
  // `.test.tsx` must be listed explicitly so component & SSR contract tests always run.
  test: { environment: 'node', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
