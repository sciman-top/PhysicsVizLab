import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { scenesVirtualPlugin } from './tools/vite/scenes-virtual-plugin.mjs';

// base:'./' keeps assets addressable from local static builds and file:// offline packs.
export default defineConfig({
  base: './',
  plugins: [react(), scenesVirtualPlugin()],
  define: {
    __PVL_ONLY_SCENE__: JSON.stringify(null),
    __PVL_OFFLINE__: JSON.stringify(false),
  },
});
