import { describe, expect, it } from 'vitest';
import {
  evaluatePupilAperturePixel,
  isPlanarBoxOverlappingLensAperture,
  solveEyeAccommodationForLensView,
} from './pupilRayTrace';

describe('pupilRayTrace — unified first-principles thin-lens & Wang Yaoqiang secondary imaging', () => {
  const f = 10;
  const R = 5.0;

  it('Fig. 1 oblique real-image view: sharp inverted candle flame projects collinearly onto principal axis', () => {
    // u = 25, f = 10 -> v = 16.667, m = -0.667. Camera at (65, 0, 10).
    // Line from C(65, 0, 10) through real image S'(16.667, 0, 0) hits lens plane x = 0 at:
    //   zeta = 10 * (-16.667 / (65 - 16.667)) = -3.448 cm (inside R = 5 cm right rim!)
    const cam: [number, number, number] = [65, 0, 10];
    const zetaAxis = 10 * (-16.6667 / (65 - 16.6667));
    expect(Math.abs(zetaAxis)).toBeLessThan(R);

    // Sample slightly below optical axis on the lens disk (eta = -0.8) -> must map to upper candle flame (y > 0, inverted!)
    const hit = evaluatePupilAperturePixel({
      cameraPos: cam,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 25,
      candleBottomYCm: -2.2,
      etaCm: -0.8,
      zetaCm: zetaAxis,
    });
    expect(hit.radiance).toBeGreaterThan(0.5);
    expect(hit.sourcePlaneSpreadYCm).toBeLessThan(1e-4); // 100% razor-sharp beyond 10 cm near point
    expect(hit.meanSourceHitYCm).not.toBeNull();
    expect(hit.meanSourceHitYCm!).toBeGreaterThan(0.3); // inverted!
  });

  it('Collimated parallel light: Maxwellian full-lens glare at F, sharp focal spot beyond F, dark outside cone, sharp 1-shape silhouette', () => {
    // 1. Eye right at focus F (10, 0, 0): ENTIRE lens aperture floods brightly!
    for (const [eta, zeta] of [
      [0, 0],
      [2.8, 0],
      [-2.8, 1.5],
    ] as const) {
      const atF = evaluatePupilAperturePixel({
        cameraPos: [10, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: f,
        lensRadiusCm: R,
        sourceKind: 'uniform-disk',
        objectDistanceCm: 40,
        collimatedParallel: true,
        etaCm: eta,
        zetaCm: zeta,
      });
      expect(atF.radiance).toBeGreaterThan(0.4);
    }

    // 2. Eye at focus F with left-side half-card occluding y >= 0: upper lens dark, lower lens bright!
    const topBlocked = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      collimatedParallel: true,
      occluderMode: 1,
      occluderXCm: -8,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 10,
      etaCm: 2.5,
      zetaCm: 0,
    });
    const botOpen = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      collimatedParallel: true,
      occluderMode: 1,
      occluderXCm: -8,
      occluderOffsetYCm: 0,
      occluderCardSizeCm: 10,
      etaCm: -2.5,
      zetaCm: 0,
    });
    expect(topBlocked.radiance).toBe(0);
    expect(botOpen.radiance).toBeGreaterThan(0.4);

    // 3. Eye beyond F inside diverging cone (30, 0, 0): center spot bright, far rim dark
    const beyondCenter = evaluatePupilAperturePixel({
      cameraPos: [30, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      collimatedParallel: true,
      etaCm: 0,
      zetaCm: 0,
    });
    const beyondRim = evaluatePupilAperturePixel({
      cameraPos: [30, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      collimatedParallel: true,
      etaCm: 3.5,
      zetaCm: 0,
    });
    expect(beyondCenter.radiance).toBeGreaterThan(0.4);
    expect(beyondRim.radiance).toBe(0);

    // 4. Eye outside diverging cone (30, 0, 15): completely dark
    const outsideCone = evaluatePupilAperturePixel({
      cameraPos: [30, 0, 15],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      collimatedParallel: true,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(outsideCone.radiance).toBe(0);
  });

  it('Real-image blind zone (D == v): floods entire lens aperture brightly instead of blacking out', () => {
    // f = 10, u = 20 -> v = 20. Eye at (20, 0, 0) for candle, point-bulb, uniform-disk, and centered F-LED.
    for (const sourceKind of ['candle', 'point-bulb', 'uniform-disk', 'f-led'] as const) {
      const sourceOffsetYCm = sourceKind === 'f-led' ? -1.775 : 0;
      const center = evaluatePupilAperturePixel({
        cameraPos: [20, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: f,
        lensRadiusCm: R,
        sourceKind,
        objectDistanceCm: 20,
        sourceOffsetYCm,
        candleBottomYCm: -2.2,
        etaCm: 0,
        zetaCm: 0,
      });
      const offCenter = evaluatePupilAperturePixel({
        cameraPos: [20, 0, 0],
        lensXCm: 0,
        lensOffsetYCm: 0,
        focalLengthCm: f,
        lensRadiusCm: R,
        sourceKind,
        objectDistanceCm: 20,
        sourceOffsetYCm,
        candleBottomYCm: -2.2,
        etaCm: 2.5,
        zetaCm: -1.8,
      });
      expect(center.radiance, `${sourceKind} center`).toBeGreaterThan(0.25);
      expect(offCenter.radiance, `${sourceKind} off-center flood`).toBeGreaterThan(0.25);
    }
  });

  it('Reproduces Wang Yaoqiang Figs. 6, 7, 8, 9 (virtual sharp, near-F mild blur, Fig.8 strong upright blur, Fig.9 concave-glasses sharp restoration)', () => {
    // Fig. 6: u = 8 < f = 10 -> virtual image sharp upright
    const fig6 = evaluatePupilAperturePixel({
      cameraPos: [16, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 8,
      candleBottomYCm: -2.2,
      etaCm: 0.6,
      zetaCm: 0,
    });
    expect(fig6.sourcePlaneSpreadYCm).toBeLessThan(1e-4);
    expect(fig6.meanSourceHitYCm!).toBeGreaterThan(0); // upright!

    // u = f = 10: parallel exit beam -> razor-sharp upright magnified
    const atFocal = evaluatePupilAperturePixel({
      cameraPos: [25, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 10,
      candleBottomYCm: -2.2,
      etaCm: 1.5,
      zetaCm: 0,
    });
    expect(atFocal.sourcePlaneSpreadYCm).toBeLessThan(1e-4);
    expect(atFocal.meanSourceHitYCm!).toBeGreaterThan(0); // upright!

    // Fig. 7: u = 12 -> v = 60, eye at 6 cm (left of S', large |u_e| = 54) -> upright, mild defocus
    const fig7 = evaluatePupilAperturePixel({
      cameraPos: [6, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 12,
      candleBottomYCm: -2.2,
      etaCm: 0.5,
      zetaCm: 0,
    });
    expect(fig7.meanSourceHitYCm!).toBeGreaterThan(0); // upright!

    // Fig. 8: u = 20 -> v = 20, eye at 10 cm (left of S', small |u_e| = 10) -> upright, strong defocus
    const fig8 = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 20,
      candleBottomYCm: -2.2,
      etaCm: 0.5,
      zetaCm: 0,
    });
    expect(fig8.meanSourceHitYCm!).toBeGreaterThan(0); // upright!
    expect(fig8.sourcePlaneSpreadYCm).toBeGreaterThan(fig7.sourcePlaneSpreadYCm * 3.5);

    // Fig. 9: exact same Fig. 8 setup + concave myopia glasses f_g = -11.63 cm at x_g = 8.37 cm -> sharp upright!
    const fig9 = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 20,
      candleBottomYCm: -2.2,
      glassesEnabled: true,
      glassesXCm: 8.37,
      glassesFocalCm: -11.63,
      etaCm: 0.5,
      zetaCm: 0,
    });
    expect(fig9.sourcePlaneSpreadYCm).toBeLessThan(0.005); // dramatically sharpened!
    expect(fig9.sourcePlaneSpreadYCm).toBeLessThan(fig8.sourcePlaneSpreadYCm * 0.05);
  });

  it('Multi-depth scene (backlight u=40 + 1-shape screen u_occ=20): independent per-depth defocus on occluder vs source', () => {
    // Backlight real image at v_src = 13.33 cm; 1-shape screen silhouette real image at v_occ = 20 cm.
    // 1. Eye at D = 36 cm (16 cm behind v_occ >= 10 cm near point): 1-shape screen sharply focused!
    const farEye = evaluatePupilAperturePixel({
      cameraPos: [36, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -20,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(farEye.occluderPlaneSpreadYCm).not.toBeNull();
    expect(farEye.occluderPlaneSpreadYCm!).toBeLessThan(1e-4);

    // 2. Eye at D = 25 cm (only 5 cm behind v_occ < 10 cm near point, even though 11.7 cm behind v_src):
    //    1-shape screen MUST be defocused (non-zero spread), unlike single-depth source-only blur!
    const nearPointEye = evaluatePupilAperturePixel({
      cameraPos: [25, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -20,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(nearPointEye.occluderPlaneSpreadYCm!).toBeGreaterThan(0.05);

    // 3. Eye at D = 20 cm (right at v_occ): strong defocus spread on 1-shape screen!
    const atOccImage = evaluatePupilAperturePixel({
      cameraPos: [20, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -20,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(atOccImage.occluderPlaneSpreadYCm!).toBeGreaterThan(nearPointEye.occluderPlaneSpreadYCm! * 1.5);

    // 4. F-LED / candle + 1-shape screen contrast: preferOccluderFocus toggles sharp focus cleanly
    //    between the F-LED real-image plane v_src (16.67 cm) and the 1-shape silhouette plane v_occ (30 cm).
    //    At C=(45,0,0), zeta=3.6 cm refracts to zOcc = 3.6 * (1 - 15*(1/10 - 1/45)) = -0.60 cm (open circular window).
    const focusOnFLed = evaluatePupilAperturePixel({
      cameraPos: [45, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'f-led',
      objectDistanceCm: 25,
      sourceOffsetYCm: -1.775,
      occluderMode: 2,
      occluderXCm: -15,
      preferOccluderFocus: false,
      etaCm: 0,
      zetaCm: 3.6,
    });
    const focusOnSilhouetteOpen = evaluatePupilAperturePixel({
      cameraPos: [45, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'f-led',
      objectDistanceCm: 25,
      sourceOffsetYCm: -1.775,
      occluderMode: 2,
      occluderXCm: -15,
      preferOccluderFocus: true,
      etaCm: 0,
      zetaCm: 3.6,
    });
    const focusOnSilhouetteStem = evaluatePupilAperturePixel({
      cameraPos: [45, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'f-led',
      objectDistanceCm: 25,
      sourceOffsetYCm: -1.775,
      occluderMode: 2,
      occluderXCm: -15,
      preferOccluderFocus: true,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(focusOnFLed.sourcePlaneSpreadYCm).toBeLessThan(1e-4);
    expect(focusOnFLed.occluderPlaneSpreadYCm!).toBeGreaterThan(0.025);
    expect(focusOnSilhouetteOpen.occluderPlaneSpreadYCm!).toBeLessThan(1e-4);
    expect(focusOnSilhouetteOpen.sourcePlaneSpreadYCm).toBeGreaterThan(0.1);
    expect(focusOnSilhouetteStem.occluderBlockFraction).toBe(1);
  });

  it('Uses true 3D eye-to-image distance for 10 cm near point (zero oblique-angle false blur)', () => {
    // u = 2.5, f = 10 -> virtual image at v = -3.333 cm.
    // Camera at (3.5, 0, 9): axial dx = 6.833 < 10, but true 3D distance = hypot(6.833, 9) = 11.30 cm >= 10 cm -> SHARP!
    const acc = solveEyeAccommodationForLensView({
      cameraPos: [3.5, 0, 9],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 2.5,
    });
    expect(acc.active).toBe(true);
    expect(acc.eyeFocusDist3DCm).toBeGreaterThan(10);

    const pixel = evaluatePupilAperturePixel({
      cameraPos: [3.5, 0, 9],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 2.5,
      candleBottomYCm: -2.2,
      etaCm: 0,
      zetaCm: 4.0,
    });
    expect(pixel.sourcePlaneSpreadYCm).toBeLessThan(1e-4);
  });

  it('Deactivates analytic aperture cleanly when observing from object side (-X)', () => {
    const acc = solveEyeAccommodationForLensView({
      cameraPos: [-30, 0, 5],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'candle',
      objectDistanceCm: 20,
    });
    expect(acc.active).toBe(false);
  });

  it('isPlanarBoxOverlappingLensAperture detects partial rim overlap and excludes off-side aerial boxes', () => {
    // Camera at (40, 0, 20), lens at x=0 (R=5).
    // Aerial box at x=20, y in [-2, 2], z in [-1, 1]: center projects to z = 20 - 2*20 = -20 (outside R=5) -> false!
    expect(
      isPlanarBoxOverlappingLensAperture({
        cameraPos: [40, 0, 20],
        worldXCm: 20,
        yMinCm: -2,
        yMaxCm: 2,
        zMinCm: -1,
        zMaxCm: 1,
        lensXCm: 0,
        lensOffsetYCm: 0,
        lensRadiusCm: 5,
      }),
    ).toBe(false);

    // Tall box centered at x=20, y in [2.5, 6.5], z in [-0.5, 0.5] seen from (40, 0, 0):
    // Bottom y=2.5 projects to y = 5.0 (outside 4.9), whereas y=2.0 projects to y = 4.0 (inside 4.9) -> true!
    expect(
      isPlanarBoxOverlappingLensAperture({
        cameraPos: [40, 0, 0],
        worldXCm: 20,
        yMinCm: 2.0,
        yMaxCm: 6.5,
        zMinCm: -0.5,
        zMaxCm: 0.5,
        lensXCm: 0,
        lensOffsetYCm: 0,
        lensRadiusCm: 5,
      }),
    ).toBe(true);
  });

  it('Collimated parallel light + 1-shape screen: focused spot obeys occluder cone beyond F, Maxwellian "1" silhouette at F', () => {
    // 1. Beyond F at C = (45, 0, 3.5): focal sightline hits lens at zeta_F = -10 * 3.5 / 35 = -1.0 cm (inside open window!)
    const beyondFOpen = evaluatePupilAperturePixel({
      cameraPos: [45, 0, 3.5],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      collimatedParallel: true,
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -15,
      etaCm: 0,
      zetaCm: -1.0,
    });
    expect(beyondFOpen.radiance).toBeGreaterThan(0.5);

    // 2. Beyond F at C = (45, 0, 0): focal sightline hits lens at zeta_F = 0 (blocked by "1" vertical stem!)
    const beyondFStemBlocked = evaluatePupilAperturePixel({
      cameraPos: [45, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      collimatedParallel: true,
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -15,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(beyondFStemBlocked.radiance).toBe(0);
    expect(beyondFStemBlocked.occluderBlockFraction).toBeGreaterThan(0.9);

    // 3. Maxwellian view right at F (C = (10, 0, 0)): open window glows bright, "1" stem is cleanly cut out!
    const atFOpenWindow = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      collimatedParallel: true,
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -15,
      etaCm: 0,
      zetaCm: -1.2,
    });
    const atFOneStem = evaluatePupilAperturePixel({
      cameraPos: [10, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      collimatedParallel: true,
      objectDistanceCm: 40,
      occluderMode: 2,
      occluderXCm: -15,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(atFOpenWindow.radiance).toBeGreaterThan(0.4);
    expect(atFOneStem.radiance).toBe(0);
  });

  it('Backlit 1-shape screen inside focal length (u_occ=6 < f=10): sharp upright magnified virtual silhouette through lens', () => {
    // 1-shape screen at x_occ = -6 cm -> virtual silhouette at v_occ = -15 cm with m_occ = +2.5x (upright!).
    // Eye at C = (30, 0, 0): line of sight from eye through lens point (0, eta, zeta) intersects the virtual
    // image plane x = -15 at (Y_virt, Z_virt) = (1.5 * eta, 1.5 * zeta), mapping to 1-shape coords
    // (y_occ, z_occ) = (Y_virt / 2.5, Z_virt / 2.5) = (0.6 * eta, 0.6 * zeta).
    const base = {
      cameraPos: [30, 0, 0] as const,
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: f,
      lensRadiusCm: R,
      sourceKind: 'uniform-disk' as const,
      objectDistanceCm: 25,
      occluderMode: 2 as const,
      occluderXCm: -6,
    };

    const acc = solveEyeAccommodationForLensView(base);
    expect(acc.primaryTargetImageXCm).toBeCloseTo(-15, 3);
    expect(acc.invAxialFocusDist).toBeCloseTo(1 / 45, 5);

    // 1. Center vertical stem (eta=0, zeta=0 -> y_occ=0, z_occ=0): sharply blocked by "1" stem
    const onStem = evaluatePupilAperturePixel({ ...base, etaCm: 0, zetaCm: 0 });
    expect(onStem.occluderPlaneSpreadYCm!).toBeLessThan(1e-4);
    expect(onStem.radiance).toBe(0);

    // 2. Open circular window to the left/right of stem (eta=0, zeta=-2.0 -> z_occ=-1.2 inside r=2.65): bright!
    const inOpenWindow = evaluatePupilAperturePixel({ ...base, etaCm: 0, zetaCm: -2.0 });
    expect(inOpenWindow.occluderPlaneSpreadYCm!).toBeLessThan(1e-4);
    expect(inOpenWindow.radiance).toBeGreaterThan(0.8);

    // 3. Upright orientation check: diagonal serif sits at y_occ ~ +1.35, z_occ ~ +0.60 -> (eta=+2.25, zeta=+1.0)
    //    is blocked by the upright serif, whereas the inverted counterpart (eta=-2.25, zeta=-1.0) is open & bright!
    const onUprightSerif = evaluatePupilAperturePixel({ ...base, etaCm: 2.25, zetaCm: 1.0 });
    const atInvertedMirror = evaluatePupilAperturePixel({ ...base, etaCm: -2.25, zetaCm: -1.0 });
    expect(onUprightSerif.radiance).toBe(0);
    expect(atInvertedMirror.radiance).toBeGreaterThan(0.8);
  });

  it('PRT-12: oblique grazing view near real-image plane (dxToTarget -> 0+) never blows up invAxialFocusDist or blacks out lens', () => {
    // f=10, u=20 -> real image at v=20. Oblique camera at [20.1, 10, 10] has dxToTarget=0.1 but dist3D=14.14.
    const accRight = solveEyeAccommodationForLensView({
      cameraPos: [20.1, 10, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: 5,
      sourceKind: 'f-led',
      objectDistanceCm: 20,
    });
    expect(accRight.active).toBe(true);
    // Must stay bounded and smoothly approach 0 as dx -> 0+ instead of exploding to 10 cm^-1
    expect(accRight.invAxialFocusDist).toBeLessThan(0.1);

    // Must remain continuous across x = v = 20 without aperture blackout
    const sample = evaluatePupilAperturePixel({
      cameraPos: [20.1, 10, 10],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: 5,
      sourceKind: 'f-led',
      objectDistanceCm: 20,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(sample.lensPassFraction).toBeGreaterThan(0.9);
  });

  it('PRT-13: collimated parallel beam with glasses and eye-side occluder (xG < occX < cx) stay physically consistent', () => {
    const acc = solveEyeAccommodationForLensView({
      cameraPos: [30, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: 5,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 20,
      collimatedParallel: true,
      glassesEnabled: true,
      glassesXCm: 20,
      glassesFocalCm: -16.7,
    });
    expect(acc.active).toBe(true);
    expect(acc.activeGlassesPowerInvCm).toBeCloseTo(-1 / 16.7, 5);
    expect(acc.invAxialFocusDist).toBeGreaterThan(0);
    expect(acc.invAxialFocusDist).toBeLessThanOrEqual(0.1);

    // Eye-side occluder at occX = 25 (strictly between glasses xG=20 and eye cx=30) must use post-glasses ray segment
    const px = evaluatePupilAperturePixel({
      cameraPos: [30, 0, 0],
      lensXCm: 0,
      lensOffsetYCm: 0,
      focalLengthCm: 10,
      lensRadiusCm: 5,
      sourceKind: 'uniform-disk',
      objectDistanceCm: 20,
      collimatedParallel: true,
      glassesEnabled: true,
      glassesXCm: 20,
      glassesFocalCm: -16.7,
      occluderMode: 2,
      occluderXCm: 25,
      etaCm: 0,
      zetaCm: 0,
    });
    expect(px.lensPassFraction).toBeGreaterThan(0.9);
    expect(px.occluderBlockFraction).toBeGreaterThan(0.5);
  });
});
