import { describe, expect, it } from 'vitest';
import {
  advanceClock,
  clampTime,
  clockProgress,
  createTeachingClock,
  pauseClock,
  playClock,
  resetClock,
  seekClock,
  setClockSpeed,
  stateAt,
  stepClock,
  toggleClock,
} from './teachingClock';

describe('teaching clock', () => {
  it('starts paused at t = 0 unless told otherwise', () => {
    const clock = createTeachingClock({ durationSeconds: 12 });
    expect(clock.t).toBe(0);
    expect(clock.playing).toBe(false);
    expect(clock.atEnd).toBe(false);
  });

  it('advances by wall-clock delta scaled by speed, never by frame count', () => {
    let clock = playClock(createTeachingClock({ durationSeconds: 12, speed: 2 }));
    clock = advanceClock(clock, 1.5);
    expect(clock.t).toBeCloseTo(3);
    clock = advanceClock(clock, 0.5);
    expect(clock.t).toBeCloseTo(4);
  });

  it('clamps at the duration and stops the transport', () => {
    let clock = playClock(createTeachingClock({ durationSeconds: 12 }));
    clock = advanceClock(clock, 99);
    expect(clock.t).toBe(12);
    expect(clock.atEnd).toBe(true);
    expect(clock.playing).toBe(false);
  });

  it('does not advance while paused', () => {
    const clock = advanceClock(createTeachingClock({ durationSeconds: 12 }), 5);
    expect(clock.t).toBe(0);
  });

  it('keeps stateAt(t) identical across pause / resume / seek cycles (F05)', () => {
    const evaluate = (t: number) => ({ t, energy: +(t * t).toFixed(6) });
    const base = createTeachingClock({ durationSeconds: 12 });

    const first = stateAt(seekClock(base, 5), evaluate);

    // play 10 s, pause, resume, jump around, come back to t = 5
    let clock = playClock(base);
    clock = advanceClock(clock, 10);
    clock = pauseClock(clock);
    clock = advanceClock(clock, 3);
    clock = playClock(clock);
    clock = advanceClock(clock, 2);
    clock = seekClock(clock, 11);
    clock = toggleClock(clock);
    clock = advanceClock(clock, 0.37);
    clock = seekClock(clock, 5);

    expect(stateAt(clock, evaluate)).toEqual(first);
  });

  it('reaching the end restarts only when asked', () => {
    const atEnd = seekClock(createTeachingClock({ durationSeconds: 12 }), 12);
    expect(playClock(atEnd, false).t).toBe(12);
    expect(playClock(atEnd, false).playing).toBe(false);
    expect(playClock(atEnd, true)).toMatchObject({ t: 0, playing: true, atEnd: false });
  });

  it('steps by a fixed delta and clamps both ends', () => {
    const base = createTeachingClock({ durationSeconds: 12 });
    expect(stepClock(base, 0.25).t).toBeCloseTo(0.25);
    expect(stepClock(base, -1).t).toBe(0);
    expect(stepClock(base, 100).t).toBe(12);
    expect(stepClock(base, 0.25).playing).toBe(false);
  });

  it('reset returns to a paused t = 0 regardless of history', () => {
    let clock = playClock(createTeachingClock({ durationSeconds: 12 }));
    clock = advanceClock(clock, 7);
    expect(resetClock(clock)).toMatchObject({ t: 0, playing: false, atEnd: false });
  });

  it('normalised progress stays in [0, 1]', () => {
    const clock = seekClock(createTeachingClock({ durationSeconds: 12 }), 9);
    expect(clockProgress(clock)).toBeCloseTo(0.75);
  });

  it('changes speed without moving the current position', () => {
    const clock = seekClock(createTeachingClock({ durationSeconds: 12 }), 4);
    const faster = setClockSpeed(clock, 2);
    expect(faster.t).toBe(4);
    expect(advanceClock({ ...faster, playing: true }, 1).t).toBeCloseTo(6);
  });

  it('quantises seek targets so a serialised t rebuilds exactly', () => {
    expect(clampTime(0.1 + 0.2, 12)).toBe(0.3);
    const clock = seekClock(createTeachingClock({ durationSeconds: 12 }), 0.1 + 0.2);
    expect(clock.t).toBe(0.3);
  });

  it('rejects degenerate configuration', () => {
    expect(() => createTeachingClock({ durationSeconds: 0 })).toThrow(RangeError);
    expect(() => createTeachingClock({ durationSeconds: 12, speed: 0 })).toThrow(RangeError);
    expect(() => advanceClock(createTeachingClock({ durationSeconds: 12 }), -1)).toThrow(RangeError);
    expect(() => setClockSpeed(createTeachingClock({ durationSeconds: 12 }), -1)).toThrow(RangeError);
    expect(() => stepClock(createTeachingClock({ durationSeconds: 12 }), Number.NaN)).toThrow(RangeError);
  });
});
