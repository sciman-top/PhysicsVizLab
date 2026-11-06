#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUTPUT = join(ROOT, 'CONTENTS_AND_SHA256.json');
const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.tools',
  'node_modules',
  'dist',
  'test-results',
  'playwright-report',
  'coverage',
  'deliverables/qa',
]);
const EXCLUDED_FILES = new Set([
  'CONTENTS_AND_SHA256.json',
]);
const EXCLUDED_SUFFIXES = ['.tsbuildinfo'];

const files = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name);
    const localPath = relative(ROOT, fullPath).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRECTORIES.has(localPath) || EXCLUDED_DIRECTORIES.has(entry.name)) continue;
      // Release ZIPs are deliverables; their extracted trees are generated
      // copies and are ignored by Git. Keep the ZIP/checksum files in the
      // integrity manifest, but do not make the manifest depend on whichever
      // temporary extracted versions happen to be on disk.
      if (/^deliverables\/releases\/[^/]+$/.test(localPath)) continue;
      walk(fullPath);
      continue;
    }
    if (!entry.isFile() || EXCLUDED_FILES.has(localPath)) continue;
    if (EXCLUDED_SUFFIXES.some((suffix) => localPath.endsWith(suffix))) continue;
    const bytes = readFileSync(fullPath);
    files.push({
      file: localPath,
      bytes: statSync(fullPath).size,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
}

walk(ROOT);
files.sort((left, right) => left.file.localeCompare(right.file, 'en'));
const manifest = {
  version: '1.1',
  generatedAt: new Date().toISOString(),
  note: 'Project and evidence integrity manifest. Excludes generated dependencies, builds, portable tools and QA extraction copies.',
  numberFilesExcludingManifest: files.length,
  files,
};
writeFileSync(OUTPUT, JSON.stringify(manifest, null, 2) + '\n');
console.log(`[INTEGRITY] files=${files.length} output=${relative(ROOT, OUTPUT)}`);
