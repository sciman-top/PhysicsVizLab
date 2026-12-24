#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUTPUT = join(ROOT, 'CONTENTS_AND_SHA256.json');
const checkOnly = process.argv.includes('--check');
/**
 * Integrity manifest — scoped to the files Git is *not* already protecting.
 *
 * Why this is not a whole-repository hash list any more: Git already stores a
 * SHA-1/SHA-256 blob for every tracked file, so hashing 180 tracked PNGs and
 * media files on every reshoot reproduced Git's guarantee at the cost of a
 * mandatory rebuild after every render. Worse, it pulled generated binaries
 * (MP4/GIF, animatics) into the integrity contract, so an integrity check could
 * fail because a *rebuildable artifact* changed — not because source drifted.
 *
 * What this manifest is for: `references/` holds the user's original material,
 * which is read-only, outside the engineering contract, and the one thing in the
 * repository that cannot be regenerated. That is what needs a hash.
 *
 * Everything under `references/` is hashed; the project's own source is left to
 * Git, which already does this better.
 */
const TRACKED_ROOTS = ['references'];

// `references/legacy/` is untracked by policy (user originals, not deliverables;
// see .gitignore and docs/11) and exists only on authoring machines, so hashing
// it would make `verify:integrity` fail on every clone. Git history plus the
// machine-local archive protect it instead.
const SKIPPED_SUBTREES = ['references/legacy/'];

const files = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    const localPath = relative(ROOT, fullPath).replaceAll('\\', '/');
    if (SKIPPED_SUBTREES.some((prefix) => localPath === prefix.replace(/\/$/, '') || localPath.startsWith(prefix))) continue;
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!entry.isFile()) continue;
    if (localPath === 'CONTENTS_AND_SHA256.json') continue;
    if (localPath.endsWith('.tsbuildinfo') || localPath.endsWith('.blend1')) continue;
    const bytes = readFileSync(fullPath);
    files.push({
      file: localPath,
      bytes: statSync(fullPath).size,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
}

for (const root of TRACKED_ROOTS) {
  const directory = join(ROOT, root);
  if (!existsSync(directory)) {
    console.error(`[INTEGRITY] tracked root is missing: ${root}`);
    process.exit(1);
  }
  walk(directory);
}
files.sort((left, right) => left.file.localeCompare(right.file, 'en'));
const manifest = {
  version: '2.0',
  scope: TRACKED_ROOTS,
  generatedAt: new Date().toISOString(),
  note: 'Read-only user reference material only. Project sources and generated media are protected by Git, not by this manifest; see docs/07.',
  numberFilesExcludingManifest: files.length,
  files,
};
if (checkOnly) {
  if (!existsSync(OUTPUT)) {
    console.error('[INTEGRITY] manifest is missing; run pnpm integrity:rebuild');
    process.exit(1);
  }
  const existing = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  const comparable = ({ version, note, numberFilesExcludingManifest, files: entries }) => ({
    version,
    note,
    numberFilesExcludingManifest,
    files: entries,
  });
  const expected = JSON.stringify(comparable(manifest));
  const actual = JSON.stringify(comparable(existing));
  if (expected !== actual) {
    console.error('[INTEGRITY] manifest drift detected; run pnpm integrity:rebuild and review the diff');
    process.exit(1);
  }
  console.log(`[INTEGRITY] verified files=${files.length} manifest=${relative(ROOT, OUTPUT)}`);
} else {
  writeFileSync(OUTPUT, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`[INTEGRITY] rebuilt files=${files.length} output=${relative(ROOT, OUTPUT)}`);
}
