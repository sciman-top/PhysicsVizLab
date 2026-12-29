import { describe, expect, it } from 'vitest';
import { BENCH_SAFE_MAX_X_CM } from '../../domain/optics/presets';
import {
  createInitialModeAState,
  modeAReducer,
  selectModeADerived,
  type ModeAState,
} from './modeAReducer';

function makeDefaultState(): ModeAState {
  return createInitialModeAState({
    focalLengthCm: 10,
    objectDistanceCm: 25,
    screenDistanceCm: 16.5,
    rayDisplayLevel: 1,
    showLightCone: false,
    sourceKind: 'candle',
    screenMaterial: 'black-matte',
    screenRemoved: false,
    candleProbeEnabled: false,
    candleProbeFrac: 0.5,
  });
}

describe('modeAReducer — pure optical bench state machine invariants', () => {
  it('MA-01: auto-focus tracks real image distance and disables cleanly on virtual regime or screen removal', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(16.67, 2);

    // Move object to u = 20 cm -> v = 20 cm
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 20 });
    expect(s.autoFocusScreen).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(20, 2);

    // Move object inside focal length (u = 6 cm -> virtual) -> auto-focus disables
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 6 });
    expect(s.autoFocusScreen).toBe(false);

    // Re-enable at u = 25 cm, then removing screen disables auto-focus
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 25 });
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    expect(s.screenRemoved).toBe(true);
    expect(s.autoFocusScreen).toBe(false);
  });

  it('MA-02: switching sources saves and restores per-source snapshots independently', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 35 });
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.sourceKind).toBe('f-led');
    expect(s.rayDisplayLevel).toBe(0);
    expect(s.showSpatialImage).toBe(false);

    // Modify F-LED object distance, switch back to candle, verify candle's 35 cm is restored
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 22 });
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    expect(s.sourceKind).toBe('candle');
    expect(s.objectDistanceCm).toBe(35);

    // Switch back to F-LED, verify 22 cm is preserved
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.objectDistanceCm).toBe(22);
  });

  it('MA-03: reversibility split-view enforces conjugate (u, v) symmetry and restores pre-split snapshot on exit', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 15 });
    s = modeAReducer(s, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    expect(s.reversibilitySplitView).toBe(true);
    expect(s.objectDistanceCm).toBe(25);
    expect(s.screenDistanceCm).toBeCloseTo(16.7, 1);

    // Dragging upper split pane object distance swaps (u, v) conjugates cleanly
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 30, fromSplitUpper: true });
    expect(s.screenDistanceCm).toBe(30);
    expect(s.objectDistanceCm).toBeCloseTo(15, 1);

    // Exit restores exact pre-split state
    s = modeAReducer(s, { type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true });
    expect(s.reversibilitySplitView).toBe(false);
    expect(s.objectDistanceCm).toBe(15);
    expect(s.screenDistanceCm).toBe(16.5);
  });

  it('MA-04: 1-shape occluder disables auto-focus, blocks point-bulb switch, and toggles off cleanly', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);

    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(s.occluderMode).toBe(2);
    expect(s.autoFocusScreen).toBe(false);
    expect(s.activeOccPreset).toBe('B1');

    // Point-bulb is blocked under 1-shape occluder
    const blocked = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'point-bulb' });
    expect(blocked.sourceKind).toBe('candle');

    // Toggling B1 again clears occlusion
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(s.occluderMode).toBe(0);
    expect(s.activeOccPreset).toBeNull();
  });

  it('MA-05: snapping to real image mounts screen, reports out-of-range notice, and ray animation hides on move', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE', overrideU: 11 });
    // f = 10, u = 11 -> v = 110 cm > bench safe limit
    expect(s.screenRemoved).toBe(false);
    expect(s.screenDistanceCm).toBe(BENCH_SAFE_MAX_X_CM);
    expect(selectModeADerived(s).focusLimitNotice).toContain('超出光屏最远行程');

    // Ray animation lifecycle: idle -> playing -> done -> hidden-after-drag on object move
    s = modeAReducer(s, { type: 'PLAY_RAY_ANIM' });
    expect(s.rayAnimState).toBe('playing');
    expect(selectModeADerived(s).effectiveShowSpatialImage).toBe(false);
    s = modeAReducer(s, { type: 'COMPLETE_RAY_ANIM' });
    expect(s.rayAnimState).toBe('done');
    expect(selectModeADerived(s).effectiveShowSpatialImage).toBe(true);
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 25 });
    expect(s.rayAnimState).toBe('hidden-after-drag');
    expect(selectModeADerived(s).effectiveShowSpatialImage).toBe(false);
  });

  it('MA-06: dragging lens preserves world positions of source and screen within safe rail bounds', () => {
    let s = makeDefaultState();
    // Initial: lensX = 0, u = 25 (sourceAbs = -25), screenDist = 16.5 (screenAbs = +16.5)
    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 5, nextLensY: 1 });
    expect(s.lensXCm).toBe(5);
    expect(s.objectDistanceCm).toBeCloseTo(30, 1);
    expect(s.screenDistanceCm).toBeCloseTo(11.5, 1);
    expect(s.lensOffsetYCm).toBe(1);
  });

  it('MA-07: auto-focus and snap-to-real-image clamp screenOffsetYCm >= -0.7 cm so screen never clips bench rail', () => {
    let s = makeDefaultState();
    // High F-LED above axis -> inverted real image center falls well below -0.7 cm
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 15 });
    s = modeAReducer(s, { type: 'SET_SOURCE_OFFSET_Y', offsetYCm: 5 });

    // Auto-focus clamps effectiveScreenOffsetYCm to >= -0.7
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(selectModeADerived(s).effectiveScreenOffsetYCm).toBeGreaterThanOrEqual(-0.7);
    expect(selectModeADerived(s).effectiveScreenOffsetYCm).toBe(-0.7);

    // Explicit snap to real image also clamps screenOffsetYCm to >= -0.7
    s = modeAReducer(s, { type: 'DISABLE_AUTO_FOCUS' });
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
    expect(s.screenOffsetYCm).toBe(-0.7);
  });

  it('MA-08: dragging lens hides completed ray animation even when optical screen is removed', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    s = modeAReducer(s, { type: 'PLAY_RAY_ANIM' });
    s = modeAReducer(s, { type: 'COMPLETE_RAY_ANIM' });
    expect(s.rayAnimState).toBe('done');

    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 4, nextLensY: 0 });
    expect(s.rayAnimState).toBe('hidden-after-drag');
    expect(selectModeADerived(s).effectiveShowSpatialImage).toBe(false);
  });
});
