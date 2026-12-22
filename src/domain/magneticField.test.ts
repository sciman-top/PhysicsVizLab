import { describe, expect, it } from 'vitest';
import {
  BAR_MAGNET_SPEC,
  EARTH_SPEC,
  HORSESHOE_MAGNET_SPEC,
  WMM2025_DEFAULT,
  computeWmmDipoleState,
  evaluateHorizontalMagneticField,
  evaluateMagneticField,
  evaluateProbeMagneticField,
  generateSceneFieldLines,
  geoLatLonToUnitVec,
  isInsideMagnetBody,
  parseWmmCoffText,
  type MagneticSceneId,
  type Vec3,
  type WmmDipoleState,
} from './magneticField';
import { WMM2025_COEFFS, evaluateWmm2025Geodetic, findWmm2025DipPoles } from './wmm2025';

function relativeDivergence(scene: MagneticSceneId, p: Vec3, dipole?: WmmDipoleState, h = 0.01): number {
  const b0 = evaluateMagneticField(scene, p, dipole);
  const mag = Math.hypot(b0.x, b0.y, b0.z);
  const dBx = (evaluateMagneticField(scene, { x: p.x + h, y: p.y, z: p.z }, dipole).x
    - evaluateMagneticField(scene, { x: p.x - h, y: p.y, z: p.z }, dipole).x) / (2 * h);
  const dBy = (evaluateMagneticField(scene, { x: p.x, y: p.y + h, z: p.z }, dipole).y
    - evaluateMagneticField(scene, { x: p.x, y: p.y - h, z: p.z }, dipole).y) / (2 * h);
  const dBz = (evaluateMagneticField(scene, { x: p.x, y: p.y, z: p.z + h }, dipole).z
    - evaluateMagneticField(scene, { x: p.x, y: p.y, z: p.z - h }, dipole).z) / (2 * h);
  return Math.abs(dBx + dBy + dBz) * h / Math.max(1e-9, mag);
}

describe('magneticField physics kernel', () => {
  it('bar magnet: external field exits N (-X) to S (+X), internal field closes S -> N', () => {
    // Outside right of N pole along axis (-X): points away from N (-X)
    const bOutsideN = evaluateMagneticField('bar', { x: -2.4, y: 0, z: 0 });
    expect(bOutsideN.x).toBeLessThan(0);

    // Outside right of S pole along axis (+X): points into S (-X)
    const bOutsideS = evaluateMagneticField('bar', { x: 2.4, y: 0, z: 0 });
    expect(bOutsideS.x).toBeLessThan(0);

    // Outside above center (x=0, y=1.4): points from N (-X) toward S (+X), so Bx > 0
    const bAbove = evaluateMagneticField('bar', { x: 0, y: 1.4, z: 0 });
    expect(bAbove.x).toBeGreaterThan(0);
    expect(Math.abs(bAbove.y)).toBeLessThan(Math.abs(bAbove.x) * 0.1);

    // Inside center of bar magnet (0, 0, 0): points S -> N (-X), completing closed loop
    const bInside = evaluateMagneticField('bar', { x: 0, y: 0, z: 0 });
    expect(bInside.x).toBeLessThan(0);
    expect(isInsideMagnetBody('bar', { x: 0, y: 0, z: 0 })).toBe(true);
    expect(isInsideMagnetBody('bar', { x: BAR_MAGNET_SPEC.halfLength + 0.2, y: 0, z: 0 })).toBe(false);
  });

  it('horseshoe magnet: air gap field points N (+Y) -> S (-Y) nearly uniformly', () => {
    const midGap = evaluateMagneticField('horseshoe', { x: -0.6, y: 0, z: 0 });
    expect(midGap.y).toBeLessThan(0);
    expect(Math.abs(midGap.x)).toBeLessThan(Math.abs(midGap.y) * 0.35);

    // Inside curved bend (x = bendCenterX + armY, y = 0): internal field flows upward S -> N (+Y)
    const insideBend = evaluateMagneticField('horseshoe', {
      x: HORSESHOE_MAGNET_SPEC.bendCenterX + HORSESHOE_MAGNET_SPEC.armY,
      y: 0,
      z: 0,
    });
    expect(insideBend.y).toBeGreaterThan(0);
    expect(isInsideMagnetBody('horseshoe', {
      x: HORSESHOE_MAGNET_SPEC.bendCenterX + HORSESHOE_MAGNET_SPEC.armY,
      y: 0,
      z: 0,
    })).toBe(true);
  });

  it('WMM2025 geomagnetic dipole: matches NOAA 2025.0 pole (~80.8N, 72.8W) and tilts west from China view', () => {
    const state = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    expect(state.northPoleLatDeg).toBeCloseTo(80.79, 1);
    expect(state.northPoleLonDeg).toBeCloseTo(-72.76, 1);
    expect(state.tiltDeg).toBeCloseTo(9.21, 1);

    // Secular variation in 2026-12-22 moves dipole smoothly
    const state2026 = computeWmmDipoleState(new Date('2026-12-22T12:00:00Z'), WMM2025_DEFAULT);
    expect(state2026.decimalYear).toBeGreaterThan(2026.9);
    expect(state2026.tiltDeg).toBeGreaterThan(8.5);
    expect(state2026.tiltDeg).toBeLessThan(10.0);

    // External field at magnetic equator points northward (from Magnetic N near geo South to Magnetic S near geo North)
    const bEq = evaluateMagneticField('earth', { x: 2.0, y: 0, z: 0 }, state);
    expect(bEq.y).toBeGreaterThan(0);

    // From China viewing longitude (92E, 24N), camera right vector is (-sin(lon), 0, -cos(lon)).
    // Geomagnetic North Pole (72.8W) must project to negative camera-right (LEFT / WEST of geo North Pole).
    const lonRad = (92 * Math.PI) / 180;
    const camRight = { x: -Math.sin(lonRad), y: 0, z: -Math.cos(lonRad) };
    const proj =
      state.northAxisUnit.x * camRight.x
      + state.northAxisUnit.y * camRight.y
      + state.northAxisUnit.z * camRight.z;
    expect(proj).toBeLessThan(-0.02);
  });

  it('parses standard WMM.COF text cleanly and rejects invalid input', () => {
    const sample = [
      '   2025.0            WMM-2025        11/13/2024',
      '  1  0  -29351.8       0.0       12.0        0.0',
      '  1  1   -1410.8    4545.4        9.7      -21.5',
    ].join('\n');
    const parsed = parseWmmCoffText(sample);
    expect(parsed).toEqual(WMM2025_DEFAULT);
    expect(parseWmmCoffText('garbage')).toBeNull();
  });

  it('generates valid 3D field lines with section-plane curves for all three scenes', () => {
    for (const scene of ['bar', 'horseshoe', 'earth'] as const) {
      const curves = generateSceneFieldLines(scene);
      expect(curves.length).toBeGreaterThanOrEqual(16);
      expect(curves.some((c) => c.inSectionPlane)).toBe(true);
      for (const c of curves) {
        expect(c.points.length).toBeGreaterThan(10);
        for (const pt of c.points) {
          expect(Number.isFinite(pt.position.x)).toBe(true);
          expect(Number.isFinite(pt.position.y)).toBe(true);
          expect(Number.isFinite(pt.position.z)).toBe(true);
        }
      }
    }
  });

  it('geoLatLonToUnitVec maps cardinal coordinates accurately', () => {
    const prime = geoLatLonToUnitVec(0, 0);
    expect(prime.x).toBeCloseTo(1, 5);
    expect(prime.y).toBeCloseTo(0, 5);
    expect(prime.z).toBeCloseTo(0, 5);

    const east90 = geoLatLonToUnitVec(0, 90);
    expect(east90.x).toBeCloseTo(0, 5);
    expect(east90.z).toBeCloseTo(-1, 5);

    const northPole = geoLatLonToUnitVec(90, 0);
    expect(northPole.y).toBeCloseTo(1, 5);
  });

  it('satisfies divergence-free condition div(B) ≈ 0 across bar, horseshoe, and earth exterior', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const barSamples: Vec3[] = [
      { x: 0, y: 0, z: 0 },
      { x: -1.0, y: 0.7, z: 0.4 },
      { x: 0.5, y: 1.5, z: -0.6 },
      { x: -2.2, y: 0.3, z: 0.2 },
    ];
    for (const p of barSamples) {
      expect(relativeDivergence('bar', p)).toBeLessThan(1e-3);
    }

    const hsSamples: Vec3[] = [
      { x: -0.6, y: 0, z: 0 },
      { x: -0.5, y: 0.72, z: 0 },
      { x: -0.5, y: 0.46, z: 0.05 }, // right next to magnet surface
      { x: 1.04, y: 0, z: 0 }, // inside U-bend
      { x: -1.8, y: 0.4, z: 0.5 },
    ];
    for (const p of hsSamples) {
      expect(relativeDivergence('horseshoe', p)).toBeLessThan(1e-3);
    }

    const earthSamples: Vec3[] = [
      { x: 1.5, y: 0.6, z: -0.4 },
      { x: -2.0, y: 1.2, z: 0.8 },
      { x: 0.4, y: -1.8, z: 1.0 },
    ];
    for (const p of earthSamples) {
      expect(relativeDivergence('earth', p, earth)).toBeLessThan(1e-3);
    }
  });

  it('horseshoe magnet field is continuous across top/bottom arm boundaries (no model jump)', () => {
    const ySurface = HORSESHOE_MAGNET_SPEC.armY - HORSESHOE_MAGNET_SPEC.halfThickness;
    const relDiff = (eps: number) => {
      const inside = evaluateMagneticField('horseshoe', { x: -0.5, y: ySurface + eps, z: 0 });
      const outside = evaluateMagneticField('horseshoe', { x: -0.5, y: ySurface - eps, z: 0 });
      const diff = Math.hypot(inside.x - outside.x, inside.y - outside.y, inside.z - outside.z);
      const ref = Math.max(Math.hypot(inside.x, inside.y, inside.z), Math.hypot(outside.x, outside.y, outside.z));
      return diff / ref;
    };
    const dWide = relDiff(0.005);
    const dTight = relDiff(0.001);
    expect(dTight).toBeLessThan(0.05);
    expect(dTight).toBeLessThan(dWide * 0.35); // shrinks linearly with step -> true C-infinity continuity, zero jump
    // Ensure unified Biot-Savart traces closed/long curves without hand-coded hs-int geometry
    const curves = generateSceneFieldLines('horseshoe');
    expect(curves.some((c) => c.id.startsWith('hs-int-'))).toBe(false);
    expect(curves.some((c) => c.points.some((pt) => pt.insideBody))).toBe(true);
  });

  it('respects geometric symmetry for bar and horseshoe magnets', () => {
    const b1 = evaluateMagneticField('bar', { x: -0.9, y: 1.1, z: 0.3 });
    const b2 = evaluateMagneticField('bar', { x: 0.9, y: 1.1, z: 0.3 });
    expect(b1.x).toBeCloseTo(b2.x, 4);
    expect(b1.y).toBeCloseTo(-b2.y, 4);
    expect(b1.z).toBeCloseTo(-b2.z, 4);

    const h1 = evaluateMagneticField('horseshoe', { x: -0.6, y: 0.2, z: 0.5 });
    const h2 = evaluateMagneticField('horseshoe', { x: -0.6, y: 0.2, z: -0.5 });
    expect(h1.x).toBeCloseTo(h2.x, 5);
    expect(h1.y).toBeCloseTo(h2.y, 5);
    expect(h1.z).toBeCloseTo(-h2.z, 5);
  });

  it('earth dipole field lines are arc-length uniform and horizontal field is orthogonal to radial up', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const curves = generateSceneFieldLines('earth', earth);
    const extCurve = curves.find((c) => !c.id.startsWith('earth-int-'))!;
    expect(extCurve).toBeDefined();
    let minLen = Infinity;
    let maxLen = 0;
    for (let i = 1; i < extCurve.points.length; i += 1) {
      const a = extCurve.points[i - 1]!.position;
      const b = extCurve.points[i]!.position;
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (d < minLen) minLen = d;
      if (d > maxLen) maxLen = d;
    }
    expect(maxLen / minLen).toBeLessThan(1.06);

    // Every internal closure curve starts & ends at exterior WMM2025 surface foot radius (~1.00)
    const intCurves = curves.filter((c) => c.id.startsWith('earth-int-'));
    expect(intCurves.length).toBeGreaterThanOrEqual(6);
    for (const ic of intCurves) {
      const p0 = ic.points[0]!.position;
      const p1 = ic.points[ic.points.length - 1]!.position;
      expect(Math.hypot(p0.x, p0.y, p0.z)).toBeCloseTo(1.0, 1);
      expect(Math.hypot(p1.x, p1.y, p1.z)).toBeCloseTo(1.0, 1);
    }

    // Horizontal component at Beijing must be strictly orthogonal to local vertical
    const bj = geoLatLonToUnitVec(39.9, 116.4);
    const pos = { x: bj.x * 1.2, y: bj.y * 1.2, z: bj.z * 1.2 };
    const bh = evaluateHorizontalMagneticField('earth', pos, earth);
    const dot = bh.x * bj.x + bh.y * bj.y + bh.z * bj.z;
    expect(Math.abs(dot)).toBeLessThan(1e-6);
  });

  it('embeds complete 90-term NOAA WMM2025 model with accurate China city declinations', () => {
    expect(WMM2025_COEFFS.length).toBe(90);
    // Official WMM2025 (2025.0): Eastern China is westward (negative), Xinjiang is eastward (positive)
    expect(evaluateWmm2025Geodetic(39.9, 116.4, 0, 2025.0).declinationDeg).toBeCloseTo(-7.49, 1); // Beijing
    expect(evaluateWmm2025Geodetic(31.2, 121.5, 0, 2025.0).declinationDeg).toBeCloseTo(-6.49, 1); // Shanghai
    expect(evaluateWmm2025Geodetic(23.1, 113.3, 0, 2025.0).declinationDeg).toBeCloseTo(-3.27, 1); // Guangzhou
    expect(evaluateWmm2025Geodetic(43.8, 87.6, 0, 2025.0).declinationDeg).toBeCloseTo(2.52, 1);   // Urumqi

    // Same full WMM2025 field drives the 3D scene horizontal compass at Beijing (must point WEST of true north)
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const bjPos = geoLatLonToUnitVec(39.9, 116.4);
    const bh = evaluateHorizontalMagneticField('earth', bjPos, earth);
    const lonRad = (116.4 * Math.PI) / 180;
    const eastHat = { x: -Math.sin(lonRad), y: 0, z: -Math.cos(lonRad) };
    const bEast = bh.x * eastHat.x + bh.y * eastHat.y + bh.z * eastHat.z;
    expect(bEast).toBeLessThan(-1000); // strongly westward (> 1000 nT west component)
  });

  it('locates real WMM2025 north & south magnetic dip poles accurately (non-antipodal)', () => {
    const poles = findWmm2025DipPoles(2025.0);
    // North Magnetic Dip Pole (physical S pole) on Siberian side (~85.76N, 139.3E)
    expect(poles.northDipLatDeg).toBeGreaterThan(85.5);
    expect(poles.northDipLatDeg).toBeLessThan(86.2);
    expect(poles.northDipLonDeg).toBeGreaterThan(137);
    expect(poles.northDipLonDeg).toBeLessThan(143);
    expect(evaluateWmm2025Geodetic(poles.northDipLatDeg, poles.northDipLonDeg, 0, 2025.0).hHorizNT).toBeLessThan(50);

    // South Magnetic Dip Pole (physical N pole, ~63.8S, 135E)
    expect(poles.southDipLatDeg).toBeGreaterThan(-64.5);
    expect(poles.southDipLatDeg).toBeLessThan(-63.2);
    expect(poles.southDipLonDeg).toBeGreaterThan(133);
    expect(poles.southDipLonDeg).toBeLessThan(137);
    expect(evaluateWmm2025Geodetic(poles.southDipLatDeg, poles.southDipLonDeg, 0, 2025.0).hHorizNT).toBeLessThan(50);
  });

  it('keeps surface Earth field continuous across r = 1.0 IEEE-754 rounding boundary (no probe jitter)', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const cities = [
      [39.9, 116.4], // Beijing
      [23.1, 113.3], // Guangzhou
      [31.2, 121.5], // Shanghai
      [30.6, 104.1], // Chengdu
    ] as const;
    for (const [lat, lon] of cities) {
      const u = geoLatLonToUnitVec(lat, lon);
      const bBelow = evaluateHorizontalMagneticField('earth', { x: u.x * (1 - 1e-12), y: u.y * (1 - 1e-12), z: u.z * (1 - 1e-12) }, earth);
      const bAbove = evaluateHorizontalMagneticField('earth', { x: u.x * (1 + 1e-12), y: u.y * (1 + 1e-12), z: u.z * (1 + 1e-12) }, earth);
      expect(bBelow.x).toBeCloseTo(bAbove.x, 3);
      expect(bBelow.y).toBeCloseTo(bAbove.y, 3);
      expect(bBelow.z).toBeCloseTo(bAbove.z, 3);
    }
  });

  it('horseshoe magnet maintains near-uniform air-gap field and every curve spans N arm, S arm, and U-bend cleanly', () => {
    // Off-midline air gap (y = 0.30, close to top N arm) must stay nearly vertical (< 10 deg tilt)
    for (const x of [-1.10, -0.85, -0.60, -0.35, -0.10]) {
      const b = evaluateMagneticField('horseshoe', { x, y: 0.30, z: 0 });
      expect(b.y).toBeLessThan(0);
      const tiltDeg = Math.abs((Math.atan2(b.x, -b.y) * 180) / Math.PI);
      expect(tiltDeg).toBeLessThan(10);
    }

    const curves = generateSceneFieldLines('horseshoe');
    expect(curves.length).toBeGreaterThanOrEqual(40);
    const sectionCurves = curves.filter((c) => c.inSectionPlane);
    expect(sectionCurves.length).toBeGreaterThanOrEqual(14); // 5 air-gap + 4 outer arches + 5 upper/lower outer arcs

    let closedCount = 0;
    let hasUpperOuter = false;
    let hasLowerOuter = false;
    for (const c of curves) {
      if (c.closed) closedCount += 1;
      let hasTop = false;
      let hasBot = false;
      let hasBend = false;
      let hasOutside = false;
      let transitions = 0;
      for (let i = 0; i < c.points.length; i += 1) {
        const p = c.points[i]!;
        if (i > 0 && p.insideBody !== c.points[i - 1]!.insideBody) transitions += 1;
        if (p.insideBody) {
          if (p.position.x >= HORSESHOE_MAGNET_SPEC.bendCenterX) hasBend = true;
          else if (p.position.y > 0) hasTop = true;
          else hasBot = true;
        } else {
          hasOutside = true;
          if (c.inSectionPlane && p.position.y > 1.5) hasUpperOuter = true;
          if (c.inSectionPlane && p.position.y < -1.5) hasLowerOuter = true;
        }
      }
      expect(transitions).toBe(2);
      expect(hasTop && hasBot && hasBend && hasOutside).toBe(true);
    }
    expect(closedCount).toBeGreaterThanOrEqual(30);
    expect(hasUpperOuter).toBe(true);
    expect(hasLowerOuter).toBe(true);
  });

  it('earth internal closure lines connect to exterior WMM2025 footprints with C1 tangent continuity', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const curves = generateSceneFieldLines('earth', earth);
    let checked = 0;
    for (let i = 1; i < curves.length; i += 1) {
      const intr = curves[i]!;
      if (!intr.id.startsWith('earth-int-')) continue;
      const ext = curves[i - 1]!;
      const extEnd = ext.points[ext.points.length - 1]!.direction;
      const intStart = intr.points[0]!.direction;
      const dotN = Math.max(-1, Math.min(1, extEnd.x * intStart.x + extEnd.y * intStart.y + extEnd.z * intStart.z));
      const angN = (Math.acos(dotN) * 180) / Math.PI;

      const intEnd = intr.points[intr.points.length - 1]!.direction;
      const extStart = ext.points[0]!.direction;
      const dotS = Math.max(-1, Math.min(1, intEnd.x * extStart.x + intEnd.y * extStart.y + intEnd.z * extStart.z));
      const angS = (Math.acos(dotS) * 180) / Math.PI;

      expect(angN).toBeLessThan(10);
      expect(angS).toBeLessThan(10);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(12);
  });

  it('probe field stays strictly S->N inside bar corners and horseshoe arm shells (zero reversal artifact)', () => {
    // Bar magnet interior near corners (previously reversed with circular ring solver)
    const barInteriorPts: Vec3[] = [
      { x: 0, y: 0.31, z: 0.31 },
      { x: -1.35, y: -0.32, z: 0.30 },
      { x: 1.35, y: 0.30, z: -0.32 },
    ];
    for (const p of barInteriorPts) {
      expect(isInsideMagnetBody('bar', p)).toBe(true);
      const b = evaluateProbeMagneticField('bar', p);
      expect(b.x).toBeLessThan(0); // strictly S -> N (-X)
    }

    // Horseshoe magnet interior near shell walls: top arm (-X), bottom arm (+X), U-bend (+Y)
    const hsTopShell: Vec3 = { x: -0.5, y: HORSESHOE_MAGNET_SPEC.armY - 0.21, z: 0.22 };
    expect(isInsideMagnetBody('horseshoe', hsTopShell)).toBe(true);
    expect(evaluateProbeMagneticField('horseshoe', hsTopShell).x).toBeLessThan(0);

    const hsBotShell: Vec3 = { x: -0.5, y: -HORSESHOE_MAGNET_SPEC.armY + 0.21, z: -0.22 };
    expect(isInsideMagnetBody('horseshoe', hsBotShell)).toBe(true);
    expect(evaluateProbeMagneticField('horseshoe', hsBotShell).x).toBeGreaterThan(0);

    const hsBendShell: Vec3 = {
      x: HORSESHOE_MAGNET_SPEC.bendCenterX + HORSESHOE_MAGNET_SPEC.armY + 0.20,
      y: 0,
      z: 0.20,
    };
    expect(isInsideMagnetBody('horseshoe', hsBendShell)).toBe(true);
    expect(evaluateProbeMagneticField('horseshoe', hsBendShell).y).toBeGreaterThan(0);

    // Earth interior field aligns with the real WMM2025 dip-pole chord (North Dip S -> South Dip N)
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const poles = findWmm2025DipPoles(earth.decimalYear);
    const bCore = evaluateMagneticField('earth', { x: 0, y: 0, z: 0 }, earth);
    const coreMag = Math.hypot(bCore.x, bCore.y, bCore.z);
    const chord = {
      x: poles.southDipUnit.x - poles.northDipUnit.x,
      y: poles.southDipUnit.y - poles.northDipUnit.y,
      z: poles.southDipUnit.z - poles.northDipUnit.z,
    };
    const chordMag = Math.hypot(chord.x, chord.y, chord.z);
    const cosAng = (bCore.x * chord.x + bCore.y * chord.y + bCore.z * chord.z) / (coreMag * chordMag);
    expect(cosAng).toBeCloseTo(1, 5);
  });

  it('field-line tangent alignment error ε = |B x t| / |B| stays tightly bounded across bar, horseshoe, and earth', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    for (const scene of ['bar', 'horseshoe', 'earth'] as const) {
      const curves = generateSceneFieldLines(scene, earth).filter((c) => !c.id.startsWith('earth-int-'));
      const epsilons: number[] = [];
      for (const c of curves) {
        for (let i = 1; i < c.points.length - 1; i += 2) {
          const prev = c.points[i - 1]!.position;
          const next = c.points[i + 1]!.position;
          const dx = next.x - prev.x;
          const dy = next.y - prev.y;
          const dz = next.z - prev.z;
          const tLen = Math.hypot(dx, dy, dz);
          if (tLen < 1e-6) continue;
          const tx = dx / tLen;
          const ty = dy / tLen;
          const tz = dz / tLen;
          const b = evaluateMagneticField(scene, c.points[i]!.position, earth);
          const bLen = Math.hypot(b.x, b.y, b.z);
          if (bLen < 1e-6) continue;
          const cx = b.y * tz - b.z * ty;
          const cy = b.z * tx - b.x * tz;
          const cz = b.x * ty - b.y * tx;
          epsilons.push(Math.hypot(cx, cy, cz) / bLen);
        }
      }
      epsilons.sort((a, b) => a - b);
      const medianEps = epsilons[Math.floor(epsilons.length * 0.5)]!;
      const p95Eps = epsilons[Math.floor(epsilons.length * 0.95)]!;
      expect(medianEps).toBeLessThan(0.02); // < 1.15 deg typical tangent deviation
      expect(p95Eps).toBeLessThan(0.08);    // < 4.6 deg even at high-curvature bends
    }
  });

  it('quantifies horseshoe air-gap directional parallelism vs compact-core magnitude uniformity', () => {
    const sampleRegion = (xs: number[], ys: number[]) => {
      const mags: number[] = [];
      let maxTiltDeg = 0;
      for (const x of xs) {
        for (const y of ys) {
          const b = evaluateMagneticField('horseshoe', { x, y, z: 0 });
          const mag = Math.hypot(b.x, b.y, b.z);
          mags.push(mag);
          const tilt = Math.abs((Math.atan2(b.x, -b.y) * 180) / Math.PI);
          if (tilt > maxTiltDeg) maxTiltDeg = tilt;
        }
      }
      const avg = mags.reduce((a, b) => a + b, 0) / mags.length;
      const deltaB = (Math.max(...mags) - Math.min(...mags)) / avg;
      return { maxTiltDeg, deltaB };
    };

    const wideGap = sampleRegion([-1.0, -0.8, -0.6, -0.4, -0.2], [-0.25, 0, 0.25]);
    const coreGap = sampleRegion([-0.75, -0.60, -0.45], [-0.12, 0, 0.12]);
    // Wide central gap is strongly parallel (< 5 deg) even though magnitude varies across height
    expect(wideGap.maxTiltDeg).toBeLessThan(5);
    // Compact central core is substantially more uniform in magnitude than the full gap
    expect(coreGap.deltaB).toBeLessThan(wideGap.deltaB * 0.5);
    expect(coreGap.deltaB).toBeLessThan(0.20);
  });

  it('WMM2025 satisfies multi-hemisphere inclination, secular drift, and smooth dipole convergence at 3 R_E', () => {
    // Northern hemisphere (+inclination), Southern hemisphere (-inclination), secular drift 2025 -> 2028
    const bj2025 = evaluateWmm2025Geodetic(39.9, 116.4, 0, 2025.0);
    const bj2028 = evaluateWmm2025Geodetic(39.9, 116.4, 0, 2028.0);
    const sydney = evaluateWmm2025Geodetic(-33.9, 151.2, 0, 2025.0);
    expect(bj2025.inclinationDeg).toBeGreaterThan(55);
    expect(sydney.inclinationDeg).toBeLessThan(-60);
    expect(bj2028.declinationDeg).toBeLessThan(bj2025.declinationDeg); // Beijing drifts further west

    // At r = 3.0 R_E (outer shell of visualization), 12th-degree WMM2025 naturally converges toward pure 1st-order dipole
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const probe: Vec3 = { x: 2.1, y: 1.5, z: -1.55 }; // r ≈ 3.01 R_E
    const bFull = evaluateMagneticField('earth', probe, earth);
    const r = Math.hypot(probe.x, probe.y, probe.z);
    const rHat = { x: probe.x / r, y: probe.y / r, z: probe.z / r };
    const m = earth.dipoleMomentUnit;
    const mDotR = m.x * rHat.x + m.y * rHat.y + m.z * rHat.z;
    const bDip = {
      x: 3 * mDotR * rHat.x - m.x,
      y: 3 * mDotR * rHat.y - m.y,
      z: 3 * mDotR * rHat.z - m.z,
    };
    const dot = (bFull.x * bDip.x + bFull.y * bDip.y + bFull.z * bDip.z)
      / (Math.hypot(bFull.x, bFull.y, bFull.z) * Math.hypot(bDip.x, bDip.y, bDip.z));
    const angDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    expect(angDeg).toBeLessThan(5); // smooth, divergence-free convergence without artificial model stitching
  });

  it('earth internal closure lines enter/exit through the S/N end faces of the core magnet, not its side walls', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const poles = findWmm2025DipPoles(earth.decimalYear);
    const chord = {
      x: poles.northDipUnit.x - poles.southDipUnit.x,
      y: poles.northDipUnit.y - poles.southDipUnit.y,
      z: poles.northDipUnit.z - poles.southDipUnit.z,
    };
    const cLen = Math.hypot(chord.x, chord.y, chord.z);
    const cHat = { x: chord.x / cLen, y: chord.y / cLen, z: chord.z / cLen };
    const center = {
      x: (poles.northDipUnit.x + poles.southDipUnit.x) * EARTH_SPEC.coreOffsetScale,
      y: (poles.northDipUnit.y + poles.southDipUnit.y) * EARTH_SPEC.coreOffsetScale,
      z: (poles.northDipUnit.z + poles.southDipUnit.z) * EARTH_SPEC.coreOffsetScale,
    };
    const intCurves = generateSceneFieldLines('earth', earth).filter((c) => c.id.startsWith('earth-int-'));
    expect(intCurves.length).toBeGreaterThanOrEqual(12);
    for (const ic of intCurves) {
      for (const pt of ic.points) {
        const rel = { x: pt.position.x - center.x, y: pt.position.y - center.y, z: pt.position.z - center.z };
        const axial = rel.x * cHat.x + rel.y * cHat.y + rel.z * cHat.z;
        const radial = Math.hypot(rel.x - axial * cHat.x, rel.y - axial * cHat.y, rel.z - axial * cHat.z);
        // Whenever a point is in the axial span of the core magnet (|axial| < halfLength - 0.02),
        // it must stay strictly inside the magnet cross-section (not piercing through the side walls).
        if (Math.abs(axial) < EARTH_SPEC.coreMagnetHalfLength - 0.02) {
          expect(radial).toBeLessThan(EARTH_SPEC.coreMagnetHalfWidth * 0.85);
        }
      }
    }
  });

  it('default Central China probe (31.5N, 111.5E) shows clear westward declination and smooth 3D altitude field', () => {
    const earth = computeWmmDipoleState(new Date('2025-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const u = geoLatLonToUnitVec(31.5, 111.5);
    const bh = evaluateHorizontalMagneticField('earth', u, earth);
    const lonRad = (111.5 * Math.PI) / 180;
    const eastHat = { x: -Math.sin(lonRad), y: 0, z: -Math.cos(lonRad) };
    const bEast = bh.x * eastHat.x + bh.y * eastHat.y + bh.z * eastHat.z;
    expect(bEast).toBeLessThan(-1000); // clear westward deflection in East-Central China

    // 3D free-needle altitude field stays continuous across r = 1.40 R_E (no shell jump)
    const bBelow = evaluateProbeMagneticField('earth', { x: u.x * 1.399, y: u.y * 1.399, z: u.z * 1.399 }, earth);
    const bAbove = evaluateProbeMagneticField('earth', { x: u.x * 1.401, y: u.y * 1.401, z: u.z * 1.401 }, earth);
    const dot = (bBelow.x * bAbove.x + bBelow.y * bAbove.y + bBelow.z * bAbove.z)
      / (Math.hypot(bBelow.x, bBelow.y, bBelow.z) * Math.hypot(bAbove.x, bAbove.y, bAbove.z));
    const jumpDeg = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
    expect(jumpDeg).toBeLessThan(0.05);
  });

  it('keeps all Earth external field lines safely away from the default China camera (no near-plane thick ribbon)', () => {
    const earth = computeWmmDipoleState(new Date('2026-01-01T00:00:00Z'), WMM2025_DEFAULT);
    const camDir = geoLatLonToUnitVec(16.0, 114.8);
    const cam = { x: camDir.x * 5.15, y: camDir.y * 5.15, z: camDir.z * 5.15 };
    const extCurves = generateSceneFieldLines('earth', earth).filter((c) => !c.id.startsWith('earth-int-'));
    let minCamDist = Number.POSITIVE_INFINITY;
    for (const c of extCurves) {
      for (const pt of c.points) {
        const d = Math.hypot(pt.position.x - cam.x, pt.position.y - cam.y, pt.position.z - cam.z);
        if (d < minCamDist) minCamDist = d;
      }
    }
    expect(minCamDist).toBeGreaterThanOrEqual(1.25);
  });
});
