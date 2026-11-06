export type JouleState = { timeSeconds: number; intensity: number; heatFactor: number; seed: number; particlePhase: number };

function hash(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

export function evaluateJoule(timeSeconds: number, seed = 1, durationSeconds = 12): JouleState {
  if (!Number.isFinite(timeSeconds) || timeSeconds < 0) throw new RangeError('timeSeconds must be non-negative');
  if (!Number.isFinite(seed)) throw new RangeError('seed must be finite');
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new RangeError('durationSeconds must be positive');
  const time = Math.min(timeSeconds, durationSeconds);
  const intensity = Math.min(1, time / 10);
  return { timeSeconds: time, intensity, heatFactor: intensity ** 2, seed, particlePhase: hash(seed) + time * (0.35 + hash(seed + 1) * 0.2) };
}
