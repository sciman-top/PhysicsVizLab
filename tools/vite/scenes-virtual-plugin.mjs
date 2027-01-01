import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverScenes } from '../media/discover-scenes.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const VIRTUAL_ID = 'virtual:pvl-scenes';
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`;

/**
 * Vite / Vitest virtual module plugin generating a compile-time tree-shakeable
 * scene registry & manifest map directly from `scenes/<topic>/<slug>/scene.json`
 * (ADR-056 / P1-4).
 *
 * Adding Lesson #5 -> #50 requires zero edits to `src/scenes/manifest.ts` or
 * `src/scenes/registry.ts`.
 */
export function scenesVirtualPlugin() {
  return {
    name: 'pvl-scenes-virtual',
    configureServer(server) {
      const isSceneManifest = (filePath) =>
        /\/scenes\/[^/]+\/[^/]+\/scene\.json$/u.test(filePath.replaceAll('\\', '/'));
      const invalidateVirtualScenes = (filePath) => {
        if (!isSceneManifest(filePath)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', invalidateVirtualScenes);
      server.watcher.on('unlink', invalidateVirtualScenes);
    },
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null;
      const allScenes = discoverScenes(ROOT);
      const onlySceneEnv = process.env.PVL_ONLY_SCENE || null;
      const scenes = onlySceneEnv
        ? allScenes.filter((scene) => scene.slug === onlySceneEnv)
        : allScenes;
      const manifestImports = scenes.map((scene, i) => {
        const absManifest = resolve(ROOT, scene.manifestRelPath).replaceAll('\\', '/');
        return `import manifest_${i} from ${JSON.stringify(absManifest)};`;
      });

      const manifestEntries = scenes.map(
        (scene, i) => `  ${JSON.stringify(scene.slug)}: manifest_${i},`,
      );

      const registryBlocks = scenes.map((scene, i) => {
          const entryModule = resolve(ROOT, 'src/scenes', `${scene.entry.replace(/^\.\//, '')}.tsx`).replaceAll('\\', '/');
          return `  if (onlyScene === null || onlyScene === ${JSON.stringify(scene.slug)}) {
    entries.push({
      id: ${JSON.stringify(scene.slug)},
      label: ${JSON.stringify(scene.label)},
      title: manifest_${i}.title,
      grade: manifest_${i}.grade,
      catalog: manifest_${i}.catalog ?? {
        topic: ${JSON.stringify(scene.topic)},
        topicLabel: ${JSON.stringify(scene.topicLabel)},
        chapter: manifest_${i}.grade,
        summary: manifest_${i}.title,
        tags: [],
        renderEngine: '2d',
      },
      immersive: ${scene.immersive ? 'true' : 'false'},
      Component: lazy(() => import(${JSON.stringify(entryModule)}).then((m) => ({ default: m[${JSON.stringify(scene.exportName)}] }))),
    });
  }`;
        });

      return [
        `import { lazy } from 'react';`,
        ...manifestImports,
        '',
        `export const SCENE_IDS = [${scenes.map((s) => JSON.stringify(s.slug)).join(', ')}];`,
        `export const SCENE_MANIFESTS = {`,
        ...manifestEntries,
        `};`,
        `export const SCENE_LABELS = {`,
        ...scenes.map((s) => `  ${JSON.stringify(s.slug)}: ${JSON.stringify(s.label)},`),
        `};`,
        `export function buildSceneRegistry(onlyScene) {`,
        `  const entries = [];`,
        ...registryBlocks,
        `  return entries;`,
        `}`,
      ].join('\n');
    },
  };
}
