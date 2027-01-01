import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Lightweight contract for core repo entry points (trimmed to avoid meta-governance drag):
 *   - every `pnpm <script>` referenced in root docs & skills exists in package.json;
 *   - CLAUDE.md / GEMINI.md stay minimal `@AGENTS.md` adapters;
 *   - AGENTS.md stays compact (<= 130 lines / 16 KiB);
 *   - project skills have valid kebab-case names and working relative markdown links.
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ADR_LOG = 'docs/09_决策记录.md';
const ROOT_SURFACES = ['AGENTS.md', 'README.md', 'README_先读我.md', 'deliverables/README.md'];
const AGENTS_MAX_LINES = 130;
const AGENTS_MAX_BYTES = 16 * 1024;

const PACKAGE_SCRIPTS: Record<string, string> = JSON.parse(
  readFileSync(join(ROOT, 'package.json'), 'utf-8'),
).scripts;
const PNPM_BUILTINS = new Set([
  'install', 'i', 'add', 'remove', 'rm', 'run', 'exec', 'dlx', 'update', 'up', 'fetch', 'deploy',
]);

const readText = (relPath: string) => readFileSync(join(ROOT, relPath), 'utf-8');

function markdownFilesUnder(relDir: string): string[] {
  return readdirSync(join(ROOT, relDir), { withFileTypes: true }).flatMap((entry) => {
    const relPath = `${relDir}/${entry.name}`;
    if (entry.isDirectory()) return markdownFilesUnder(relPath);
    return entry.name.endsWith('.md') ? [relPath] : [];
  });
}

const surfaces = [
  ...ROOT_SURFACES,
  ...markdownFilesUnder('docs').filter((file) => file !== ADR_LOG),
  ...markdownFilesUnder('.agents/skills'),
].sort();

describe('core repo entry contracts', () => {
  it('every `pnpm <script>` named in AGENTS.md, READMEs, docs and skills exists in package.json', () => {
    const missing: string[] = [];
    for (const file of surfaces) {
      for (const match of readText(file).matchAll(/\b(?:corepack\s+)?pnpm\s+([a-z][\w:.-]*)/g)) {
        const token = match[1] ?? '';
        if (!(token in PACKAGE_SCRIPTS) && !PNPM_BUILTINS.has(token)) {
          missing.push(`${file}: ${token}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it.each(['CLAUDE.md', 'GEMINI.md'])('%s stays a minimal @AGENTS.md adapter', (file) => {
    expect(readText(file).trim()).toBe('@AGENTS.md');
  });

  it(`keeps root AGENTS.md within ${AGENTS_MAX_LINES} lines and ${AGENTS_MAX_BYTES} bytes`, () => {
    const text = readText('AGENTS.md');
    expect(text.split(/\r?\n/).length).toBeLessThanOrEqual(AGENTS_MAX_LINES);
    expect(statSync(join(ROOT, 'AGENTS.md')).size).toBeLessThanOrEqual(AGENTS_MAX_BYTES);
  });

  it('keeps every `docs/XX_*.md` reference in active docs, READMEs, skills and schemas resolvable', () => {
    const schemaFiles = readdirSync(join(ROOT, 'schemas'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => `schemas/${name}`);
    const missingDocs: string[] = [];
    for (const file of [...surfaces, ...schemaFiles]) {
      for (const match of readText(file).matchAll(/(?<![/\w.-])docs\/\d{2}_[^\s`"'()（）,，。;；:：]+?\.md\b/g)) {
        const target = match[0];
        if (!existsSync(join(ROOT, target))) {
          missingDocs.push(`${file} -> ${target}`);
        }
      }
    }
    expect(missingDocs).toEqual([]);
  });
});

function parseFrontmatter(text: string): Record<string, string> {
  const block = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/);
  const lines = new Map<string, string[]>();
  let current: string | null = null;
  for (const line of (block?.[1] ?? '').split(/\r?\n/)) {
    const field = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (field) {
      current = field[1] ?? '';
      lines.set(current, [field[2] ?? '']);
    } else if (current !== null && /^\s+\S/.test(line)) {
      lines.get(current)?.push(line.trim());
    }
  }
  const fields: Record<string, string> = {};
  for (const [name, parts] of lines) {
    fields[name] = parts
      .join(' ')
      .replace(/^[>|][-+]?/, '')
      .replace(/^["']|["']$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return fields;
}

const skillDirs = readdirSync(join(ROOT, '.agents/skills'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => `.agents/skills/${entry.name}`);

describe.each(skillDirs)('%s frontmatter & links', (skillDir) => {
  const skillPath = `${skillDir}/SKILL.md`;
  const text = readText(skillPath);
  const frontmatter = parseFrontmatter(text);
  const skillName = skillDir.slice(skillDir.lastIndexOf('/') + 1);

  it('keeps `name` equal to the directory and kebab-case', () => {
    expect(frontmatter.name ?? '').toBe(skillName);
    expect(frontmatter.name ?? '').toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('keeps all relative markdown links valid', () => {
    const brokenLinks: string[] = [];
    for (const match of text.matchAll(/\[[^\]]+\]\((\.\.?\/[^)#\s]+)\)/g)) {
      const target = match[1] ?? '';
      const resolved = resolve(dirname(join(ROOT, skillPath)), target);
      if (!existsSync(resolved)) brokenLinks.push(`${skillPath} -> ${target}`);
    }
    expect(brokenLinks).toEqual([]);
  });
});
