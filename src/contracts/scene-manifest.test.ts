import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JOULE_DURATION_SECONDS } from '../domain/joule';
import {
  JOULE_INPUTS,
  MOTOR_DURATION_SECONDS,
  RHEOSTAT_DURATION_SECONDS,
  SHOT_SPECS,
  dcMotorManifest,
  jouleManifest,
  rheostatManifest,
} from '../scenes/manifest';

describe('scene manifests and cross-layer contracts', () => {
  it('binds all three runtime manifests to their shipped scene.json contracts', () => {
    expect(rheostatManifest.id).toBe('electricity.rheostat');
    expect(jouleManifest.id).toBe('electricity.joule');
    expect(dcMotorManifest.id).toBe('electricity.dc-motor');
    expect(dcMotorManifest.assets).toEqual([]);
  });

  it('keeps timeline durations consistent across domain, scene.json and shots.json', () => {
    expect(JOULE_DURATION_SECONDS).toBe(JOULE_INPUTS.timeSeconds.max);
    expect(JOULE_DURATION_SECONDS).toBe(SHOT_SPECS.joule.durationSeconds);
    expect(MOTOR_DURATION_SECONDS).toBe(SHOT_SPECS['dc-motor'].durationSeconds);
    expect(RHEOSTAT_DURATION_SECONDS).toBe(SHOT_SPECS.rheostat.durationSeconds);
  });

  it('declares the real GLB integrity and lesson questions', () => {
    expect(rheostatManifest.schemaVersion).toBe('1.1');
    expect(rheostatManifest.assets).toHaveLength(1);
    const glb = rheostatManifest.assets[0];
    expect(glb?.uri).toBe('assets/models/rheostat.glb');
    expect(glb?.sizeBytes).toBeGreaterThan(0);
    expect(glb?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(rheostatManifest.pedagogicalQuestions?.length).toBeGreaterThanOrEqual(3);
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
    for (const asset of rheostatManifest.assets) {
      const bytes = readFileSync(new URL(`../../${asset.uri}`, import.meta.url));
      expect(bytes.byteLength, `${asset.uri} sizeBytes`).toBe(asset.sizeBytes);
      expect(createHash('sha256').update(bytes).digest('hex'), `${asset.uri} sha256`).toBe(asset.sha256);
    }
  });
});
