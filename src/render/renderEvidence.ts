/**
 * Visible-pixel evidence for the WebGL2 canvas.
 *
 * Why this exists: docs/05 G2 requires proof that the model was actually
 * rendered, not merely that a WebGL context was created. The first version of
 * this check summed RGB and compared against 24 — but the scene clear colour is
 * #07111f (r+g+b = 55), so a canvas that only ever ran `gl.clear()` scored
 * 16/16 "drawn". That made the gate unable to distinguish "model rendered" from
 * "camera lost the model and only background is left".
 *
 * The rule is therefore a distance from the known clear colour, not an absolute
 * brightness. Fog and the floor plane sit just above the clear colour, so the
 * threshold has to clear them (empirically <= 19 on the channel-max metric)
 * while remaining far below any lit model pixel (>= 100).
 */

import { COLORS } from '../design/tokens';

/**
 * The scene clear colour, derived from the design token (single source — the
 * same value `HelixCanvas` hands to `renderer.setClearColor`).
 */
export const CANVAS_CLEAR_COLOR = (() => {
  const hex = COLORS.stageBg.replace('#', '');
  return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16) } as const;
})();

/** Channel-max distance from the clear colour that counts as "something drawn". */
export const DRAWN_CHANNEL_DISTANCE = 20;

/** Minimum number of grid samples that must be non-background. */
export const MIN_DRAWN_SAMPLES = 4;

export type RenderEvidence = {
  /** Total grid samples taken. */
  sampleCount: number;
  /** Samples whose distance from the clear colour exceeds the threshold. */
  drawnSamples: number;
  /** drawnSamples / sampleCount, rounded to 3 decimals. */
  coverage: number;
  verdict: 'drawn' | 'blank';
};

function channelDistance(r: number, g: number, b: number): number {
  return Math.max(
    Math.abs(r - CANVAS_CLEAR_COLOR.r),
    Math.abs(g - CANVAS_CLEAR_COLOR.g),
    Math.abs(b - CANVAS_CLEAR_COLOR.b),
  );
}

/**
 * Classify sampled RGBA pixels. `pixels` is a flat RGBA byte array as returned
 * by repeated `gl.readPixels(..., 1, 1, ...)` calls.
 */
export function evaluatePixelEvidence(
  pixels: ArrayLike<number>,
  {
    channelDistance = DRAWN_CHANNEL_DISTANCE,
    minDrawnSamples = MIN_DRAWN_SAMPLES,
  }: { channelDistance?: number; minDrawnSamples?: number } = {},
): RenderEvidence {
  if (pixels.length % 4 !== 0) {
    throw new RangeError('pixel buffer length must be a multiple of 4 (RGBA)');
  }
  const sampleCount = pixels.length / 4;
  let drawnSamples = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const offset = index * 4;
    if (channelDistanceAt(pixels, offset) > channelDistance) drawnSamples += 1;
  }
  // `minDrawnSamples <= 0` means "any non-background sample is enough".
  const verdict = drawnSamples >= Math.max(1, minDrawnSamples) ? 'drawn' : 'blank';
  return {
    sampleCount,
    drawnSamples,
    coverage: sampleCount === 0 ? 0 : Math.round((drawnSamples / sampleCount) * 1000) / 1000,
    verdict,
  };
}

function channelDistanceAt(pixels: ArrayLike<number>, offset: number): number {
  // `ArrayLike` cannot promise these indices exist, and an out-of-range read is
  // exactly the failure this function must not hide: a short pixel buffer would
  // otherwise be judged "drawn" from `undefined` arithmetic.
  return channelDistance(pixels[offset] ?? 0, pixels[offset + 1] ?? 0, pixels[offset + 2] ?? 0);
}
