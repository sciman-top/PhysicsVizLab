import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  EYE_VIEWING_LENS_PRESETS,
  evaluateEyeViewingConvexLens,
} from '../../domain/optics/humanEyeEngine';
import { EYE_VIEW_DEFAULT_GLASSES_F_CM } from './constants';
import { EyeViewingControlBarSlice, EyeViewingPerceptionCard } from './EyeViewingPanels';

describe('EyeViewingPerceptionCard sharpness-to-blur rendering', () => {
  it('verifies all 8 EYE_VIEWING_LENS_PRESETS: sharp presets render zero blur, defocused presets blur on outer <svg>, blind preset renders soft unresolvable circle', () => {
    for (const preset of EYE_VIEWING_LENS_PRESETS) {
      const res = evaluateEyeViewingConvexLens({
        lensFocalLengthCm: preset.lensFocalLengthCm,
        objectDistanceCm: preset.objectDistanceCm,
        eyeXCm: preset.eyeXCm,
        glassesFocalLengthCm: preset.glassesEnabled ? preset.glassesFocalCm : null,
      });
      const html = renderToStaticMarkup(
        <EyeViewingPerceptionCard
          result={res}
          lensFocalLengthCm={preset.lensFocalLengthCm}
          eyeXCm={preset.eyeXCm}
          glassesEnabled={preset.glassesEnabled}
          glassesFocalCm={preset.glassesFocalCm}
        />,
      );

      // Never attach blur filter to inner scaled <g>
      expect(html, preset.id).not.toMatch(/<g[^>]*filter:blur/);

      if (res.isImageUnresolvable || res.perceivedOrientation === 'none') {
        expect(html, preset.id).toMatch(/<circle[^>]*filter:blur\([0-9.]+px\)/);
      } else if (res.eyeResult.isSharpFocus || res.perceivedSharpnessPct >= 100) {
        expect(html, preset.id).not.toMatch(/<(svg|g|circle)[^>]*filter:blur\(/);
      } else {
        expect(html, preset.id).toMatch(/<svg[^>]*filter:blur\([0-9.]+px\)/);
      }
    }
  });

  it('keeps sharp preset blur strictly 0 and defocused blur strictly monotone with retinalBlurRadiusCm', () => {
    const clear = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 10,
      eyeXCm: 24,
      glassesFocalLengthCm: null,
    });
    const mildBlur = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 12,
      eyeXCm: 6, // fig7-near-f-clear: slight residual defocus
      glassesFocalLengthCm: null,
    });
    const strongBlur = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 10, // fig8-blurry-upright: strong defocus
      glassesFocalLengthCm: null,
    });

    expect(clear.perceivedSharpnessPct).toBe(100);
    expect(mildBlur.eyeResult.retinalBlurRadiusCm).toBeLessThan(strongBlur.eyeResult.retinalBlurRadiusCm);

    const extractBlur = (html: string) => {
      const m = html.match(/<svg[^>]*filter:blur\(([0-9.]+)px\)/);
      return m ? Number(m[1]) : 0;
    };
    const bClear = extractBlur(renderToStaticMarkup(<EyeViewingPerceptionCard result={clear} />));
    const bMild = extractBlur(renderToStaticMarkup(<EyeViewingPerceptionCard result={mildBlur} />));
    const bStrong = extractBlur(renderToStaticMarkup(<EyeViewingPerceptionCard result={strongBlur} />));

    expect(bClear).toBe(0);
    expect(bMild).toBeGreaterThan(0);
    expect(bStrong).toBeGreaterThan(bMild);
  });

  it('renders exact 600-degree label and slider alignment for default concave glasses focal length', () => {
    const res = evaluateEyeViewingConvexLens({
      lensFocalLengthCm: 10,
      objectDistanceCm: 20,
      eyeXCm: 44,
      glassesFocalLengthCm: EYE_VIEW_DEFAULT_GLASSES_F_CM,
    });
    const html = renderToStaticMarkup(
      <EyeViewingControlBarSlice
        eyeViewSourceKind="f-led"
        eyeViewGlassesEnabled
        eyeViewGlassesFocalCm={EYE_VIEW_DEFAULT_GLASSES_F_CM}
        eyeViewingResult={res}
        onChangeSourceKind={() => {}}
        onChangeGlassesEnabled={() => {}}
        onChangeGlassesFocalCm={() => {}}
      />,
    );
    expect(html).toContain('凹 600 度');
    expect(html).toContain('value="600"');
    expect(html).not.toContain('599 度');
  });
});
