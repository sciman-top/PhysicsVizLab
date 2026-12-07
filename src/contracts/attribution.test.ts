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
  FORENSIC_SEED,
  FORENSIC_SEED_ENV_VAR,
  inspectOrmEtchingChannel,
  resolveWatermarkSeed,
} from '../../tools/models/lib/blind-watermark.mjs';
import { inspectGltfXmpMetadata } from '../../tools/models/lib/gltf-xmp.mjs';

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

  it('embeds extractable 8x8 DCT blind forensic watermarks & UTF-8 metadata across all 3D & 2D nameplate textures', () => {
    for (const rel of [
      'assets/nameplates/rheostat-v3-ceramic-albedo.png',
      'assets/nameplates/rheostat-v3-nameplate.png',
      'assets/nameplates/dc-motor-power-front.png',
      'assets/nameplates/joule-wall-stamp.png',
      'assets/nameplates/quad-center-plaque.png',
    ]) {
      const decoded = extractBlindWatermarkFromPng(readBin(rel));
      expect(decoded.valid, `${rel} blind watermark invalid`).toBe(true);
      expect(decoded.payload).toBe(FORENSIC_PAYLOAD);
      expect(decoded.confidence).toBeGreaterThanOrEqual(0.98);
      expect(decoded.seedMode).toBe('default');
      expect(decoded.textChunks?.Author).toBe(ATTRIBUTION.author.metaAuthor);
      expect(decoded.textChunks?.Copyright).toBe(ATTRIBUTION.licenses.assetCopyright);
    }
  });

  it('supports private watermark seed injection via PVL_WATERMARK_SEED without leaking defaults', () => {
    const prev = process.env[FORENSIC_SEED_ENV_VAR];
    try {
      delete process.env[FORENSIC_SEED_ENV_VAR];
      expect(resolveWatermarkSeed()).toEqual({ seed: FORENSIC_SEED, seedMode: 'default' });
      expect(resolveWatermarkSeed('custom-release-key')).toEqual({
        seed: 'custom-release-key',
        seedMode: 'custom-arg',
      });

      process.env[FORENSIC_SEED_ENV_VAR] = 'private-author-seed-2026';
      expect(resolveWatermarkSeed()).toEqual({
        seed: 'private-author-seed-2026',
        seedMode: 'custom-env',
      });
    } finally {
      if (prev === undefined) delete process.env[FORENSIC_SEED_ENV_VAR];
      else process.env[FORENSIC_SEED_ENV_VAR] = prev;
    }
  });

  it('encodes dual-channel PBR ORM roughness/metallic laser-etching & integral 2D structural textures', () => {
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

    const jouleWall = decodePngRgb(readBin('assets/nameplates/joule-wall-stamp.png'));
    expect(jouleWall.width).toBe(1920);
    expect(jouleWall.height).toBe(56);
    expect(jouleWall.channels).toBe(3);

    const quadBridge = decodePngRgb(readBin('assets/nameplates/quad-center-plaque.png'));
    expect(quadBridge.width).toBe(1024);
    expect(quadBridge.height).toBe(64);
    expect(quadBridge.channels).toBe(3);
  });

  it('embeds Khronos KHR_xmp_json_ld standard copyright metadata in classroom 3D GLB binaries', () => {
    for (const rel of [
      'assets/models/candidates/rheostat-v3/rheostat-v3.glb',
      'assets/models/candidates/dc-motor-3d/dc-motor.glb',
    ]) {
      const audit = inspectGltfXmpMetadata(readBin(rel));
      expect(audit.passed, `${rel} KHR_xmp_json_ld missing: ${audit.missing.join(', ')}`).toBe(true);
      expect(audit.spdxLicense).toBe(ATTRIBUTION.licenses.content.spdx);
      expect(audit.creators).toContain(ATTRIBUTION.author.metaAuthor);
      expect(audit.marked).toBe(true);
    }
  });

  it('provides FSFE REUSE 3.2+ machine-readable manifest, verbatim license texts & Sigstore release provenance workflow', () => {
    const reuseToml = readText('REUSE.toml');
    expect(reuseToml).toContain('version = 1');
    expect(reuseToml).toContain('SPDX-License-Identifier = "MIT"');
    expect(reuseToml).toContain('SPDX-License-Identifier = "CC-BY-NC-SA-4.0"');
    expect(reuseToml).toContain('SPDX-License-Identifier = "LicenseRef-PhysicsVizLab-ReadOnly-Reference"');

    const mitFull = readText('LICENSES/MIT.txt');
    expect(mitFull).toBe(readText('LICENSE'));

    const ccFull = readText('LICENSES/CC-BY-NC-SA-4.0.txt');
    expect(ccFull).toContain('Attribution-NonCommercial-ShareAlike 4.0 International');
    expect(ccFull).toContain('Section 2');
    expect(ccFull).toContain('Effective Technological Measures');

    const refNotice = readText('LICENSES/LicenseRef-PhysicsVizLab-ReadOnly-Reference.txt');
    expect(refNotice).toContain('references/');

    const releaseWf = readText('.github/workflows/release-provenance.yml');
    expect(releaseWf).toContain('actions/attest-build-provenance@v2');
    expect(releaseWf).toContain('pnpm provenance:timestamp');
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
