import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base:'./' keeps Stage assets addressable from a local static build and from
// the production capture server; compile-time flags default to the full 3-scene
// build with real 3D WebGL2.
export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __PVL_ONLY_SCENE__: JSON.stringify(null),
    __PVL_OFFLINE__: JSON.stringify(false),
  },
});
