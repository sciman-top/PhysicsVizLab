import { computeLensPlaneOpenFraction } from '../../domain/optics/apertureIntegration';
import {
  DEFAULT_LENS_RADIUS_CM,
  type OcclusionPresetId,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import type { FLedAlignmentMode } from '../../render/ConvexLensCanvas';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import { BAR_DIVIDER_STYLE, DROPUP_PANEL_STYLE, SOURCE_LABELS } from './constants';

export type ModeADropupId = 'source' | 'screen' | 'occluder' | null;

export interface ModeAControlBarProps {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  sourceAlign: FLedAlignmentMode;
  waxHeightCm?: number;
  onChangeWaxHeightCm?: (h: number) => void;
  onAlignAllCenters: () => void;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  activeOccPreset: OcclusionPresetId | null;
  occluderMode: GpuOccluderMode;
  openMenu: ModeADropupId;
  onToggleMenu: (menu: Exclude<ModeADropupId, null>) => void;
  onCloseMenu: () => void;
  onSelectSource: (kind: SourceKind) => void;
  onSelectCollimatedParallel: () => void;
  onChangeSourceAlign: (align: FLedAlignmentMode) => void;
  onSelectScreenMaterial: (mat: ScreenMaterialKind) => void;
  onRemoveScreen: () => void;
  onToggleOcclusionPreset: (id: OcclusionPresetId) => void;
  onClearOcclusion: () => void;
}

const OCC_LABELS: Record<OcclusionPresetId, string> = {
  A: '挡板',
  A2: '残缺遮挡',
  B1: '1字黑影',
  B2: '右侧软阴影',
  // B3: the same "1" aperture lit by collimated light (object at infinity), so the plate casts a defocused shadow.
  B3: '平行光黑影',
};

const OCC_SHORT_TRIGGER: Record<OcclusionPresetId, string> = {
  A: '遮挡板',
  A2: '残缺像',
  B1: '1字影',
  B2: '右阴影',
  B3: '平行影',
};

const SOURCE_SHORT_TRIGGER: Record<SourceKind, string> = {
  'f-led': 'F灯板',
  candle: '蜡烛',
  'point-bulb': '小灯泡',
  'uniform-disk': '背光屏',
};

const SCREEN_SHORT_TRIGGER: Record<ScreenMaterialKind, string> = {
  'black-matte': '黑屏',
  'white-matte': '白屏',
  'frosted-glass': '磨砂屏',
};

/** Context-sensitive bottom-bar equipment group for 凸透镜成像 (Mode A): 光源 · 光屏 · 遮挡. */
export function ModeAControlBarGroups(props: ModeAControlBarProps) {
  const {
    sourceKind,
    collimatedParallel,
    sourceAlign,
    waxHeightCm,
    onChangeWaxHeightCm,
    onAlignAllCenters,
    screenMaterial,
    screenRemoved,
    activeOccPreset,
    occluderMode,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    onSelectSource,
    onSelectCollimatedParallel,
    onChangeSourceAlign,
    onSelectScreenMaterial,
    onRemoveScreen,
    onToggleOcclusionPreset,
    onClearOcclusion,
  } = props;

  const occActiveKey: OcclusionPresetId | null =
    occluderMode !== 0 &&
    (activeOccPreset === 'A' ||
      activeOccPreset === 'B1' ||
      activeOccPreset === 'B2' ||
      activeOccPreset === 'B3')
      ? activeOccPreset
      : occluderMode !== 0 && activeOccPreset === 'A2'
        ? 'A'
        : null;

  return (
    <>
      {/* 光源 */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'source'}
          onClick={() => onToggleMenu('source')}
          style={{
            minHeight: 40,
            minWidth: 122,
            padding: '0 11px',
            borderRadius: 8,
            border: openMenu === 'source' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.42)',
            background: openMenu === 'source' ? 'rgba(56,189,248,0.24)' : 'rgba(30,41,59,0.88)',
            color: openMenu === 'source' ? '#e0f2fe' : '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          光源：{collimatedParallel ? '平行光' : SOURCE_SHORT_TRIGGER[sourceKind]} ▴
        </button>
        {openMenu === 'source' && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 204, borderColor: 'rgba(245,158,11,0.5)' }}>
            <div style={{ fontSize: 12, color: '#94a3b8', padding: '2px 8px 0', fontWeight: 600 }}>
              成像物体
            </div>
            {(['f-led', 'candle'] as const).map((sk) => {
              const active = sourceKind === sk && !collimatedParallel;
              return (
                <button
                  key={sk}
                  type="button"
                  onClick={() => {
                    onSelectSource(sk);
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid #f59e0b' : '1px solid transparent',
                    background: active ? 'rgba(245,158,11,0.24)' : 'transparent',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {SOURCE_LABELS[sk]}
                </button>
              );
            })}
            <div
              style={{
                borderTop: '1px solid rgba(148,163,184,0.2)',
                marginTop: 2,
                paddingTop: 4,
                fontSize: 12,
                color: '#94a3b8',
                paddingLeft: 8,
                fontWeight: 600,
              }}
            >
              光束与背光
            </div>
            {(['point-bulb', 'uniform-disk'] as const).map((sk) => {
              const active = sourceKind === sk && !collimatedParallel;
              const disabled = sk === 'point-bulb' && occluderMode === 2;
              return (
                <button
                  key={sk}
                  type="button"
                  disabled={disabled}
                  title={disabled ? '1字屏模式下小灯泡已禁用' : undefined}
                  onClick={() => {
                    if (disabled) return;
                    onSelectSource(sk);
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid #f59e0b' : '1px solid transparent',
                    background: active ? 'rgba(245,158,11,0.24)' : 'transparent',
                    color: disabled ? '#64748b' : '#f8fafc',
                    opacity: disabled ? 0.45 : 1,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {SOURCE_LABELS[sk]}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                onSelectCollimatedParallel();
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: collimatedParallel ? '1px solid #38bdf8' : '1px solid transparent',
                background: collimatedParallel ? 'rgba(56,189,248,0.24)' : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: collimatedParallel ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              平行光源
            </button>
            {(sourceKind === 'f-led' || sourceKind === 'candle') && !collimatedParallel && (
              <div
                style={{
                  display: 'flex',
                  gap: 5,
                  marginTop: 4,
                  paddingTop: 6,
                  borderTop: '1px solid rgba(148,163,184,0.2)',
                }}
              >
                <button
                  type="button"
                  aria-pressed={sourceAlign === 'above-axis'}
                  onClick={() => onChangeSourceAlign('above-axis')}
                  style={{
                    flex: 1,
                    minHeight: 38,
                    borderRadius: 7,
                    border: sourceAlign === 'above-axis' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                    background: sourceAlign === 'above-axis' ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  轴上方
                </button>
                <button
                  type="button"
                  aria-pressed={sourceAlign === 'center-axis'}
                  onClick={() => onChangeSourceAlign('center-axis')}
                  style={{
                    flex: 1,
                    minHeight: 38,
                    borderRadius: 7,
                    border: sourceAlign === 'center-axis' ? '1px solid #38bdf8' : '1px solid rgba(148,163,184,0.28)',
                    background: sourceAlign === 'center-axis' ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.75)',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    whiteSpace: 'nowrap',
                  }}
                >
                  居中
                </button>
              </div>
            )}
            {sourceKind === 'candle' && !collimatedParallel && waxHeightCm !== undefined && onChangeWaxHeightCm && (
              <label
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: '1px solid rgba(148,163,184,0.2)',
                  fontSize: 14,
                  color: '#fde68a',
                }}
              >
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                  蜡烛燃短（蜡长 {waxHeightCm.toFixed(1)} cm）
                </span>
                <input
                  type="range"
                  min={2.0}
                  max={5.0}
                  step={0.2}
                  value={waxHeightCm}
                  onChange={(e) => onChangeWaxHeightCm(Number(e.target.value))}
                  style={{ width: '100%', touchAction: 'pan-x' }}
                />
              </label>
            )}
            <button
              type="button"
              onClick={() => {
                onAlignAllCenters();
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                marginTop: 4,
                padding: '4px 10px',
                borderRadius: 7,
                border: '1px solid rgba(56,189,248,0.35)',
                background: 'rgba(30,41,59,0.82)',
                color: '#bae6fd',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: 600,
                textAlign: 'center',
                whiteSpace: 'nowrap',
              }}
            >
              一键共轴对齐
            </button>
          </div>
        )}
      </div>

      {/* 光屏：固定宽度下拉二合一（无光屏 / 黑屏 / 白屏 / 磨砂屏），彻底消除装拆屏整行横跳 */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'screen'}
          aria-pressed={!screenRemoved}
          data-testid="mode-a-screen-trigger"
          onClick={() => onToggleMenu('screen')}
          style={{
            minHeight: 40,
            minWidth: 120,
            padding: '0 11px',
            borderRadius: 8,
            border:
              openMenu === 'screen' || !screenRemoved
                ? '1px solid #10b981'
                : '1px solid rgba(148,163,184,0.42)',
            background:
              openMenu === 'screen' || !screenRemoved
                ? 'rgba(16,185,129,0.2)'
                : 'rgba(30,41,59,0.88)',
            color: !screenRemoved ? '#d1fae5' : '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          光屏：{screenRemoved ? '无' : SCREEN_SHORT_TRIGGER[screenMaterial]} ▴
        </button>
        {openMenu === 'screen' && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 200, borderColor: 'rgba(16,185,129,0.5)' }}>
            <button
              type="button"
              onClick={() => {
                onRemoveScreen();
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: screenRemoved ? '1px solid #94a3b8' : '1px solid transparent',
                background: screenRemoved ? 'rgba(148,163,184,0.22)' : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: screenRemoved ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              取下光屏（无屏）
            </button>
            {(
              [
                ['black-matte', '黑底哑光屏（高对比）'],
                ['white-matte', '白色哑光屏（真实实验）'],
                ['frosted-glass', '磨砂玻璃屏（透射）'],
              ] as const
            ).map(([mat, lbl]) => {
              const active = !screenRemoved && screenMaterial === mat;
              return (
                <button
                  key={mat}
                  type="button"
                  onClick={() => {
                    onSelectScreenMaterial(mat);
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid #10b981' : '1px solid transparent',
                    background: active ? 'rgba(16,185,129,0.24)' : 'transparent',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {lbl}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 遮挡 */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'occluder'}
          onClick={() => onToggleMenu('occluder')}
          style={{
            minHeight: 40,
            minWidth: 96,
            padding: '0 11px',
            borderRadius: 8,
            border:
              occActiveKey !== null || openMenu === 'occluder'
                ? '1px solid #f43f5e'
                : '1px solid rgba(148,163,184,0.42)',
            background:
              occActiveKey !== null || openMenu === 'occluder'
                ? 'rgba(244,63,94,0.24)'
                : 'rgba(30,41,59,0.88)',
            color: '#f1f5f9',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {occActiveKey ? OCC_SHORT_TRIGGER[occActiveKey] : '遮挡'} ▴
        </button>
        {openMenu === 'occluder' && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 162, borderColor: 'rgba(244,63,94,0.5)' }}>
            <button
              type="button"
              onClick={() => {
                onClearOcclusion();
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: occluderMode === 0 ? '1px solid #94a3b8' : '1px solid transparent',
                background: occluderMode === 0 ? 'rgba(148,163,184,0.22)' : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              无遮挡
            </button>
            <button
              type="button"
              title="紧贴透镜演示半遮挡变暗，拖离透镜观察残缺像与盲区"
              onClick={() => {
                onToggleOcclusionPreset('A');
                onCloseMenu();
              }}
              style={{
                minHeight: 38,
                padding: '4px 10px',
                borderRadius: 7,
                border: occActiveKey === 'A' ? '1px solid #f43f5e' : '1px solid transparent',
                background: occActiveKey === 'A' ? 'rgba(244,63,94,0.24)' : 'transparent',
                color: '#f8fafc',
                cursor: 'pointer',
                fontSize: 15,
                fontWeight: occActiveKey === 'A' ? 700 : 500,
                textAlign: 'left',
                whiteSpace: 'nowrap',
              }}
            >
              {OCC_LABELS.A}
            </button>
            <div
              style={{
                borderTop: '1px solid rgba(148,163,184,0.2)',
                marginTop: 2,
                paddingTop: 4,
                fontSize: 12,
                color: '#94a3b8',
                paddingLeft: 8,
                fontWeight: 600,
              }}
            >
              1字屏黑影对比
            </div>
            {(['B1', 'B2', 'B3'] as const).map((pid) => {
              const active = occActiveKey === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    onToggleOcclusionPreset(pid);
                    onCloseMenu();
                  }}
                  style={{
                    minHeight: 38,
                    padding: '4px 10px',
                    borderRadius: 7,
                    border: active ? '1px solid #f43f5e' : '1px solid transparent',
                    background: active ? 'rgba(244,63,94,0.24)' : 'transparent',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: active ? 700 : 500,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {OCC_LABELS[pid]}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
    </>
  );
}

/** Compact contextual top-right pill shown ONLY while a movable occlusion card is active (mode 1). */
export function ModeAOccluderPill(props: {
  occluderXCm: number;
  occluderOffsetYCm: number;
  objectDistanceCm: number;
  showBlindZone: boolean;
  onChangeOccluderOffsetY: (y: number) => void;
  onChangeOccluderX: (x: number) => void;
  onToggleShowBlindZone: () => void;
  onClearOcclusion: () => void;
}) {
  const {
    occluderXCm,
    occluderOffsetYCm,
    objectDistanceCm,
    showBlindZone,
    onChangeOccluderOffsetY,
    onChangeOccluderX,
    onToggleShowBlindZone,
    onClearOcclusion,
  } = props;

  // Same lens-plane truth as the screen shader and the spatial-image overlay (domain function).
  const blockedFrac =
    1 -
    computeLensPlaneOpenFraction(DEFAULT_LENS_RADIUS_CM, {
      kind: 'half-lens-top',
      xCm: 0,
      cutEdgeYCm: occluderOffsetYCm,
    });
  const blockedPct = Math.round(blockedFrac * 100);
  const minCardX = Number(Math.min(0, -objectDistanceCm + 1.5).toFixed(1));
  const cardX = Math.max(minCardX, Math.min(0, occluderXCm));
  const isAtLensPlane = Math.abs(cardX) <= 0.1;

  return (
    <div
      style={{
        position: 'absolute',
        top: 18,
        right: 22,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        width: 276,
        padding: '10px 12px',
        borderRadius: 12,
        background: 'rgba(15, 23, 42, 0.88)',
        border: '1px solid rgba(244, 63, 94, 0.45)',
        backdropFilter: 'blur(8px)',
        zIndex: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 15, color: '#fda4af' }}>挡板调节</strong>
        <button
          type="button"
          onClick={onClearOcclusion}
          style={{
            minHeight: 38,
            padding: '0 10px',
            borderRadius: 6,
            border: '1px solid rgba(148,163,184,0.35)',
            background: 'rgba(30,41,59,0.8)',
            color: '#e2e8f0',
            cursor: 'pointer',
            fontSize: 15,
          }}
        >
          撤除
        </button>
      </div>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, color: '#fed7aa' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>
          {isAtLensPlane
            ? `透镜遮挡 ${blockedPct}%`
            : `下沿高度 ${occluderOffsetYCm >= 0 ? '+' : ''}${occluderOffsetYCm.toFixed(1)} cm`}
        </span>
        <input
          type="range"
          min={-3.8}
          max={4.0}
          step={0.1}
          value={occluderOffsetYCm}
          onChange={(e) => onChangeOccluderOffsetY(Number(e.target.value))}
          style={{ width: 122, touchAction: 'pan-x', direction: 'rtl' }}
        />
      </label>
      <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 15, color: '#e9d5ff' }}>
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>位置 {cardX.toFixed(1)} cm</span>
        <input
          type="range"
          min={minCardX}
          max={0}
          step={0.5}
          value={cardX}
          onChange={(e) => onChangeOccluderX(Number(e.target.value))}
          style={{ width: 124, touchAction: 'pan-x' }}
        />
      </label>
      <button
        type="button"
        aria-pressed={showBlindZone}
        onClick={onToggleShowBlindZone}
        style={{
          minHeight: 38,
          borderRadius: 8,
          border: showBlindZone ? '1px solid #c084fc' : '1px solid rgba(148,163,184,0.28)',
          background: showBlindZone ? 'rgba(192,132,252,0.22)' : 'rgba(30,41,59,0.75)',
          color: '#f3e8ff',
          cursor: 'pointer',
          fontSize: 15,
        }}
      >
        盲区边界：{showBlindZone ? '开' : '关'}
      </button>
    </div>
  );
}
