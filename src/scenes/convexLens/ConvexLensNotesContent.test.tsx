import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import {
  CONVEX_LENS_NOTES_TITLES,
  ConvexLensNotesContent,
  ThickLensNotesContent,
  type ConvexLensLabTabId,
} from './ConvexLensNotesContent';

const ALL_TABS: readonly ConvexLensLabTabId[] = [
  'mode-a',
  'eye-single',
  'eye-view',
  'mode-b',
];

const toPlainText = (html: string) =>
  html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

describe('ConvexLensNotesContent — per-tab principle notes & animation guides', () => {
  it('CLN-01: provides a distinct title and animation guide for all four convex-lens tabs', () => {
    const titles = ALL_TABS.map((tab) => CONVEX_LENS_NOTES_TITLES[tab]);
    expect(new Set(titles).size).toBe(4);

    const rendered = ALL_TABS.map((tab) =>
      toPlainText(renderToString(<ConvexLensNotesContent activeTab={tab} />)),
    );
    expect(new Set(rendered).size).toBe(4);

    for (const content of rendered) {
      expect(content).toContain('结合动画这样理解');
      expect(content).toContain('模型与科学边界');
    }
  });

  it('CLN-02: mode-a covers imaging rules, reversibility, occlusion blind zone and 1-shaped shadow', () => {
    const text = toPlainText(renderToString(<ConvexLensNotesContent activeTab="mode-a" />));
    expect(text).toContain('一焦分虚实');
    expect(text).toContain('成虚像时物近像近像变小');
    expect(text).toContain('光路可逆');
    expect(text).toContain('盲区');
    expect(text).toContain('1字屏');
    expect(text).toContain('空中像');
    expect(text).not.toContain('空中示意像');
    expect(text).not.toContain('匹兹伐曲面');
  });

  it('CLN-03: eye-single covers accommodation, myopia/hyperopia/presbyopia correction and telescope extension', () => {
    const text = toPlainText(renderToString(<ConvexLensNotesContent activeTab="eye-single" />));
    expect(text).toContain('睫状体');
    expect(text).toContain('近视眼');
    expect(text).toContain('远视眼');
    expect(text).toContain('老花眼');
    expect(text).toContain('凹透镜');
    expect(text).toContain('凸透镜');
    expect(text).toContain('望远镜');
    expect(text).not.toContain('双叶双曲面');
  });

  it('CLN-04: eye-view covers secondary imaging, virtual object, parallel rays at F and concave-lens clarification', () => {
    const text = toPlainText(renderToString(<ConvexLensNotesContent activeTab="eye-view" />));
    expect(text).toContain('二次成像');
    expect(text).toContain('虚物');
    expect(text).toContain('老花镜');
    expect(text).toContain('典型情景');
    expect(text).not.toContain('球差');
  });

  it('CLN-05: mode-b covers projective deformation, m^2 axial magnification, conic sections and 7 sphere states', () => {
    const text = toPlainText(renderToString(<ConvexLensNotesContent activeTab="mode-b" />));
    expect(text).toContain('轴向（纵深）放大率');
    expect(text).toContain('像的最高点并不是原圆最高点的像');
    expect(text).toContain('扁椭球');
    expect(text).toContain('双叶双曲面');
    expect(text).toContain('薄饼');
    expect(text).toContain('正方体');
    expect(text).not.toContain('桶形畸变');
  });

  it('CLN-06: thick-lens notes cover Snell law, all six aberrations, glass materials and aperture stop distortion', () => {
    const text = toPlainText(renderToString(<ThickLensNotesContent />));
    expect(text).toContain('斯涅尔折射定律');
    expect(text).toContain('球差');
    expect(text).toContain('色差');
    expect(text).toContain('彗差');
    expect(text).toContain('像散');
    expect(text).toContain('场曲');
    expect(text).toContain('桶形畸变');
    expect(text).toContain('枕形畸变');
    expect(text).toContain('N-BK7');
    expect(text).toContain('N-SF11');
  });
});
