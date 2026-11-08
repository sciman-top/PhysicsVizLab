import { describe, expect, it } from 'vitest';
import {
  assertColourTags,
  COLOUR_MATRIX,
  COLOUR_RANGE,
  colourArgs,
  scaleColourSuffix,
} from '../../tools/storyboard/lib/colour.mjs';

/**
 * Colour tags are a fail-closed gate, not a documentation detail.
 *
 * Measured on this repository's own 640×360 animatic (2026-11-08): decoding the
 * same untagged file as BT.601 versus BT.709 differs by 4.8 % of pixels above
 * 4/255 (max 15/255). Tagging *without* converting is worse than not tagging at
 * all (1.723 → 2.182 mean absolute difference against the source PNG), because
 * the tag then describes a matrix the encoder never used. These tests pin both
 * halves of that lesson.
 */

describe('colour pipeline contract', () => {
  it('declares one matrix and converts with it', () => {
    // The filter conversion and the stream tags must name the same matrix;
    // otherwise the file lies about itself in exactly the way measured above.
    const suffix = scaleColourSuffix();
    expect(suffix).toContain(`in_color_matrix=${COLOUR_MATRIX}`);
    expect(suffix).toContain(`out_color_matrix=${COLOUR_MATRIX}`);
    expect(suffix).toContain(`out_range=${COLOUR_RANGE}`);
    expect(suffix).toContain('in_range=full');

    const args = colourArgs();
    expect(args).toEqual([
      '-colorspace', COLOUR_MATRIX,
      '-color_primaries', COLOUR_MATRIX,
      '-color_trc', COLOUR_MATRIX,
      '-color_range', COLOUR_RANGE,
    ]);
  });

  it('accepts a stream that carries the declared tags', () => {
    const stream = {
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'bt709',
      color_range: 'tv',
    };
    expect(assertColourTags('ok', stream)).toEqual(stream);
  });

  it('rejects the untagged output the pipeline used to write', () => {
    // This is the actual ffprobe shape of the pre-ADR-034 animatics: the keys
    // are absent entirely, which used to be recorded as if it were a value.
    expect(() => assertColourTags('rheostat animatic', {}))
      .toThrow(/color_space=missing \(expected bt709\).*color_range=missing/);
  });

  it('rejects a 601/709 mismatch rather than trusting the label', () => {
    expect(() => assertColourTags('media', {
      color_space: 'bt470bg',
      color_primaries: 'bt709',
      color_transfer: 'bt709',
      color_range: 'tv',
    })).toThrow(/color_space=bt470bg \(expected bt709\)/);
  });
});
