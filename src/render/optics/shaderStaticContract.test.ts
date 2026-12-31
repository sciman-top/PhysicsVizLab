import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const OPTICS_RENDER_DIR = join(process.cwd(), 'src', 'render', 'optics');
const CONVEX_LENS_CANVAS = join(process.cwd(), 'src', 'render', 'ConvexLensCanvas.tsx');

function listOpticsRenderFiles(dir = OPTICS_RENDER_DIR): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...listOpticsRenderFiles(full));
    } else if (
      (name.endsWith('.ts') || name.endsWith('.tsx')) &&
      !name.endsWith('.test.ts') &&
      !name.endsWith('.test.tsx')
    ) {
      out.push(full);
    }
  }
  if (dir === OPTICS_RENDER_DIR && existsSync(CONVEX_LENS_CANVAS)) {
    out.push(CONVEX_LENS_CANVAS);
  }
  return out;
}

/**
 * Extract the balanced `{ ... }` object literal starting at `openBraceIdx`.
 */
function extractBalancedObjectLiteral(src: string, openBraceIdx: number): string {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  for (let i = openBraceIdx; i < src.length; i++) {
    const ch = src[i]!;
    const prev = i > 0 ? src[i - 1] : '';
    if (inSingle) {
      if (ch === "'" && prev !== '\\') inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && prev !== '\\') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === '`' && prev !== '\\') inTemplate = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '`') {
      inTemplate = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return src.slice(openBraceIdx, i + 1);
      }
    }
  }
  return src.slice(openBraceIdx);
}

const SHADER_MATERIAL_CTOR_RE = /new\s+(?:THREE\.)?(?:Raw)?ShaderMaterial\(\s*\{/g;

describe('Optics GLSL static shader contracts (iGPU & ANGLE guard)', () => {
  it('never passes edge0 >= edge1 numeric literals to smoothstep() in any optics shader', () => {
    const violations: string[] = [];
    // Matches GLSL float/int literals including `.5`, `1.`, `1.0f`, `-0.5`, etc.
    const numPattern = '(-?(?:\\d+\\.\\d*|\\.\\d+|\\d+))[fF]?';
    const smoothstepLiteralRe = new RegExp(`smoothstep\\s*\\(\\s*${numPattern}\\s*,\\s*${numPattern}\\s*,`, 'g');

    for (const filePath of listOpticsRenderFiles()) {
      const src = readFileSync(filePath, 'utf8');
      smoothstepLiteralRe.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = smoothstepLiteralRe.exec(src)) !== null) {
        const edge0 = Number(match[1]);
        const edge1 = Number(match[2]);
        if (Number.isFinite(edge0) && Number.isFinite(edge1) && edge0 >= edge1) {
          const line = src.slice(0, match.index).split('\n').length;
          violations.push(`${filePath}:${line} -> smoothstep(${match[1]}, ${match[2]}, ...)`);
        }
      }
    }

    expect(violations, `Undefined GLSL smoothstep(a >= b) found:\n${violations.join('\n')}`).toEqual([]);
  });

  it('requires every custom ShaderMaterial in optics renderers to declare glslVersion: GLSL3', () => {
    const violations: string[] = [];

    for (const filePath of listOpticsRenderFiles()) {
      const src = readFileSync(filePath, 'utf8');
      SHADER_MATERIAL_CTOR_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = SHADER_MATERIAL_CTOR_RE.exec(src)) !== null) {
        const openBraceIdx = match.index + match[0].length - 1;
        const configObj = extractBalancedObjectLiteral(src, openBraceIdx);
        if (!/glslVersion\s*:\s*(?:THREE\.)?GLSL3\b/.test(configObj)) {
          const line = src.slice(0, match.index).split('\n').length;
          violations.push(`${filePath}:${line} -> ShaderMaterial missing glslVersion: GLSL3`);
        }
      }
    }

    expect(violations, `Legacy GLSL1 ShaderMaterial found:\n${violations.join('\n')}`).toEqual([]);
  });

  it('forbids GLSL1 gl_FragColor, texture2D(), and #include <colorspace_fragment> inside GLSL3 shader modules', () => {
    const violations: string[] = [];

    for (const filePath of listOpticsRenderFiles()) {
      const src = readFileSync(filePath, 'utf8');
      SHADER_MATERIAL_CTOR_RE.lastIndex = 0;
      const isShaderModule =
        SHADER_MATERIAL_CTOR_RE.test(src) ||
        filePath.includes(`${sep}shaders${sep}`) ||
        /Glsl\.ts$/.test(filePath);
      if (!isShaderModule) continue;

      if (/\bgl_FragColor\b/.test(src)) {
        violations.push(`${filePath}: uses GLSL1 gl_FragColor in a GLSL3 shader module`);
      }
      if (/#include\s*<colorspace_fragment>/.test(src)) {
        violations.push(`${filePath}: uses GLSL1 #include <colorspace_fragment> in a GLSL3 shader module`);
      }
      if (/\btexture2D\s*\(/.test(src)) {
        violations.push(`${filePath}: uses GLSL1 texture2D() in a GLSL3 shader module`);
      }
    }

    expect(violations, `GLSL1/GLSL3 mixing found:\n${violations.join('\n')}`).toEqual([]);
  });
});
