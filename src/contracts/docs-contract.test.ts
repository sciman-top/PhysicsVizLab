import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Contract for the knowledge surfaces an agent loads first: root `AGENTS.md`,
 * the entry READMEs, `docs/` (minus the ADR history) and the project skills
 * under `.agents/skills/`.
 *
 * Prose cannot keep itself true, and hand-copied facts go stale silently
 * (ADR-069). These assertions turn that drift into a failing `pnpm test`:
 *   - every `pnpm <script>` an operator is told to run still exists;
 *   - every backticked repository path still exists;
 *   - skill descriptions fit what ZCode presents to the model;
 *   - an ADR that modifies an earlier one is referenced from both headings
 *     (ADR-070).
 *
 * `docs/09_决策记录.md` and `CHANGELOG.md` are history: their command and path
 * references legitimately point at retired tooling and are not checked. Only
 * the ADR headings are read, for the cross-reference rule.
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const ADR_LOG = 'docs/09_决策记录.md';
const ROOT_SURFACES = ['AGENTS.md', 'README.md', 'README_先读我.md'];
/** ADRs from this number on follow the one-decision, short-title convention. */
const ONE_DECISION_FROM = 69;
const MAX_TITLE_CHARS = 60;
/** ZCode shows the model only the first ~250 characters of a description and
 * drops a skill whose description exceeds 1024 (zcode-guide, `diagnosing-skills`). */
const DESCRIPTION_SHOWN_CHARS = 250;
const DESCRIPTION_MAX_CHARS = 1024;
/** Knowledge-surface bloat budgets (ADR-073). */
const AGENTS_MAX_LINES = 130;
const AGENTS_MAX_BYTES = 16 * 1024;
const SKILL_BODY_MAX_LINES = 300;
const SKILL_REF_MAX_BYTES = 25 * 1024;
const ROUTING_EVAL_PATH = '.agents/skills/routing-eval-cases.json';

const PACKAGE_SCRIPTS: Record<string, string> = JSON.parse(
  readFileSync(join(ROOT, 'package.json'), 'utf-8'),
).scripts;
/** pnpm commands that are valid without a matching package.json script. */
const PNPM_BUILTINS = new Set([
  'install', 'i', 'add', 'remove', 'rm', 'run', 'exec', 'dlx', 'update', 'up', 'fetch', 'deploy',
]);

/** Tracked top-level directories the docs may point at. Build outputs and
 * machine-local trees (`dist/`, `deliverables/`, `_external/`) are deliberately
 * absent: they are not guaranteed to exist in a clean checkout. */
const REPO_ROOTS =
  /^(src|tools|assets|scenes|docs|schemas|examples|evidence|tests|public|references|\.agents|\.github)\//;
/** Tokens that look like a path but are notation: placeholders, globs, ranges. */
const NOTATION = /[<>{}*$#|~]|\.\.\.|…|\s|xx/i;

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

interface Reference {
  file: string;
  token: string;
}

function collectReferences(pattern: RegExp): Reference[] {
  const references: Reference[] = [];
  for (const file of surfaces) {
    for (const match of readText(file).matchAll(pattern)) {
      references.push({ file, token: match[1] ?? '' });
    }
  }
  return references;
}

const describeReferences = (references: Reference[]) =>
  references.map(({ file, token }) => `${file}: ${token}`);

describe('knowledge surfaces point at things that exist (ADR-069)', () => {
  it('covers the expected entry points', () => {
    expect(surfaces).toEqual(expect.arrayContaining(ROOT_SURFACES));
    expect(surfaces.some((file) => file.startsWith('.agents/skills/'))).toBe(true);
    expect(surfaces).not.toContain(ADR_LOG);
  });

  it('every `pnpm <script>` named in AGENTS.md, the READMEs, docs and skills exists in package.json', () => {
    const missing = collectReferences(/\b(?:corepack\s+)?pnpm\s+([a-z][\w:.-]*)/g)
      .filter(({ token }) => !(token in PACKAGE_SCRIPTS) && !PNPM_BUILTINS.has(token));
    expect(describeReferences(missing)).toEqual([]);
  });

  it('every backticked repository path in those surfaces exists on disk', () => {
    const missing = collectReferences(/`([^`\n]+)`/g)
      .map(({ file, token }) => ({
        file,
        token: token.replace(/[.,;:，。；：]+$/, '').replace(/\?.*$/, ''),
      }))
      .filter(({ token }) => REPO_ROOTS.test(token) && !NOTATION.test(token))
      .filter(({ token }) => {
        // `docs/08` is shorthand for the single `docs/08_*.md` file.
        const shorthand = token.match(/^docs\/(\d{2})$/);
        const resolved = shorthand
          ? markdownFilesUnder('docs').filter((file) => file.startsWith(`docs/${shorthand[1] ?? ''}_`))
          : [token];
        return resolved.length !== 1 || !existsSync(join(ROOT, resolved[0] ?? ''));
      });
    expect(describeReferences(missing)).toEqual([]);
  });

  it.each(['CLAUDE.md', 'GEMINI.md'])('%s stays a minimal @AGENTS.md adapter', (file) => {
    expect(readText(file).trim()).toBe('@AGENTS.md');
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

describe.each(skillDirs)('%s frontmatter', (skillDir) => {
  const frontmatter = parseFrontmatter(readText(`${skillDir}/SKILL.md`));
  const skillName = skillDir.slice(skillDir.lastIndexOf('/') + 1);

  it('keeps `name` equal to the directory, kebab-case and at most 64 characters', () => {
    expect(frontmatter.name ?? '').toBe(skillName);
    expect(frontmatter.name ?? '').toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect((frontmatter.name ?? '').length).toBeLessThanOrEqual(64);
  });

  it('keeps `description` inside what ZCode presents to the model', () => {
    const description = frontmatter.description ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_MAX_CHARS);
    // Anything past this point never reaches the model, so move it into the body.
    expect(description.length).toBeLessThanOrEqual(DESCRIPTION_SHOWN_CHARS);
  });

  it(`keeps SKILL.md within ${SKILL_BODY_MAX_LINES} lines and all relative markdown links valid (ADR-073)`, () => {
    const skillPath = `${skillDir}/SKILL.md`;
    const text = readText(skillPath);
    const lineCount = text.split(/\r?\n/).length;
    expect(lineCount).toBeLessThanOrEqual(SKILL_BODY_MAX_LINES);

    const brokenLinks: string[] = [];
    for (const match of text.matchAll(/\[[^\]]+\]\((\.\.?\/[^)#\s]+)\)/g)) {
      const target = match[1] ?? '';
      const resolved = resolve(dirname(join(ROOT, skillPath)), target);
      if (!existsSync(resolved)) brokenLinks.push(`${skillPath} -> ${target}`);
    }
    expect(brokenLinks).toEqual([]);
  });

  it(`keeps each reference file under ${SKILL_REF_MAX_BYTES} bytes to prevent context bloat (ADR-073)`, () => {
    const refDir = `${skillDir}/references`;
    if (!existsSync(join(ROOT, refDir))) return;
    const oversized = markdownFilesUnder(refDir)
      .map((file) => ({ file, bytes: statSync(join(ROOT, file)).size }))
      .filter(({ bytes }) => bytes > SKILL_REF_MAX_BYTES)
      .map(({ file, bytes }) => `${file}: ${bytes} bytes`);
    expect(oversized).toEqual([]);
  });
});

interface RoutingEvalCase {
  id: string;
  query: string;
  expectedSkill: string | null;
  rationale: string;
  /** Project skills a correct answer must co-load besides `expectedSkill` (ADR-084). */
  coLoad?: string[];
  /** User-level skills whose descriptions also match the query; the probe must show
   * the expected project skill still wins or co-loads (near-miss guard, ADR-084). */
  competesWith?: string[];
}

// Routing eval executor (ADR-084): ZCode has no headless CLI and skills-manager's
// `run_loop.py` drives `claude -p`, i.e. another host. The only faithful executor is
// a probe in fresh sessions: one query per new session, ask which skill it would
// load, forbid tool use, and record the self-reported picks in the ADR evidence
// boundary. Run it when a description, a skill or a case changes. The assertions
// below only validate the data set itself. Grade a case with `coLoad` by the set
// of named skills, not by which one the answer lists first; open at most four
// probe sessions at once (the 5th and 6th failed without output on 2026-12-27).

describe('knowledge surface budgets and skill routing eval baseline (ADR-073)', () => {
  it(`keeps root AGENTS.md within ${AGENTS_MAX_LINES} lines and ${AGENTS_MAX_BYTES} bytes`, () => {
    const text = readText('AGENTS.md');
    const lines = text.split(/\r?\n/).length;
    const bytes = statSync(join(ROOT, 'AGENTS.md')).size;
    expect(lines).toBeLessThanOrEqual(AGENTS_MAX_LINES);
    expect(bytes).toBeLessThanOrEqual(AGENTS_MAX_BYTES);
  });

  it('maintains a valid routing-eval-cases.json covering every installed skill and negative boundaries', () => {
    expect(existsSync(join(ROOT, ROUTING_EVAL_PATH))).toBe(true);
    const cases = JSON.parse(readText(ROUTING_EVAL_PATH)) as RoutingEvalCase[];
    const installedSkills = new Set(
      skillDirs.map((dir) => dir.slice(dir.lastIndexOf('/') + 1)),
    );

    expect(cases.length).toBeGreaterThanOrEqual(15);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => c.query)).size).toBe(cases.length);

    for (const c of cases) {
      expect(c.id.length).toBeGreaterThan(0);
      expect(c.query.length).toBeGreaterThan(0);
      expect(c.rationale.length).toBeGreaterThan(0);
      if (c.expectedSkill !== null) {
        expect(installedSkills.has(c.expectedSkill)).toBe(true);
      }
      for (const skill of c.coLoad ?? []) {
        expect(installedSkills.has(skill)).toBe(true);
      }
      expect(c.coLoad ?? []).not.toContain(c.expectedSkill);
      // `competesWith` names user-level skills by design; a project skill there is a typo.
      for (const skill of c.competesWith ?? []) {
        expect(installedSkills.has(skill)).toBe(false);
      }
    }

    for (const skill of installedSkills) {
      const positives = cases.filter((c) => c.expectedSkill === skill);
      expect(positives.length).toBeGreaterThanOrEqual(3);
    }
    const negatives = cases.filter((c) => c.expectedSkill === null);
    expect(negatives.length).toBeGreaterThanOrEqual(3);
    // v2 (ADR-084): multi-skill tasks and near-misses against user-level skills.
    expect(cases.filter((c) => (c.coLoad ?? []).length > 0).length).toBeGreaterThanOrEqual(2);
    expect(
      negatives.filter((c) => (c.competesWith ?? []).length > 0).length,
    ).toBeGreaterThanOrEqual(2);
  });
});

interface Adr {
  number: number;
  /** Heading text after the `## ADR-000` marker: topic plus trailing status parenthesis. */
  heading: string;
}

function readAdrs(): Adr[] {
  const adrs: Adr[] = [];
  for (const line of readText(ADR_LOG).split('\n')) {
    const match = line.match(/^## ADR-(\d{3})\s+(.+)$/);
    if (match) adrs.push({ number: Number(match[1]), heading: match[2] ?? '' });
  }
  return adrs;
}

const adrId = (number: number) => `ADR-${String(number).padStart(3, '0')}`;

/** Verbs meaning "this ADR changes an earlier one" when they introduce an ADR reference. */
const MODIFYING = /修订|撤回|撤销|取代|替代|归档|补充|收窄|改判|废止|收口/;

function referencedAdrs(text: string): number[] {
  // `修订 ADR-041/042/043` names three records.
  const numbers: number[] = [];
  for (const match of text.matchAll(/ADR-(\d{3})((?:\/\d{3})*)/g)) {
    numbers.push(Number(match[1]), ...(match[2] ?? '').split('/').filter(Boolean).map(Number));
  }
  return numbers;
}

describe('ADR headings cross-reference every modification (ADR-070)', () => {
  const adrs = readAdrs();
  const headingOf = new Map(adrs.map((adr) => [adr.number, adr.heading]));

  it('numbers ADRs once, in increasing order', () => {
    const numbers = adrs.map((adr) => adr.number);
    expect(numbers).toEqual([...new Set(numbers)].sort((a, b) => a - b));
  });

  it('answers each modification named in a later heading from the earlier heading', () => {
    const unanswered: string[] = [];
    for (const adr of adrs) {
      const targets = new Set<number>();
      for (const clause of adr.heading.split(/[，；、,;]/)) {
        if (!MODIFYING.test(clause)) continue;
        for (const target of referencedAdrs(clause)) {
          if (target < adr.number) targets.add(target);
        }
      }
      for (const target of targets) {
        const earlier = headingOf.get(target);
        if (!earlier || !referencedAdrs(earlier).includes(adr.number)) {
          unanswered.push(`${adrId(target)} 的标题没有回指 ${adrId(adr.number)}`);
        }
      }
    }
    expect(unanswered).toEqual([]);
  });

  it('names the earlier ADR in every heading a back-reference points at', () => {
    const dangling: string[] = [];
    for (const adr of adrs) {
      for (const later of referencedAdrs(adr.heading)) {
        const laterHeading = headingOf.get(later);
        if (later > adr.number && (!laterHeading || !referencedAdrs(laterHeading).includes(adr.number))) {
          dangling.push(`${adrId(adr.number)} 回指了 ${adrId(later)}，但 ${adrId(later)} 的标题没有提到它`);
        }
      }
    }
    expect(dangling).toEqual([]);
  });

  it(`keeps the title of new ADRs (from ${adrId(ONE_DECISION_FROM)}) short enough to be one decision`, () => {
    const longTitles = adrs
      .filter((adr) => adr.number >= ONE_DECISION_FROM)
      .map((adr) => ({ id: adrId(adr.number), topic: adr.heading.replace(/（[^（）]*）\s*$/, '') }))
      .filter(({ topic }) => topic.length > MAX_TITLE_CHARS)
      .map(({ id, topic }) => `${id}: ${topic.length} 字`);
    expect(longTitles).toEqual([]);
  });
});
