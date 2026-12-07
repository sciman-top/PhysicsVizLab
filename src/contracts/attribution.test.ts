import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTION_AUTHOR,
  ATTRIBUTION_LICENSES,
  AUTHOR_WATERMARK_LINES,
} from '../design/attribution';
import { SCENE_IDS, SCENE_MANIFESTS } from '../scenes/manifest';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const readText = (relPath: string) => readFileSync(join(ROOT, relPath), 'utf-8');
const readBin = (relPath: string) => readFileSync(join(ROOT, relPath));
const ATTRIBUTION = JSON.parse(readText('src/design/attribution.json'));

function parseGlbAssetCopyright(buf: Buffer): string {
  const chunkLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + chunkLen).toString('utf-8')) as {
    asset?: { copyright?: string };
  };
  return String(gltf.asset?.copyright ?? '');
}

describe('attribution & dual-licensing single source of truth', () => {
  it('keeps runtime attribution exports free of external http(s) URLs for offline HTML compliance', () => {
    const serialized = JSON.stringify({
      ATTRIBUTION_AUTHOR,
      ATTRIBUTION_LICENSES,
      AUTHOR_WATERMARK_LINES,
    });
    expect(serialized).not.toMatch(/https?:\/\//i);
    expect(ATTRIBUTION.canvasStamp).toContain(ATTRIBUTION.author.legalName);
    expect(ATTRIBUTION.canvasStamp).toContain(ATTRIBUTION.author.brandName);
  });

  it('aligns LICENSE, CONTENT_LICENSE.md, package.json, and root index.html with attribution.json', () => {
    const mitLicense = readText('LICENSE');
    expect(mitLicense).toContain('MIT License');
    expect(mitLicense).toContain(ATTRIBUTION.author.legalName);
    expect(mitLicense).toContain(ATTRIBUTION.author.githubHandle);
    expect(mitLicense).toContain(ATTRIBUTION.author.brandName);

    const contentLicense = readText('CONTENT_LICENSE.md');
    expect(contentLicense).toContain(ATTRIBUTION.author.displayName);
    expect(contentLicense).toContain(ATTRIBUTION.author.githubHandle);
    expect(contentLicense).toContain(ATTRIBUTION.licenses.content.spdx);
    expect(contentLicense).toContain(ATTRIBUTION.licenses.content.url);
    expect(contentLicense).toContain(ATTRIBUTION.licenses.content.legalCodeUrl);
    expect(contentLicense).toContain('assets/library/');
    expect(contentLicense).toContain('src/design/attribution.json');

    const pkg = JSON.parse(readText('package.json'));
    expect(pkg.author).toContain(ATTRIBUTION.author.legalName);
    expect(pkg.author).toContain(ATTRIBUTION.author.brandName);
    expect(pkg.license).toBe('SEE LICENSE IN CONTENT_LICENSE.md');
    expect(pkg.repository?.url).toContain(ATTRIBUTION.repositoryUrl);

    const rootHtml = readText('index.html');
    const escapedDualSummary = ATTRIBUTION.licenses.dualSummary.replaceAll('&', '&amp;');
    expect(rootHtml).toContain(`<meta name="author" content="${ATTRIBUTION.author.metaAuthor}" />`);
    expect(rootHtml).toContain(ATTRIBUTION.licenses.content.name);
    expect(rootHtml).toContain(escapedDualSummary);
  });

  it('aligns every discovered scene manifest, 3D GLB asset.copyright, and lab_kit metadata with CC BY-NC-SA 4.0', () => {
    for (const slug of SCENE_IDS) {
      const manifest = SCENE_MANIFESTS[slug];
      expect(manifest?.license, `${slug} license`).toContain(ATTRIBUTION.licenses.content.name);
      for (const asset of manifest?.assets ?? []) {
        if (asset.type !== 'model/gltf-binary') continue;
        const copyright = parseGlbAssetCopyright(readBin(asset.uri));
        for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
          expect(copyright, `${asset.uri} asset.copyright`).toContain(token);
        }
      }
    }

    const labKit = JSON.parse(readText('assets/library/lab_kit.source.json'));
    expect(labKit.license).toBe(ATTRIBUTION.licenses.content.name);
    expect(labKit.author).toBe(ATTRIBUTION.author.metaAuthor);
    for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
      expect(labKit.copyright).toContain(token);
    }
  });

  it('provides FSFE REUSE 3.2+ machine-readable manifest and verbatim license texts', () => {
    const reuseToml = readText('REUSE.toml');
    expect(reuseToml).toContain('version = 1');
    expect(reuseToml).toContain('SPDX-License-Identifier = "MIT"');
    expect(reuseToml).toContain('SPDX-License-Identifier = "CC-BY-NC-SA-4.0"');
    expect(reuseToml).toContain('SPDX-License-Identifier = "LicenseRef-PhysicsVizLab-ReadOnly-Reference"');

    expect(readText('LICENSES/MIT.txt')).toBe(readText('LICENSE'));
    const ccFull = readText('LICENSES/CC-BY-NC-SA-4.0.txt');
    expect(ccFull).toContain('Attribution-NonCommercial-ShareAlike 4.0 International');
    expect(readText('LICENSES/LicenseRef-PhysicsVizLab-ReadOnly-Reference.txt')).toContain('references/');
  });

  it('runs unified model, lab-library, offline build, and browser E2E gates in GitHub CI', () => {
    const ci = readText('.github/workflows/ci.yml');
    expect(ci).toContain('pnpm validate:models');
    expect(ci).toContain('pnpm validate:lab-library');
    expect(ci).toContain('pnpm build:deliverables');
    expect(ci).toContain('pnpm test:e2e');
  });
});
