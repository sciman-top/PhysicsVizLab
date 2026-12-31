/**
 * 3D Occlusion Blind-Zone, Refracted Umbra, Conjugate Plane & Antumbra Renderer.
 *
 * Extracted from `benchRaysBuilder.ts` to keep volumetric shadow/blind-zone geometry
 * modular and within the optics sub-module line budget.
 */

import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  type Group,
  Mesh,
  MeshBasicMaterial,
  type Sprite,
  Vector3,
} from 'three';
import {
  BENCH_TOP_CLIP_Y_CM,
  computeHalfCardUmbraGeometry,
  computeRefractedUmbraGeometry,
  type RefractedUmbraSourceKind,
} from '../../domain/optics/occlusionModel';
import { HALF_CARD_HEIGHT_CM, type createRayBatchBuilder } from './sharedOpticsPrimitives';

export interface OcclusionBlindZoneParams {
  readonly occluderMode: number;
  readonly occluderXCm: number;
  readonly occluderOffsetYCm: number;
  readonly occluderCardSizeCm?: number;
  readonly lensRadiusCm: number;
  readonly lensOffsetYCm: number;
  readonly xLeftCm?: number;
  readonly visible: boolean;
  readonly showUmbra?: boolean;
  readonly umbraSourceKind?: RefractedUmbraSourceKind;
  readonly objectDistanceCm?: number;
  readonly sourceYCm?: number;
  readonly sourceRadiusCm?: number;
  readonly focalLengthCm?: number;
  readonly screenXCm?: number;
}

export function renderOcclusionBlindZone(
  params: OcclusionBlindZoneParams,
  deps: {
    readonly blindZoneGroup: Group;
    readonly blindZoneBatch: ReturnType<typeof createRayBatchBuilder>;
    readonly clearBlindZoneKeepingLabels: () => void;
    readonly ensureZoneLabelSprite: (slot: 'blind' | 'umbra' | 'antumbra') => Sprite | null;
  },
): void {
  const { blindZoneGroup, blindZoneBatch, clearBlindZoneKeepingLabels, ensureZoneLabelSprite } = deps;
  clearBlindZoneKeepingLabels();

  const umbra = computeHalfCardUmbraGeometry({
    occluderMode: params.occluderMode,
    occluderXCm: params.occluderXCm,
    occluderOffsetYCm: params.occluderOffsetYCm,
    occluderCardSizeCm: params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM,
    lensRadiusCm: params.lensRadiusCm,
    lensOffsetYCm: params.lensOffsetYCm,
    xLeftCm: params.xLeftCm,
  });
  const blindActive = params.visible && umbra.active;

  const refractedUmbra =
    params.showUmbra &&
    params.umbraSourceKind !== undefined &&
    params.focalLengthCm !== undefined &&
    params.screenXCm !== undefined
      ? computeRefractedUmbraGeometry({
          occluderMode: params.occluderMode,
          sourceKind: params.umbraSourceKind,
          objectDistanceCm: params.objectDistanceCm ?? 25,
          sourceYCm: params.sourceYCm ?? params.lensOffsetYCm,
          sourceRadiusCm: params.sourceRadiusCm ?? 0,
          occluderXCm: params.occluderXCm,
          occluderOffsetYCm: params.occluderOffsetYCm,
          occluderCardSizeCm: params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM,
          lensRadiusCm: params.lensRadiusCm,
          lensOffsetYCm: params.lensOffsetYCm,
          focalLengthCm: params.focalLengthCm,
          screenXCm: params.screenXCm,
        })
      : null;
  const umbraActive = Boolean(refractedUmbra?.active);

  const anyActive = blindActive || umbraActive;
  blindZoneGroup.visible = anyActive;
  if (!anyActive) return;

  if (blindActive) {
    const { yLensBotCm: yLensBot, yLensTopCm: yLensTop, endLower, endUpper, polygon2D: polyPts } = umbra;

    if (polyPts.length >= 3) {
      const cardSize = params.occluderCardSizeCm ?? HALF_CARD_HEIGHT_CM;
      const halfW = cardSize * 0.5;
      const xOcc = Math.min(-0.05, params.occluderXCm);
      const lensR = Math.max(0.1, params.lensRadiusCm);
      // Exact 3D lateral half-width zHalf(x) of the umbra cone formed by the square card (half-width halfW at xOcc)
      // and the circular lens aperture (half-width lensR at x = 0): linearly interpolates to halfW at xOcc
      // and converges to 0 at the same apex when halfW < lensR.
      const slopeZ = (halfW - lensR) / xOcc;
      const zHalfAt = (px: number) => Math.max(0, Math.min(14, halfW + slopeZ * (px - xOcc)));

      const n = polyPts.length;
      const positions: number[] = [];
      // First n vertices: front face (+z), next n vertices: back face (-z)
      for (let i = 0; i < n; i++) {
        const [px, py] = polyPts[i]!;
        positions.push(px, py, zHalfAt(px));
      }
      for (let i = 0; i < n; i++) {
        const [px, py] = polyPts[i]!;
        positions.push(px, py, -zHalfAt(px));
      }

      const indices: number[] = [];
      // Front face (+z) & Back face (-z)
      for (let i = 1; i < n - 1; i++) {
        indices.push(0, i, i + 1);
        indices.push(n, n + i + 1, n + i);
      }
      // Perimeter side faces connecting front (+z) and back (-z) along every polygon edge
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const zi = zHalfAt(polyPts[i]![0]);
        const zj = zHalfAt(polyPts[j]![0]);
        if (zi <= 1e-4 && zj <= 1e-4) continue;
        const fI = i;
        const fJ = j;
        const bI = n + i;
        const bJ = n + j;
        indices.push(fI, fJ, bJ);
        indices.push(fI, bJ, bI);
      }

      const polyGeo = new BufferGeometry();
      polyGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      polyGeo.setIndex(indices);
      polyGeo.computeVertexNormals();
      const polyMat = new MeshBasicMaterial({
        color: 0x312e81,
        transparent: true,
        opacity: 0.26,
        depthTest: true,
        depthWrite: false,
        side: DoubleSide,
      });
      const polyMesh = new Mesh(polyGeo, polyMat);
      polyMesh.renderOrder = -2;
      blindZoneGroup.add(polyMesh);

      // Subtle 3D wireframe ridges along front (+z) & back (-z) umbra silhouettes so oblique views read as a true 3D volume
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const [x0, y0] = polyPts[i]!;
        const [x1, y1] = polyPts[j]!;
        const z0 = zHalfAt(x0);
        const z1 = zHalfAt(x1);
        if (z0 > 0.05 || z1 > 0.05) {
          blindZoneBatch.addDashed(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1), 0xc084fc, {
            dashSize: 0.55,
            gapSize: 0.4,
            opacity: 0.42,
          });
          blindZoneBatch.addDashed(new Vector3(x0, y0, -z0), new Vector3(x1, y1, -z1), 0xc084fc, {
            dashSize: 0.55,
            gapSize: 0.4,
            opacity: 0.42,
          });
        }
      }

      // Crisp 3D label + leader line pointing into the left imaging blind-zone centroid
      const label = ensureZoneLabelSprite('blind');
      if (label) {
        let sx = 0;
        let sy = 0;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const [px, py] of polyPts) {
          sx += px;
          sy += py;
          if (py > maxY) maxY = py;
        }
        const cx = sx / n;
        const cy = sy / n;
        // Shift label gently right toward the occluder when blind zone sits far left so it never clips off-viewport.
        // Keep vertical anchor slightly lower than the right-side "本影" badge to prevent oblique-view overlap.
        const labelX = Math.max(cx, params.occluderXCm - 3.2);
        const labelY = Math.min(10.4, Math.max(maxY + 1.8, params.lensOffsetYCm + 3.6));
        label.position.set(labelX, labelY, 0.32);
        label.visible = true;
        blindZoneBatch.addTube(
          new Vector3(labelX, labelY - 1.15, 0.14),
          new Vector3(cx, cy, 0.14),
          0xc084fc,
          0.04,
          0.82,
        );
      }
    }

    // Keep the z = 0 principal-plane dashed tangent rays for crisp 2D/classroom geometry instruction
    blindZoneBatch.addDashed(new Vector3(0, yLensBot, 0.04), new Vector3(endLower.x, endLower.y, 0.04), 0xc084fc, {
      dashSize: 0.85,
      gapSize: 0.5,
      opacity: 0.92,
    });
    blindZoneBatch.addDashed(new Vector3(0, yLensTop, 0.04), new Vector3(endUpper.x, endUpper.y, 0.04), 0xc084fc, {
      dashSize: 0.85,
      gapSize: 0.5,
      opacity: 0.92,
    });
  }

  if (umbraActive && refractedUmbra) {
    const UMBRA_BORDER_HEX = 0xfb7185;
    for (const poly of refractedUmbra.polygons2D) {
      if (poly.length < 3) continue;
      const positions: number[] = [];
      const indices: number[] = [];
      for (const [px, py] of poly) {
        positions.push(px, py, 0.02);
      }
      for (let i = 1; i < poly.length - 1; i++) {
        indices.push(0, i, i + 1);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const mat = new MeshBasicMaterial({
        color: 0x881337,
        transparent: true,
        opacity: 0.44,
        depthTest: true,
        depthWrite: false,
        side: DoubleSide,
      });
      const mesh = new Mesh(geo, mat);
      mesh.renderOrder = -1;
      blindZoneGroup.add(mesh);

      // Crisp closed perimeter outline strictly tracing the true umbra polygon boundary
      for (let i = 0; i < poly.length; i++) {
        const [x0, y0] = poly[i]!;
        const [x1, y1] = poly[(i + 1) % poly.length]!;
        blindZoneBatch.addTube(new Vector3(x0, y0, 0.07), new Vector3(x1, y1, 0.07), UMBRA_BORDER_HEX, 0.07, 0.92);
      }
    }

    // Subtle dashed construction rays framing how the lens converges the occluder edges onto the umbra
    const isExtendedDisk = params.umbraSourceKind === 'extended-disk';
    for (const ray of refractedUmbra.boundaryRays) {
      for (let i = 0; i < ray.points.length - 1; i++) {
        const [x0, y0] = ray.points[i]!;
        const [x1, y1] = ray.points[i + 1]!;
        blindZoneBatch.addDashed(new Vector3(x0, y0, 0.05), new Vector3(x1, y1, 0.05), UMBRA_BORDER_HEX, {
          dashSize: 0.72,
          gapSize: 0.52,
          opacity: isExtendedDisk ? 0.42 : 0.78,
          radius: isExtendedDisk ? 0.036 : 0.05,
        });
      }
    }

    // Highlight the exact conjugate silhouette real-image plane v_occ in sky-cyan (#38bdf8)
    // clipped strictly to the umbra polygon span at x = vx (no protruding stub ends).
    if (refractedUmbra.conjugateImageXCm !== null) {
      const vx = refractedUmbra.conjugateImageXCm;
      let minYAtV = Number.POSITIVE_INFINITY;
      let maxYAtV = Number.NEGATIVE_INFINITY;
      for (const poly of refractedUmbra.polygons2D) {
        for (let i = 0; i < poly.length; i++) {
          const [x0, y0] = poly[i]!;
          const [x1, y1] = poly[(i + 1) % poly.length]!;
          if (Math.abs(x0 - vx) <= 1e-3) {
            minYAtV = Math.min(minYAtV, y0);
            maxYAtV = Math.max(maxYAtV, y0);
          }
          if ((x0 < vx && x1 > vx) || (x1 < vx && x0 > vx)) {
            const t = (vx - x0) / (x1 - x0);
            const yCross = y0 + t * (y1 - y0);
            minYAtV = Math.min(minYAtV, yCross);
            maxYAtV = Math.max(maxYAtV, yCross);
          }
        }
      }
      if (Number.isFinite(minYAtV) && Number.isFinite(maxYAtV) && maxYAtV > minYAtV + 0.05) {
        blindZoneBatch.addDashed(
          new Vector3(vx, Math.max(BENCH_TOP_CLIP_Y_CM, minYAtV), 0.08),
          new Vector3(vx, Math.min(13, maxYAtV), 0.08),
          0x38bdf8,
          { dashSize: 0.48, gapSize: 0.34, opacity: 0.92, radius: 0.058 },
        );
      }
    }

    if (refractedUmbra.labelAnchor) {
      const label = ensureZoneLabelSprite('umbra');
      if (label) {
        const anchorX = refractedUmbra.labelAnchor.x;
        const anchorY = refractedUmbra.labelAnchor.y;
        let maxRightY = anchorY;
        for (const poly of refractedUmbra.polygons2D) {
          for (const [px, py] of poly) {
            if (Math.abs(px - anchorX) < 6 && py > maxRightY) {
              maxRightY = py;
            }
          }
        }
        // If conjugate plane v_occ is nearby, nudge the red "本影" label slightly horizontally away from v_occ
        // so it never overlaps the sky-cyan "剪影实像" label when both are displayed simultaneously.
        let labelX = anchorX;
        if (refractedUmbra.conjugateImageXCm !== null) {
          const dx = anchorX - refractedUmbra.conjugateImageXCm;
          if (Math.abs(dx) < 5.5) {
            labelX = refractedUmbra.conjugateImageXCm + (dx >= 0 ? 5.6 : -5.6);
          }
        }
        const labelY = Math.min(13.4, Math.max(maxRightY + 3.4, anchorY + 5.2));
        label.position.set(labelX, labelY, 0.34);
        label.visible = true;
        // Crisp leader line from label bottom directly into the umbra core so the target region is unmistakable
        blindZoneBatch.addTube(
          new Vector3(labelX, labelY - 1.15, 0.14),
          new Vector3(anchorX, anchorY, 0.14),
          UMBRA_BORDER_HEX,
          0.045,
          0.88,
        );
      }
    }

    // When an extended-disk umbra diamond closes strictly before the screen, mark the antumbra (伪本影) wedge
    // so students immediately understand why a softer dark spot still appears on the screen past the umbra apex.
    if (refractedUmbra.antumbraSpan) {
      const ant = refractedUmbra.antumbraSpan;
      const ANTUMBRA_HEX = 0xfbbf24;
      blindZoneBatch.addDashed(
        new Vector3(ant.xApexCm, ant.yApexCm, 0.06),
        new Vector3(ant.xScreenCm, ant.yTopAtScreenCm, 0.06),
        ANTUMBRA_HEX,
        { dashSize: 0.65, gapSize: 0.45, opacity: 0.72, radius: 0.045 },
      );
      blindZoneBatch.addDashed(
        new Vector3(ant.xApexCm, ant.yApexCm, 0.06),
        new Vector3(ant.xScreenCm, ant.yBotAtScreenCm, 0.06),
        ANTUMBRA_HEX,
        { dashSize: 0.65, gapSize: 0.45, opacity: 0.72, radius: 0.045 },
      );
      const antLabel = ensureZoneLabelSprite('antumbra');
      if (antLabel) {
        const midX = 0.5 * (ant.xApexCm + ant.xScreenCm);
        const midY = 0.5 * (ant.yTopAtScreenCm + ant.yBotAtScreenCm);
        const antLabelY = Math.min(12.2, Math.max(ant.yTopAtScreenCm + 2.2, midY + 4.0));
        antLabel.position.set(midX, antLabelY, 0.34);
        antLabel.visible = true;
        blindZoneBatch.addTube(
          new Vector3(midX, antLabelY - 1.15, 0.14),
          new Vector3(midX, midY, 0.14),
          ANTUMBRA_HEX,
          0.042,
          0.84,
        );
      }
    }
  }
}
