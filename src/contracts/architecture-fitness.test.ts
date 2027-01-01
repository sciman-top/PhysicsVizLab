import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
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
  'ConvexLensLesson.tsx': 1000,
  'SolenoidAmpereLesson.tsx': 930,
  'RheostatLesson.tsx': 900,
};

/**
 * Optics sub-module line budget ratchet: new modules must stay <= 1000 lines;
 * existing large files are ratcheted at their current ceiling so they can only shrink.
 */
const OPTICS_SUBMODULE_MAX_LINES = 1000;
const OPTICS_LEGACY_SUBMODULE_CEILINGS: Record<string, number> = {
  'src/domain/optics/humanEyeEngine.ts': 1280,
  'src/domain/optics/occlusionModel.ts': 1950,
  'src/domain/optics/thinLens3d.ts': 1370,
  'src/render/optics/ModeB2DRayLocusCanvas.tsx': 1070,
  'src/render/optics/benchRaysBuilder.ts': 1880,
  'src/render/optics/eyeViewingLensRig.ts': 1280,
  'src/render/optics/humanEyeRig.ts': 1080,
  'src/render/optics/modeASceneSync.ts': 1030,
  'src/render/optics/opticalBenchBuilder.ts': 2180,
  'src/render/optics/opticsVisualPolish.ts': 1070,
  'src/render/optics/sharedOpticsPrimitives.ts': 1550,
  'src/scenes/convexLens/ModeAPanel.tsx': 1340,
  'src/scenes/convexLens/modeAReducer.ts': 1420,
};

/**
 * Top-level non-optics renderer line budget ratchet: new renderer modules must stay <= 1000 lines;
 * existing large renderers are ratcheted near their current ceiling so they can only shrink.
 */
const RENDER_MODULE_MAX_LINES = 1000;
const LEGACY_RENDER_MODULE_CEILINGS: Record<string, number> = {
  'src/render/MagneticField3DCanvas.tsx': 2580,
  'src/render/SolenoidAmpere3DCanvas.tsx': 1980,
  'src/render/rheostat-v3/RheostatV3Canvas.tsx': 1420,
  'src/render/studioLookDev.ts': 1320,
  'src/render/Motor3DCanvas.tsx': 1100,
  'src/render/ConvexLensCanvas.tsx': 1100,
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

    // Ensure all Mode A silhouette/capability consumers import opticalCapabilities.ts
    for (const relPath of [
      'src/scenes/convexLens/modeAContract.ts',
      'src/scenes/convexLens/modeADerived.ts',
      'src/render/ConvexLensCanvas.tsx',
      'src/render/optics/spatialSilhouetteBuilder.ts',
      'src/render/optics/benchRaysBuilder.ts',
      'src/domain/optics/pupilRayTrace.ts',
    ]) {
      const src = readFileSync(join(ROOT, relPath), 'utf8');
      expect(src, `${relPath} must import opticalCapabilities.ts`).toMatch(
        /from\s+['"][^'"]*opticalCapabilities(?:\.ts)?['"]/u,
      );
    }
  });

  it('enforces watertight isolation across convexLens mode modules and ratchets optics sub-module sizes', () => {
    // 1. Watertight mode boundaries: files under modes/<A>/ must never import modes/<B>/
    const modesRoot = join(SCENES_DIR, 'convexLens/modes');
    const modeNames = readdirSync(modesRoot).filter((name) => statSync(join(modesRoot, name)).isDirectory());
    const modeViolations: string[] = [];
    for (const modeName of modeNames) {
      const modeDir = join(modesRoot, modeName);
      for (const file of collectTsFiles(modeDir)) {
        const rel = relative(ROOT, file).replace(/\\/g, '/');
        const src = readFileSync(file, 'utf8');
        // Match static `from '...'`, side-effect `import '...'`, and dynamic `import('...')`
        const importRe = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/gu;
        let match: RegExpExecArray | null;
        while ((match = importRe.exec(src)) !== null) {
          const spec = match[1]!;
          if (!spec.startsWith('.')) continue;
          const resolved = resolve(dirname(file), spec);
          const relToModes = relative(modesRoot, resolved).replace(/\\/g, '/');
          const targetMode = relToModes.split('/')[0];
          if (targetMode && targetMode !== modeName && modeNames.includes(targetMode)) {
            modeViolations.push(`${rel} imports cross-mode module ${spec} (resolves to modes/${targetMode})`);
          }
        }
      }
    }
    expect(modeViolations).toEqual([]);

    // 2. Optics sub-module line budget ratchet
    const sizeOffenders: string[] = [];
    for (const dir of [
      join(ROOT, 'src/domain/optics'),
      join(ROOT, 'src/render/optics'),
      join(ROOT, 'src/scenes/convexLens'),
    ]) {
      for (const file of collectTsFiles(dir)) {
        const rel = relative(ROOT, file).replace(/\\/g, '/');
        const lineCount = readFileSync(file, 'utf8').split(/\r?\n/u).length;
        const ceiling = OPTICS_LEGACY_SUBMODULE_CEILINGS[rel] ?? OPTICS_SUBMODULE_MAX_LINES;
        if (lineCount > ceiling) {
          sizeOffenders.push(`${rel}: ${lineCount} lines (limit ${ceiling})`);
        }
      }
    }
    expect(sizeOffenders).toEqual([]);
  });

  it('keeps non-optics renderer modules within the line budget ratchet', () => {
    const sizeOffenders: string[] = [];
    for (const file of collectTsFiles(RENDER_DIR)) {
      const rel = relative(ROOT, file).replace(/\\/g, '/');
      if (rel.startsWith('src/render/optics/')) continue;
      const lineCount = readFileSync(file, 'utf8').split(/\r?\n/u).length;
      const ceiling = LEGACY_RENDER_MODULE_CEILINGS[rel] ?? RENDER_MODULE_MAX_LINES;
      if (lineCount > ceiling) {
        sizeOffenders.push(`${rel}: ${lineCount} lines (limit ${ceiling})`);
      }
    }
    expect(sizeOffenders).toEqual([]);
  });
});
