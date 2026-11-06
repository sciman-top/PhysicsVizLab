// 命名缓动纯函数库（docs/05 G3：插值与缓动显式化）。
// 约定：输入任意实数会被夹到 [0,1]，输出 [0,1]，f(0)=0、f(1)=1，单调不减。
// 用法：镜头/关键帧参数中显式写 easing 名，禁止隐式依赖默认实现。

export const EASING_NAMES = [
  'linear',
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeOutCubic',
  'easeInOutCubic',
] as const;

export type EasingName = (typeof EASING_NAMES)[number];

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export function ease(name: EasingName, t: number): number {
  const p = clamp01(t);
  switch (name) {
    case 'linear':
      return p;
    case 'easeInQuad':
      return p * p;
    case 'easeOutQuad':
      return 1 - (1 - p) * (1 - p);
    case 'easeInOutQuad':
      return p < 0.5 ? 2 * p * p : 1 - 2 * (1 - p) * (1 - p);
    case 'easeOutCubic':
      return 1 - (1 - p) ** 3;
    case 'easeInOutCubic':
      return p < 0.5 ? 4 * p * p * p : 1 - ((-2 * p + 2) ** 3) / 2;
  }
}
