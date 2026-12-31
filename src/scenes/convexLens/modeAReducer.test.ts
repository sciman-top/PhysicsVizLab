import { describe, expect, it } from 'vitest';
import {
  BENCH_MAX_X_CM,
  BENCH_SAFE_MAX_X_CM,
  BENCH_SAFE_MIN_X_CM,
  OCCLUSION_PRESETS,
  type OcclusionPresetId,
} from '../../domain/optics/presets';
import { parseInitialModeConfig } from './modeASnapshots';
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

    // Point-bulb + square baffle (occluderMode = 1): keeps point-bulb selectable for classic half-lens
    // experiment, while consistently disabling shadow conjugate focus & aerial silhouette controls
    let sp = makeDefaultState();
    sp = modeAReducer(sp, { type: 'SWITCH_SOURCE', nextKey: 'point-bulb' });
    sp = modeAReducer(sp, { type: 'TOGGLE_OCCLUSION_PRESET', presetId: 'A2' });
    sp = modeAReducer(sp, { type: 'SET_OCCLUDER_X', xCm: -15 });
    expect(sp.sourceKind).toBe('point-bulb');
    expect(sp.occluderMode).toBe(1);
    const derivedPtBaffle = selectModeADerived(sp);
    expect(derivedPtBaffle.canShowSpatialSilhouette).toBe(false);
    expect(derivedPtBaffle.canSnapShadow).toBe(false);
    expect(derivedPtBaffle.canAutoFocusShadow).toBe(false);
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
});
