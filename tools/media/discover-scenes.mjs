/**
 * Single source of scene discovery across builds, Vite virtual registry,
 * model validators, and offline attribution verification (ADR-056 / P1-4).
 *
 * Scans `scenes/<topic>/<slug>/scene.json` and orders results by
 * `catalog.order` (ascending) then `topic` / `slug`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

export const COLLECTION_DIR = join('deliverables', 'PhysicsVizLab合集');

const ATTRIBUTION = JSON.parse(readFileSync(join(ROOT, 'src/design/attribution.json'), 'utf-8'));
export const LESSON_FILENAME_SUFFIX = `（${ATTRIBUTION.author.legalName}）`;

export function formatLessonFileName(label) {
  return `${label}${LESSON_FILENAME_SUFFIX}.html`;
}

function toPascalCase(slug) {
  return slug
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
}

export function discoverScenes(rootDir = ROOT) {
  const scenesRoot = join(rootDir, 'scenes');
  const entries = [];

  for (const topicDir of readdirSync(scenesRoot, { withFileTypes: true })) {
    if (!topicDir.isDirectory()) continue;
    const topicPath = join(scenesRoot, topicDir.name);
    for (const sceneDir of readdirSync(topicPath, { withFileTypes: true })) {
      if (!sceneDir.isDirectory()) continue;
      const manifestPath = join(topicPath, sceneDir.name, 'scene.json');
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8'));
      const slug = sceneDir.name;
      const catalog = manifest.catalog ?? {};
      const pascal = toPascalCase(slug);
      const label = catalog.label ?? manifest.title ?? slug;
      entries.push({
        id: slug,
        slug,
        label,
        fileName: formatLessonFileName(label),
        title: manifest.title ?? label,
        grade: manifest.grade ?? '初中',
        topic: catalog.topic ?? topicDir.name,
        topicLabel: catalog.topicLabel ?? topicDir.name,
        chapter: catalog.chapter ?? '',
        summary: catalog.summary ?? manifest.title ?? '',
        tags: Array.isArray(catalog.tags) ? catalog.tags : [],
        renderEngine: catalog.renderEngine ?? '2d',
        order: typeof catalog.order === 'number' ? catalog.order : 999,
        immersive: catalog.immersive === true,
        offlineHdr: catalog.offlineHdr !== false,
        entry: catalog.entry ?? `./${pascal}Lesson`,
        exportName: catalog.exportName ?? `${pascal}Lesson`,
        version: manifest.version ?? '1.0.0',
        manifestRelPath: `scenes/${topicDir.name}/${slug}/scene.json`,
        modelSpec: manifest.modelSpec ?? null,
        assets: Array.isArray(manifest.assets) ? manifest.assets : [],
        manifest,
      });
    }
  }

  entries.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    if (a.topic !== b.topic) return a.topic.localeCompare(b.topic);
    return a.slug.localeCompare(b.slug);
  });

  return entries;
}
