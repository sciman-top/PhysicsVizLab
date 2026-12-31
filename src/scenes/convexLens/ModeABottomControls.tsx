import type { Dispatch, MutableRefObject } from 'react';
import {
  BENCH_SAFE_MIN_X_CM,
  MAX_OBJECT_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
} from '../../domain/optics/presets';
import type { BenchRulerMode } from '../../render/optics/opticalBenchBuilder';
import { BAR_DIVIDER_STYLE, RAY_LEVEL_LABELS } from './constants';
import {
  ModeADirectSourcesGroup,
  ModeAScreenDropup,
  ModeASourceMoreDropup,
  type ModeAMenuId,
} from './ModeAPanel';
import type { ModeAAction, ModeADerived, ModeAState } from './modeAReducer';
import { RAY_SHORT_LABELS } from './modeASnapshots';

export interface ModeABottomControlsProps {
  state: ModeAState;
  derived: ModeADerived;
  dispatch: Dispatch<ModeAAction>;
  benchRulerMode: BenchRulerMode;
  onToggleBenchRulerMode: () => void;
  openMenu: Exclude<ModeAMenuId, null> | null;
  onToggleMenu: (id: Exclude<ModeAMenuId, null>) => void;
  onCloseMenu: () => void;
  uDraft: string | null;
  onChangeUDraft: (val: string | null) => void;
  cancelUDraftRef: MutableRefObject<boolean>;
  onSnapRealImageWithDraft: () => void;
}

export function ModeABottomControls(props: ModeABottomControlsProps) {
  const {
    state,
    derived,
    dispatch,
    benchRulerMode,
    onToggleBenchRulerMode,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    uDraft,
    onChangeUDraft,
    cancelUDraftRef,
    onSnapRealImageWithDraft,
  } = props;

  const uMinCm = state.reversibilitySplitView
    ? derived.splitMinRealU
    : state.occluderMode !== 0 && derived.effectiveOccXCm < -0.05 && !state.collimatedParallel
      ? Number(Math.max(MIN_OBJECT_DISTANCE_CM, -derived.effectiveOccXCm + 1.5).toFixed(1))
      : MIN_OBJECT_DISTANCE_CM;
  const uMaxCm = state.reversibilitySplitView
    ? MAX_OBJECT_DISTANCE_CM
    : Math.max(uMinCm, Number((state.lensXCm - BENCH_SAFE_MIN_X_CM).toFixed(1)));

  const coneDisabled =
    state.occluderMode === 2 &&
    (state.sourceKind === 'f-led' || state.sourceKind === 'candle') &&
    !state.collimatedParallel;
  const coneActive = state.showLightCone && !coneDisabled;

  return (
    <>
      <ModeADirectSourcesGroup
        sourceKind={state.sourceKind}
        collimatedParallel={state.collimatedParallel}
        occluderMode={state.occluderMode}
        onSelectSource={(sk) => {
          onChangeUDraft(null);
          dispatch({ type: 'SWITCH_SOURCE', nextKey: sk });
        }}
      />

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="对齐与光源微调">
        <button
          type="button"
          onClick={() => dispatch({ type: 'ALIGN_ALL_CENTERS' })}
          title="将光源、透镜与光屏中心调至同一高度（三心同高）"
          style={{
            minHeight: 40,
            width: 84,
            padding: '0 8px',
            borderRadius: 8,
            border: '1px solid rgba(148,163,184,0.42)',
            background: 'rgba(30,41,59,0.88)',
            color: '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          等高对齐
        </button>
        <ModeASourceMoreDropup
          sourceKind={state.sourceKind}
          collimatedParallel={state.collimatedParallel}
          waxHeightCm={state.waxHeightCm}
          showAxisAndFocal={state.showAxisAndFocal}
          benchRulerMode={benchRulerMode}
          focalLengthCm={state.focalLengthCm}
          objectDistanceCm={state.objectDistanceCm}
          isCollimatedInfiniteU={derived.isCollimatedInfiniteU}
          uMinCm={uMinCm}
          uMaxCm={uMaxCm}
          uDraft={uDraft}
          cancelUDraftRef={cancelUDraftRef}
          open={openMenu === 'source-more'}
          onToggle={() => onToggleMenu('source-more')}
          onClose={onCloseMenu}
          onToggleAxisAndFocal={() => dispatch({ type: 'TOGGLE_AXIS_AND_FOCAL' })}
          onToggleBenchRulerMode={onToggleBenchRulerMode}
          onChangeFocalLengthCm={(focalLengthCm) => dispatch({ type: 'SET_FOCAL_LENGTH', focalLengthCm })}
          onChangeObjectDistanceCm={(objectDistanceCm) => dispatch({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm })}
          onChangeUDraft={onChangeUDraft}
          onPlaceAboveAxis={() => dispatch({ type: 'PLACE_SOURCE_ABOVE_AXIS' })}
          onChangeWaxHeightCm={(waxHeightCm) => dispatch({ type: 'SET_WAX_HEIGHT', waxHeightCm })}
        />
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="光路显示">
        {([0, 1, 2, 5] as const).map((lvl) => {
          const disabled = lvl === 5 && state.occluderMode === 2 && !state.collimatedParallel;
          const active = !disabled && state.rayDisplayLevel === lvl;
          return (
            <button
              key={lvl}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              title={disabled ? '1字屏剪影光路仅支持二线与三线' : RAY_LEVEL_LABELS[lvl]}
              onClick={() => {
                if (disabled) return;
                dispatch({ type: 'SET_RAY_LEVEL', level: lvl });
              }}
              style={{
                minHeight: 40,
                minWidth: 52,
                padding: '0 9px',
                borderRadius: 8,
                border: active
                  ? '1px solid #38bdf8'
                  : disabled
                    ? '1px dashed rgba(148,163,184,0.34)'
                    : '1px solid rgba(148,163,184,0.34)',
                background: active
                  ? 'rgba(56,189,248,0.26)'
                  : disabled
                    ? 'rgba(15,23,42,0.55)'
                    : 'rgba(30,41,59,0.82)',
                color: disabled ? '#94a3b8' : active ? '#e0f2fe' : '#f1f5f9',
                opacity: disabled ? 0.68 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer',
                fontSize: 15,
                fontWeight: active ? 700 : 500,
                whiteSpace: 'nowrap',
              }}
            >
              {RAY_SHORT_LABELS[lvl]}
            </button>
          );
        })}
        <button
          type="button"
          disabled={coneDisabled}
          aria-pressed={coneActive}
          title={
            coneDisabled
              ? '1字屏下 F灯/蜡烛仅显示光线，不支持光锥'
              : '独立叠加或关闭体积光锥（可与无线/二线/三线/五线自由组合）'
          }
          onClick={() => {
            if (coneDisabled) return;
            dispatch({ type: 'TOGGLE_LIGHT_CONE' });
          }}
          style={{
            minHeight: 40,
            minWidth: 54,
            padding: '0 9px',
            borderRadius: 8,
            border: coneActive
              ? '1px solid #f59e0b'
              : coneDisabled
                ? '1px dashed rgba(148,163,184,0.42)'
                : '1px solid rgba(148,163,184,0.34)',
            background: coneActive
              ? 'rgba(245,158,11,0.24)'
              : coneDisabled
                ? 'rgba(15,23,42,0.55)'
                : 'rgba(30,41,59,0.82)',
            color: coneDisabled ? '#cbd5e1' : coneActive ? '#fef3c7' : '#f1f5f9',
            opacity: coneDisabled ? 0.72 : 1,
            cursor: coneDisabled ? 'not-allowed' : 'pointer',
            fontSize: 15,
            fontWeight: coneActive ? 700 : 500,
            whiteSpace: 'nowrap',
          }}
        >
          光锥
        </button>
      </div>

      <button
        type="button"
        disabled={!derived.canPlayRayAnim}
        aria-pressed={
          derived.canPlayRayAnim && (state.rayAnimState === 'playing' || state.rayAnimState === 'done')
        }
        onClick={() => dispatch({ type: 'PLAY_RAY_ANIM' })}
        title={
          derived.canPlayRayAnim
            ? state.reversibilitySplitView
              ? '播放当前光线模式（二线/三线/五线）的传播过程（物屏互换状态下移动物体时光线与实像始终保留并同步变化）'
              : '播放当前光线模式（二线/三线/五线）射出并相交于像点的动态过程（拖动物体后光线与空中像同时隐藏，再次点击先播光线再显示像）'
            : '选择成像物体（点光源 / F灯板 / 蜡烛）后可用'
        }
        style={{
          minHeight: 40,
          width: 84,
          padding: '0 8px',
          borderRadius: 8,
          border:
            derived.canPlayRayAnim && (state.rayAnimState === 'playing' || state.rayAnimState === 'done')
              ? '1px solid #f59e0b'
              : derived.canPlayRayAnim
                ? '1px solid rgba(148,163,184,0.42)'
                : '1px dashed rgba(148,163,184,0.42)',
          background:
            derived.canPlayRayAnim && (state.rayAnimState === 'playing' || state.rayAnimState === 'done')
              ? 'rgba(245,158,11,0.24)'
              : derived.canPlayRayAnim
                ? 'rgba(30,41,59,0.88)'
                : 'rgba(15,23,42,0.55)',
          color:
            derived.canPlayRayAnim && (state.rayAnimState === 'playing' || state.rayAnimState === 'done')
              ? '#fef3c7'
              : derived.canPlayRayAnim
                ? '#f1f5f9'
                : '#cbd5e1',
          cursor: derived.canPlayRayAnim ? 'pointer' : 'not-allowed',
          opacity: derived.canPlayRayAnim ? 1 : 0.72,
          fontSize: 15,
          fontWeight: 600,
          textAlign: 'center',
          whiteSpace: 'nowrap',
        }}
      >
        光线动画
      </button>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <button
        type="button"
        aria-pressed={state.showSpatialImage}
        title="显示或隐藏空中透明示意像（演示实像不依赖光屏存在）"
        onClick={() => dispatch({ type: 'TOGGLE_SPATIAL_IMAGE' })}
        style={{
          minHeight: 40,
          padding: '0 10px',
          borderRadius: 8,
          border: state.showSpatialImage ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
          background: state.showSpatialImage ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.88)',
          color: state.showSpatialImage ? '#e0f2fe' : '#cbd5e1',
          cursor: 'pointer',
          fontSize: 15,
          fontWeight: state.showSpatialImage ? 700 : 600,
          whiteSpace: 'nowrap',
          touchAction: 'manipulation',
        }}
      >
        空中像
      </button>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="光屏与对焦">
        <ModeAScreenDropup
          screenMaterial={state.screenMaterial}
          screenRemoved={state.screenRemoved}
          open={openMenu === 'screen'}
          onToggle={() => onToggleMenu('screen')}
          onClose={onCloseMenu}
          onSelectScreenMaterial={(material) => dispatch({ type: 'SELECT_SCREEN_MATERIAL', material })}
          onRemoveScreen={() => dispatch({ type: 'REMOVE_SCREEN' })}
        />
        <button
          type="button"
          onClick={onSnapRealImageWithDraft}
          disabled={!derived.canSnapRealImage}
          title={
            derived.canSnapRealImage
              ? '将光屏移动至理论实像位置（如未装光屏将自动装回；1字屏下可与顶栏“对焦剪影”对照两个像面）'
              : state.reversibilitySplitView
                ? '物屏互换双联模式下请直接拖动屏距对比'
                : state.collimatedParallel
                  ? '平行光模式下请使用顶栏“对焦剪影”或手动移动光屏'
                  : '仅在成实像时可用'
          }
          style={{
            minHeight: 40,
            width: 84,
            padding: '0 8px',
            borderRadius: 8,
            border: derived.canSnapRealImage
              ? '1px solid rgba(148,163,184,0.42)'
              : '1px dashed rgba(148,163,184,0.42)',
            background: derived.canSnapRealImage ? 'rgba(30,41,59,0.88)' : 'rgba(15,23,42,0.55)',
            color: derived.canSnapRealImage ? '#f1f5f9' : '#cbd5e1',
            cursor: derived.canSnapRealImage ? 'pointer' : 'not-allowed',
            opacity: derived.canSnapRealImage ? 1 : 0.72,
            fontSize: 15,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          对焦实像
        </button>
        <button
          type="button"
          aria-label="自动对焦实像"
          aria-pressed={derived.activeAutoFocus}
          disabled={!derived.canAutoFocusScreen}
          onClick={() => dispatch({ type: 'TOGGLE_AUTO_FOCUS' })}
          title={
            derived.canAutoFocusScreen
              ? '开启后光屏随物体同步移动，始终显示清晰实像'
              : state.occluderMode === 2 && state.sourceKind === 'uniform-disk'
                ? '均匀背光配 1 字屏无光源局部像特征，请使用顶栏“对焦剪影 / 自动对焦”观察 1 字剪影'
                : '仅在已装光屏且实像位于光具座内时可开启'
          }
          style={{
            minHeight: 40,
            width: 84,
            padding: '0 8px',
            borderRadius: 8,
            border: derived.activeAutoFocus
              ? '1px solid #10b981'
              : derived.canAutoFocusScreen
                ? '1px solid rgba(148,163,184,0.42)'
                : '1px dashed rgba(148,163,184,0.42)',
            background: derived.activeAutoFocus
              ? 'rgba(16,185,129,0.28)'
              : derived.canAutoFocusScreen
                ? 'rgba(30,41,59,0.88)'
                : 'rgba(15,23,42,0.55)',
            color: derived.activeAutoFocus
              ? '#d1fae5'
              : derived.canAutoFocusScreen
                ? '#f1f5f9'
                : '#cbd5e1',
            cursor: derived.canAutoFocusScreen ? 'pointer' : 'not-allowed',
            opacity: derived.canAutoFocusScreen ? 1 : 0.72,
            fontSize: 15,
            fontWeight: 600,
            textAlign: 'center',
            whiteSpace: 'nowrap',
          }}
        >
          自动对焦
        </button>
      </div>
    </>
  );
}
