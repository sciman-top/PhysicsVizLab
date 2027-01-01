/**
 * Single source of truth for Mode A (convex lens optical bench) UI interaction contracts
 * and ray-routing decisions.
 *
 * Eliminates duplicated capability/highlight/disabled `if/else` logic spread across
 * `ModeAPanel.tsx`, `ModeABottomControls.tsx`, `modeAReducer.ts`, `applyModeADirectorPatch.ts`,
 * and `modeASceneSync.ts`.
 *
 * Pure module: zero DOM / Canvas / React / Three.js dependencies.
 */

import { hasLeftOpticalOccluder } from '../../domain/optics/opticalCapabilities';
import type { OcclusionPresetId, RayDisplayLevel, SourceKind } from '../../domain/optics/presets';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';

export type OneShapeRayTarget = 'silhouette' | 'source';

export interface ModeAContractInput {
  readonly sourceKind: SourceKind;
  readonly collimatedParallel: boolean;
  readonly occluderMode: GpuOccluderMode;
  readonly occluderXCm: number;
  readonly objectDistanceCm: number;
  readonly screenDistanceCm: number;
  readonly screenRemoved: boolean;
  readonly reversibilitySplitView: boolean;
  readonly rayDisplayLevel: RayDisplayLevel;
  readonly rayAnimState: 'idle' | 'playing' | 'done' | 'hidden-after-drag';
  readonly showLightCone: boolean;
  readonly oneShapeRayTarget: OneShapeRayTarget;
  readonly imageType: 'real' | 'virtual' | 'none';
  readonly imageDistanceCm: number | null;
}

export interface ModeAInteractionContract {
  /** True when the active source is a non-collimated extended lamp (F-LED or candle). */
  readonly isLampSource: boolean;
  /** True when the active source is an on-axis/extended uniform backlight disk (non-parallel). */
  readonly isUniformBacklight: boolean;
  /** True when the active source is either uniform backlight disk or collimated parallel light. */
  readonly isSpecialSource: boolean;
  /** True when a point bulb is active (mutually exclusive with both baffle and 1-shape screen). */
  readonly isPointBulb: boolean;
  /** True when the 1-shape screen sits strictly between source and lens. */
  readonly isLeftOneOccluder: boolean;
  /** True when 1-shape screen coexists with F-LED or candle. */
  readonly isOneShapeWithLamp: boolean;
  /** Point-bulb button disabled under any occluder (baffle or 1-shape screen). */
  readonly pointBulbDisabled: boolean;
  /** Both baffle ('A') and 1-shape screen ('B1') disabled under point bulb. */
  readonly occluderPresetsDisabled: boolean;
  /** Occluder preset key considered active in UI trigger (null when off). */
  readonly activeOccPresetDisabledReason: (presetId: OcclusionPresetId) => string | null;
  /** Whether the 1-shape ray target switch (剪影光路 / 光源光路) is enabled. */
  readonly canSwitchOneShapeRayTarget: boolean;
  /** Effective ray target when 1-shape screen coexists with F-LED / candle. */
  readonly effectiveOneShapeRayTarget: OneShapeRayTarget;
  /** True when the renderer should draw grazing edge rays from the 1-shape occluder. */
  readonly useOccluderEdgeMode: boolean;
  /** Whether the volumetric light cone button is disabled. */
  readonly coneDisabled: boolean;
  /** Whether the volumetric light cone is effectively active. */
  readonly coneActive: boolean;
  /** Effective ray count for point-bulb fan on the optical axis (2 vs 3 vs 5). */
  readonly pointSourceFanRayCount: 2 | 3 | 5;
  /** Whether the 2-ray / 3-ray / 5-ray button should appear highlighted. */
  readonly isRayLevelButtonActive: (lvl: 1 | 2 | 5) => boolean;
}

/**
 * Resolves all Mode A button enable/active states and ray-routing flags from one canonical contract.
 */
export function resolveModeAInteractionContract(input: ModeAContractInput): ModeAInteractionContract {
  const {
    sourceKind,
    collimatedParallel,
    occluderMode,
    occluderXCm,
    objectDistanceCm,
    rayDisplayLevel,
    rayAnimState,
    showLightCone,
    oneShapeRayTarget,
  } = input;

  const isPointBulb = !collimatedParallel && sourceKind === 'point-bulb';
  const isLampSource = !collimatedParallel && (sourceKind === 'f-led' || sourceKind === 'candle');
  const isUniformBacklight = !collimatedParallel && sourceKind === 'uniform-disk';
  const isSpecialSource = collimatedParallel || isUniformBacklight;

  const isLeftOneOccluder =
    occluderMode === 2 &&
    hasLeftOpticalOccluder({
      sourceKind,
      collimatedParallel,
      objectDistanceCm,
      occluderMode,
      occluderXCm,
    });
  const isOneShapeWithLamp = occluderMode === 2 && isLampSource;

  const pointBulbDisabled = occluderMode !== 0;
  const occluderPresetsDisabled = isPointBulb;

  const activeOccPresetDisabledReason = (presetId: OcclusionPresetId): string | null => {
    if (!occluderPresetsDisabled) return null;
    if (presetId === 'A' || presetId === 'A2') return '点光源下不能选择挡板';
    return '点光源下不能选择1字屏';
  };

  const canSwitchOneShapeRayTarget = isOneShapeWithLamp && isLeftOneOccluder;
  const effectiveOneShapeRayTarget: OneShapeRayTarget =
    isOneShapeWithLamp ? oneShapeRayTarget : 'silhouette';
  const useOccluderEdgeMode =
    isLeftOneOccluder && !(isOneShapeWithLamp && effectiveOneShapeRayTarget === 'source');

  const coneDisabled = isOneShapeWithLamp;
  const coneActive = showLightCone && !coneDisabled;

  // Match the bottom bar's 二线 / 三线 buttons faithfully even for on-axis point-bulb fans.
  const pointSourceFanRayCount: 2 | 3 | 5 =
    rayDisplayLevel === 1 ? 2 : rayDisplayLevel === 2 ? 3 : 5;

  const isRayLevelButtonActive = (lvl: 1 | 2 | 5): boolean =>
    (rayAnimState === 'idle' || rayAnimState === 'done') && rayDisplayLevel === lvl;

  return {
    isLampSource,
    isUniformBacklight,
    isSpecialSource,
    isPointBulb,
    isLeftOneOccluder,
    isOneShapeWithLamp,
    pointBulbDisabled,
    occluderPresetsDisabled,
    activeOccPresetDisabledReason,
    canSwitchOneShapeRayTarget,
    effectiveOneShapeRayTarget,
    useOccluderEdgeMode,
    coneDisabled,
    coneActive,
    pointSourceFanRayCount,
    isRayLevelButtonActive,
  };
}

/**
 * Shared mutual-exclusion check for Mode A source vs occluder combinations.
 * Ensures `point-bulb` can never coexist with either baffle (mode 1) or 1-shape screen (mode 2).
 */
export function isPointBulbOccluderConflict(
  sourceKind: SourceKind,
  collimatedParallel: boolean,
  occluderMode: GpuOccluderMode,
): boolean {
  return !collimatedParallel && sourceKind === 'point-bulb' && occluderMode !== 0;
}
