import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { solveThinLensParaxial } from '../../domain/optics/thinLens3d';
import { RegimeStatusBadge } from './RegimeStatusBadge';

const at = (f: number, u: number) => solveThinLensParaxial(f, u);
/** Visible text of an SSR string: drop React markers and tags, then undo HTML escaping (&gt; → >). */
const text = (html: string) =>
  html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
const render = (over: Partial<Parameters<typeof RegimeStatusBadge>[0]> = {}) =>
  text(
    renderToString(
      <RegimeStatusBadge
        paraxial={at(10, 25)}
        screenDistanceCm={16.5}
        screenRemoved={false}
        collimatedParallel={false}
        showConclusion
        belowWarning={false}
        {...over}
      />,
    ),
  );

describe('RegimeStatusBadge — rule sentence, readings and focus state', () => {
  it('RSB-01: default lesson state (u = 25, f = 10, screen 16.5 cm) names the rule and reports a sharp image', () => {
    const t = render();
    expect(t).toContain('u > 2f · 倒立 缩小 实像 · 照相机');
    // v = 25·10/15 = 16.67, |m| = 0.67; the screen is 0.17 cm off the image plane (CoC 0.08 cm ≤ 0.3 cm).
    expect(t).toContain('物距 u=25.0cm · 像距 v=16.7cm · 放大率 |m|=0.67');
    expect(t).toContain('光屏在像面 · 像清晰');
  });

  it('RSB-02: a displaced screen is reported with its offset instead of a false "sharp"', () => {
    const t = render({ screenDistanceCm: 20 });
    // |20 − 16.67| = 3.33 cm; CoC = 8·|1 − 20/16.67| = 1.6 cm.
    expect(t).toContain('光屏偏离像面 3.3cm · 像模糊');
    expect(t).not.toContain('像清晰');
  });

  it('RSB-03: the rule sentence follows the "显示像" switch while the readings stay', () => {
    const t = render({ showConclusion: false });
    expect(t).not.toContain('倒立');
    expect(t).toContain('像距 v=16.7cm');
  });

  it('RSB-04: the other rows of the rule table', () => {
    expect(render({ paraxial: at(10, 20), screenDistanceCm: 20 })).toContain('u = 2f · 倒立 等大 实像');
    expect(render({ paraxial: at(10, 15), screenDistanceCm: 30 })).toContain('f < u < 2f · 倒立 放大 实像 · 投影仪');
    const none = render({ paraxial: at(10, 10), screenDistanceCm: 20 });
    expect(none).toContain('u = f · 不成像');
    expect(none).toContain('物距 u=f=10.0cm · v → ∞');
    expect(none).toContain('光屏上只有光斑');
    const virtual = render({ paraxial: at(10, 6), screenDistanceCm: 20 });
    expect(virtual).toContain('u < f · 正立 放大 虚像 · 放大镜');
    expect(virtual).toContain('像距 v=15.0cm（物像同侧） · 放大率 |m|=2.50');
    expect(virtual).toContain('光屏接收不到虚像');
  });

  it('RSB-05: collimated light converges at the focal point', () => {
    const t = render({ collimatedParallel: true, screenDistanceCm: 10 });
    expect(t).toContain('平行光（物在无穷远）· 会聚于焦点 F′');
    expect(t).toContain('v=f=10.0cm');
    expect(t).toContain('光屏在像面 · 像清晰');
  });

  it('RSB-06: no focus line without a screen, none beyond the bench, and the badge drops below the warning', () => {
    expect(render({ screenRemoved: true })).not.toContain('光屏');
    const far = render({ paraxial: at(10, 12), screenDistanceCm: 55, belowWarning: true });
    expect(far).not.toContain('光屏偏离');
    expect(far).toContain('像距 v=60.0cm');
    const html = renderToString(
      <RegimeStatusBadge
        paraxial={at(10, 12)}
        screenDistanceCm={55}
        screenRemoved={false}
        collimatedParallel={false}
        showConclusion
        belowWarning
      />,
    );
    expect(html).toContain('top:64px');
  });
});
