import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

const schema = JSON.parse(readFileSync(new URL('../../schemas/scene.schema.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../../scenes/electricity/rheostat/scene.json', import.meta.url), 'utf8'));
const motorManifest = JSON.parse(readFileSync(new URL('../../scenes/electricity/dc-motor/scene.json', import.meta.url), 'utf8'));

describe('rheostat scene manifest', () => {
  it('validates against the versioned scene schema', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(schema);
    const valid = validate(manifest);
    expect(validate.errors).toBeNull();
    expect(valid).toBe(true);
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
});
