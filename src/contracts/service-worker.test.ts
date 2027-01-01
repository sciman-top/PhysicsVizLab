import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { extractShellUrlsFromHtml, partitionSwAssets, renderPrecacheSw } from '../../tools/vite/sw-template.mjs';

// Execute the actual emitted Service Worker script so install/activate semantics
// are tested independently of browser timing and network availability.
function worker(failInstall = false) {
  const swSource = renderPrecacheSw({
    version: 'new',
    precacheUrls: ['./', './index.html'],
    mode: 'full',
  });
  const handlers: Record<string, (event: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
  const deleted: string[] = [];
  const events: string[] = [];
  let skipWaiting = false;
  runInNewContext(swSource, {
    self: {
      addEventListener: (name: string, fn: typeof handlers[string]) => { handlers[name] = fn; },
      skipWaiting: () => { skipWaiting = true; },
      clients: { claim: async () => { events.push('claim'); } },
    },
    caches: {
      open: async () => ({ addAll: async () => { if (failInstall) throw new Error('missing asset'); } }),
      keys: async () => ['physicsvizlab-old', 'physicsvizlab-new', 'another-app'],
      delete: async (name: string) => {
        deleted.push(name);
        events.push(`delete:${name}`);
        return true;
      },
    },
  });
  return {
    async dispatch(name: string) {
      let work: Promise<unknown> | undefined;
      handlers[name]!({ waitUntil: (p) => { work = p; } });
      await work;
    },
    deleted,
    events,
    skippedWaiting: () => skipWaiting,
  };
}

describe('Web offline upgrade lifecycle', () => {
  it('rejects installation when a precache resource fails and preserves the active worker', async () => {
    const sw = worker(true);
    await expect(sw.dispatch('install')).rejects.toThrow('missing asset');
    expect(sw.skippedWaiting()).toBe(false);
    expect(sw.deleted).toEqual([]);
  });

  it('cleans only old project caches before claiming clients inside waitUntil', async () => {
    const sw = worker();
    await sw.dispatch('install');
    await sw.dispatch('activate');
    expect(sw.deleted).toEqual(['physicsvizlab-old']);
    expect(sw.events).toEqual(['delete:physicsvizlab-old', 'claim']);
  });

  it('extracts static entry & modulepreload chunks from index.html for shell-lazy precaching', () => {
    const html = `<!doctype html>
      <html><head>
        <link rel="icon" href="./icon.svg" />
        <link rel="manifest" href="./manifest.webmanifest" />
        <link rel="modulepreload" href="./assets/vendor-react-123.js" />
        <link rel="stylesheet" href="./assets/index-abc123.css" />
        <script type="module" src="./assets/index-abc123.js"></script>
      </head></html>`;
    const shellUrls = extractShellUrlsFromHtml(html);

    const sampleAssets = [
      { url: './', bytes: 0 },
      { url: './index.html', bytes: 1_500 },
      { url: './manifest.webmanifest', bytes: 400 },
      { url: './icon.svg', bytes: 600 },
      { url: './assets/vendor-react-123.js', bytes: 140_000 },
      { url: './assets/index-abc123.js', bytes: 250_000 },
      { url: './assets/index-abc123.css', bytes: 35_000 },
      { url: './assets/SolenoidAmpereLesson-xyz.js', bytes: 400_000 },
      { url: './assets/solenoid-ampere-xyz.glb', bytes: 2_800_000 },
    ];

    const full = partitionSwAssets(sampleAssets, { maxFullPrecacheBytes: 10_000_000, shellUrls });
    expect(full.mode).toBe('full');
    expect(full.precacheUrls).toHaveLength(sampleAssets.length);
    expect(full.lazyUrls).toEqual([]);

    const shellLazy = partitionSwAssets(sampleAssets, { maxFullPrecacheBytes: 1_000_000, shellUrls });
    expect(shellLazy.mode).toBe('shell-lazy');
    expect(shellLazy.precacheUrls).toEqual([
      './',
      './index.html',
      './manifest.webmanifest',
      './icon.svg',
      './assets/vendor-react-123.js',
      './assets/index-abc123.js',
      './assets/index-abc123.css',
    ]);
    expect(shellLazy.lazyUrls).toEqual([
      './assets/SolenoidAmpereLesson-xyz.js',
      './assets/solenoid-ampere-xyz.glb',
    ]);
  });
});
