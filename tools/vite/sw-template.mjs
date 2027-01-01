/**
 * Deterministic offline-first Service Worker generator (ADR-059).
 *
 * Extracted from `vite.config.ts` so both Vite builds and unit tests import the
 * exact same generator without brittle regex scraping.
 *
 * Precache budget strategy:
 * - While total `dist/` build size stays within `maxFullPrecacheBytes` (default 20 MiB),
 *   all build assets are atomically precached in `install` so visiting the homepage once
 *   makes every unvisited lesson immediately available offline.
 * - Once future curriculum expansion exceeds the budget (e.g. 20–50 lessons), `install`
 *   precaches the exact App Shell discovered from `dist/index.html` (`./`, `./index.html`,
 *   entry scripts, stylesheets, modulepreload shared chunks, manifest, icon) while large
 *   lazy lesson chunks / GLBs / HDRs are cached lazily on first visit (Cache-First).
 */

export const DEFAULT_MAX_FULL_PRECACHE_BYTES = 20 * 1024 * 1024;

const FALLBACK_SHELL_PATH_RE = /^(?:\.\/|\.\/index\.html|\.\/manifest\.webmanifest|\.\/icon\.svg|\.\/assets\/index-[^/]+\.(?:js|css))$/u;

function normalizeLocalAssetUrl(raw) {
  if (!raw || /^(?:https?:|data:|blob:|\/\/)/iu.test(raw)) return null;
  const stripped = raw.split(/[?#]/u)[0];
  if (!stripped) return null;
  if (stripped === './' || stripped === '/') return './';
  if (stripped.startsWith('./')) return stripped;
  if (stripped.startsWith('/')) return `.${stripped}`;
  return `./${stripped}`;
}

/**
 * Extract all static local App Shell URLs referenced by the built `dist/index.html`
 * (`<script src>`, `<link rel="stylesheet|modulepreload|manifest|icon" href>`).
 *
 * @param {string} html
 * @returns {Set<string>}
 */
export function extractShellUrlsFromHtml(html) {
  const urls = new Set(['./', './index.html']);
  const attrRe = /<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["'][^>]*>/giu;
  let match;
  while ((match = attrRe.exec(html)) !== null) {
    const normalized = normalizeLocalAssetUrl(match[1]);
    if (normalized) urls.add(normalized);
  }
  return urls;
}

/**
 * Partition discovered `dist/` assets into atomic `install` precache URLs vs
 * on-demand runtime lazy-cached URLs.
 *
 * @param {Array<{ url: string; bytes: number }>} entries
 * @param {{ maxFullPrecacheBytes?: number; shellUrls?: Iterable<string> }} [options]
 */
export function partitionSwAssets(entries, options = {}) {
  const maxBytes = options.maxFullPrecacheBytes ?? DEFAULT_MAX_FULL_PRECACHE_BYTES;
  const shellSet = options.shellUrls ? new Set(options.shellUrls) : null;
  const totalBytes = entries.reduce((sum, item) => sum + (Number.isFinite(item.bytes) ? item.bytes : 0), 0);

  if (totalBytes <= maxBytes) {
    return {
      mode: 'full',
      totalBytes,
      precacheUrls: entries.map((item) => item.url),
      lazyUrls: [],
    };
  }

  const precacheUrls = [];
  const lazyUrls = [];
  for (const item of entries) {
    const isShell = shellSet ? shellSet.has(item.url) : FALLBACK_SHELL_PATH_RE.test(item.url);
    if (isShell) {
      precacheUrls.push(item.url);
    } else {
      lazyUrls.push(item.url);
    }
  }
  return {
    mode: 'shell-lazy',
    totalBytes,
    precacheUrls,
    lazyUrls,
  };
}

/**
 * Render the Service Worker script for a `dist/` build.
 *
 * @param {{ version: string; precacheUrls: string[]; mode?: 'full' | 'shell-lazy' }} params
 */
export function renderPrecacheSw({ version, precacheUrls, mode = 'full' }) {
  return `/* Auto-generated offline-first Service Worker (ADR-059, mode=${mode}) */
const CACHE_NAME = 'physicsvizlab-${version}';
const CACHE_PREFIX = 'physicsvizlab-';
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isNavigation = event.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (isNavigation) {
    // Keep HTML and lazy chunks in the same installed version. Network-first HTML
    // could pair a new page with an old worker while the new worker is waiting.
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) =>
        (await cache.match(event.request, { ignoreVary: true })) || (await cache.match('./index.html', { ignoreVary: true })) || fetch(event.request)),
    );
    return;
  }

  // Cache-First for content-hashed static chunks, GLBs, images, and fonts.
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Public same-origin build assets have invariant bytes. Static hosts can
      // emit Vary: Origin, while preload/module requests use a different Origin
      // header from cache.addAll; that must not invalidate an offline hit.
      const cached = await cache.match(event.request, { ignoreVary: true });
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
}
