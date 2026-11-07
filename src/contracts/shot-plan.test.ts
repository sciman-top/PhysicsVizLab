import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';

function json(path: string) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

const shots = json('../../storyboard/shots.json');
const shotSchema = json('../../storyboard/shots.schema.json');
const storyboardSchema = json('../../storyboard/storyboard.schema.json');
const animatics = json('../../storyboard/animatics.json');
const animaticsSchema = json('../../storyboard/animatics.schema.json');
const sceneSchema = json('../../schemas/scene.schema.json');
const ajv = new Ajv2020({ allErrors: true, strict: false, validateFormats: false });

describe('animation production contracts', () => {
  it('uses one 16:9 stage for every scene', () => {
    const validate = ajv.compile(shotSchema);
    expect(validate(shots), JSON.stringify(validate.errors)).toBe(true);
    expect(shots.stage.aspectRatio).toBe('16:9');
    expect(shots.stage.width / shots.stage.height).toBeCloseTo(16 / 9, 3);
    expect(shots.sampling).toEqual({
      endpointPolicy: 'closed-interval-end-hold',
      note: expect.any(String),
    });
    expect(shots.profiles.media).toMatchObject({ width: shots.stage.width, height: shots.stage.height, fps: shots.stage.fps, codec: 'libx264', pixelFormat: 'yuv420p', crf: 18 });
    expect(shots.profiles.animatic).toMatchObject({ width: 640, height: 360, fps: 12, codec: 'libx264', pixelFormat: 'yuv420p', crf: 24 });
    expect(shots.profiles.gif).toMatchObject({ width: 960, height: 540, fps: 12, maxColors: 128, dither: 'bayer', bayerScale: 3 });
    for (const scene of Object.values(shots.scenes) as Array<{ motion: { minUniqueFrameRatio: number; maxConsecutiveDuplicateFrames: number } }>) {
      expect(scene.motion.minUniqueFrameRatio).toBeGreaterThan(0);
      expect(scene.motion.maxConsecutiveDuplicateFrames).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps animatic approvals schema-valid', () => {
    const validate = ajv.compile(animaticsSchema);
    expect(validate(animatics), JSON.stringify(validate.errors)).toBe(true);
  });

  it('keeps shot, storyboard and scene contracts in the same registry', () => {
    const validateScene = ajv.compile(sceneSchema);
    const validateStoryboard = ajv.compile(storyboardSchema);

    expect(Object.keys(shots.scenes).sort()).toEqual(['dc-motor', 'joule', 'rheostat']);
    for (const [sceneId, scene] of Object.entries(shots.scenes)) {
      const manifestPath = `../../scenes/electricity/${sceneId}/scene.json`;
      const manifest = json(manifestPath);
      expect(validateScene(manifest), `${manifestPath}: ${JSON.stringify(validateScene.errors)}`).toBe(true);
      expect(manifest.id).toBe((scene as { manifestId: string }).manifestId);
      const timeInput = manifest.inputs.find((input: { id: string; max?: number }) => input.id === 'timeSeconds');
      if (timeInput) {
        expect((scene as { durationSeconds: number }).durationSeconds).toBe(timeInput.max);
      }

      const storyboardName = (scene as { storyboard: string }).storyboard.replace(/^storyboard\//, '');
      const storyboard = json(`../../storyboard/${storyboardName}`);
      expect(validateStoryboard(storyboard), `${sceneId}: ${JSON.stringify(validateStoryboard.errors)}`).toBe(true);
      expect(storyboard.scene).toBe(sceneId);
      expect(storyboard.frames.some((frame: { kind: string }) => frame.kind === 'start')).toBe(true);
      expect(storyboard.frames.some((frame: { kind: string }) => frame.kind === 'end')).toBe(true);
      expect(storyboard.frames.some((frame: { kind: string }) => !['start', 'end'].includes(frame.kind))).toBe(true);
      expect(new Set(storyboard.frames.map((frame: { id: string }) => frame.id)).size).toBe(storyboard.frames.length);
      const shotIdList = (scene as { shots: Array<{ id: string }> }).shots.map((shot) => shot.id);
      expect(new Set(shotIdList).size).toBe(shotIdList.length);

      const shotTotal = (scene as { shots: Array<{ durationSeconds: number }> }).shots
        .reduce((sum, shot) => sum + shot.durationSeconds, 0);
      expect(shotTotal).toBeCloseTo((scene as { durationSeconds: number }).durationSeconds, 6);
      const shotIdSet = new Set(shotIdList);
      for (const frame of storyboard.frames as Array<{ anchor?: { shotId: string } }>) {
        if (frame.anchor) expect(shotIdSet.has(frame.anchor.shotId)).toBe(true);
      }
    }
  });
});
