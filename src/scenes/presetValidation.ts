/** Validate a complete imported patch before any React setter can commit it. */
export type PresetRule = (value: unknown) => boolean;

export const presetBoolean: PresetRule = (value) => typeof value === 'boolean';
export const presetNumber = (min: number, max: number, integer = false): PresetRule =>
  (value) => typeof value === 'number' && Number.isFinite(value)
    && value >= min && value <= max && (!integer || Number.isInteger(value));
export const presetEnum = (values: readonly unknown[]): PresetRule => (value) => values.includes(value);
export const presetPositions: PresetRule = (value) => Array.isArray(value) && value.length === 4
  && value.every(presetNumber(0, 1));

export function validatePreset(patch: Record<string, unknown>, rules: Record<string, PresetRule>): void {
  for (const [key, rule] of Object.entries(rules)) {
    if (Object.hasOwn(patch, key) && !rule(patch[key])) {
      throw new RangeError(`Invalid preset parameter: ${key}`);
    }
  }
}
