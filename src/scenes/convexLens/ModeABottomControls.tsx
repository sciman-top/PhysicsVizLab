import type { Dispatch, MutableRefObject } from 'react';
import {
  BENCH_FOCAL_MAX_CM,
  BENCH_FOCAL_MIN_CM,
  BENCH_FOCAL_STEP_CM,
  BENCH_SAFE_MIN_X_CM,
  MAX_OBJECT_DISTANCE_CM,
  MIN_OBJECT_DISTANCE_CM,
} from '../../domain/optics/presets';
import { BAR_DIVIDER_STYLE, RAY_LEVEL_LABELS, TYPICAL_FOCAL_LENGTHS_CM } from './constants';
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
  openMenu: 'focal' | Exclude<ModeAMenuId, null> | null;
  onToggleMenu: (id: 'focal' | Exclude<ModeAMenuId, null>) => void;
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
    openMenu,
    onToggleMenu,
    onCloseMenu,
    uDraft,
    onChangeUDraft,
    cancelUDraftRef,
    onSnapRealImageWithDraft,
  } = props;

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
          open={openMenu === 'source-more'}
          onToggle={() => onToggleMenu('source-more')}
          onClose={onCloseMenu}
          onPlaceAboveAxis={() => dispatch({ type: 'PLACE_SOURCE_ABOVE_AXIS' })}
          onChangeWaxHeightCm={(waxHeightCm) => dispatch({ type: 'SET_WAX_HEIGHT', waxHeightCm })}
        />
      </div>

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }} role="group" aria-label="光路显示">
        {([0, 1, 2, 5] as const).map((lvl) => {
          const active = state.rayDisplayLevel === lvl;
          return (
            <button
              key={lvl}
              type="button"
              aria-pressed={active}
              title={RAY_LEVEL_LABELS[lvl]}
              onClick={() => dispatch({ type: 'SET_RAY_LEVEL', level: lvl })}
              style={{
                minHeight: 40,
                minWidth: 52,
                padding: '0 9px',
                borderRadius: 8,
                border: active ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.34)',
                background: active ? 'rgba(56,189,248,0.26)' : 'rgba(30,41,59,0.82)',
                color: active ? '#e0f2fe' : '#f1f5f9',
                cursor: 'pointer',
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
              ? '将光屏移动至理论实像位置（如未装光屏将自动装回；1字屏下可与顶栏“对焦黑影”对照两个像面）'
              : state.reversibilitySplitView
                ? '物屏互换双联模式下请直接拖动屏距对比'
                : state.collimatedParallel
                  ? '平行光模式下请使用顶栏“对焦黑影”或手动移动光屏'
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
          aria-pressed={derived.activeAutoFocus}
          disabled={!derived.canAutoFocusScreen}
          onClick={() => dispatch({ type: 'TOGGLE_AUTO_FOCUS' })}
          title={
            derived.canAutoFocusScreen
              ? '开启后光屏随物体同步移动，始终显示清晰实像'
              : state.occluderMode === 2
                ? '1字屏模式下已禁用自动对焦，可使用“对焦实像”与顶栏“对焦黑影”对比'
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

      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <button
            type="button"
            aria-expanded={openMenu === 'focal'}
            onClick={() => onToggleMenu('focal')}
            title="选择典型焦距或连续微调焦距 f"
            style={{
              minHeight: 40,
              width: 108,
              padding: '0 6px',
              borderRadius: 8,
              border: openMenu === 'focal' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
              background: openMenu === 'focal' ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.88)',
              color: '#f8fafc',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              textAlign: 'center',
              whiteSpace: 'nowrap',
              touchAction: 'manipulation',
            }}
          >
            f={state.focalLengthCm.toFixed(1)}cm ▴
          </button>
          {openMenu === 'focal' && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 8px)',
                right: 0,
                minWidth: 196,
                background: 'rgba(15, 23, 42, 0.97)',
                border: '1px solid rgba(56, 189, 248, 0.48)',
                borderRadius: 10,
                padding: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                zIndex: 40,
                boxShadow: '0 12px 32px rgba(0,0,0,0.58)',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  paddingBottom: 6,
                  marginBottom: 2,
                  borderBottom: '1px solid rgba(148,163,184,0.2)',
                  fontSize: 15,
                  color: '#bae6fd',
                }}
              >
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                  连续微调：f = {state.focalLengthCm.toFixed(1)} cm
                </span>
                <input
                  type="range"
                  aria-label="焦距 f (cm)"
                  min={BENCH_FOCAL_MIN_CM}
                  max={BENCH_FOCAL_MAX_CM}
                  step={BENCH_FOCAL_STEP_CM}
                  value={state.focalLengthCm}
                  onChange={(e) => dispatch({ type: 'SET_FOCAL_LENGTH', focalLengthCm: Number(e.target.value) })}
                  style={{ width: '100%', touchAction: 'pan-x' }}
                />
              </label>
              {TYPICAL_FOCAL_LENGTHS_CM.map((fVal) => (
                <button
                  key={fVal}
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'SET_FOCAL_LENGTH', focalLengthCm: fVal });
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border:
                      Math.abs(state.focalLengthCm - fVal) < 0.08
                        ? '1px solid #38bdf8'
                        : '1px solid transparent',
                    background:
                      Math.abs(state.focalLengthCm - fVal) < 0.08
                        ? 'rgba(56,189,248,0.24)'
                        : 'transparent',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    textAlign: 'left',
                  }}
                >
                  f = {fVal} cm{fVal === 10 ? '（标准）' : ''}
                </button>
              ))}
            </div>
          )}
        </div>

        <label
          title={
            derived.isCollimatedInfiniteU
              ? '平行光模式下物距为无穷远 (u = ∞)，切回普通光源后可调'
              : '输入精确物距 u（cm），回车确认；日常可直接拖动3D舞台中的物体'
          }
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            fontSize: 15,
            whiteSpace: 'nowrap',
            opacity: derived.isCollimatedInfiniteU ? 0.72 : 1,
          }}
        >
          <span>物距 u</span>
          <input
            type="number"
            disabled={derived.isCollimatedInfiniteU}
            aria-label="精确物距 (cm)"
            title={
              derived.isCollimatedInfiniteU
                ? '平行光模式下物距为无穷远 (u = ∞)'
                : '输入精确物距 (cm)，回车确认'
            }
            min={
              state.reversibilitySplitView
                ? derived.splitMinRealU
                : state.occluderMode !== 0 && derived.effectiveOccXCm < -0.05 && !state.collimatedParallel
                  ? Number(Math.max(MIN_OBJECT_DISTANCE_CM, -derived.effectiveOccXCm + 1.5).toFixed(1))
                  : MIN_OBJECT_DISTANCE_CM
            }
            max={
              state.reversibilitySplitView
                ? MAX_OBJECT_DISTANCE_CM
                : Math.max(MIN_OBJECT_DISTANCE_CM, Number((state.lensXCm - BENCH_SAFE_MIN_X_CM).toFixed(1)))
            }
            step={0.1}
            value={uDraft ?? String(Number(state.objectDistanceCm.toFixed(2)))}
            onChange={(e) => {
              cancelUDraftRef.current = false;
              onChangeUDraft(e.target.value);
            }}
            onBlur={() => {
              if (cancelUDraftRef.current) {
                cancelUDraftRef.current = false;
                onChangeUDraft(null);
                return;
              }
              if (uDraft === null) return;
              const trimmed = uDraft.trim();
              onChangeUDraft(null);
              if (trimmed === '') return;
              const parsed = Number(trimmed);
              if (!Number.isFinite(parsed)) return;
              const minAllowed = state.reversibilitySplitView
                ? derived.splitMinRealU
                : state.occluderMode !== 0 && derived.effectiveOccXCm < -0.05 && !state.collimatedParallel
                  ? Math.max(MIN_OBJECT_DISTANCE_CM, -derived.effectiveOccXCm + 1.5)
                  : MIN_OBJECT_DISTANCE_CM;
              const maxAllowed = state.reversibilitySplitView
                ? MAX_OBJECT_DISTANCE_CM
                : Math.max(minAllowed, state.lensXCm - BENCH_SAFE_MIN_X_CM);
              const clamped = Number(Math.max(minAllowed, Math.min(maxAllowed, parsed)).toFixed(2));
              dispatch({ type: 'SET_OBJECT_DISTANCE', objectDistanceCm: clamped });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                cancelUDraftRef.current = false;
                (e.currentTarget as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                cancelUDraftRef.current = true;
                onChangeUDraft(null);
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            style={{
              width: 64,
              height: 38,
              padding: '0 6px',
              borderRadius: 6,
              border: '1px solid rgba(56, 189, 248, 0.45)',
              background: 'rgba(15, 23, 42, 0.85)',
              color: '#f8fafc',
              fontSize: 15,
              fontVariantNumeric: 'tabular-nums',
              textAlign: 'right',
            }}
          />
          <span style={{ color: '#cbd5e1', fontSize: 15 }}>cm</span>
        </label>
      </div>
    </>
  );
}
