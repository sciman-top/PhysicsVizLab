import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCENE_IDS, SCENE_MANIFESTS } from '../scenes/manifest';

/**
 * Architectural fitness function for 3D classroom lessons.
 *
 * Prose rules alone cannot prevent a new 3D lesson from silently bypassing the
 * shared Three.js studio host, IBL, quality governor, or surface/shadow lookdev
 * toolchain. This contract traverses each auto-discovered 3D lesson's render
 * module closure and fails with actionable remediation pointers if any core
 * pillar is missing.
 */

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

function resolveTsFile(baseDir: string, specifier: string): string | null {
  const raw = resolve(baseDir, specifier);
  const candidates = [
    raw,
    `${raw}.ts`,
    `${raw}.tsx`,
    join(raw, 'index.ts'),
    join(raw, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function collectRenderClosureText(sceneEntryRel: string): string {
  const entryPath = resolveTsFile(join(ROOT, 'src/scenes'), sceneEntryRel);
  if (!entryPath) return '';

  const visited = new Set<string>();
  const queue: string[] = [entryPath];
  const chunks: string[] = [];

  while (queue.length > 0) {
    const filePath = queue.shift()!;
    if (visited.has(filePath)) continue;
    visited.add(filePath);

    const text = readFileSync(filePath, 'utf-8');
    const relFromRoot = filePath.replace(/\\/g, '/');
    if (relFromRoot.includes('/src/render/')) {
      chunks.push(text);
    }

    const dir = dirname(filePath);
    for (const match of text.matchAll(/(?:import|export)[\s\S]*?from\s+['"](\.[^'"]+)['"]/g)) {
      const spec = match[1];
      if (!spec) continue;
      const next = resolveTsFile(dir, spec);
      if (!next || visited.has(next)) continue;
      const nextNorm = next.replace(/\\/g, '/');
      if (nextNorm.includes('/src/render/') || nextNorm.includes('/src/scenes/')) {
        queue.push(next);
      }
    }
  }

  return chunks.join('\n');
}

describe('3D lesson LookDev & studio host architectural fitness contract', () => {
  const threeDScenes = SCENE_IDS.map((slug) => ({
    slug,
    manifest: SCENE_MANIFESTS[slug]!,
  })).filter(({ manifest }) => manifest?.catalog?.renderEngine === '3d');

  it('auto-discovers all shipped 3D lessons', () => {
    expect(threeDScenes.length).toBeGreaterThanOrEqual(5);
  });

  it.each(threeDScenes)(
    '$slug wires shared ThreeSceneHost, studio IBL, qualityGovernor and shadow/micro-surface LookDev',
    ({ slug, manifest }) => {
      const entry = manifest.catalog?.entry;
      expect(entry, `3D scene "${slug}" missing catalog.entry`).toBeTruthy();
      const renderSource = collectRenderClosureText(entry!);
      expect(
        renderSource.length,
        `3D scene "${slug}" could not resolve any src/render/ modules from ${entry}`,
      ).toBeGreaterThan(0);

      expect(
        renderSource,
        `3D scene "${slug}" must create its renderer via createStudioRenderer (src/render/ThreeSceneHost.ts).`,
      ).toMatch(/\bcreateStudioRenderer\s*\(/);

      expect(
        renderSource,
        `3D scene "${slug}" must use turntable createStudioOrbitControls (src/render/ThreeSceneHost.ts).`,
      ).toMatch(/\bcreateStudioOrbitControls\s*\(/);

      expect(
        renderSource,
        `3D scene "${slug}" must bootstrap IBL via createTeachingStudioEnv + upgradeStudioEnvironment (src/render/studioLookDev.ts).`,
      ).toMatch(/\bcreateTeachingStudioEnv\s*\(/);
      expect(
        renderSource,
        `3D scene "${slug}" must upgrade studio IBL via upgradeStudioEnvironment (src/render/studioLookDev.ts).`,
      ).toMatch(/\bupgradeStudioEnvironment\s*\(/);

      expect(
        renderSource,
        `3D scene "${slug}" must bind adaptive 4K iGPU scaling via createQualityGovernor (src/render/qualityGovernor.ts).`,
      ).toMatch(/\bcreateQualityGovernor\s*\(/);

      const usesShadowOrMicroSurface =
        /\bconfigureStudioKeyShadow\s*\(/.test(renderSource) ||
        /\bcreateLabMicroSurfaceMaps\s*\(/.test(renderSource);
      expect(
        usesShadowOrMicroSurface,
        `3D scene "${slug}" must wire at least one surface/shadow LookDev primitive ` +
          `(configureStudioKeyShadow or createLabMicroSurfaceMaps from src/render/studioLookDev.ts) ` +
          `instead of leaving raw untextured primitives ungrounded.`,
      ).toBe(true);
    },
  );
});
