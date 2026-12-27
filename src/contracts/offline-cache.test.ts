import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { join, normalize } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

describe('offline incremental build inputs', () => {
  it('invalidates cached HTML when embedded licensing, resolved dependencies or sibling metadata changes', () => {
    const source = fs.readFileSync('tools/media/build-offline-html.mjs', 'utf8');
    const functions = source.slice(source.indexOf('function isUnrelatedSceneFile'), source.indexOf('function parseArgv'));
    const compute = (changed = '') => {
      const scope = {
        ...fs, join, createHash,
        readFileSync: (file: string) => {
          const bytes = fs.readFileSync(file);
          return normalize(file) === normalize(changed) ? Buffer.concat([bytes, Buffer.from('\nchanged')]) : bytes;
        },
        compute: undefined as undefined | ((meta: object, systemFonts: boolean, entries: Set<string>) => string),
      };
      runInNewContext(`${functions};this.compute = computeSceneBuildKey;`, scope);
      return scope.compute!({ slug: 'joule', entry: './JouleLesson', assets: [] }, true, new Set());
    };
    const baseline = compute();
    for (const input of ['CONTENT_LICENSE.md', 'pnpm-lock.yaml', 'scenes/electricity/dc-motor/scene.json']) {
      expect(compute(input), input).not.toBe(baseline);
    }
  });
});
