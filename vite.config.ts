import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base:'./' keeps Stage assets addressable from a local static build and from
// the production capture server; classroom packaging is outside this entry.
export default defineConfig({ base: './', plugins: [react()] });
