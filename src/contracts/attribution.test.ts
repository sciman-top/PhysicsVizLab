import { inflateSync } from 'node:zlib';
import { readdirSync, readFileSync } from 'node:fs';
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

/** Keyword → text for every tEXt / iTXt / zTXt chunk of a PNG (no image decoding). */
function readPngTextChunks(buf: Buffer): Record<string, string> {
  const text: Record<string, string> = {};
  for (let offset = 8; offset + 8 <= buf.length; ) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('latin1');
    const data = buf.subarray(offset + 8, offset + 8 + length);
    const keywordEnd = data.indexOf(0);
    const keyword = keywordEnd > 0 ? data.subarray(0, keywordEnd).toString('latin1') : '';
    if (type === 'tEXt' && keyword) {
      text[keyword] = data.subarray(keywordEnd + 1).toString('latin1');
    } else if (type === 'zTXt' && keyword) {
      text[keyword] = inflateSync(data.subarray(keywordEnd + 2)).toString('latin1');
    } else if (type === 'iTXt' && keyword) {
      // keyword \0 compressionFlag compressionMethod languageTag \0 translatedKeyword \0 text
      const translatedEnd = data.indexOf(0, data.indexOf(0, keywordEnd + 3) + 1);
      const body = data.subarray(translatedEnd + 1);
      text[keyword] = (data[keywordEnd + 1] === 1 ? inflateSync(body) : body).toString('utf-8');
    }
    offset += length + 12;
    if (type === 'IEND') break;
  }
  return text;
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

  it('keeps author, copyright, license and software metadata inside every nameplate PNG and tracks all PNGs in render-nameplates.py', () => {
    const dir = join(ROOT, 'assets/nameplates');
    const plates = readdirSync(dir).filter((name) => name.endsWith('.png'));
    const nameplateScript = readText('tools/models/render-nameplates.py');
    expect(plates).not.toHaveLength(0);
    for (const name of plates) {
      expect(nameplateScript, `tools/models/render-nameplates.py must generate ${name}`).toContain(name);
      const text = readPngTextChunks(readFileSync(join(dir, name)));
      expect(text.Title, `${name} Title`).toBeTruthy();
      expect(text.Author, `${name} Author`).toBe(ATTRIBUTION.author.metaAuthor);
      expect(text.Copyright, `${name} Copyright`).toBe(ATTRIBUTION.licenses.assetCopyright);
      expect(text.License, `${name} License`).toContain(ATTRIBUTION.licenses.content.name);
      expect(text.License, `${name} License URL`).toContain(ATTRIBUTION.licenses.content.url);
      expect(text.Software, `${name} Software`).toContain('PhysicsVizLab');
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

    // Every SPDX license ID declared in REUSE.toml must have its verbatim text in LICENSES/<ID>.txt.
    const declaredIds = new Set<string>();
    for (const match of reuseToml.matchAll(/SPDX-License-Identifier\s*=\s*"([^"]+)"/g)) {
      const expr = match[1];
      if (!expr) continue;
      for (const token of expr.split(/\s+(?:AND|OR|WITH)\s+/)) {
        const id = token.trim().replace(/^[()]+|[()]+$/g, '');
        if (id) declaredIds.add(id);
      }
    }
    expect(declaredIds.size).toBeGreaterThanOrEqual(5);
    for (const id of declaredIds) {
      const licenseText = readText(`LICENSES/${id}.txt`).trim();
      expect(licenseText.length, `LICENSES/${id}.txt should be non-empty`).toBeGreaterThan(100);
    }
    expect(readText('LICENSES/CC0-1.0.txt')).toContain('CC0 1.0 Universal');
    expect(readText('LICENSES/OFL-1.1.txt')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  it('runs unified model, lab-library, offline build, and browser E2E gates in GitHub CI and signs release provenance on tags', () => {
    const ci = readText('.github/workflows/ci.yml');
    expect(ci).toContain('pnpm validate:models');
    expect(ci).toContain('pnpm validate:lab-library');
    expect(ci).toContain('pnpm build:deliverables');
    expect(ci).toContain('pnpm test:e2e');

    const releaseProvenance = readText('.github/workflows/release-provenance.yml');
    expect(releaseProvenance).toContain("tags:");
    expect(releaseProvenance).toContain("'v*'");
    expect(releaseProvenance).toContain('pnpm build:deliverables');
    expect(releaseProvenance).toContain('actions/attest-build-provenance@v2');
    expect(releaseProvenance).toContain('BUILD_SHA256.json');
  });

  it('embeds in-canvas / GPU-baked attribution protection in every 3D and 2D scene renderer', () => {
    const guardedRenderers: Array<{ path: string; markers: string[] }> = [
      { path: 'src/render/rheostat-v3/RheostatV3Canvas.tsx', markers: ['createStudioBackdropTexture'] },
      { path: 'src/render/rheostat-v3/RheostatQuad2D.tsx', markers: ['quad-center-plaque.png', 'drawCornerAttributionImprint'] },
      { path: 'src/render/JouleDrudeCanvas.tsx', markers: ['joule-wall-stamp.png', 'drawCornerAttributionImprint'] },
      { path: 'src/render/Motor3DCanvas.tsx', markers: ['createStudioBackdropTexture'] },
      { path: 'src/render/MagneticField3DCanvas.tsx', markers: ['createStudioBackdropTexture'] },
      { path: 'src/render/SolenoidAmpere3DCanvas.tsx', markers: ['createStudioBackdropTexture'] },
      { path: 'src/render/ConvexLensCanvas.tsx', markers: ['createStudioBackdropTexture'] },
      { path: 'src/render/optics/opticalBenchBuilder.ts', markers: ['createOpticalPlaqueMesh', 'ATTRIBUTION_AUTHOR'] },
      { path: 'src/render/optics/eyeViewingLensRig.ts', markers: ['createOpticalPlaqueMesh'] },
      { path: 'src/render/optics/humanEyeRig.ts', markers: ['createOpticalPlaqueMesh'] },
      { path: 'src/render/optics/thickLensRig.ts', markers: ['createOpticalPlaqueMesh'] },
      { path: 'src/render/optics/ModeB2DRayLocusCanvas.tsx', markers: ['getConvexBenchPlaqueImage', 'drawCornerAttributionImprint'] },
      {
        path: 'src/render/Watermark.tsx',
        markers: [
          "mode: 'closed'",
          'all: initial !important;',
          'z-index: 2147483647 !important;',
          'scale: 1 !important;',
          'filter: none !important;',
          'content-visibility: visible !important;',
        ],
      },
      { path: 'vite.offline.config.ts', markers: ['pvl-offline-attribution-codec'] },
      { path: 'tools/media/build-offline-html.mjs', markers: ['GZIP_MODULE_THRESHOLD_BYTES = 0'] },
    ];
    for (const entry of guardedRenderers) {
      const src = readText(entry.path);
      for (const marker of entry.markers) {
        expect(src, `${entry.path} missing ${marker}`).toContain(marker);
      }
    }
  });
});
