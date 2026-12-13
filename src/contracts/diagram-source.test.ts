import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Provenance contract for the AI-assisted diagram line (assets/diagrams/).
 *
 * Every published diagram folder must carry a current `source.json` sidecar
 * (created/refreshed by `tools/diagrams/diagram_source.py`, auto-refreshed on
 * every `tools/diagrams/publish-diagram.py` run). The sidecar has two halves:
 * the machine-owned `files` inventory (hashed here against disk) and the
 * human-owned origin/verification narrative, which is intentionally NOT gated
 * — recording what the author remembers cannot be automated.
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const DIAGRAMS_ROOT = join(ROOT, 'assets', 'diagrams');
const SIDECAR = 'source.json';

const readText = (absPath: string) => readFileSync(absPath, 'utf-8');
const sha256 = (absPath: string) => createHash('sha256').update(readFileSync(absPath)).digest('hex');

const ATTRIBUTION = JSON.parse(readText(join(ROOT, 'src/design/attribution.json'))) as {
  licenses: { content: { name: string }; requiredAssetCopyrightTokens: string[] };
};

const slugs = readdirSync(DIAGRAMS_ROOT)
  .filter((name) => statSync(join(DIAGRAMS_ROOT, name)).isDirectory())
  .sort();

describe('diagram provenance sidecars (assets/diagrams/*/source.json)', () => {
  it('keeps the license registry covering assets/diagrams', () => {
    expect(readText(join(ROOT, 'REUSE.toml'))).toContain('"assets/diagrams/**"');
  });

  it('every published diagram folder carries a current sidecar with matching hashes', () => {
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const dir = join(DIAGRAMS_ROOT, slug);
      const sidecarPath = join(dir, SIDECAR);
      expect(existsSync(sidecarPath), `${slug}/${SIDECAR} exists (run tools/diagrams/diagram_source.py)`).toBe(true);

      const sidecar = JSON.parse(readText(sidecarPath)) as {
        schemaVersion: number;
        slug: string;
        license: string;
        copyright: string;
        author: string;
        files: { path: string; sha256: string; sizeBytes: number }[];
      };
      expect(sidecar.schemaVersion, slug).toBe(1);
      expect(sidecar.slug, slug).toBe(slug);
      expect(sidecar.license, slug).toBe(ATTRIBUTION.licenses.content.name);
      for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
        expect(sidecar.copyright, `${slug} copyright`).toContain(token);
      }

      // Machine-owned inventory must match disk exactly: no stale hash, no untracked stray.
      const onDisk = readdirSync(dir).filter((name) => name !== SIDECAR).sort();
      const recorded = sidecar.files.map((entry) => entry.path).sort();
      expect(recorded, `${slug} sidecar covers every published file`).toEqual(onDisk);

      for (const entry of sidecar.files) {
        const absPath = join(dir, entry.path);
        expect(sha256(absPath), `${slug}/${entry.path} sha256`).toBe(entry.sha256);
        expect(statSync(absPath).size, `${slug}/${entry.path} sizeBytes`).toBe(entry.sizeBytes);
      }

      // Every raster layer an SVG references must be published alongside it.
      for (const entry of sidecar.files.filter((f) => f.path.toLowerCase().endsWith('.svg'))) {
        const hrefs = [...readText(join(dir, entry.path)).matchAll(/(?:xlink:)?href="([^"]+\.png)"/g)].map(
          (m) => m[1]!,
        );
        for (const href of hrefs) {
          expect(recorded, `${slug}/${entry.path} references ${href}`).toContain(href);
        }
      }
    }
  });
});
