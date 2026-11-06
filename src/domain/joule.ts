export type JouleState = {
  timeSeconds: number;
  currentA: number;
  resistanceOhm: number;
  energyJ: number;
  heatFactor: number;
  seed: number;
  particlePhase: number;
};

function hash(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export function evaluateJoule(
  timeSeconds: number,
  seed = 1,
  durationSeconds = 12,
  currentA = 1,
  resistanceOhm = 2,
): JouleState {
  if (!Number.isFinite(timeSeconds) || timeSeconds < 0) throw new RangeError('timeSeconds must be non-negative');
  if (!Number.isFinite(seed)) throw new RangeError('seed must be finite');
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new RangeError('durationSeconds must be positive');
  if (!Number.isFinite(currentA) || currentA < 0) throw new RangeError('currentA must be non-negative');
  if (!Number.isFinite(resistanceOhm) || resistanceOhm < 0) throw new RangeError('resistanceOhm must be non-negative');
  const time = Math.min(timeSeconds, durationSeconds);
  const energyJ = currentA ** 2 * resistanceOhm * time;
  const maxEnergyJ = currentA ** 2 * resistanceOhm * durationSeconds;
  const heatFactor = maxEnergyJ === 0 ? 0 : energyJ / maxEnergyJ;
  return {
    timeSeconds: time,
    currentA,
    resistanceOhm,
    energyJ,
    heatFactor,
    seed,
    particlePhase: hash(seed) + time * (0.35 + hash(seed + 1) * 0.2),
  };
}
