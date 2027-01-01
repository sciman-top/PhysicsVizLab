import { describe, expect, it } from 'vitest';
import { buildDirectPresetUrl } from './LessonNotesModal';

describe('buildDirectPresetUrl', () => {
  it('builds safe file:// standalone and web links without null origins and preserves light theme', () => {
    const standalone = buildDirectPresetUrl({
      href: 'file:///D:/PhysicsVizLab/%E7%94%B5%E5%AD%A6/%E6%BB%91%E5%8A%A8%E5%8F%98%E9%98%BB%E5%99%A8.html#embed=1',
      isStandalone: true,
      sceneId: 'rheostat',
      query: 'mode=path&conn=BC&p=0.25',
      theme: 'classroom-light',
    });
    expect(standalone.url).toBe(
      'file:///D:/PhysicsVizLab/%E7%94%B5%E5%AD%A6/%E6%BB%91%E5%8A%A8%E5%8F%98%E9%98%BB%E5%99%A8.html?mode=path&conn=BC&p=0.25&theme=classroom-light',
    );
    expect(standalone.query).toBe('mode=path&conn=BC&p=0.25&theme=classroom-light');
    expect(standalone.preview).toBe('?mode=path&conn=BC&p=0.25&theme=classroom-light');

    const webFile = buildDirectPresetUrl({
      href: 'file:///D:/PhysicsVizLab/dist/index.html#scene=joule',
      isStandalone: false,
      sceneId: 'joule',
      query: 'I=3&R=4',
      theme: 'dark',
    });
    expect(webFile.url).toBe('file:///D:/PhysicsVizLab/dist/index.html#scene=joule&I=3&R=4');
    expect(webFile.preview).toBe('#scene=joule&I=3&R=4');
    expect(webFile.url.startsWith('null/')).toBe(false);
  });
});
