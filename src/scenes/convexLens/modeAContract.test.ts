import { describe, expect, it } from 'vitest';
import {
  isPointBulbOccluderConflict,
  resolveModeAInteractionContract,
  type ModeAContractInput,
} from './modeAContract';

function makeInput(overrides: Partial<ModeAContractInput> = {}): ModeAContractInput {
  return {
    sourceKind: 'candle',
    collimatedParallel: false,
    occluderMode: 0,
    occluderXCm: -15,
    objectDistanceCm: 30,
    screenDistanceCm: 15,
    screenRemoved: false,
    reversibilitySplitView: false,
    rayDisplayLevel: 1,
    rayAnimState: 'idle',
    showLightCone: false,
    oneShapeRayTarget: 'silhouette',
    imageType: 'real',
    imageDistanceCm: 15,
    ...overrides,
  };
}

describe('modeAContract — single source of truth for Mode A buttons & ray routing', () => {
  it('enforces mutual exclusion between point-bulb and both baffle (1) and 1-shape screen (2)', () => {
    expect(isPointBulbOccluderConflict('point-bulb', false, 0)).toBe(false);
    expect(isPointBulbOccluderConflict('point-bulb', false, 1)).toBe(true);
    expect(isPointBulbOccluderConflict('point-bulb', false, 2)).toBe(true);
    expect(isPointBulbOccluderConflict('point-bulb', true, 2)).toBe(false);
    expect(isPointBulbOccluderConflict('candle', false, 1)).toBe(false);

    const ptContract = resolveModeAInteractionContract(makeInput({ sourceKind: 'point-bulb' }));
    expect(ptContract.occluderPresetsDisabled).toBe(true);
    expect(ptContract.activeOccPresetDisabledReason('A')).toContain('挡板');
    expect(ptContract.activeOccPresetDisabledReason('B1')).toContain('1字屏');

    const baffleContract = resolveModeAInteractionContract(makeInput({ occluderMode: 1 }));
    expect(baffleContract.pointBulbDisabled).toBe(true);
    const oneContract = resolveModeAInteractionContract(makeInput({ occluderMode: 2 }));
    expect(oneContract.pointBulbDisabled).toBe(true);
  });

  it('enables 1-shape ray target toggle only when 1-shape screen coexists with F-LED or candle', () => {
    const candleOne = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'candle', occluderMode: 2, oneShapeRayTarget: 'silhouette' }),
    );
    expect(candleOne.canSwitchOneShapeRayTarget).toBe(true);
    expect(candleOne.useOccluderEdgeMode).toBe(true);
    expect(candleOne.coneDisabled).toBe(true);

    const candleOneSource = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'candle', occluderMode: 2, oneShapeRayTarget: 'source' }),
    );
    expect(candleOneSource.useOccluderEdgeMode).toBe(false);

    const diskOne = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'uniform-disk', occluderMode: 2 }),
    );
    expect(diskOne.canSwitchOneShapeRayTarget).toBe(false);
    expect(diskOne.coneDisabled).toBe(false);

    const rightSideOne = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'candle', occluderMode: 2, occluderXCm: 10 }),
    );
    expect(rightSideOne.canSwitchOneShapeRayTarget).toBe(false);
    expect(rightSideOne.useOccluderEdgeMode).toBe(false);
  });

  it('maps ray display buttons faithfully for point-bulb fan counts and ray-anim highlight dimming', () => {
    const twoRay = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'point-bulb', rayDisplayLevel: 1, rayAnimState: 'idle' }),
    );
    expect(twoRay.pointSourceFanRayCount).toBe(2);
    expect(twoRay.isRayLevelButtonActive(1)).toBe(true);
    expect(twoRay.isRayLevelButtonActive(2)).toBe(false);

    const threeRayAnim = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'point-bulb', rayDisplayLevel: 2, rayAnimState: 'playing' }),
    );
    expect(threeRayAnim.pointSourceFanRayCount).toBe(3);
    expect(threeRayAnim.isRayLevelButtonActive(2)).toBe(false);

    const threeRayDone = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'point-bulb', rayDisplayLevel: 2, rayAnimState: 'done' }),
    );
    expect(threeRayDone.isRayLevelButtonActive(2)).toBe(true);

    const hiddenAfterDrag = resolveModeAInteractionContract(
      makeInput({ rayDisplayLevel: 1, rayAnimState: 'hidden-after-drag' }),
    );
    expect(hiddenAfterDrag.isRayLevelButtonActive(1)).toBe(false);

    const parallelRaysOff = resolveModeAInteractionContract(
      makeInput({ collimatedParallel: true, rayDisplayLevel: 0 }),
    );
    expect(parallelRaysOff.isRayLevelButtonActive(2)).toBe(false);

    const parallelRaysOn = resolveModeAInteractionContract(
      makeInput({ collimatedParallel: true, rayDisplayLevel: 2 }),
    );
    expect(parallelRaysOn.isRayLevelButtonActive(2)).toBe(true);

    const fiveRay = resolveModeAInteractionContract(
      makeInput({ rayDisplayLevel: 5, rayAnimState: 'idle' }),
    );
    expect(fiveRay.isRayLevelButtonActive(5)).toBe(true);
  });

  it('aligns isLeftOneOccluder with hasLeftOpticalOccluder boundaries and point-bulb exclusion', () => {
    const nearLens = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'uniform-disk', occluderMode: 2, occluderXCm: -0.3, objectDistanceCm: 25 }),
    );
    expect(nearLens.isLeftOneOccluder).toBe(true);
    expect(nearLens.useOccluderEdgeMode).toBe(true);

    const tooCloseToLens = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'uniform-disk', occluderMode: 2, occluderXCm: -0.1, objectDistanceCm: 25 }),
    );
    expect(tooCloseToLens.isLeftOneOccluder).toBe(false);

    const pointBulbWithOne = resolveModeAInteractionContract(
      makeInput({ sourceKind: 'point-bulb', occluderMode: 2, occluderXCm: -10, objectDistanceCm: 25 }),
    );
    expect(pointBulbWithOne.isLeftOneOccluder).toBe(false);
    expect(pointBulbWithOne.useOccluderEdgeMode).toBe(false);
  });
});
