import { computeLensPlaneOpenFraction } from '../../domain/optics/apertureIntegration';
import {
  DEFAULT_LENS_RADIUS_CM,
  type OcclusionPresetId,
  type ScreenMaterialKind,
  type SourceKind,
} from '../../domain/optics/presets';
import type { ParaxialImageSolution } from '../../domain/optics/thinLens3d';
import type { FLedAlignmentMode } from '../../render/ConvexLensCanvas';
import type { GpuOccluderMode } from '../../render/optics/screenApertureShader';
import { BAR_DIVIDER_STYLE, DROPUP_PANEL_STYLE, SOURCE_LABELS } from './constants';

export type ModeADropupId = 'source' | 'screen' | 'occluder' | null;

export interface ModeAControlBarProps {
  sourceKind: SourceKind;
  collimatedParallel: boolean;
  sourceAlign: FLedAlignmentMode;
  screenMaterial: ScreenMaterialKind;
  screenRemoved: boolean;
  paraxial: ParaxialImageSolution;
  activeOccPreset: OcclusionPresetId | null;
  occluderMode: GpuOccluderMode;
  openMenu: ModeADropupId;
  onToggleMenu: (menu: Exclude<ModeADropupId, null>) => void;
  onCloseMenu: () => void;
  onSelectSource: (kind: SourceKind) => void;
  onSelectCollimatedParallel: () => void;
  onChangeSourceAlign: (align: FLedAlignmentMode) => void;
  onChangeScreenMaterial: (mat: ScreenMaterialKind) => void;
  onToggleScreenRemoved: () => void;
  onViewVirtualEye: () => void;
  onToggleOcclusionPreset: (id: OcclusionPresetId) => void;
  onClearOcclusion: () => void;
}

const OCC_LABELS: Record<OcclusionPresetId, string> = {
  A: '半遮挡',
  A2: '残缺遮挡',
  B1: '1字黑影',
  B2: '右侧软阴影',
  // B3: the same "1" aperture lit by collimated light (object at infinity), so the plate casts a defocused shadow.
  B3: '平行光黑影',
};

const OCC_SHORT_TRIGGER: Record<OcclusionPresetId, string> = {
  A: '遮挡板',
  A2: '遮挡板',
  B1: '1字影',
  B2: '右阴影',
  B3: '平行影',
};

const SOURCE_SHORT_TRIGGER: Record<SourceKind, string> = {
  'f-led': 'F灯板',
  candle: '蜡烛',
  'uniform-disk': '背光屏',
};

/** Context-sensitive bottom-bar equipment groups for 凸透镜成像 (Mode A). */
export function ModeAControlBarGroups(props: ModeAControlBarProps) {
  const {
    sourceKind,
    collimatedParallel,
    sourceAlign,
    screenMaterial,
    screenRemoved,
    paraxial,
    activeOccPreset,
    occluderMode,
    openMenu,
    onToggleMenu,
    onCloseMenu,
    onSelectSource,
    onSelectCollimatedParallel,
    onChangeSourceAlign,
    onChangeScreenMaterial,
    onToggleScreenRemoved,
    onViewVirtualEye,
    onToggleOcclusionPreset,
    onClearOcclusion,
  } = props;

  const occActiveKey =
    occluderMode !== 0 &&
    (activeOccPreset === 'A' ||
      activeOccPreset === 'A2' ||
      activeOccPreset === 'B1' ||
      activeOccPreset === 'B2' ||
      activeOccPreset === 'B3')
      ? activeOccPreset === 'A2'
        ? 'A'
        : activeOccPreset
      : null;

  return (
    <>
      <div style={BAR_DIVIDER_STYLE} aria-hidden="true" />
      {/* 光源 */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'source'}
          onClick={() => onToggleMenu('source')}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border: openMenu === 'source' ? '1px solid #f59e0b' : '1px solid rgba(245,158,11,0.45)',
            background: openMenu === 'source' ? 'rgba(245,158,11,0.28)' : 'rgba(245,158,11,0.14)',
            color: '#fef3c7',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          光源：{collimatedParallel ? '平行光' : SOURCE_SHORT_TRIGGER[sourceKind]} ▴
        </button>
        {openMenu === 'source' && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 184, borderColor: 'rgba(245,158,11,0.5)' }}>
            {(['f-led', 'candle', 'uniform-disk'] as const).map((sk) => {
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
          </div>
        )}
      </div>

      {/* 光屏：默认未安装时仅显示“光屏”按钮，点击即装上光屏；装上后显示材质下拉与“取下光屏” */}
      {!screenRemoved && (
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            aria-expanded={openMenu === 'screen'}
            onClick={() => onToggleMenu('screen')}
            style={{
              minHeight: 40,
              padding: '0 11px',
              borderRadius: 8,
              border: openMenu === 'screen' ? '1px solid #10b981' : '1px solid rgba(16,185,129,0.45)',
              background: openMenu === 'screen' ? 'rgba(16,185,129,0.28)' : 'rgba(16,185,129,0.14)',
              color: '#d1fae5',
              cursor: 'pointer',
              fontSize: 15,
              fontWeight: 600,
              whiteSpace: 'nowrap',
            }}
          >
            {screenMaterial === 'black-matte' ? '黑屏' : screenMaterial === 'white-matte' ? '白屏' : '磨砂屏'} ▴
          </button>
          {openMenu === 'screen' && (
            <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 188, borderColor: 'rgba(16,185,129,0.5)' }}>
              {(
                [
                  ['black-matte', '黑底哑光屏（高对比）'],
                  ['white-matte', '白色哑光屏（真实实验）'],
                  ['frosted-glass', '磨砂玻璃屏'],
                ] as const
              ).map(([mat, lbl]) => {
                const active = screenMaterial === mat;
                return (
                  <button
                    key={mat}
                    type="button"
                    onClick={() => {
                      onChangeScreenMaterial(mat);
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
      )}

      <button
        type="button"
        onClick={onToggleScreenRemoved}
        style={{
          minHeight: 40,
          padding: '0 11px',
          borderRadius: 8,
          border: screenRemoved ? '1px solid rgba(16,185,129,0.55)' : '1px solid rgba(148,163,184,0.38)',
          background: screenRemoved ? 'rgba(16,185,129,0.18)' : 'rgba(30,41,59,0.78)',
          color: screenRemoved ? '#d1fae5' : '#f8fafc',
          cursor: 'pointer',
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        {screenRemoved ? '光屏' : '取下光屏'}
      </button>

      <button
        type="button"
        disabled={paraxial.imageType !== 'virtual'}
        onClick={onViewVirtualEye}
        title={paraxial.imageType === 'virtual' ? '切换至像侧透过透镜观察放大虚像' : '仅当 u < f 成虚像时可用'}
        style={{
          minHeight: 40,
          padding: '0 11px',
          borderRadius: 8,
          border: paraxial.imageType === 'virtual' ? '1px solid #c084fc' : '1px solid rgba(148,163,184,0.26)',
          background: paraxial.imageType === 'virtual' ? 'rgba(168,85,247,0.28)' : 'rgba(30,41,59,0.45)',
          color: paraxial.imageType === 'virtual' ? '#f3e8ff' : '#94a3b8',
          cursor: paraxial.imageType === 'virtual' ? 'pointer' : 'not-allowed',
          opacity: paraxial.imageType === 'virtual' ? 1 : 0.55,
          fontSize: 15,
          fontWeight: 600,
          whiteSpace: 'nowrap',
        }}
      >
        观虚像
      </button>

      {/* 遮挡 */}
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          aria-expanded={openMenu === 'occluder'}
          onClick={() => onToggleMenu('occluder')}
          style={{
            minHeight: 40,
            padding: '0 11px',
            borderRadius: 8,
            border:
              occActiveKey !== null || openMenu === 'occluder'
                ? '1px solid #f43f5e'
                : '1px solid rgba(148,163,184,0.38)',
            background:
              occActiveKey !== null || openMenu === 'occluder'
                ? 'rgba(244,63,94,0.24)'
                : 'rgba(30,41,59,0.78)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: 15,
            fontWeight: 600,
            whiteSpace: 'nowrap',
          }}
        >
          {occActiveKey ? OCC_SHORT_TRIGGER[occActiveKey] : '遮挡'} ▴
        </button>
        {openMenu === 'occluder' && (
          <div style={{ ...DROPUP_PANEL_STYLE, minWidth: 146, borderColor: 'rgba(244,63,94,0.5)' }}>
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
            {(['A', 'B1', 'B2', 'B3'] as const).map((pid) => {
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
