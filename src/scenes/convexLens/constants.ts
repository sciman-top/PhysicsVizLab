import type { CSSProperties } from 'react';
import type { RayDisplayLevel, SourceKind } from '../../domain/optics/presets';
import type { SphereConjugateStateId } from '../../domain/optics/thinLens3d';
import type { NezhaPoseId } from '../../render/optics/modeB3dImage';

export const SPHERE_SHORT_LABELS: Record<SphereConjugateStateId, string> = {
  1: '扁椭球',
  2: '严格球面',
  3: '长椭球',
  4: '右抛物面',
  5: '双叶双曲面',
  6: '左抛物面',
  7: '焦内虚椭球',
};

export const BAR_DIVIDER_STYLE: CSSProperties = {
  width: 1,
  height: 24,
  background: 'rgba(148, 163, 184, 0.3)',
  flexShrink: 0,
};

export const DROPUP_PANEL_STYLE: CSSProperties = {
  position: 'absolute',
  bottom: 'calc(100% + 8px)',
  left: 0,
  minWidth: 164,
  background: 'rgba(15, 23, 42, 0.97)',
  border: '1px solid rgba(56, 189, 248, 0.48)',
  borderRadius: 10,
  padding: 6,
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  zIndex: 30,
  boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
};

export const RAY_LEVEL_LABELS: Record<RayDisplayLevel, string> = {
  0: '关闭光路',
  1: '两条特殊光线',
  2: '三条特殊光线',
  3: '体积光锥',
  4: '特殊光线 + 光锥',
};

export const TYPICAL_FOCAL_LENGTHS_CM = [5, 8, 10, 12, 15, 20] as const;
export const MODE_B_TYPICAL_FOCAL_LENGTHS_CM = [1.7, 5, 8, 10, 12, 15, 20] as const;

export const SOURCE_LABELS: Record<SourceKind, string> = {
  'f-led': 'F-LED 灯板',
  candle: '蜡烛',
  'uniform-disk': '均匀背光屏',
};

/**
 * Default classroom framing for "眼观实像" (Eye Viewing Convex Lens):
 *   f = 10 cm, u = 20 cm (F-LED near left edge, real image S' at +20 cm),
 *   eye initially at x = 44 cm (near open-stage right edge, clearly viewing inverted real image),
 *   so the teacher smoothly drags the eye LEFT toward the convex lens during demonstration.
 */
export const EYE_VIEW_DEFAULT_F_CM = 10;
export const EYE_VIEW_DEFAULT_U_CM = 20;
export const EYE_VIEW_DEFAULT_EYE_X_CM = 44;
export const EYE_VIEW_DEFAULT_GLASSES_F_CM = -16.7;

export const NEZHA_POSE_META: Record<
  NezhaPoseId,
  { label: string; badge: string; tip: string }
> = {
  stance: {
    label: '踩轮立枪',
    badge: '起势基准',
    tip: '风火轮+红缨枪+混天绫全装配基准站姿，清晰对照物像关系',
  },
  thrust: {
    label: '弓步直刺',
    badge: '纵深 / 跨焦面',
    tip: '红缨枪沿主光轴直刺透镜：实像枪尖跑最远端，纵向拉长 m² 倍',
  },
  crane: {
    label: '金鸡独立',
    badge: '上下倒 + 左右换',
    tip: '右腿高抬、左掌擎天、右斜架枪：一眼验证实像 180° 中心倒置',
  },
  flourish: {
    label: '旋身舞枪',
    badge: '动像反向 / 同向',
    tip: '点击“演武”播放 360° 旋身舞枪：实像区反向舞动，虚像区（u < f）同向舞动',
  },
};
