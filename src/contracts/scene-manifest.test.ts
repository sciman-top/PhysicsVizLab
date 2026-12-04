import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const schema = JSON.parse(readFileSync(new URL('../../schemas/scene.schema.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../scenes/electricity/rheostat/scene.json', import.meta.url), 'utf8'));
const jouleManifest = JSON.parse(readFileSync(new URL('../../scenes/electricity/joule/scene.json', import.meta.url), 'utf8'));
const motorManifest = JSON.parse(readFileSync(new URL('../../scenes/electricity/dc-motor/scene.json', import.meta.url), 'utf8'));

describe('rheostat scene manifest', () => {
  it('validates against the versioned scene schema', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    const valid = validate(manifest);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
  });

  it('validates the migrated Joule manifest', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    expect(validate(jouleManifest)).toBe(true);
    expect(validate.errors).toBeNull();
    expect(jouleManifest.id).toBe('electricity.joule');
  });

  it('validates the migrated DC motor manifest', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    expect(validate(motorManifest)).toBe(true);
    expect(validate.errors).toBeNull();
    expect(motorManifest.id).toBe('electricity.dc-motor');
    expect(motorManifest.assets).toEqual([]);
  });

  it('declares the real GLB integrity and lesson questions', () => {
    expect(manifest.schemaVersion).toBe('1.1');
    expect(manifest.id).toBe('electricity.rheostat');
    expect(manifest.assets).toHaveLength(1);
    expect(manifest.assets[0].uri).toBe('assets/models/rheostat.glb');
    expect(manifest.assets[0].sizeBytes).toBeGreaterThan(0);
    expect(manifest.assets[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.pedagogicalQuestions.length).toBeGreaterThanOrEqual(3);
  });

  /**
   * The declared hash must equal the shipped asset's hash.
   *
   * This test used to check only that `sha256` matched `/^[0-9a-f]{64}$/` — i.e.
   * that the field was *shaped* like a hash. Measured 2026-11-08: the manifest
   * declared `f00eef99…` / 482752 B while the shipped GLB was `9b8dd809…` /
   * 500324 B. The hash had been stale since the rod split (ADR-033) and every
   * gate stayed green, because no test ever compared the two values.
   *
   * A manifest that names its payload by hash and is not checked against that
   * payload is worse than one that omits the hash: it reads as verified.
   */
  it('binds the declared asset hash to the bytes actually shipped', () => {
    for (const asset of manifest.assets as Array<{ uri: string; sha256: string; sizeBytes: number }>) {
      const bytes = readFileSync(new URL(`../../${asset.uri}`, import.meta.url));
      expect(bytes.byteLength, `${asset.uri} sizeBytes`).toBe(asset.sizeBytes);
      expect(createHash('sha256').update(bytes).digest('hex'), `${asset.uri} sha256`).toBe(asset.sha256);
    }
  });
});
