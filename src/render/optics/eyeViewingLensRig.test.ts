import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix3, Matrix4, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  EYE_GLASSES_TO_H_CM,
  EYE_N_VITREOUS,
  evaluateEyeViewingConvexLens,
} from '../../domain/optics/humanEyeEngine';
import {
  computeChiefRaySlopeAfterGlasses,
  computeEyeVisualFocus,
  createEyeViewingLens3DRig,
  EYE_RETINA_VIS_X,
} from './eyeViewingLensRig';
import { createAnatomicalEyeballParts } from './humanEyeRig';
import { computeThickLensTelemetry } from './thickLensRig';

const OBJ_HALF_HEIGHT_CM = 0.9;

function evalVisualFocusForCase(params: {
  f: number;
  u: number;
  eyeX: number;
  glassesFocalCm?: number | null;
}) {
  const res = evaluateEyeViewingConvexLens({
    lensFocalLengthCm: params.f,
    objectDistanceCm: params.u,
    eyeXCm: params.eyeX,
    glassesFocalLengthCm: params.glassesFocalCm ?? null,
  });
  const P_g =
    params.glassesFocalCm !== undefined && params.glassesFocalCm !== null && Math.abs(params.glassesFocalCm) > 1e-3
      ? 1 / params.glassesFocalCm
      : 0;
  const yS = OBJ_HALF_HEIGHT_CM * (res.primaryMagnification ?? -1);
  const mChiefAfterG = res.primaryImageXCm === null ? -OBJ_HALF_HEIGHT_CM / params.f : -yS / (params.eyeX - res.primaryImageXCm);
  const focus = computeEyeVisualFocus({
    isBlindAtReal: res.zone === 'at-real-image-blind',
    retinaDistCm: res.eyeResult.retinaDistCm,
    vitreousImageDistCm: res.eyeResult.vitreousImageDistCm,
    effectiveEyeFocalLengthCm: res.effectiveEyeFocalLengthCm,
    primaryImageXCm: res.primaryImageXCm,
    eyeXCm: params.eyeX,
    glassesPowerInvCm: P_g,
    mChiefAfterG,
  });
  return { res, focus };
}

describe('eyeViewingLensRig visual optical invariants', () => {
  it('converges virtual-object beams strictly in front of primary image S′ and retina (never diverges)', () => {
    // Primary image S' at v = 20 cm (f = 10, u = 20). Eye sits left of S' at various distances d_in = v - eyeX.
    for (const dIn of [0.75, 1.0, 1.5, 2.5, 4.0, 6.0, 10.0, 15.0]) {
      const eyeX = 20 - dIn;
      const { focus } = evalVisualFocusForCase({ f: 10, u: 20, eyeX });
      expect(focus.showSecondaryReal).toBe(true);
      expect(focus.focusVisX).toBeGreaterThan(0);
      // Secondary image S'' MUST form strictly in front of virtual object S' (0 < focusVisX < dIn)
      expect(focus.focusVisX).toBeLessThan(dIn);
      // And strictly in front of the visual retina wall
      expect(focus.focusVisX).toBeLessThan(EYE_RETINA_VIS_X);

      // Verify marginal ray convergence angle strictly increases across the eye lens:
      // Δm_in = Δy / dIn, Δm_out = Δy / focusVisX -> Δm_out > Δm_in
      const deltaY = 1.0;
      const deltaMIn = deltaY / dIn;
      const deltaMOut = deltaY / focus.focusVisX;
      expect(deltaMOut).toBeGreaterThan(deltaMIn);
    }
  });

  it('places secondary image tip strictly at the ray intersection point without clamping mismatch', () => {
    // Case 1: Eye just right of S' inside near point (u_eye = 2.0 cm) -> large real image behind retina (|focusVisY| > 4.2)
    const behindRetina = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 22.0 });
    expect(behindRetina.focus.showSecondaryReal).toBe(true);
    expect(behindRetina.focus.focusVisX).toBeGreaterThan(EYE_RETINA_VIS_X);
    expect(Math.abs(behindRetina.focus.focusVisY)).toBeGreaterThan(4.2);
    expect(behindRetina.focus.secondaryHalfHeight).toBeCloseTo(Math.abs(behindRetina.focus.focusVisY), 6);
    expect(behindRetina.focus.secondarySign * behindRetina.focus.secondaryHalfHeight).toBeCloseTo(
      behindRetina.focus.focusVisY,
      6,
    );

    // Case 2: Sharp image on retina at eyeX = 36 cm (|focusVisY| < 0.45) -> exact match, no artificial floor inflation
    const onRetina = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 36.0 });
    expect(onRetina.focus.showSecondaryReal).toBe(true);
    expect(onRetina.focus.focusVisX).toBeCloseTo(EYE_RETINA_VIS_X, 3);
    expect(Math.abs(onRetina.focus.focusVisY)).toBeLessThan(0.45);
    expect(onRetina.focus.secondaryHalfHeight).toBeCloseTo(Math.abs(onRetina.focus.focusVisY), 6);
  });

  it('reduces divergence for virtual-focus cases (0 < u_eye < f_eye) and keeps exact ray-tip coincidence', () => {
    const uEye = 1.1; // < f_min = 1.453 cm -> diverging inside eyeball, virtual focus on left
    const { focus } = evalVisualFocusForCase({ f: 10, u: 20, eyeX: 20 + uEye });
    expect(focus.showSecondaryVirtual).toBe(true);
    // Virtual focus must lie farther left than the real object S' (|focusVisX| > uEye)
    expect(focus.focusVisX).toBeLessThan(-uEye);
    expect(focus.secondaryHalfHeight).toBeCloseTo(Math.abs(focus.focusVisY), 6);
    // Sanity: chief ray slope inside vitreous still obeys paraxial Snell reduction 1 / n'
    const expectedY = (OBJ_HALF_HEIGHT_CM / uEye / EYE_N_VITREOUS) * focus.focusVisX;
    expect(focus.focusVisY).toBeCloseTo(expectedY, 6);
  });

  it('holds all optical invariants across exhaustive (f, u, eyeX, glasses) grid sweep', () => {
    const focalLengths = [5, 10, 15];
    const objectDistances = [6, 10, 12, 15, 20, 30];
    const glassesOptions: Array<number | null> = [null, -25, -16.67, -10, 15, 25];

    let checkedCount = 0;
    for (const f of focalLengths) {
      for (const u of objectDistances) {
        for (let eyeX = 3; eyeX <= 46; eyeX += 0.5) {
          for (const glassesF of glassesOptions) {
            const xG = eyeX - EYE_GLASSES_TO_H_CM;
            const effectiveGlassesF = glassesF !== null && xG > 1.2 ? glassesF : null;
            const res = evaluateEyeViewingConvexLens({
              lensFocalLengthCm: f,
              objectDistanceCm: u,
              eyeXCm: eyeX,
              glassesFocalLengthCm: effectiveGlassesF,
            });
            const P_g =
              effectiveGlassesF !== null && Math.abs(effectiveGlassesF) > 1e-3 ? 1 / effectiveGlassesF : 0;

            let mChiefAfterG: number;
            if (res.primaryImageXCm === null) {
              const mOut = -OBJ_HALF_HEIGHT_CM / f;
              const denomG = 1 - EYE_GLASSES_TO_H_CM * P_g;
              const yGChief = Math.abs(denomG) > 0.08 ? (-EYE_GLASSES_TO_H_CM * mOut) / denomG : 0;
              mChiefAfterG = mOut - yGChief * P_g;
            } else {
              mChiefAfterG = computeChiefRaySlopeAfterGlasses({
                objectTipYCm: OBJ_HALF_HEIGHT_CM,
                lensFocalLengthCm: f,
                primaryImageXCm: res.primaryImageXCm,
                primaryMagnification: res.primaryMagnification,
                eyeXCm: eyeX,
                glassesPowerInvCm: P_g,
                vitreousImageDistCm: res.eyeResult.vitreousImageDistCm,
              });
            }

            const isBlind = res.zone === 'at-real-image-blind';
            const focus = computeEyeVisualFocus({
              isBlindAtReal: isBlind,
              retinaDistCm: res.eyeResult.retinaDistCm,
              vitreousImageDistCm: res.eyeResult.vitreousImageDistCm,
              effectiveEyeFocalLengthCm: res.effectiveEyeFocalLengthCm,
              primaryImageXCm: res.primaryImageXCm,
              eyeXCm: eyeX,
              glassesPowerInvCm: P_g,
              mChiefAfterG,
            });
            checkedCount += 1;

            expect(Number.isNaN(focus.focusVisX)).toBe(false);
            expect(Number.isNaN(focus.focusVisY)).toBe(false);

            if (isBlind) continue;

            // Compute incident vergence L2 entering eye pupil plane H
            let L2: number;
            if (res.primaryImageXCm === null) {
              const denom = 1 - EYE_GLASSES_TO_H_CM * P_g;
              L2 = Math.abs(denom) > 1e-6 ? P_g / denom : 0;
            } else {
              const d1 = xG - res.primaryImageXCm;
              if (Math.abs(d1) < 1e-4) {
                L2 = -1 / EYE_GLASSES_TO_H_CM;
              } else {
                const L1Prime = -1 / d1 + P_g;
                const denom = 1 - EYE_GLASSES_TO_H_CM * L1Prime;
                L2 = Math.abs(denom) > 1e-6 ? L1Prime / denom : 0;
              }
            }

            const vPhys = res.eyeResult.vitreousImageDistCm;
            const rPhys = res.eyeResult.retinaDistCm;

            // 1. Physical vs 3D side agreement (in front / on / behind retina / virtual)
            if (vPhys !== null && Number.isFinite(vPhys)) {
              if (vPhys > 1e-4 && vPhys < rPhys - 1e-3) {
                expect(focus.focusVisX).toBeGreaterThan(0);
                expect(focus.focusVisX).toBeLessThan(EYE_RETINA_VIS_X);
              } else if (Math.abs(vPhys - rPhys) < 1e-4) {
                expect(focus.focusVisX).toBeCloseTo(EYE_RETINA_VIS_X, 2);
              } else if (vPhys > rPhys + 1e-3) {
                expect(focus.focusVisX).toBeGreaterThan(EYE_RETINA_VIS_X);
              } else if (vPhys < -1e-4) {
                expect(focus.focusVisX).toBeLessThan(0);
              }
            }

            // 2. Converging-lens law: converging incident beam (L2 > 0) MUST converge strictly closer
            if (L2 > 1e-6 && vPhys !== null && vPhys > 1e-4) {
              expect(focus.focusVisX).toBeGreaterThan(0);
              expect(focus.focusVisX).toBeLessThan(1 / L2);
            }

            // 3. Converging-lens law: diverging incident beam (L2 < 0) forming virtual focus MUST reduce divergence
            if (L2 < -1e-6 && vPhys !== null && vPhys < -1e-4) {
              expect(focus.focusVisX).toBeLessThan(1 / L2);
            }

            // 4. Exact ray-image tip coincidence whenever secondary image S'' is rendered
            if (focus.showSecondaryReal || focus.showSecondaryVirtual) {
              const tipY = focus.secondarySign * focus.secondaryHalfHeight;
              expect(tipY).toBeCloseTo(focus.focusVisY, 6);
              // Verify any pupil ray at yAtEye intersects strictly at (focusVisX, tipY)
              for (const yAtEye of [-1.0, 0, 1.0]) {
                const mInside = (focus.focusVisY - yAtEye) / focus.focusVisX;
                expect(yAtEye + mInside * focus.focusVisX).toBeCloseTo(tipY, 6);
              }
            }
          }
        }
      }
    }
    expect(checkedCount).toBeGreaterThan(5000);
  });

  it('smoothly degrades chief-ray slope near Pole 2 without numerical spikes', () => {
    // Choose P_g and d1 so denom = 1 + EYE_GLASSES_TO_H_CM / d1 - EYE_GLASSES_TO_H_CM * P_g -> 0
    // With glasses f = +10 cm (P_g = 0.1), d1 = -EYE_GLASSES_TO_H_CM / (1 - EYE_GLASSES_TO_H_CM * 0.1)
    const P_g = 0.1;
    const d1Pole = -EYE_GLASSES_TO_H_CM / (1 - EYE_GLASSES_TO_H_CM * P_g);
    const v = 20;
    const xG = v + d1Pole + 1e-4;
    const eyeX = xG + EYE_GLASSES_TO_H_CM;

    const slopeNearPole = computeChiefRaySlopeAfterGlasses({
      objectTipYCm: OBJ_HALF_HEIGHT_CM,
      lensFocalLengthCm: 10,
      primaryImageXCm: v,
      primaryMagnification: -1,
      eyeXCm: eyeX,
      glassesPowerInvCm: P_g,
      vitreousImageDistCm: 0.002,
    });
    expect(Number.isFinite(slopeNearPole)).toBe(true);
    expect(Math.abs(slopeNearPole)).toBeLessThan(20);
  });

  it('keeps crystalline lens LatheGeometry vertex normals strictly outward without duplicate equator seam', () => {
    const parts = createAnatomicalEyeballParts(1.0);
    const geo = parts.crystalMesh.geometry;
    const pos = geo.getAttribute('position');
    const norm = geo.getAttribute('normal');
    expect(pos.count).toBeGreaterThan(0);

    let outwardCount = 0;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      const dot = px * nx + py * ny + pz * nz;
      expect(dot).toBeGreaterThan(0);
      outwardCount += 1;
    }
    expect(outwardCount).toBe(pos.count);
  });

  it('computes finite spherical aberration marginal telemetry even when high-index outer ray hits TIR', () => {
    // Tight curvature R = 6 cm with N-SF11 (n_d ≈ 1.785) causes outer marginal rays to hit TIR;
    // telemetry must step down smoothly to the max transmitted height rather than returning "—".
    const telemetry = computeThickLensTelemetry({
      aberrationPreset: 'spherical',
      materialId: 'N-SF11',
      curvatureRadiusCm: 6.0,
      stopSide: 'front',
    });
    expect(telemetry.metricLabel).toBe('纵向球差 Δx');
    expect(telemetry.metricValue).not.toBe('—');
    expect(telemetry.metricValue).toMatch(/^-?\d+\.\d{2} cm$/);
  });

  it('produces valid finite telemetry across all 6 aberrations, 3 UI materials, radii 6.5..20 cm, and front/rear stops', () => {
    const presets = ['spherical', 'chromatic', 'coma', 'astigmatism', 'field-curvature', 'distortion'] as const;
    const materials = ['N-BK7', 'N-SF11', 'PMMA'] as const;
    const radii = [6.5, 10, 20] as const;

    for (const preset of presets) {
      for (const materialId of materials) {
        for (const curvatureRadiusCm of radii) {
          const sides: readonly ('front' | 'rear')[] = preset === 'distortion' ? ['front', 'rear'] : ['front'];
          for (const stopSide of sides) {
            const t = computeThickLensTelemetry({
              aberrationPreset: preset,
              materialId,
              curvatureRadiusCm,
              stopSide,
            });
            expect(t.metricValue).not.toBe('—');
            expect(Number.isFinite(t.fEffCm)).toBe(true);
            expect(t.edgeThicknessCm).toBeGreaterThanOrEqual(0.25 - 1e-6);
            if (preset === 'spherical') expect(t.metricValue).toMatch(/^-\d+\.\d{2} cm$/);
            if (preset === 'chromatic') expect(t.metricValue).toMatch(/^\d+\.\d{2} cm$/);
            if (preset === 'coma') expect(t.metricValue).toMatch(/^\+\d+\.\d{2} cm$/);
            if (preset === 'astigmatism') expect(t.metricValue).toMatch(/^\+\d+\.\d{2} cm$/);
            if (preset === 'field-curvature') expect(t.metricValue).toMatch(/^-\d+\.\d{2} cm$/);
            if (preset === 'distortion' && stopSide === 'front') expect(t.metricValue).toMatch(/^-\d+\.\d{2}%$/);
            if (preset === 'distortion' && stopSide === 'rear') expect(t.metricValue).toMatch(/^\+\d+\.\d{2}%$/);
          }
        }
      }
    }
  });

  it('maps SkinnedMesh CPU normal with +90 deg Y root rotation once (local (0,0,1) -> [1,0,0])', () => {
    const objectGroup = new Group();
    objectGroup.position.set(-25, 0, 0);
    const characterRoot = new Group();
    characterRoot.rotation.y = Math.PI / 2;
    objectGroup.add(characterRoot);

    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute([0, 0, 1], 3));
    geo.setAttribute('normal', new Float32BufferAttribute([0, 0, 1], 3));
    geo.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0], 4));
    geo.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));

    const bone = new Bone();
    characterRoot.add(bone);
    const sm = new SkinnedMesh(geo, new MeshBasicMaterial());
    characterRoot.add(sm);
    const skeleton = new Skeleton([bone]);
    sm.bind(skeleton);

    objectGroup.updateMatrixWorld(true);
    skeleton.update();

    const objInv = new Matrix4().copy(objectGroup.matrixWorld).invert();
    const relMat = new Matrix4().multiplyMatrices(objInv, sm.matrixWorld);
    const postMat = new Matrix4().multiplyMatrices(relMat, sm.bindMatrixInverse);
    const bindNormalMat = new Matrix3().getNormalMatrix(sm.bindMatrix);
    const postNormalMat = new Matrix3().getNormalMatrix(postMat);

    const n = new Vector3(0, 0, 1).applyMatrix3(bindNormalMat);
    const bm = skeleton.boneMatrices;
    expect(bm).not.toBeNull();
    if (!bm) throw new Error('expected boneMatrices');
    const sx = bm[0]! * n.x + bm[4]! * n.y + bm[8]! * n.z;
    const sy = bm[1]! * n.x + bm[5]! * n.y + bm[9]! * n.z;
    const sz = bm[2]! * n.x + bm[6]! * n.y + bm[10]! * n.z;
    const out = new Vector3(sx, sy, sz).applyMatrix3(postNormalMat).normalize();

    expect(out.x).toBeCloseTo(1, 5);
    expect(out.y).toBeCloseTo(0, 5);
    expect(out.z).toBeCloseTo(0, 5);

    skeleton.dispose();
    geo.dispose();
    (sm.material as MeshBasicMaterial).dispose();
  });

  it('exposes draggable object hitbox synchronized with objectDistanceCm across 2F and virtual regimes', () => {
    const prevDocument = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => null,
      }),
    };
    try {
      const rig = createEyeViewingLens3DRig();
      expect(rig.objectDragHitbox.userData.dragTarget).toBe('eye-view-object');
      expect(rig.eyeDragHitbox.userData.dragTarget).toBe('eye-view-eye');

      const resAt2F = rig.update({
        enabled: true,
        lensFocalLengthCm: 10,
        objectDistanceCm: 20,
        eyeXCm: 36,
        glassesEnabled: false,
        glassesFocalCm: -16.7,
        showLabels: true,
      });
      expect(resAt2F?.primaryImageType).toBe('real');
      expect(resAt2F?.primaryImageXCm).toBeCloseTo(20, 4);
      expect(rig.objectDragHitbox.parent?.position.x).toBeCloseTo(-20, 4);

      // Move object into focal region (u < f) while keeping eye fixed: virtual primary image, upright perception
      const resVirtual = rig.update({
        enabled: true,
        lensFocalLengthCm: 10,
        objectDistanceCm: 6,
        eyeXCm: 36,
        glassesEnabled: false,
        glassesFocalCm: -16.7,
        showLabels: true,
      });
      expect(resVirtual?.primaryImageType).toBe('virtual');
      expect(resVirtual?.perceivedOrientation).toBe('upright');
      expect(rig.objectDragHitbox.parent?.position.x).toBeCloseTo(-6, 4);

      // Vignetted high-magnification case + movable concave lens (exercises axial fallback with glasses)
      const resVignetted = rig.update({
        enabled: true,
        lensFocalLengthCm: 10,
        objectDistanceCm: 10.5,
        eyeXCm: 44,
        glassesEnabled: true,
        glassesFocalCm: -15,
        glassesXCm: 20,
        showLabels: true,
      });
      expect(resVignetted?.primaryImageType).toBe('real');

      rig.dispose();
    } finally {
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDocument;
      }
    }
  });
});
