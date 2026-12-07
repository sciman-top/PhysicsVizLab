import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SCAFFOLD = join(ROOT, 'tools', 'scaffold-scene.mjs');
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'schemas', 'scene.schema.json'), 'utf-8'));

describe('tools/scaffold-scene.mjs contract', () => {
  it('validates generated 2D scene manifest in dry-run mode without writing files', () => {
    const out = execFileSync(
      process.execPath,
      [
        SCAFFOLD,
        '--topic',
        'optics',
        '--slug',
        'convex-lens-demo',
        '--title',
        '凸透镜成像',
        '--engine',
        '2d',
        '--dry-run',
      ],
      { encoding: 'utf-8' },
    );
    expect(out).toContain('DRY-RUN PASS');
    expect(out).toContain('scenes/optics/convex-lens-demo/scene.json');
    expect(existsSync(join(ROOT, 'scenes/optics/convex-lens-demo'))).toBe(false);
  });

  it('generates schema-valid 3D lesson skeleton with Blender asset-library starter and fails closed on overwrite', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'pvl-scaffold-'));
    try {
      const args = [
        SCAFFOLD,
        '--topic',
        'optics',
        '--slug',
        'lens-bench',
        '--title',
        '光具座凸透镜',
        '--engine',
        '3d',
        '--out-root',
        tmp,
      ];
      execFileSync(process.execPath, args, { encoding: 'utf-8' });

      const manifestPath = join(tmp, 'scenes/optics/lens-bench/scene.json');
      const briefPath = join(tmp, 'scenes/optics/lens-bench/pedagogical-brief.md');
      const goldenPath = join(tmp, 'examples/lens-bench_golden_cases.json');
      const domainPath = join(tmp, 'src/domain/lens-bench.ts');
      const domainTestPath = join(tmp, 'src/domain/lens-bench.test.ts');
      const blenderPath = join(tmp, 'tools/blender/build_lens_bench.py');

      for (const p of [manifestPath, briefPath, goldenPath, domainPath, domainTestPath, blenderPath]) {
        expect(existsSync(p)).toBe(true);
      }

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      const ajv = new Ajv2020({ allErrors: true, strict: false });
      const validate = ajv.compile(SCHEMA);
      expect(validate(manifest)).toBe(true);
      expect(manifest.catalog.renderEngine).toBe('3d');
      expect(manifest.license).toContain('CC BY-NC-SA 4.0');

      const briefText = readFileSync(briefPath, 'utf-8');
      expect(briefText).toContain('ADR-051');
      expect(briefText).toContain('src/design/attribution.json');
      expect(briefText).toContain('POE');
      expect(briefText).toContain('PhysPort');

      const domainTestCode = readFileSync(domainTestPath, 'utf-8');
      expect(domainTestCode).toContain('PhET Fuzz');

      const blenderCode = readFileSync(blenderPath, 'utf-8');
      expect(blenderCode).toContain('from pbr_materials import create_principled_material');
      expect(blenderCode).toContain('lab_kit.blend');
      expect(blenderCode).toContain('PVL_Rig_VectorArrow');
      expect(blenderCode).toContain('make_paths_relative');
      expect(blenderCode).toContain('"AgX"');
      expect(blenderCode).toContain('王耀强');
      expect(blenderCode).toContain('sciman逸居');
      expect(blenderCode).toContain('CC BY-NC-SA 4.0');

      // Second run without --force must fail closed
      expect(() => execFileSync(process.execPath, args, { stdio: 'pipe' })).toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
