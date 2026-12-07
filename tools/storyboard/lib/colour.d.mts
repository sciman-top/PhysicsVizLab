/**
 * Types for the shared colour pipeline (`tools/storyboard/lib/colour.mjs`).
 *
 * Same boundary rule as `runtime.d.mts`: `tools/` is plain ESM outside the
 * TypeScript project, and `src/contracts/colour-tags.test.ts` imports the real
 * implementation so the gate and its test cannot drift.
 */

export const COLOUR_MATRIX: string;
export const COLOUR_PRIMARIES: string;
export const COLOUR_TRANSFER: string;
export const COLOUR_RANGE: string;

export function scaleColourSuffix(): string;
export function colourArgs(): string[];
export function deterministicEncodeArgs(): string[];
export function deterministicMetadataArgs(title?: string): string[];
export function assertColourTags(
  label: string,
  stream: Record<string, unknown> | null | undefined,
): {
  color_space: string;
  color_primaries: string;
  color_transfer: string;
  color_range: string;
};
