import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join, normalize } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

function loadOfflineCacheHelpers(changed = '') {
  const source = fs.readFileSync('tools/media/build-offline-html.mjs', 'utf8');
  const functions = source.slice(source.indexOf('function isUnrelatedSceneFile'), source.indexOf('function parseArgv'));
  const scope = {
    ...fs,
    join,
    createHash,
    readFileSync: (file: string) => {
      const bytes = fs.readFileSync(file);
      return normalize(file) === normalize(changed) ? Buffer.concat([bytes, Buffer.from('\nchanged')]) : bytes;
    },
    compute: undefined as undefined | ((meta: object, systemFonts: boolean, entries: Set<string>, slugs?: Set<string>) => string),
    isUnrelated: undefined as undefined | ((relNorm: string, meta: object, entries: Set<string>, slugs?: Set<string>) => boolean),
  };
  runInNewContext(`${functions};this.compute = computeSceneBuildKey;this.isUnrelated = isUnrelatedSceneFile;`, scope);
  return { compute: scope.compute!, isUnrelated: scope.isUnrelated! };
}

describe('offline incremental build inputs', () => {
  it('invalidates cached HTML when embedded licensing, resolved dependencies or sibling metadata changes', () => {
    const compute = (changed = '') =>
      loadOfflineCacheHelpers(changed).compute({ slug: 'joule', entry: './JouleLesson', assets: [] }, true, new Set());
    const baseline = compute();
    for (const input of ['CONTENT_LICENSE.md', 'pnpm-lock.yaml', 'scenes/electricity/dc-motor/scene.json']) {
      expect(compute(input), input).not.toBe(baseline);
    }
  });

  it('skips sibling lesson entries and dedicated render subfolders while preserving own files', () => {
    const { isUnrelated } = loadOfflineCacheHelpers();
    const entries = new Set(['src/scenes/JouleLesson.tsx', 'src/scenes/LeverBalanceLesson.tsx']);
    const slugs = new Set(['joule', 'rheostat', 'lever-balance']);
    const jouleMeta = { slug: 'joule', topic: 'electricity', entry: './JouleLesson' };

    expect(isUnrelated('src/scenes/JouleLesson.tsx', jouleMeta, entries, slugs)).toBe(false);
    expect(isUnrelated('src/scenes/LeverBalanceLesson.tsx', jouleMeta, entries, slugs)).toBe(true);
    expect(isUnrelated('src/render/lever-balance/LeverCanvas.tsx', jouleMeta, entries, slugs)).toBe(true);
    expect(isUnrelated('src/render/rheostat-v3/RheostatV3Canvas.tsx', jouleMeta, entries, slugs)).toBe(true);
    expect(isUnrelated('src/render/lever-balance/LeverCanvas.tsx', { slug: 'lever-balance', topic: 'mechanics', entry: './LeverBalanceLesson' }, entries, slugs)).toBe(false);
  });
});
