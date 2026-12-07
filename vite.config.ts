import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { scenesVirtualPlugin } from './tools/vite/scenes-virtual-plugin.mjs';

/**
 * Zero-dependency precache Service Worker generator for multi-file `dist/` PWA builds (ADR-059).
 *
 * Scans all emitted files in `outDir`, computes a deterministic content-hash cache
 * version (`physicsvizlab-<hash>`), and writes `sw.js` with full asset precaching
 * (including lazy lesson chunks & GLBs) so visiting the homepage once makes every
 * lesson immediately available offline, while Network-First HTML ensures updates
 * land on the very first online reload.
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
      const urls = ['./'];
      const hash = createHash('sha256');
      const walk = (dir: string) => {
        for (const name of readdirSync(dir).sort()) {
          const full = join(dir, name);
          const st = statSync(full);
          if (st.isDirectory()) {
            walk(full);
          } else if (st.isFile()) {
            const rel = relative(outDir, full).replaceAll('\\', '/');
            if (rel === 'sw.js' || rel.endsWith('.map')) continue;
            urls.push(`./${rel}`);
            hash.update(rel);
            hash.update('\0');
            hash.update(readFileSync(full));
          }
        }
      };
      walk(outDir);
      const version = hash.digest('hex').slice(0, 12);
      const swSource = `/* Auto-generated offline-first precache Service Worker (ADR-059) */
const CACHE_NAME = 'physicsvizlab-${version}';
const PRECACHE_URLS = ${JSON.stringify(urls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = event.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (isNavigation) {
    // Network-First for HTML entrypoints so new deployments activate on first online reload.
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((hit) => hit || caches.match('./index.html'))),
    );
    return;
  }

  // Cache-First for content-hashed static chunks, GLBs, images, and fonts.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response && response.ok && response.type === 'basic') {
        cache.put(event.request, response.clone()).catch(() => {});
      }
      return response;
    }),
  );
});
`;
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
