/**
 * Single source of scene discovery for offline HTML & catalog builds.
 *
 * Scans `scenes/<topic>/<slug>/scene.json` and orders results according to
 * `storyboard/shots.json`, avoiding duplicated discovery loops across media
 * build scripts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLLECTION_DIR = join('deliverables', 'PhysicsVizLab合集');

export function discoverScenes() {
  const shotsRaw = JSON.parse(readFileSync(join('storyboard', 'shots.json'), 'utf-8'));
  const shotsScenes = shotsRaw.scenes ?? {};
  const scenesRoot = 'scenes';
  const map = new Map();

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
      const label = catalog.label ?? shotsScenes[slug]?.label ?? manifest.title ?? slug;
      map.set(slug, {
        id: slug,
        slug,
        label,
        title: manifest.title ?? label,
        grade: manifest.grade ?? '初中',
        topic: catalog.topic ?? topicDir.name,
        topicLabel: catalog.topicLabel ?? topicDir.name,
        chapter: catalog.chapter ?? '',
        summary: catalog.summary ?? manifest.title ?? '',
        tags: Array.isArray(catalog.tags) ? catalog.tags : [],
        renderEngine: catalog.renderEngine ?? '2d',
        version: manifest.version ?? '1.0.0',
      });
    }
  }

  const ordered = [];
  for (const slug of Object.keys(shotsScenes)) {
    if (map.has(slug)) {
      ordered.push(map.get(slug));
      map.delete(slug);
    }
  }
  for (const entry of map.values()) ordered.push(entry);
  return ordered;
}
