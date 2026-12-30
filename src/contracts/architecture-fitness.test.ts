import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SCENES_DIR = join(ROOT, 'src/scenes');
const UI_DIR = join(ROOT, 'src/ui');
const RENDER_DIR = join(ROOT, 'src/render');

/**
 * Legacy one-shot winding playback rAF in SolenoidAmpereLesson; no new raw rAF
 * loops are allowed under src/scenes/ or src/ui/ (use createSafeFrameLoop under src/render/).
 */
const LEGACY_SCENE_RAF_ALLOWLIST = new Set(['SolenoidAmpereLesson.tsx']);

/**
 * New top-level *Lesson.tsx shells must stay thin (<= 600 lines) by keeping
 * physics in src/domain/, state machines in pure reducers, and 3D/2D loops in src/render/.
 * Legacy shells above 600 lines are ratcheted to prevent further growth.
 */
const NEW_LESSON_SHELL_MAX_LINES = 600;
const LEGACY_LESSON_SHELL_CEILINGS: Record<string, number> = {
  'ConvexLensLesson.tsx': 1600,
  'SolenoidAmpereLesson.tsx': 880,
  'RheostatLesson.tsx': 850,
};

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx)$/u.test(entry) && !/\.test\.(ts|tsx)$/u.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('architecture fitness contracts (anti-regression guardrails)', () => {
  it('forbids raw requestAnimationFrame loops in src/scenes/ and src/ui/ outside legacy allowlist', () => {
    const offenders: string[] = [];
    for (const [label, dir] of [
      ['src/scenes', SCENES_DIR],
      ['src/ui', UI_DIR],
    ] as const) {
      for (const file of collectTsFiles(dir)) {
        const rel = relative(dir, file).replace(/\\/g, '/');
        if (label === 'src/scenes' && LEGACY_SCENE_RAF_ALLOWLIST.has(rel)) continue;
        const src = readFileSync(file, 'utf8');
        if (/\brequestAnimationFrame\s*\(/u.test(src)) {
          offenders.push(`${label}/${rel}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('centralizes WebGLRenderer instantiation exclusively in src/render/ThreeSceneHost.ts', () => {
    const offenders: string[] = [];
    for (const file of collectTsFiles(RENDER_DIR)) {
      const rel = relative(RENDER_DIR, file).replace(/\\/g, '/');
      if (rel === 'ThreeSceneHost.ts') continue;
      const src = readFileSync(file, 'utf8');
      if (/\bnew\s+(?:THREE\.)?WebGLRenderer\s*\(/u.test(src)) {
        offenders.push(`src/render/${rel}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps top-level *Lesson.tsx shells within the line budget ratchet', () => {
    const offenders: string[] = [];
    for (const entry of readdirSync(SCENES_DIR)) {
      if (!/Lesson\.tsx$/u.test(entry)) continue;
      const full = join(SCENES_DIR, entry);
      if (!statSync(full).isFile()) continue;
      const lineCount = readFileSync(full, 'utf8').split(/\r?\n/u).length;
      const ceiling = LEGACY_LESSON_SHELL_CEILINGS[entry] ?? NEW_LESSON_SHELL_MAX_LINES;
      if (lineCount > ceiling) {
        offenders.push(`${entry}: ${lineCount} lines (limit ${ceiling})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('scopes thinLensRefractionPass strictly to Mode B 3D volumetric solids (Mode A/C use analyticLensAperturePass)', () => {
    const allowedImporters = new Set(['optics/ModeBCanvas.tsx', 'optics/thinLensRefractionPass.ts']);
    const offenders: string[] = [];
    for (const file of collectTsFiles(RENDER_DIR)) {
      const rel = relative(RENDER_DIR, file).replace(/\\/g, '/');
      if (allowedImporters.has(rel)) continue;
      const src = readFileSync(file, 'utf8');
      if (/from\s+['"][^'"]*thinLensRefractionPass['"]/u.test(src)) {
        offenders.push(`src/render/${rel}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('enforces single-source sourceEmitterGlsl sharing across screen & through-lens shaders and forbids hardcoded 1.775 F-LED offsets', () => {
    for (const shaderRel of [
      'optics/screenApertureShader.ts',
      'optics/analyticLensAperturePass.ts',
    ]) {
      const src = readFileSync(join(RENDER_DIR, shaderRel), 'utf8');
      expect(src, `${shaderRel} must import shared sourceEmitterGlsl`).toContain(
        "from './sourceEmitterGlsl'",
      );
      expect(src, `${shaderRel} must inject buildSourceEmitterGlslSnippet()`).toContain(
        'buildSourceEmitterGlslSnippet()',
      );
    }

    const hardcodedOffsetOffenders: string[] = [];
    for (const dir of [
      join(ROOT, 'src/domain/optics'),
      join(ROOT, 'src/render/optics'),
      join(ROOT, 'src/scenes/convexLens'),
    ]) {
      for (const file of collectTsFiles(dir)) {
        const rel = relative(ROOT, file).replace(/\\/g, '/');
        if (rel === 'src/domain/optics/presets.ts') continue;
        const src = readFileSync(file, 'utf8');
        if (/\b1\.775\b/u.test(src)) {
          hardcodedOffsetOffenders.push(rel);
        }
      }
    }
    const canvasSrc = readFileSync(join(ROOT, 'src/render/ConvexLensCanvas.tsx'), 'utf8');
    if (/\b1\.775\b/u.test(canvasSrc)) {
      hardcodedOffsetOffenders.push('src/render/ConvexLensCanvas.tsx');
    }
    expect(hardcodedOffsetOffenders).toEqual([]);
  });
});
