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
        collimatedParallel={false}
        showConclusion
        {...over}
      />,
    ),
  );

describe('RegimeStatusBadge — concise rule sentence and magnification', () => {
  it('RSB-01: default lesson state (u = 25, f = 10) names the rule and reports magnification without redundant u/v or screen-offset text', () => {
    const t = render();
    expect(t).toContain('u > 2f · 倒立 缩小 实像 · 照相机');
    expect(t).toContain('放大率 |m|=0.67');
    expect(t).not.toContain('物距');
    expect(t).not.toContain('像距');
    expect(t).not.toContain('光屏');
  });

  it('RSB-02: hiding the conclusion keeps only magnification (or returns empty when u = f)', () => {
    const t = render({ showConclusion: false });
    expect(t).not.toContain('倒立');
    expect(t).toContain('放大率 |m|=0.67');
    expect(render({ paraxial: at(10, 10), showConclusion: false })).toBe('');
  });

  it('RSB-03: the other rows of the rule table', () => {
    expect(render({ paraxial: at(10, 20) })).toContain('u = 2f · 倒立 等大 实像');
    expect(render({ paraxial: at(10, 15) })).toContain('f < u < 2f · 倒立 放大 实像 · 投影仪');
    const none = render({ paraxial: at(10, 10) });
    expect(none).toContain('u = f · 不成像');
    expect(none).not.toContain('放大率');
    const virtual = render({ paraxial: at(10, 6) });
    expect(virtual).toContain('u < f · 正立 放大 虚像 · 放大镜');
    expect(virtual).toContain('放大率 |m|=2.50');
  });

  it('RSB-04: collimated light shows concise focal convergence sentence without stale virtual state', () => {
    const t = render({ paraxial: at(10, 6), collimatedParallel: true });
    expect(t).toContain('平行光（物在无穷远）· 会聚于焦点 F′');
    expect(t).not.toContain('虚像');
    expect(t).not.toContain('放大率');
  });

  it('RSB-05: badge participates in flex column flow without hardcoded absolute top offset', () => {
    const html = renderToString(
      <RegimeStatusBadge
        paraxial={at(10, 12)}
        collimatedParallel={false}
        showConclusion
      />,
    );
    expect(html).not.toContain('position:absolute');
    expect(html).not.toContain('top:64px');
  });

  it('RSB-06: point-bulb source explains converging (u > f), parallel (u = f), and bent-inward diverging (u < f) beams', () => {
    expect(render({ paraxial: at(10, 20), sourceKind: 'point-bulb' })).toContain(
      'u = 2f · 出射光线会聚于主光轴（并非平行光）',
    );
    expect(render({ paraxial: at(10, 10), sourceKind: 'point-bulb' })).toContain(
      'u = f · 出射光线平行于主光轴',
    );
    expect(render({ paraxial: at(10, 6), sourceKind: 'point-bulb' })).toContain(
      'u < f · 出射光线仍发散，但向主光轴偏折（会聚作用）',
    );
    expect(render({ paraxial: at(10, 20), sourceKind: 'point-bulb', sourceOffsetYCm: 2 })).toContain(
      'u = 2f · 点光源成实像',
    );
  });

  it('RSB-07: silhouette ray mode describes 1-shape screen imaging instead of the primary light source', () => {
    const t = render({
      paraxial: at(10, 25),
      sourceKind: 'f-led',
      silhouetteParaxial: at(10, 15),
    });
    expect(t).toContain('1字屏剪影 · f < u < 2f · 倒立 放大 实像');
    expect(t).toContain('放大率 |m|=2.00');
    expect(t).not.toContain('照相机');
    expect(t).not.toContain('0.67');
  });
});
