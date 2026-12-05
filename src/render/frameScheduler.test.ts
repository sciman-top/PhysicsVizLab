import { describe, expect, it } from 'vitest';
import { createSafeFrameLoop } from './frameScheduler';

describe('createSafeFrameLoop — prevents 2^N rAF storm on re-entrant OrbitControls change events', () => {
  function createFakeClock() {
    let nextId = 1;
    const queue = new Map<number, (now: number) => void>();
    const cancelled: number[] = [];

    return {
      queue,
      cancelled,
      raf: (cb: (now: number) => void) => {
        const id = nextId++;
        queue.set(id, cb);
        return id;
      },
      caf: (id: number) => {
        cancelled.push(id);
        queue.delete(id);
      },
      flushOne: (now: number) => {
        const entries = [...queue.entries()];
        queue.clear();
        for (const [, cb] of entries) cb(now);
        return entries.length;
      },
    };
  }

  it('keeps at most ONE pending rAF even when onTick re-entrantly triggers requestFrame() AND returns true', () => {
    const clock = createFakeClock();
    let ticks = 0;
    const loop = createSafeFrameLoop(
      () => {
        ticks += 1;
        // Simulate OrbitControls.update() firing 'change' -> requestFrame() inside tick!
        loop.requestFrame();
        loop.requestFrame();
        return true; // Simulate active orbit drag / runner animation
      },
      { raf: clock.raf, caf: clock.caf },
    );

    loop.requestFrame();
    expect(clock.queue.size).toBe(1);

    // Run 20 consecutive frames — without re-entrancy guard this would explode to 2^20 callbacks!
    for (let f = 1; f <= 20; f += 1) {
      const executed = clock.flushOne(f * 16);
      expect(executed).toBe(1);
      expect(clock.queue.size).toBe(1);
    }
    expect(ticks).toBe(20);

    loop.dispose();
    expect(clock.queue.size).toBe(0);
    expect(loop.isScheduled()).toBe(false);
  });

  it('sleeps cleanly when onTick returns false and no re-entrant requestFrame occurred', () => {
    const clock = createFakeClock();
    let ticks = 0;
    const loop = createSafeFrameLoop(
      () => {
        ticks += 1;
        return false;
      },
      { raf: clock.raf, caf: clock.caf },
    );

    loop.requestFrame();
    loop.requestFrame();
    expect(clock.queue.size).toBe(1);

    clock.flushOne(16);
    expect(ticks).toBe(1);
    expect(clock.queue.size).toBe(0);
    expect(loop.isScheduled()).toBe(false);
  });

  it('ignores requestFrame calls after dispose', () => {
    const clock = createFakeClock();
    const loop = createSafeFrameLoop(() => false, { raf: clock.raf, caf: clock.caf });
    loop.requestFrame();
    loop.dispose();
    loop.requestFrame();
    expect(clock.queue.size).toBe(0);
  });
});
