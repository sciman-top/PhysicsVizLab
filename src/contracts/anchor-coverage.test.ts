import { describe, expect, it } from 'vitest';
import { compareStillToFilm, resolveAnchors } from '../../tools/storyboard/runtime.mjs';

/**
 * The anchor gate must answer "does the film show this picture?".
 *
 * It used to answer "does this frame's declared `setupOverride` restate the
 * shot setup?" — a question about the contract, not about the picture. Measured
 * on the real board 2026-11-08: `rheo-02/03/04` (sliderP 0.25 / 0.5 / 0.75) were
 * reported as being in the film although the 5 s rheostat shot runs
 * `sliderP: 0.72` for every frame, and `rheo-08` — which does restate the shot
 * at `sliderP: 1` — was reported as not being in it. Precisely inverted.
 *
 * These tests pin the comparison itself, so a future refactor cannot quietly go
 * back to inferring the picture from the contract text.
 */

const filmState = {
  rheostat: { connection: 'A+C', slider_p: 0.72, active_segment: 'AP', effective_resistance_ohm: 14.4 },
  joule: { current_a: 2, resistance_ohm: 2 },
  'dc-motor': { mode: 'commutator' },
};

describe('still-to-film state comparison', () => {
  it('reports a still whose published state matches the film as being in the film', () => {
    const result = compareStillToFilm('rheostat', { ...filmState.rheostat }, { ...filmState.rheostat });
    expect(result.inFilm).toBe(true);
    expect(result.differences).toEqual([]);
  });

  it('reports a still that renders a different slider position as NOT in the film', () => {
    // The real rheo-02 case: p = 0.25 rendered, film runs p = 0.72.
    const result = compareStillToFilm(
      'rheostat',
      { connection: 'A+C', slider_p: 0.25, active_segment: 'AP', effective_resistance_ohm: 5 },
      { ...filmState.rheostat },
    );
    expect(result.inFilm).toBe(false);
    expect(result.differences.map((entry) => entry.key).sort()).toEqual(['effective_resistance_ohm', 'slider_p']);
  });

  it('reports a still that pins I and R as NOT in the film running the programme', () => {
    // joule-03 deliberately pins I = 3 A; the film's phase at that instant is 2 A.
    const result = compareStillToFilm('joule', { current_a: 3, resistance_ohm: 2 }, { ...filmState.joule });
    expect(result.inFilm).toBe(false);
    expect(result.differences).toEqual([{ key: 'current_a', still: 3, film: 2 }]);
  });

  it('treats the teaching instant as exempt, but not the physics inputs it drives', () => {
    // Path progress / energy / theta change every frame; only the state a
    // reviewer signs off on is compared. Both sides carrying the same inputs at
    // different instants must still register as the same picture.
    const early = { connection: 'A+C', slider_p: 0.5, active_segment: 'AP', effective_resistance_ohm: 10, path_progress: 0.1 };
    const late = { connection: 'A+C', slider_p: 0.5, active_segment: 'AP', effective_resistance_ohm: 10, path_progress: 0.9 };
    expect(compareStillToFilm('rheostat', early, late).inFilm).toBe(true);
  });

  it('fails closed when the scene publishes none of the compared metrics', () => {
    const result = compareStillToFilm('rheostat', {}, {});
    expect(result.inFilm).toBe(false);
    expect(result.missing.sort()).toEqual(['active_segment', 'connection', 'effective_resistance_ohm', 'slider_p']);
  });

  it('rejects an unknown scene instead of silently passing it', () => {
    expect(() => compareStillToFilm('optics', {}, {})).toThrow(/No still-state comparison declared/);
  });
});

describe('anchor resolution', () => {
  it('keeps anchors inside the film track it can actually be checked against', () => {
    // Guards the resolution half only: every anchored frame must name a shot the
    // plan declares, so the comparison above always has a track to drive.
    const plan = {
      profiles: { animatic: { fps: 12 } },
      scenes: {
        joule: {
          durationSeconds: 12,
          setup: { t: 0 },
          anchors: [{ frameId: 'joule-01-start', at: 0 }],
          shots: [{ id: 'joule-heat', durationSeconds: 12, easing: 'linear' }],
        },
      },
    };
    const board = {
      frames: [
        {
          id: 'joule-01-start',
          kind: 'start',
          params: { t: 0 },
          anchor: { shotId: 'joule-heat', progress: 0, setupOverride: { t: 0 } },
        },
      ],
    };
    const resolved = resolveAnchors(plan, 'joule', board);
    expect(resolved.resolved).toHaveLength(1);
    expect(resolved.resolved[0]?.frameIndex).toBe(0);
  });
});
