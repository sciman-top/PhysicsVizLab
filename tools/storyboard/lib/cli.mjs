/**
 * Shared CLI argument parsing for the storyboard tools.
 *
 * Three scripts used to carry three private copies of the same
 * "flags with value vs positional" logic; one drifted copy is how flag
 * semantics diverge. This is the only implementation.
 */
export function parseArgv(argv, { flagsWithValue = [] } = {}) {
  const flags = new Set(flagsWithValue);
  const positional = argv.filter((value, index) => {
    if (value.startsWith('--')) return false;
    return !flags.has(argv[index - 1]);
  });
  const hasFlag = (name) => argv.includes(name);
  const flagValue = (name, fallback = null) => {
    const index = argv.indexOf(name);
    return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
  };
  return { positional, hasFlag, flagValue };
}
