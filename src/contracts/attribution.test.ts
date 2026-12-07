import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ATTRIBUTION_AUTHOR,
  ATTRIBUTION_LICENSES,
  AUTHOR_WATERMARK_LINES,
} from '../design/attribution';
import { deterministicMetadataArgs } from '../../tools/storyboard/lib/colour.mjs';
import {
  decodePngRgb,
  extractBlindWatermarkFromPng,
  FORENSIC_PAYLOAD,
  inspectOrmEtchingChannel,
} from '../../tools/models/lib/blind-watermark.mjs';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const readText = (relPath: string) => readFileSync(join(ROOT, relPath), 'utf-8');
const readBin = (relPath: string) => readFileSync(join(ROOT, relPath));
const ATTRIBUTION = JSON.parse(readText('src/design/attribution.json'));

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

  it('aligns scene manifests and lab_kit asset library metadata with CC BY-NC-SA 4.0', () => {
    for (const rel of [
      'scenes/electricity/rheostat/scene.json',
      'scenes/electricity/joule/scene.json',
      'scenes/electricity/dc-motor/scene.json',
    ]) {
      const manifest = JSON.parse(readText(rel));
      expect(manifest.license).toContain(ATTRIBUTION.licenses.content.name);
    }

    const labKit = JSON.parse(readText('assets/library/lab_kit.source.json'));
    expect(labKit.license).toBe(ATTRIBUTION.licenses.content.name);
    expect(labKit.author).toBe(ATTRIBUTION.author.metaAuthor);
    for (const token of ATTRIBUTION.licenses.requiredAssetCopyrightTokens) {
      expect(labKit.copyright).toContain(token);
    }
  });

  it('embeds extractable 8x8 DCT blind forensic watermarks & UTF-8 metadata across all 3D nameplate textures', () => {
    for (const rel of [
      'assets/nameplates/rheostat-v3-ceramic-albedo.png',
      'assets/nameplates/rheostat-v3-nameplate.png',
      'assets/nameplates/dc-motor-power-front.png',
    ]) {
      const decoded = extractBlindWatermarkFromPng(readBin(rel));
      expect(decoded.valid, `${rel} blind watermark invalid`).toBe(true);
      expect(decoded.payload).toBe(FORENSIC_PAYLOAD);
      expect(decoded.confidence).toBeGreaterThanOrEqual(0.98);
      expect(decoded.textChunks?.Author).toBe(ATTRIBUTION.author.metaAuthor);
      expect(decoded.textChunks?.Copyright).toBe(ATTRIBUTION.licenses.assetCopyright);
    }
  });

  it('encodes dual-channel PBR ORM roughness/metallic laser-etching & pre-baked 2D PNG stamps', () => {
    const ceramicOrm = inspectOrmEtchingChannel(readBin('assets/nameplates/rheostat-v3-ceramic-orm.png'), {
      x0: 0.04,
      y0: 0.41,
      x1: 0.14,
      y1: 0.56,
      etchedRoughMin: 100,
      minRoughSpan: 55,
      minEtchedPixels: 200,
    });
    expect(ceramicOrm.passed).toBe(true);

    const motorOrm = inspectOrmEtchingChannel(readBin('assets/nameplates/dc-motor-power-front-orm.png'), {
      x0: 0.22,
      y0: 0.12,
      x1: 0.78,
      y1: 0.88,
      etchedRoughMin: 130,
      minRoughSpan: 70,
      minEtchedPixels: 500,
    });
    expect(motorOrm.passed).toBe(true);
    expect(motorOrm.metalSpan).toBeGreaterThanOrEqual(100);

    for (const rel of ['assets/nameplates/joule-wall-stamp.png', 'assets/nameplates/quad-center-plaque.png']) {
      const png = decodePngRgb(readBin(rel));
      expect(png.channels).toBe(4);
      expect(png.textChunks.Author).toBe(ATTRIBUTION.author.metaAuthor);
      expect(png.textChunks.Copyright).toBe(ATTRIBUTION.licenses.assetCopyright);
    }
  });

  it('runs all model and lab-library attribution gates in GitHub CI', () => {
    const ci = readText('.github/workflows/ci.yml');
    expect(ci).toContain('pnpm validate:model');
    expect(ci).toContain('pnpm validate:model:v3');
    expect(ci).toContain('pnpm validate:model:dc-motor');
    expect(ci).toContain('pnpm validate:lab-library');
    expect(ci).toContain('pnpm build:deliverables');
  });

  it('emits deterministic static FFmpeg container metadata from attribution.json', () => {
    const argsA = deterministicMetadataArgs('PhysicsVizLab — rheostat');
    const argsB = deterministicMetadataArgs('PhysicsVizLab — rheostat');
    expect(argsA).toEqual(argsB);
    expect(argsA).toEqual([
      '-metadata', 'title=PhysicsVizLab — rheostat',
      '-metadata', `artist=${ATTRIBUTION.mediaMetadata.artist}`,
      '-metadata', `copyright=${ATTRIBUTION.mediaMetadata.copyright}`,
      '-metadata', `comment=${ATTRIBUTION.mediaMetadata.comment}`,
    ]);
  });
});
