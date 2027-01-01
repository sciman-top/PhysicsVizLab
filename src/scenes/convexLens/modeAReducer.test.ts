import { describe, expect, it } from 'vitest';
import {
  BENCH_MAX_X_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  OCCLUSION_PRESETS,
  parseConvexLensUrlParams,
  type OcclusionPresetId,
} from '../../domain/optics/presets';
import { buildInitialModeAStateFromUrl } from './modes/bench/initModeAFromUrl';
import { parseInitialModeConfig } from './modeASnapshots';
import { normalizeModeAState } from './normalizeModeAState';
import {
  createInitialModeAState,
  modeAReducer,
  selectModeADerived,
  type ModeAAction,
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
    expect(s.objectDistanceCm).toBe(30);
    expect(s.screenDistanceCm).toBeCloseTo(15, 1);

    // Dragging upper split pane object distance swaps (u, v) conjugates cleanly
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 30, fromSplitUpper: true });
    expect(s.screenDistanceCm).toBe(30);
    expect(s.objectDistanceCm).toBeCloseTo(15, 1);

    // Exit restores exact pre-split state
    s = modeAReducer(s, { type: 'EXIT_REVERSIBILITY_SPLIT', restoreSnapshot: true });
    expect(s.reversibilitySplitView).toBe(false);
    expect(s.objectDistanceCm).toBe(15);
    expect(s.screenDistanceCm).toBe(16.5);

    // Re-entering split view preserves the most recent split state instead of resetting to 30 cm
    s = modeAReducer(s, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    expect(s.objectDistanceCm).toBeCloseTo(15, 1);
    expect(s.screenDistanceCm).toBe(30);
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

  it('MA-09: occluder card size accepts full [2.0, 12.0] cm range down to MIN_OCCLUDER_CARD_SIZE_CM', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_OCCLUDER_CARD_SIZE', sizeCm: 2.0 });
    expect(s.occluderCardSizeCm).toBe(2.0);
    s = modeAReducer(s, { type: 'SET_OCCLUDER_CARD_SIZE', sizeCm: 1.0 });
    expect(s.occluderCardSizeCm).toBe(2.0);
    s = modeAReducer(s, { type: 'SET_OCCLUDER_CARD_SIZE', sizeCm: 15.0 });
    expect(s.occluderCardSizeCm).toBe(12.0);
  });

  it('MA-10: SNAP_SCREEN_TO_SHADOW disables autoFocusScreen so screen actually moves to shadow focal plane', () => {
    let s = makeDefaultState();
    // Enable auto-focus, enable baffle (mode 1), move baffle to -15 cm (with f=10 -> shadow focuses at vOcc = 30 cm)
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -15 });
    expect(selectModeADerived(s).canSnapShadow).toBe(true);

    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(s.autoFocusScreen).toBe(false);
    expect(s.screenDistanceCm).toBeCloseTo(30, 1);
    expect(selectModeADerived(s).effectiveScreenDistanceCm).toBeCloseTo(30, 1);
  });

  it('MA-11: APPLY_DIRECTOR_PATCH restores screenRemoved=false when setting screenDistanceCm or screenMaterial, and B3->source switch clears stale B3 preset', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    expect(s.screenRemoved).toBe(true);
    s = modeAReducer(s, {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: { screenDistanceCm: 20, screenMaterial: 'white-matte' },
    });
    expect(s.screenRemoved).toBe(false);
    expect(s.screenDistanceCm).toBe(20);

    // Enter B3 parallel preset, then switch to f-led -> activeOccPreset must not remain stale 'B3'
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B3' });
    expect(s.activeOccPreset).toBe('B3');
    expect(s.collimatedParallel).toBe(true);
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.collimatedParallel).toBe(false);
    expect(s.activeOccPreset).not.toBe('B3');
  });

  it('MA-12: SNAP_SCREEN_TO_REAL_IMAGE clamps lensXCm inside rail when screen was removed, and split mode preserves conjugate 1/u+1/v=1/f with offset lens', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 46, nextLensY: 0 });
    expect(s.lensXCm).toBeGreaterThan(42);
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
    expect(s.screenRemoved).toBe(false);
    expect(s.lensXCm + s.screenDistanceCm).toBeLessThanOrEqual(BENCH_SAFE_MAX_X_CM + 1e-6);

    // Split mode with offset lensXCm = +15, f = 15: clamping lower u must preserve 1/u + 1/v = 1/f and rail bounds
    let split = makeDefaultState();
    split = modeAReducer(split, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    split = { ...split, lensXCm: 15, focalLengthCm: 15 };
    split = modeAReducer(split, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 21.5 });
    expect(split.lensXCm + split.screenDistanceCm).toBeLessThanOrEqual(BENCH_MAX_X_CM + 1e-6);
    expect(1 / split.objectDistanceCm + 1 / split.screenDistanceCm).toBeCloseTo(1 / 15, 2);

    // Upper split drag also stays strictly within rail bounds
    const splitUpper = modeAReducer(split, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 45 });
    expect(splitUpper.lensXCm + splitUpper.screenDistanceCm).toBeLessThanOrEqual(BENCH_MAX_X_CM + 1e-6);
    expect(1 / splitUpper.objectDistanceCm + 1 / splitUpper.screenDistanceCm).toBeCloseTo(1 / 15, 2);
  });

  it('MA-13: RESET_ALL clears other source snapshots, and parseInitialModeConfig handles view=3d/obj=cube/invalid screen', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 18 });
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    s = modeAReducer(s, { type: 'RESET_ALL' });
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.objectDistanceCm).not.toBe(18);

    const parsed = parseInitialModeConfig(new URLSearchParams('mode=mode-b&view=3d&obj=cube&screen=none&v=abc'));
    expect(parsed.mode).toBe('mode-b');
    expect(parsed.view).toBe('3d');
    expect(parsed.obj).toBe('cube');
    expect(parsed.screenRemoved).toBe(true);
  });

  it('MA-14 (H5): SNAP_SCREEN_TO_SHADOW aligns to baffle center (lens-relative) in mode 1 and world-space center in mode 2', () => {
    // Mode 1 (movable baffle): lensOffsetYCm = 1.5, cardSize = 4.0, occluderOffsetYCm = -2.0 (center on lens axis)
    // -> relOccY = -2.0 + 2.0 = 0 -> shadowCenterY = 1.5 + (-1) * 0 = 1.5
    let s1 = makeDefaultState();
    s1 = modeAReducer(s1, { type: 'DRAG_LENS_POSITION', nextLensX: 0, nextLensY: 1.5 });
    s1 = modeAReducer(s1, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s1 = modeAReducer(s1, { type: 'SET_OCCLUDER_CARD_SIZE', sizeCm: 4.0 });
    s1 = modeAReducer(s1, { type: 'SET_OCCLUDER_X', xCm: -20 });
    s1 = modeAReducer(s1, { type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm: -2.0 });
    s1 = modeAReducer(s1, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(s1.screenDistanceCm).toBeCloseTo(20, 2);
    expect(s1.screenOffsetYCm).toBeCloseTo(1.5, 2);

    // When baffle bottom sits at 0 (center +2.0 above lens axis), inverted real silhouette centers at 1.5 - 2.0 = -0.5
    s1 = modeAReducer(s1, { type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm: 0 });
    s1 = modeAReducer(s1, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(s1.screenOffsetYCm).toBeCloseTo(-0.5, 2);

    // Mode 2 ("1"-shaped occluder): lensOffsetYCm = 1.0, occluderOffsetYCm = 0 (world-space) -> relOccY = -1.0, mOcc = -1 -> shadowCenterY = 1.0 + (-1)*(-1.0) = 2.0
    let s2 = makeDefaultState();
    s2 = modeAReducer(s2, { type: 'DRAG_LENS_POSITION', nextLensX: 0, nextLensY: 1.0 });
    s2 = modeAReducer(s2, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s2 = modeAReducer(s2, { type: 'SET_OCCLUDER_X', xCm: -20 });
    s2 = modeAReducer(s2, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(s2.screenDistanceCm).toBeCloseTo(20, 2);
    expect(s2.screenOffsetYCm).toBeCloseTo(2.0, 2);
  });

  it('MA-15 (H6): APPLY_DIRECTOR_PATCH exits reversibility split before applying remaining fields when collimatedParallel=true', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    expect(s.reversibilitySplitView).toBe(true);

    s = modeAReducer(s, {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: {
        collimatedParallel: true,
        focalLengthCm: 15,
        screenDistanceCm: 30,
        occluderMode: 2,
        occluderXCm: -12,
      },
    });
    expect(s.reversibilitySplitView).toBe(false);
    expect(s.collimatedParallel).toBe(true);
    expect(s.focalLengthCm).toBe(15);
    expect(s.screenDistanceCm).toBe(30);
    expect(s.occluderMode).toBe(2);
    expect(s.occluderXCm).toBe(-12);
  });

  it('MA-16 (M7): SNAP_SCREEN_TO_REAL_IMAGE clamps overrideU against safeLensX rather than stale state.lensXCm', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 46, nextLensY: 0 });
    expect(s.lensXCm).toBe(46);

    // Restoring screen clamps lensXCm to 42; overrideU = 93 must clamp to 42 - (-48) = 90 so source stays >= BENCH_SAFE_MIN_X_CM
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE', overrideU: 93 });
    expect(s.screenRemoved).toBe(false);
    expect(s.lensXCm).toBe(42);
    expect(s.objectDistanceCm).toBeLessThanOrEqual(s.lensXCm - BENCH_SAFE_MIN_X_CM + 1e-6);
    expect(s.lensXCm - s.objectDistanceCm).toBeGreaterThanOrEqual(BENCH_SAFE_MIN_X_CM - 1e-6);
  });

  it('MA-17 (2-M10): SNAP_SCREEN_TO_SHADOW sets focusLimitNoticeState when shadow conjugate exceeds screen reach', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A2' });
    // A2 places half-card at x = -11 cm with f = 10 cm -> vOcc = 110 cm > 48 cm max screen reach
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(s.screenDistanceCm).toBe(48);
    expect(s.focusLimitNoticeState?.text).toContain('超出光屏最远行程');
  });

  it('MA-18: TOGGLE_SPATIAL_SILHOUETTE and spatialSilhouetteKind classify real, virtual and focal-plane occluders', () => {
    let s = makeDefaultState();
    expect(s.showSpatialSilhouette).toBe(false);
    expect(selectModeADerived(s).canShowSpatialSilhouette).toBe(false);

    // Enable 1-shape screen at x = -15 (u_occ = 15 > f = 10 -> real silhouette)
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -15 });
    expect(selectModeADerived(s).spatialSilhouetteKind).toBe('real');
    expect(selectModeADerived(s).canShowSpatialSilhouette).toBe(true);

    // Toggle spatial silhouette on independently from showSpatialImage
    s = modeAReducer(s, { type: 'TOGGLE_SPATIAL_SILHOUETTE' });
    expect(s.showSpatialSilhouette).toBe(true);

    // Move inside focal length (u_occ = 6 < f = 10 -> virtual silhouette)
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -6 });
    expect(selectModeADerived(s).spatialSilhouetteKind).toBe('virtual');
    expect(selectModeADerived(s).canShowSpatialSilhouette).toBe(true);

    // Move exactly onto focal plane (u_occ = 10 = f -> no image, but toggle stays enabled to prevent button flicker)
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -10 });
    expect(selectModeADerived(s).spatialSilhouetteKind).toBeNull();
    expect(selectModeADerived(s).canShowSpatialSilhouette).toBe(true);

    // Point-bulb is mutually exclusive with both baffle (mode 1) and 1-shape screen (mode 2)
    let sp = makeDefaultState();
    sp = modeAReducer(sp, { type: 'SWITCH_SOURCE', nextKey: 'point-bulb' });
    sp = modeAReducer(sp, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A2' });
    expect(sp.sourceKind).toBe('point-bulb');
    expect(sp.occluderMode).toBe(0);

    // Conversely, enabling baffle blocks switching to point-bulb
    let sb = makeDefaultState();
    sb = modeAReducer(sb, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    expect(sb.occluderMode).toBe(1);
    expect(sb.showBlindZone).toBe(true);
    sb = modeAReducer(sb, { type: 'SWITCH_SOURCE', nextKey: 'point-bulb' });
    expect(sb.sourceKind).toBe('candle');
  });

  it('MA-19: TOGGLE_AUTO_FOCUS_SHADOW tracks occluder conjugate v_occ, is mutually exclusive with autoFocusScreen, and disables when crossing F', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);

    // Enable 1-shape screen at -20 cm (f=10 -> v_occ = 20 cm)
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -20 });
    expect(selectModeADerived(s).canAutoFocusShadow).toBe(true);

    // Toggle shadow auto-focus on -> disables source auto-focus and snaps screen to 20 cm
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(s.autoFocusShadow).toBe(true);
    expect(s.autoFocusScreen).toBe(false);
    expect(s.screenDistanceCm).toBeCloseTo(20, 1);

    // Drag 1-shape screen to -15 cm -> screen auto-tracks to v_occ = 30 cm
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -15 });
    expect(s.screenDistanceCm).toBeCloseTo(30, 1);
    expect(selectModeADerived(s).effectiveScreenDistanceCm).toBeCloseTo(30, 1);

    // Drag lens rightward by +5 cm (1-shape screen world X = -15 -> new local occX = -20 -> v_occ = 20 cm)
    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 5, nextLensY: 0 });
    expect(s.autoFocusShadow).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(20, 1);

    // Drag inside focal length (-8 cm) -> shadow auto-focus turns off cleanly
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -8 });
    expect(s.autoFocusShadow).toBe(false);

    // Five-ray level (5) smoothly falls back to three-ray level (2) when enabling 1-shape screen
    let sRay = makeDefaultState();
    sRay = modeAReducer(sRay, { type: 'SET_RAY_LEVEL', level: 5 });
    expect(sRay.rayDisplayLevel).toBe(5);
    sRay = modeAReducer(sRay, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(sRay.rayDisplayLevel).toBe(2);
  });

  it('MA-20: ALIGN_ALL_CENTERS centers movable baffle on optical axis and uniform-disk defaults to rays hidden', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_CARD_SIZE', sizeCm: 6.0 });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_OFFSET_Y', offsetYCm: 1.2 });
    s = modeAReducer(s, { type: 'ALIGN_ALL_CENTERS' });
    // Baffle bottom sits at -cardSize/2 so its geometric center aligns strictly with y = 0
    expect(s.occluderOffsetYCm).toBeCloseTo(-3.0, 2);

    const diskState = modeAReducer(makeDefaultState(), { type: 'SWITCH_SOURCE', nextKey: 'uniform-disk' });
    expect(diskState.rayDisplayLevel).toBe(0);
    expect(diskState.showLightCone).toBe(true);
  });

  it('MA-21: candle/f-led + 1-shape screen supports toggling between autoFocusScreen and autoFocusShadow while uniform-disk disables autoFocusScreen', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -20 });
    expect(selectModeADerived(s).canAutoFocusScreen).toBe(true);
    expect(selectModeADerived(s).canAutoFocusShadow).toBe(true);

    // Toggle source auto-focus on (snaps to candle v = 16.67 cm)
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);
    expect(s.autoFocusShadow).toBe(false);
    expect(s.screenDistanceCm).toBeCloseTo(16.67, 1);

    // Switch to shadow auto-focus (snaps to 1-shape v_occ = 20 cm)
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(s.autoFocusScreen).toBe(false);
    expect(s.autoFocusShadow).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(20, 1);

    // Switching to uniform-disk disables source auto-focus
    const diskWithOne = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'uniform-disk' });
    expect(selectModeADerived(diskWithOne).canAutoFocusScreen).toBe(false);
  });

  it('MA-22: candle + 1-shape screen keeps autoFocusScreen active when dragging u or f, and clears autoFocusShadow on preset toggle-off', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -20 });
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);

    // Dragging object distance must keep autoFocusScreen active and update screenDistanceCm
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 30 });
    expect(s.autoFocusScreen).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(15, 1);

    // Turning on shadow auto-focus then toggling preset off must clear autoFocusShadow
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(s.autoFocusShadow).toBe(true);
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(s.occluderMode).toBe(0);
    expect(s.autoFocusShadow).toBe(false);
  });

  it('MA-23: 2000-step deterministic random action fuzz never violates Mode A invariants', () => {
    let seed = 0x51a7f00d;
    const nextRand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(nextRand() * arr.length)]!;

    const sources = ['candle', 'f-led', 'point-bulb', 'uniform-disk', 'parallel'] as const;
    const presets = Object.keys(OCCLUSION_PRESETS) as OcclusionPresetId[];
    const screenMats = ['black-matte', 'white-matte', 'frosted-glass'] as const;

    let s = makeDefaultState();
    for (let step = 0; step < 2000; step++) {
      const r = nextRand();
      if (r < 0.14) {
        s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 4 + nextRand() * 44 });
      } else if (r < 0.24) {
        s = modeAReducer(s, { type: 'SET_FOCAL_LENGTH', focalLengthCm: 5 + nextRand() * 15 });
      } else if (r < 0.34) {
        s = modeAReducer(s, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 6 + nextRand() * 46 });
      } else if (r < 0.44) {
        s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: pick(sources) });
      } else if (r < 0.54) {
        s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: pick(presets) });
      } else if (r < 0.62) {
        s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -30 + nextRand() * 45 });
      } else if (r < 0.68) {
        s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
      } else if (r < 0.74) {
        s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
      } else if (r < 0.79) {
        s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
      } else if (r < 0.84) {
        s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_SHADOW' });
      } else if (r < 0.89) {
        s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
      } else if (r < 0.94) {
        s = modeAReducer(s, { type: 'SELECT_SCREEN_MATERIAL', material: pick(screenMats) });
      } else if (r < 0.97) {
        s = modeAReducer(s, { type: 'CLEAR_OCCLUSION' });
      } else {
        s = modeAReducer(s, { type: 'RESET_ALL' });
      }

      const d = selectModeADerived(s);
      // Invariant 1: autoFocusScreen and autoFocusShadow are mutually exclusive
      expect(s.autoFocusScreen && s.autoFocusShadow, `step ${step}`).toBe(false);
      // Invariant 2: autoFocus flags never stay true when capability is disabled
      if (s.autoFocusScreen) expect(d.canAutoFocusScreen, `step ${step}`).toBe(true);
      if (s.autoFocusShadow) expect(d.canAutoFocusShadow, `step ${step}`).toBe(true);
      // Invariant 3: occluderMode === 0 implies no active preset or shadow autofocus
      if (s.occluderMode === 0) {
        expect(s.activeOccPreset, `step ${step}`).toBeNull();
        expect(s.autoFocusShadow, `step ${step}`).toBe(false);
      }
      // Invariant 4: all numeric state coordinates remain finite
      expect(Number.isFinite(s.focalLengthCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.objectDistanceCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.screenDistanceCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.occluderXCm), `step ${step}`).toBe(true);
    }
  });

  it('MA-24: clicking SNAP_SCREEN_TO_REAL_IMAGE while autoFocusShadow is active disables shadow autofocus and snaps to real image', () => {
    let s = createInitialModeAState({
      sourceKind: 'f-led',
      focalLengthCm: 10,
      objectDistanceCm: 30, // real image at v = 15 cm
      screenDistanceCm: 20,
      rayDisplayLevel: 1,
      showLightCone: false,
      screenMaterial: 'black-matte',
      screenRemoved: false,
      candleProbeEnabled: false,
      candleProbeFrac: 1,
    });
    // Enable 1-shape occluder at x = -15 cm (shadow conjugate at v_occ = 30 cm) and turn on shadow autofocus
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -15 });
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(s.autoFocusShadow).toBe(true);
    expect(s.screenDistanceCm).toBeCloseTo(30, 1);

    // Now click "对焦实像" -> must turn off autoFocusShadow and move screen to v = 15 cm
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
    expect(s.autoFocusShadow).toBe(false);
    expect(s.screenDistanceCm).toBeCloseTo(15, 1);
  });

  it('MA-25: shadow focusLimitNotice clears immediately once occluder moves back into reachable range', () => {
    let s = createInitialModeAState({
      sourceKind: 'uniform-disk',
      focalLengthCm: 10,
      objectDistanceCm: 25,
      screenDistanceCm: 20,
      rayDisplayLevel: 1,
      showLightCone: false,
      screenMaterial: 'black-matte',
      screenRemoved: false,
      candleProbeEnabled: false,
      candleProbeFrac: 1,
    });
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -11 }); // v_occ = 110 cm > max reach
    s = modeAReducer(s, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(selectModeADerived(s).focusLimitNotice).toContain('剪影实像面超出光屏最远行程');

    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -20 }); // v_occ = 20 cm <= max reach
    expect(selectModeADerived(s).focusLimitNotice).toBeNull();
  });

  it('MA-26: pulling screen inward clamps right-side occluderXCm in state so pushing screen back does not rebound occluder', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 25 });
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: 15 });
    expect(s.occluderXCm).toBeCloseTo(15, 2);

    // Pull screen inward to 10 cm -> right-side occluder must be clamped in state (<= 8.5 cm)
    s = modeAReducer(s, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 10 });
    expect(s.occluderXCm).toBeLessThanOrEqual(8.51);
    const clampedX = s.occluderXCm;

    // Move screen back to 25 cm -> occluder must stay at clampedX rather than rebounding to 15 cm
    s = modeAReducer(s, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 25 });
    expect(s.occluderXCm).toBeCloseTo(clampedX, 2);
  });

  it('MA-27: APPLY_DIRECTOR_PATCH clamps explicit occluderXCm, rail bounds, and blocks point-bulb + 1-screen combo', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: {
        objectDistanceCm: 25,
        screenDistanceCm: 15,
        occluderMode: 1,
        occluderXCm: 48, // way beyond screenDistanceCm=15
      },
    });
    expect(s.occluderXCm).toBeLessThanOrEqual(15 - 1.49);

    s = modeAReducer(s, {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: {
        sourceKind: 'point-bulb',
        occluderMode: 2,
        focalLengthCm: Number.NaN,
        objectDistanceCm: Number.NaN,
      },
    });
    expect(s.sourceKind).toBe('point-bulb');
    expect(s.occluderMode).toBe(0);
  });

  it('MA-28: F-LED hides axis/F/2F initially, lamp+occluder mounts screen, and backlight/1-shape ray toggles behave per contract', () => {
    let s = makeDefaultState();
    // F-LED default hides principal axis & F/2F
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.showAxisAndFocal).toBe(false);
    // Toggling on and switching away/back preserves recent state
    s = modeAReducer(s, { type: 'TOGGLE_AXIS_AND_FOCAL' });
    expect(s.showAxisAndFocal).toBe(true);
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    s = modeAReducer(s, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(s.showAxisAndFocal).toBe(true);

    // Lamp + baffle / 1-shape screen initially mounts screen
    let sLamp = makeDefaultState();
    sLamp = modeAReducer(sLamp, { type: 'REMOVE_SCREEN' });
    expect(sLamp.screenRemoved).toBe(true);
    sLamp = modeAReducer(sLamp, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    expect(sLamp.screenRemoved).toBe(false);
    expect(sLamp.showBlindZone).toBe(true);

    // 1-shape ray target toggle
    sLamp = modeAReducer(sLamp, { type: 'TOGGLE_ONE_SHAPE_RAY_TARGET' });
    expect(sLamp.oneShapeRayTarget).toBe('source');

    // Backlight + baffle hides rays initially (rayDisplayLevel = 0) and shows cone
    let sBack = makeDefaultState();
    sBack = modeAReducer(sBack, { type: 'SWITCH_SOURCE', nextKey: 'uniform-disk' });
    sBack = modeAReducer(sBack, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    expect(sBack.showLightCone).toBe(true);
    expect(sBack.rayDisplayLevel).toBe(0);
    sBack = modeAReducer(sBack, { type: 'SET_RAY_LEVEL', level: 1 });
    expect(sBack.rayDisplayLevel).toBe(1);

    // Backlight + 1-shape shows cone and silhouette rays initially
    let sBackOne = makeDefaultState();
    sBackOne = modeAReducer(sBackOne, { type: 'SWITCH_SOURCE', nextKey: 'uniform-disk' });
    sBackOne = modeAReducer(sBackOne, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(sBackOne.showLightCone).toBe(true);
    expect(sBackOne.rayDisplayLevel).toBeGreaterThan(0);

    // Turning rays off via bottom bar sets rayDisplayLevel back to 0 cleanly
    sBackOne = modeAReducer(sBackOne, { type: 'SET_RAY_LEVEL', level: 0 });
    expect(sBackOne.rayDisplayLevel).toBe(0);
    sBackOne = modeAReducer(sBackOne, { type: 'SET_RAY_LEVEL', level: 2 });
    expect(sBackOne.rayDisplayLevel).toBe(2);

    // Switching sources under 1-shape screen preserves per-source snapshots
    let sOneSnap = makeDefaultState();
    sOneSnap = modeAReducer(sOneSnap, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    sOneSnap = modeAReducer(sOneSnap, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 36 });
    sOneSnap = modeAReducer(sOneSnap, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    sOneSnap = modeAReducer(sOneSnap, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    expect(sOneSnap.objectDistanceCm).toBe(36);

    // 5-ray snapshot saved without occluder downgrades cleanly to 3-ray (2) under non-parallel 1-shape screen
    let sFiveGuard = makeDefaultState();
    sFiveGuard = modeAReducer(sFiveGuard, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    sFiveGuard = modeAReducer(sFiveGuard, { type: 'SET_RAY_LEVEL', level: 5 });
    sFiveGuard = modeAReducer(sFiveGuard, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    sFiveGuard = modeAReducer(sFiveGuard, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    sFiveGuard = modeAReducer(sFiveGuard, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(sFiveGuard.rayDisplayLevel).toBe(2);

    // APPLY_DIRECTOR_PATCH also downgrades 1-shape + non-parallel + 5-ray to 3-ray (2)
    const sPatched = modeAReducer(makeDefaultState(), {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: { occluderMode: 2, collimatedParallel: false, rayDisplayLevel: 5 },
    });
    expect(sPatched.rayDisplayLevel).toBe(2);

    // Updating rayDisplayLevel (0/1/2/5) via director patch preserves existing showLightCone
    const sConeKept = modeAReducer(
      { ...makeDefaultState(), showLightCone: true, rayDisplayLevel: 1 },
      { type: 'APPLY_DIRECTOR_PATCH', patch: { rayDisplayLevel: 2 } },
    );
    expect(sConeKept.rayDisplayLevel).toBe(2);
    expect(sConeKept.showLightCone).toBe(true);
    expect(Number.isFinite(s.focalLengthCm)).toBe(true);
    expect(Number.isFinite(s.objectDistanceCm)).toBe(true);
  });

  it('MA-29: switching to or initializing parallel source defaults rayDisplayLevel > 0 so parallel rays render', () => {
    const sInit = createInitialModeAState({
      sourceKind: 'uniform-disk',
      collimatedParallel: true,
      focalLengthCm: 10,
      objectDistanceCm: 25,
      screenDistanceCm: 20,
      rayDisplayLevel: 1,
      showLightCone: true,
      screenMaterial: 'black-matte',
      screenRemoved: false,
      candleProbeEnabled: false,
      candleProbeFrac: 1,
    });
    expect(sInit.collimatedParallel).toBe(true);
    expect(sInit.rayDisplayLevel).toBe(1);

    const switched = modeAReducer(makeDefaultState(), { type: 'SWITCH_SOURCE', nextKey: 'parallel' });
    expect(switched.collimatedParallel).toBe(true);
    expect(switched.rayDisplayLevel).toBe(1);
    expect(switched.showLightCone).toBe(true);
  });

  it('MA-30: snapping screen or toggling auto-focus clamps right-side occluder so it never penetrates behind the screen', () => {
    const base: ModeAState = {
      ...makeDefaultState(),
      focalLengthCm: 10,
      objectDistanceCm: 20, // v = 20 cm
      screenDistanceCm: 30,
      occluderMode: 2,
      occluderXCm: 25, // right side, between lens and screen (30)
    };
    const snapped = modeAReducer(base, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
    expect(snapped.screenDistanceCm).toBeCloseTo(20, 1);
    expect(snapped.occluderXCm).toBeLessThan(snapped.screenDistanceCm);

    const autoFocused = modeAReducer(base, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(autoFocused.autoFocusScreen).toBe(true);
    expect(autoFocused.screenDistanceCm).toBeCloseTo(20, 1);
    expect(autoFocused.occluderXCm).toBeLessThan(autoFocused.screenDistanceCm);
  });

  it('MA-31: toggling B3 off or clearing occlusion restores the pre-B3 non-parallel source', () => {
    const base = makeDefaultState(); // default f-led or candle, non-parallel
    expect(base.collimatedParallel).toBe(false);
    const origSource = base.sourceKind;

    const withB3 = modeAReducer(base, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B3' });
    expect(withB3.collimatedParallel).toBe(true);
    expect(withB3.activeOccPreset).toBe('B3');

    const toggledOff = modeAReducer(withB3, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B3' });
    expect(toggledOff.collimatedParallel).toBe(false);
    expect(toggledOff.sourceKind).toBe(origSource);
    expect(toggledOff.occluderMode).toBe(0);

    const cleared = modeAReducer(withB3, { type: 'CLEAR_OCCLUSION' });
    expect(cleared.collimatedParallel).toBe(false);
    expect(cleared.sourceKind).toBe(origSource);
    expect(cleared.occluderMode).toBe(0);

    // Switching source after B3 must clear preB3SourceKey so later parallel->B3 toggle stays parallel
    const switchedToCandle = modeAReducer(withB3, { type: 'SWITCH_SOURCE', nextKey: 'candle' });
    const clearedCandle = modeAReducer(switchedToCandle, { type: 'CLEAR_OCCLUSION' });
    const toParallel = modeAReducer(clearedCandle, { type: 'SWITCH_SOURCE', nextKey: 'parallel' });
    const parallelWithB3 = modeAReducer(toParallel, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B3' });
    const parallelWithoutB3 = modeAReducer(parallelWithB3, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B3' });
    expect(parallelWithoutB3.collimatedParallel).toBe(true);
  });

  it('MA-32: dragging lens left in collimatedParallel mode is not blocked by hidden objectDistanceCm', () => {
    const base = {
      ...makeDefaultState(),
      collimatedParallel: true,
      lensXCm: 0,
      objectDistanceCm: 20, // hidden source would have been at -20 cm
      screenRemoved: true,
      occluderMode: 0 as const,
    };
    const dragged = modeAReducer(base, {
      type: 'DRAG_LENS_POSITION',
      nextLensX: -35,
      nextLensY: 0,
    });
    expect(dragged.lensXCm).toBe(-35);
    expect(dragged.objectDistanceCm).toBe(20);
  });

  it('MA-33: re-mounting the screen via SELECT_SCREEN_MATERIAL clamps right-side occluders in front of the screen', () => {
    // 1. Half-card occluder placed past previous screenDistance while screen is removed
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s = modeAReducer(s, { type: 'REMOVE_SCREEN' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: 34 });
    expect(s.screenRemoved).toBe(true);
    expect(s.occluderXCm).toBeGreaterThan(20);

    const remountedCard = modeAReducer(s, { type: 'SELECT_SCREEN_MATERIAL', material: 'black-matte' });
    expect(remountedCard.screenRemoved).toBe(false);
    expect(remountedCard.occluderXCm).toBeLessThanOrEqual(remountedCard.screenDistanceCm - 1.5 + 1e-6);

    // 2. 1-shape screen placed past screenDistance while screen is removed
    let s2 = makeDefaultState();
    s2 = modeAReducer(s2, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s2 = modeAReducer(s2, { type: 'REMOVE_SCREEN' });
    s2 = modeAReducer(s2, { type: 'SET_OCCLUDER_X', xCm: 36 });
    const remountedOne = modeAReducer(s2, { type: 'SELECT_SCREEN_MATERIAL', material: 'frosted-glass' });
    expect(remountedOne.screenRemoved).toBe(false);
    expect(remountedOne.occluderXCm).toBeLessThanOrEqual(remountedOne.screenDistanceCm - 1.5 + 1e-6);
  });

  it('MA-34: APPLY_DIRECTOR_PATCH keeps activeOccPreset aligned on 1<->2 transitions and clears candle probe', () => {
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_CANDLE_PROBE_ENABLED', enabled: true });
    s = modeAReducer(s, { type: 'TOGGLE_CANDLE_PROBE_AUTO_SCAN' });
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    expect(s.activeOccPreset).toBe('A');
    expect(s.candleProbeEnabled).toBe(true);

    const toOne = modeAReducer(s, { type: 'APPLY_DIRECTOR_PATCH', patch: { occluderMode: 2 } });
    expect(toOne.occluderMode).toBe(2);
    expect(toOne.activeOccPreset).not.toBe('A');
    expect(toOne.candleProbeEnabled).toBe(false);
    expect(toOne.candleProbeAutoScan).toBe(false);

    const backToCard = modeAReducer(toOne, { type: 'APPLY_DIRECTOR_PATCH', patch: { occluderMode: 1 } });
    expect(backToCard.occluderMode).toBe(1);
    expect(backToCard.activeOccPreset).toBe('A');

    const toParallel = modeAReducer(
      modeAReducer(makeDefaultState(), { type: 'SET_CANDLE_PROBE_ENABLED', enabled: true }),
      { type: 'APPLY_DIRECTOR_PATCH', patch: { collimatedParallel: true } },
    );
    expect(toParallel.candleProbeEnabled).toBe(false);
    expect(toParallel.candleProbeAutoScan).toBe(false);
  });

  it('MA-35: 500-step seeded state-machine fuzz preserves all optical bench invariants and normalizer idempotence', () => {
    // Deterministic mulberry32 PRNG (no Math.random)
    let seed = 0x51a7f00d;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;

    const sources = ['candle', 'f-led', 'point-bulb', 'uniform-disk', 'parallel'] as const;
    const presets: readonly OcclusionPresetId[] = ['A', 'B1', 'B2', 'B3'];
    const materials = ['black-matte', 'white-matte', 'frosted-glass'] as const;
    const rayLevels = [0, 1, 2, 5] as const;

    let s = makeDefaultState();
    for (let step = 0; step < 500; step += 1) {
      const r = rand();
      let action: ModeAAction;
      if (r < 0.12) {
        action = { type: 'SWITCH_SOURCE', nextKey: pick(sources) };
      } else if (r < 0.22) {
        action = { type: 'TOGGLE_OCCLUSION_PRESET', presetId: pick(presets) };
      } else if (r < 0.30) {
        action = { type: 'SET_OCCLUDER_X', xCm: Number((-35 + rand() * 75).toFixed(1)) };
      } else if (r < 0.38) {
        action = { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: Number((4 + rand() * 44).toFixed(1)) };
      } else if (r < 0.46) {
        action = { type: 'SET_FOCAL_LENGTH', focalLengthCm: Number((5 + rand() * 15).toFixed(1)) };
      } else if (r < 0.54) {
        action = { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: Number((6 + rand() * 44).toFixed(1)) };
      } else if (r < 0.60) {
        action = rand() < 0.5
          ? { type: 'REMOVE_SCREEN' }
          : { type: 'SELECT_SCREEN_MATERIAL', material: pick(materials) };
      } else if (r < 0.68) {
        action = pick<ModeAAction>([
          { type: 'TOGGLE_AUTO_FOCUS' },
          { type: 'TOGGLE_AUTO_FOCUS_SHADOW' },
          { type: 'SNAP_SCREEN_TO_REAL_IMAGE' },
          { type: 'SNAP_SCREEN_TO_SHADOW' },
        ]);
      } else if (r < 0.75) {
        action = rand() < 0.5
          ? { type: 'ENTER_REVERSIBILITY_SPLIT' }
          : { type: 'EXIT_REVERSIBILITY_SPLIT' };
      } else if (r < 0.82) {
        action = { type: 'SET_CANDLE_PROBE_ENABLED', enabled: rand() < 0.5 };
      } else if (r < 0.89) {
        action = { type: 'SET_RAY_LEVEL', level: pick(rayLevels) };
      } else if (r < 0.96) {
        action = {
          type: 'APPLY_DIRECTOR_PATCH',
          patch: {
            occluderMode: pick([0, 1, 2] as const),
            collimatedParallel: rand() < 0.25,
            occluderXCm: Number((-20 + rand() * 45).toFixed(1)),
          },
        };
      } else {
        action = { type: 'RESET_ALL' };
      }

      s = modeAReducer(s, action);
      const derived = selectModeADerived(s);

      // 1. Finite core numeric state
      expect(Number.isFinite(s.focalLengthCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.objectDistanceCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.screenDistanceCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.lensXCm), `step ${step}`).toBe(true);
      expect(Number.isFinite(s.occluderXCm), `step ${step}`).toBe(true);

      // 2. Occluder preset strictly matches occluderMode
      if (s.occluderMode === 0) {
        expect(s.activeOccPreset, `step ${step}`).toBeNull();
      } else if (s.occluderMode === 1) {
        expect(s.activeOccPreset === null || s.activeOccPreset === 'A', `step ${step}`).toBe(true);
      } else {
        expect(s.activeOccPreset, `step ${step}`).not.toBe('A');
      }

      // 3. Candle probe only active for non-parallel candle without a left-side 1-shape silhouette screen
      if (
        s.collimatedParallel ||
        s.sourceKind !== 'candle' ||
        (s.occluderMode === 2 && s.occluderXCm < -0.05 && s.oneShapeRayTarget !== 'source')
      ) {
        expect(s.candleProbeEnabled, `step ${step}`).toBe(false);
        expect(s.candleProbeAutoScan, `step ${step}`).toBe(false);
      }

      // 4. Auto-focus mutual exclusion & capability gates
      expect(s.autoFocusScreen && s.autoFocusShadow, `step ${step}`).toBe(false);
      if (s.autoFocusScreen) expect(derived.canAutoFocusScreen, `step ${step}`).toBe(true);
      if (s.autoFocusShadow) expect(derived.canAutoFocusShadow, `step ${step}`).toBe(true);

      // 5. Mounted screen always stays strictly behind non-split occluders
      if (!s.reversibilitySplitView && !s.screenRemoved && s.occluderMode !== 0) {
        expect(s.occluderXCm, `step ${step}`).toBeLessThanOrEqual(s.screenDistanceCm - 1.5 + 1e-6);
      }

      // 6. Post-reducer normalizer is strictly idempotent
      expect(normalizeModeAState(s, selectModeADerived), `step ${step}`).toEqual(s);
    }
  });

  it('MA-36: URL initialization normalizes conflicting combos and mode-1 SET_OCCLUDER_X enforces left bound', () => {
    const urlParams = new URLSearchParams('source=PARALLEL&candleProbe=TRUE&mode=MODE-A');
    const cfg = parseInitialModeConfig(urlParams);
    expect(cfg.mode).toBe('mode-a');
    const init = buildInitialModeAStateFromUrl(urlParams, cfg, parseConvexLensUrlParams(urlParams), 10);
    expect(init.collimatedParallel).toBe(true);
    expect(init.sourceKind).toBe('uniform-disk');
    expect(init.candleProbeEnabled).toBe(false);
    expect(init.candleProbeAutoScan).toBe(false);

    // Mode 1 left bound: occluder must stay >= -objectDistanceCm + 1.5
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 15 });
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A' });
    s = modeAReducer(s, { type: 'SET_OCCLUDER_X', xCm: -40 });
    expect(s.occluderXCm).toBeGreaterThanOrEqual(-13.5 - 1e-6);
  });

  it('MA-37: 1-shape + source ray target allows candle probe; RESET_ALL clears autoFocusPausedByLensDrag & splitUpper*; director rayDisplayLevel resets rayAnimState', () => {
    // 1. 1-shape + source ray target allows candle probe on candle
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'TOGGLE_ONE_SHAPE_RAY_TARGET' });
    expect(s.oneShapeRayTarget).toBe('source');
    s = modeAReducer(s, { type: 'SET_CANDLE_PROBE_ENABLED', enabled: true });
    expect(s.candleProbeEnabled).toBe(true);

    // Switching back to silhouette ray target auto-disables candle probe
    s = modeAReducer(s, { type: 'TOGGLE_ONE_SHAPE_RAY_TARGET' });
    expect(s.oneShapeRayTarget).toBe('silhouette');
    expect(s.candleProbeEnabled).toBe(false);

    // 2. RESET_ALL and SWITCH_SOURCE clear autoFocusPausedByLensDrag
    let sAuto = makeDefaultState();
    sAuto = modeAReducer(sAuto, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(sAuto.autoFocusScreen).toBe(true);
    sAuto = modeAReducer(sAuto, { type: 'DRAG_LENS_POSITION', nextLensX: 2, nextLensY: 0 });
    expect(sAuto.autoFocusPausedByLensDrag).toBe(true);

    const afterReset = modeAReducer(sAuto, { type: 'RESET_ALL' });
    expect(afterReset.autoFocusPausedByLensDrag).toBe(false);
    const afterDrag = modeAReducer(afterReset, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 28 });
    expect(afterDrag.autoFocusScreen).toBe(false);

    const afterSwitch = modeAReducer(sAuto, { type: 'SWITCH_SOURCE', nextKey: 'f-led' });
    expect(afterSwitch.autoFocusPausedByLensDrag).toBe(false);

    // 3. RESET_ALL clears splitUpper* coordinates
    let sSplit = makeDefaultState();
    sSplit = modeAReducer(sSplit, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    sSplit = modeAReducer(sSplit, { type: 'DRAG_LENS_POSITION', nextLensX: 3, nextLensY: 0, fromSplitUpper: true });
    expect(sSplit.splitUpperLensXCm).not.toBeNull();
    const resetSplit = modeAReducer(sSplit, { type: 'RESET_ALL' });
    expect(resetSplit.splitUpperLensXCm).toBeNull();
    expect(resetSplit.splitUpperObjectDistanceCm).toBeNull();
    expect(resetSplit.splitUpperScreenDistanceCm).toBeNull();

    // 4. APPLY_DIRECTOR_PATCH setting rayDisplayLevel resets rayAnimState to idle
    const hiddenRay: ModeAState = { ...makeDefaultState(), rayDisplayLevel: 1, rayAnimState: 'hidden-after-drag' };
    const patchedRay = modeAReducer(hiddenRay, { type: 'APPLY_DIRECTOR_PATCH', patch: { rayDisplayLevel: 2 } });
    expect(patchedRay.rayDisplayLevel).toBe(2);
    expect(patchedRay.rayAnimState).toBe('idle');

    // 5. Manual screen drag after lens drag disables autoFocus cleanly instead of hijacking back to real image
    let sManualScreen = makeDefaultState();
    sManualScreen = modeAReducer(sManualScreen, { type: 'TOGGLE_AUTO_FOCUS' });
    sManualScreen = modeAReducer(sManualScreen, { type: 'DRAG_LENS_POSITION', nextLensX: 2, nextLensY: 0 });
    expect(sManualScreen.autoFocusPausedByLensDrag).toBe(true);
    const draggedScreen = modeAReducer(sManualScreen, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 28 });
    expect(draggedScreen.autoFocusScreen).toBe(false);
    expect(draggedScreen.autoFocusPausedByLensDrag).toBe(false);
    expect(draggedScreen.screenDistanceCm).toBeCloseTo(28, 1);

    // 6. SET_FOCAL_LENGTH and SET_SCREEN_DISTANCE in split view clear splitUpper* overrides
    let sSplit2 = makeDefaultState();
    sSplit2 = modeAReducer(sSplit2, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    sSplit2 = modeAReducer(sSplit2, { type: 'DRAG_LENS_POSITION', nextLensX: 3, nextLensY: 0, fromSplitUpper: true });
    expect(sSplit2.splitUpperLensXCm).not.toBeNull();
    const afterF = modeAReducer(sSplit2, { type: 'SET_FOCAL_LENGTH', focalLengthCm: 12 });
    expect(afterF.splitUpperLensXCm).toBeNull();
    const afterV = modeAReducer(sSplit2, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 22 });
    expect(afterV.splitUpperLensXCm).toBeNull();

    // 7. Non-finite SET_FOCAL_LENGTH and split-view SET_OBJECT_DISTANCE are safely ignored
    const base = makeDefaultState();
    expect(modeAReducer(base, { type: 'SET_FOCAL_LENGTH', focalLengthCm: Number.NaN })).toEqual(base);
    expect(modeAReducer(base, { type: 'SET_FOCAL_LENGTH', focalLengthCm: Number.POSITIVE_INFINITY })).toEqual(base);
    const inSplit = modeAReducer(base, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    expect(modeAReducer(inSplit, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: Number.NaN })).toEqual(inSplit);
  });

  it('MA-38: auto-focus toggles sync oneShapeRayTarget, u respects left occluder clamp, virtual zone clears lens-drag pause, probe guard avoids side effects, candle reset matches 15 cm', () => {
    // 1. TOGGLE_AUTO_FOCUS and TOGGLE_AUTO_FOCUS_SHADOW sync oneShapeRayTarget
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    expect(s.oneShapeRayTarget).toBe('silhouette');
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(s.autoFocusScreen).toBe(true);
    expect(s.oneShapeRayTarget).toBe('source');
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(s.autoFocusShadow).toBe(true);
    expect(s.oneShapeRayTarget).toBe('silhouette');

    // 2. SET_OBJECT_DISTANCE respects left occluder safe clearance (-occluderXCm + 1.5)
    const beforeU = s.occluderXCm;
    const clampedU = modeAReducer(s, { type: 'SET_OBJECT_DISTANCE', objectDistanceCm: 5 });
    expect(clampedU.objectDistanceCm).toBeGreaterThanOrEqual(-beforeU + 1.5 - 1e-6);

    // 3. autoFocusPausedByLensDrag is cleared when dragged into virtual/no-real-image zone
    let sVirt = makeDefaultState();
    sVirt = modeAReducer(sVirt, { type: 'TOGGLE_AUTO_FOCUS' });
    sVirt = modeAReducer(sVirt, { type: 'DRAG_LENS_POSITION', nextLensX: -22, nextLensY: 0 });
    expect(sVirt.autoFocusScreen).toBe(false);
    expect(sVirt.autoFocusPausedByLensDrag).toBe(false);

    // 4. Illegal SET_CANDLE_PROBE_ENABLED does not mutate rayDisplayLevel or rayAnimState
    const fLedHidden: ModeAState = {
      ...makeDefaultState(),
      sourceKind: 'f-led',
      rayDisplayLevel: 0,
      rayAnimState: 'hidden-after-drag',
    };
    const afterIllegalProbe = modeAReducer(fLedHidden, { type: 'SET_CANDLE_PROBE_ENABLED', enabled: true });
    expect(afterIllegalProbe.candleProbeEnabled).toBe(false);
    expect(afterIllegalProbe.rayDisplayLevel).toBe(0);
    expect(afterIllegalProbe.rayAnimState).toBe('hidden-after-drag');

    // 5. Candle RESET_ALL aligns screenDistanceCm with cold-start conjugate (15 cm)
    const resetCandle = modeAReducer(makeDefaultState(), { type: 'RESET_ALL' });
    expect(resetCandle.screenDistanceCm).toBe(15);
  });

  it('MA-39: round-2 invariants — auto-focus toggles clear lens-drag pause, right-side 1-shape preserves target, director u clamps left occluder, split drag resets rayAnimState', () => {
    // 1. TOGGLE_AUTO_FOCUS_SHADOW and TOGGLE_AUTO_FOCUS clear autoFocusPausedByLensDrag
    let s = makeDefaultState();
    s = modeAReducer(s, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    s = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    s = modeAReducer(s, { type: 'DRAG_LENS_POSITION', nextLensX: 1, nextLensY: 0 });
    expect(s.autoFocusPausedByLensDrag).toBe(true);
    const sShadow = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS_SHADOW' });
    expect(sShadow.autoFocusShadow).toBe(true);
    expect(sShadow.autoFocusPausedByLensDrag).toBe(false);
    const sResume = modeAReducer(s, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(sResume.autoFocusScreen).toBe(true);
    expect(sResume.autoFocusPausedByLensDrag).toBe(false);

    // 2. Right-side 1-shape does not mutate oneShapeRayTarget on auto-focus or snap-to-real-image
    let sRight = makeDefaultState();
    sRight = modeAReducer(sRight, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    sRight = modeAReducer(sRight, { type: 'SET_OCCLUDER_X', xCm: 8 });
    expect(sRight.oneShapeRayTarget).toBe('silhouette');
    sRight = modeAReducer(sRight, { type: 'SNAP_SCREEN_TO_REAL_IMAGE' });
    expect(sRight.oneShapeRayTarget).toBe('silhouette');
    sRight = modeAReducer(sRight, { type: 'TOGGLE_AUTO_FOCUS' });
    expect(sRight.oneShapeRayTarget).toBe('silhouette');

    // 3. APPLY_DIRECTOR_PATCH clamps objectDistanceCm against left occluder clearance
    let sDir = makeDefaultState();
    sDir = modeAReducer(sDir, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    const occBefore = sDir.occluderXCm;
    sDir = modeAReducer(sDir, { type: 'APPLY_DIRECTOR_PATCH', patch: { objectDistanceCm: 5 } });
    expect(sDir.objectDistanceCm).toBeGreaterThanOrEqual(-occBefore + 1.5 - 1e-6);

    // 4. Split view lens drag clears playing rayAnimState
    let sSplit = makeDefaultState();
    sSplit = modeAReducer(sSplit, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    sSplit = { ...sSplit, rayAnimState: 'playing' };
    const afterSplitDrag = modeAReducer(sSplit, { type: 'DRAG_LENS_POSITION', nextLensX: 2, nextLensY: 0 });
    expect(afterSplitDrag.rayAnimState).toBe('idle');

    // 5. SET_SCREEN_DISTANCE with right-side 1-shape never flips occluder to left side
    let sRightFlip = makeDefaultState();
    sRightFlip = modeAReducer(sRightFlip, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'B1' });
    sRightFlip = modeAReducer(sRightFlip, { type: 'SET_OCCLUDER_X', xCm: 8 });
    sRightFlip = modeAReducer(sRightFlip, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: 2.0 });
    expect(sRightFlip.occluderXCm).toBeGreaterThan(0);
  });

  it('MA-40: audit regressions — split NaN screen guard, upper lens Y isolation & snapshot round-trip, shadow notice key, and director extreme occluderX', () => {
    // 1. SET_SCREEN_DISTANCE in reversibility split view rejects NaN / Infinity
    let sSplit = makeDefaultState();
    sSplit = modeAReducer(sSplit, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    const afterNaN = modeAReducer(sSplit, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: Number.NaN });
    const afterInf = modeAReducer(sSplit, { type: 'SET_SCREEN_DISTANCE', screenDistanceCm: Number.POSITIVE_INFINITY });
    expect(afterNaN).toBe(sSplit);
    expect(afterInf).toBe(sSplit);

    // 2. Dragging lower lens keeps upper pane completely still (including Y isolation) and preserves splitUpper* across exit/re-enter;
    //    dragging upper lens links both lenses to the same X and updates lensOffsetYCm.
    sSplit = { ...sSplit, lensOffsetYCm: 0.4 };
    const initialUpperX = sSplit.splitUpperLensXCm ?? sSplit.lensXCm;
    const draggedLower = modeAReducer(sSplit, {
      type: 'DRAG_LENS_POSITION',
      nextLensX: 4,
      nextLensY: 2.2,
    });
    expect(draggedLower.lensOffsetYCm).toBeCloseTo(0.4, 6);
    expect(draggedLower.lensXCm).toBeCloseTo(4, 1);
    expect(draggedLower.splitUpperLensXCm).toBeCloseTo(initialUpperX, 1);
    const draggedUpper = modeAReducer(draggedLower, {
      type: 'DRAG_LENS_POSITION',
      nextLensX: 2,
      nextLensY: 1.5,
      fromSplitUpper: true,
    });
    expect(draggedUpper.lensOffsetYCm).toBeCloseTo(1.5, 6);
    expect(draggedUpper.lensXCm).toBeCloseTo(2, 1);
    expect(draggedUpper.splitUpperLensXCm).toBeCloseTo(2, 1);
    const exited = modeAReducer(draggedUpper, { type: 'EXIT_REVERSIBILITY_SPLIT' });
    const reentered = modeAReducer(exited, { type: 'ENTER_REVERSIBILITY_SPLIT' });
    expect(reentered.splitUpperLensXCm).toBeCloseTo(draggedUpper.splitUpperLensXCm!, 1);
    expect(reentered.splitUpperObjectDistanceCm).toBeCloseTo(draggedUpper.splitUpperObjectDistanceCm!, 1);
    expect(reentered.splitUpperScreenDistanceCm).toBeCloseTo(draggedUpper.splitUpperScreenDistanceCm!, 1);

    // 3. APPLY_DIRECTOR_PATCH with extreme negative occluderXCm still respects optical-rail max u
    let sExtreme = makeDefaultState();
    sExtreme = modeAReducer(sExtreme, {
      type: 'APPLY_DIRECTOR_PATCH',
      patch: { objectDistanceCm: 30, occluderMode: 1, occluderXCm: -999 },
    });
    expect(sExtreme.objectDistanceCm).toBeLessThanOrEqual(48 + 1e-6);
    expect(sExtreme.objectDistanceCm).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(sExtreme.occluderXCm)).toBe(true);
  });

  it('MA-41: R2 invariants — NaN Y/lens drag guards and collimated shadow snap clears stale notice', () => {
    // 1. DRAG_LENS_POSITION and Y/wax setters reject NaN / Infinity without poisoning state
    const base = makeDefaultState();
    expect(modeAReducer(base, { type: 'DRAG_LENS_POSITION', nextLensX: Number.NaN, nextLensY: 0 })).toBe(base);
    expect(modeAReducer(base, { type: 'DRAG_LENS_POSITION', nextLensX: 0, nextLensY: Number.POSITIVE_INFINITY })).toBe(base);
    expect(modeAReducer(base, { type: 'SET_SOURCE_OFFSET_Y', offsetYCm: Number.NaN })).toBe(base);
    expect(modeAReducer(base, { type: 'SET_CANDLE_BASE_Y', baseYCm: Number.NaN })).toBe(base);
    expect(modeAReducer(base, { type: 'SET_WAX_HEIGHT', waxHeightCm: Number.POSITIVE_INFINITY })).toBe(base);
    expect(modeAReducer(base, { type: 'SET_SCREEN_OFFSET_Y', offsetYCm: Number.NaN })).toBe(base);

    // 2. SNAP_SCREEN_TO_SHADOW under collimatedParallel clears any stale focusLimitNoticeState
    const withNotice: ModeAState = {
      ...makeDefaultState(),
      collimatedParallel: true,
      focusLimitNoticeState: { key: 'stale', text: 'stale notice' },
    };
    const snapped = modeAReducer(withNotice, { type: 'SNAP_SCREEN_TO_SHADOW' });
    expect(snapped.focusLimitNoticeState).toBeNull();
  });
});
