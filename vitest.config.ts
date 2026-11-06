import { defineConfig } from 'vitest/config';

export default defineConfig({
  // `.test.tsx` must be listed explicitly: the original `src/**/*.test.ts`
  // glob silently skipped every component test, so a UI regression could pass
  // the unit gate unnoticed.
  test: { environment: 'node', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
