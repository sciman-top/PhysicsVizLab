import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

// Execute the actual emitted template, so failures in install/activate semantics
// are tested independently of browser timing and network availability.
function worker(failInstall = false) {
  const config = readFileSync('vite.config.ts', 'utf8');
  const template = config.match(/const swSource = `([\s\S]*?)`;/)?.[1];
  if (!template) throw new Error('Service Worker template not found');
  const handlers: Record<string, (event: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
  const deleted: string[] = [];
  let skipWaiting = false;
  runInNewContext(template.replace('${version}', 'new').replace('${JSON.stringify(urls, null, 2)}', '["./index.html"]'), {
    self: {
      addEventListener: (name: string, fn: typeof handlers[string]) => { handlers[name] = fn; },
      skipWaiting: () => { skipWaiting = true; },
      clients: { claim: () => {} },
    },
    caches: {
      open: async () => ({ addAll: async () => { if (failInstall) throw new Error('missing asset'); } }),
      keys: async () => ['physicsvizlab-old', 'physicsvizlab-new', 'another-app'],
      delete: async (name: string) => { deleted.push(name); return true; },
    },
  });
  return {
    async dispatch(name: string) {
      let work: Promise<unknown> | undefined;
      handlers[name]!({ waitUntil: (p) => { work = p; } });
      await work;
    },
    deleted,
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
  it('cleans only old project caches after a successful installation', async () => {
    const sw = worker();
    await sw.dispatch('install');
    await sw.dispatch('activate');
    expect(sw.deleted).toEqual(['physicsvizlab-old']);
  });
});
