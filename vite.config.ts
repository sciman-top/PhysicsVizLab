import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { scenesVirtualPlugin } from './tools/vite/scenes-virtual-plugin.mjs';
import { extractShellUrlsFromHtml, partitionSwAssets, renderPrecacheSw } from './tools/vite/sw-template.mjs';

/**
 * Zero-dependency precache Service Worker generator for multi-file `dist/` PWA builds (ADR-059).
 *
 * Scans all emitted files in `outDir`, computes a deterministic content-hash cache
 * version (`physicsvizlab-<hash>`), and writes `sw.js` with full asset precaching
 * (including lazy lesson chunks & GLBs) so visiting the homepage once makes every
 * lesson available offline after installation. A version's HTML and chunks stay
 * together; an update waits until the previous version's tabs have closed.
 */
function pvlPrecacheSwPlugin(): Plugin {
  let outDir = 'dist';
  let isOfflineSingleFile = false;
  return {
    name: 'pvl-precache-sw',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
      isOfflineSingleFile = config.define?.__PVL_OFFLINE__ === 'true';
    },
    closeBundle() {
      if (isOfflineSingleFile || !existsSync(outDir)) return;
      const entries: Array<{ url: string; bytes: number }> = [{ url: './', bytes: 0 }];
      const hash = createHash('sha256');
      const walk = (dir: string) => {
        for (const name of readdirSync(dir).sort()) {
          if (name.startsWith('.') || name === 'Thumbs.db' || name === 'desktop.ini') continue;
          const full = join(dir, name);
          const st = statSync(full);
          if (st.isDirectory()) {
            walk(full);
          } else if (st.isFile()) {
            const rel = relative(outDir, full).replaceAll('\\', '/');
            if (rel === 'sw.js' || rel.endsWith('.map')) continue;
            const buf = readFileSync(full);
            entries.push({ url: `./${rel}`, bytes: buf.byteLength });
            hash.update(rel);
            hash.update('\0');
            hash.update(buf);
          }
        }
      };
      walk(outDir);
      const version = hash.digest('hex').slice(0, 12);
      const indexHtmlPath = join(outDir, 'index.html');
      const shellUrls = existsSync(indexHtmlPath)
        ? extractShellUrlsFromHtml(readFileSync(indexHtmlPath, 'utf-8'))
        : undefined;
      const partitioned = partitionSwAssets(entries, { shellUrls });
      const swSource = renderPrecacheSw({
        version,
        precacheUrls: partitioned.precacheUrls,
        mode: partitioned.mode,
      });
      writeFileSync(join(outDir, 'sw.js'), swSource, 'utf-8');
    },
  };
}

// base:'./' keeps assets addressable from local static builds and file:// offline packs.
export default defineConfig({
  base: './',
  plugins: [react(), scenesVirtualPlugin(), pvlPrecacheSwPlugin()],
  define: {
    __PVL_ONLY_SCENE__: JSON.stringify(null),
    __PVL_OFFLINE__: JSON.stringify(false),
  },
});
