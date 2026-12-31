import { describe, expect, it } from 'vitest';
import {
  buildEnvelopeSegmentsForRays,
  computeExtendedDiskPassingPolygons,
} from './extendedBeamEnvelope.ts';
import { isPointOccluded } from './apertureIntegration.ts';
import { ONE_OCCLUDER_SPEC } from './presets.ts';

function evalEnvelopeAt(
  segments: ReturnType<typeof buildEnvelopeSegmentsForRays>,
  x: number,
): { yMin: number; yMax: number } {
  for (const s of segments) {
    if (x >= s.xA - 1e-6 && x <= s.xB + 1e-6) {
      const t = Math.abs(s.xB - s.xA) < 1e-9 ? 0 : (x - s.xA) / (s.xB - s.xA);
      return {
        yMin: s.yMinA + t * (s.yMinB - s.yMinA),
        yMax: s.yMaxA + t * (s.yMaxB - s.yMaxA),
      };
    }
  }
  throw new Error(`x=${x} outside envelope`);
}

describe('extendedBeamEnvelope — every physical ray lies strictly inside computed beam envelope', () => {
  it('holds across all (u, f, occMode, occX, occY, lensY, srcY, screenX) combinations', () => {
    const uList = [8, 10, 16, 20, 30];
    const fList = [10, 15];
    const occModes = [0, 1, 2];
    const occXs = [-15, -10, 0, 10];
    const occYs = [-1.5, 0, 1.5];
    const srcR = 6;
    const lensR = 4;
    const rCone = lensR * 0.9;
    const halfCardH = 8;

    for (const u of uList) {
      for (const f of fList) {
        for (const occMode of occModes) {
          for (const occX of occXs) {
            if (occMode !== 0 && occX <= -u + 0.5) continue;
            for (const occY of occYs) {
              if (occMode === 0 && occY !== 0) continue;
              const screenX = 30;
              const polys = computeExtendedDiskPassingPolygons({
                objectDistanceCm: u,
                sourceYCm: 0,
                sourceRadiusCm: srcR,
                lensRadiusCm: lensR,
                lensOffsetYCm: 0,
                focalLengthCm: f,
                screenXCm: screenX,
                occluderMode: occMode,
                occluderXCm: occX,
                occluderOffsetYCm: occY,
                halfCardHeightCm: halfCardH,
              });

              const allSegs = polys.map((poly) => buildEnvelopeSegmentsForRays(0, screenX, poly));

              // Sample a 11x11 grid of physical rays from source to lens
              for (let i = 0; i <= 10; i++) {
                const yS = -srcR + (2 * srcR * i) / 10;
                for (let j = 0; j <= 10; j++) {
                  const yL = -rCone + (2 * rCone * j) / 10;
                  const mIn = (yL - yS) / u;
                  const mOut = mIn - yL / f;

                  let passes = true;
                  if (occMode !== 0 && occX > -u + 0.1 && occX < screenX - 0.1) {
                    const yOcc = occX <= 0.05 ? yS + mIn * (occX + u) : yL + mOut * occX;
                    if (occMode === 1) {
                      if (yOcc > occY + 1e-4 && yOcc < occY + halfCardH - 1e-4) passes = false;
                    } else if (occMode === 2) {
                      const holeR = ONE_OCCLUDER_SPEC.holeRadiusCm;
                      if (yOcc < occY - holeR + 1e-4 || yOcc > occY + holeR - 1e-4) passes = false;
                    }
                  }
                  if (!passes) continue;

                  for (const xCheck of [0, 5, 10, 16.67, 20, 30]) {
                    const yRay = yL + mOut * xCheck;
                    const insideAny = allSegs.some((segs) => {
                      if (segs.length === 0) return false;
                      const env = evalEnvelopeAt(segs, xCheck);
                      return yRay >= env.yMin - 1e-4 && yRay <= env.yMax + 1e-4;
                    });
                    expect(insideAny).toBe(true);
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  it('includes bypass rays outside finite-height "1" occluder plate and handles off-axis source/lens offsets', () => {
    const u = 20;
    const f = 10;
    const screenX = 30;
    const occX = -10;
    const occY = 2.0;
    const lensY = 0.8;
    const srcY = -0.5;
    const srcR = 6;
    const lensR = 4;
    const rCone = lensR * 0.9;

    const polys = computeExtendedDiskPassingPolygons({
      objectDistanceCm: u,
      sourceYCm: srcY,
      sourceRadiusCm: srcR,
      lensRadiusCm: lensR,
      lensOffsetYCm: lensY,
      focalLengthCm: f,
      screenXCm: screenX,
      occluderMode: 2,
      occluderXCm: occX,
      occluderOffsetYCm: occY,
      halfCardHeightCm: 8,
    });
    const allSegs = polys.map((poly) => buildEnvelopeSegmentsForRays(0, screenX, poly));

    // Verify against isPointOccluded truth source: rays bypassing outside |yOcc - occY| > plateHalfHeightCm must be inside envelope
    const occ = { kind: 'one-shape' as const, xCm: occX, centerYCm: occY, centerZCm: 0 };
    let bypassChecked = 0;
    for (let i = 0; i <= 12; i++) {
      const yS = srcY - srcR + (2 * srcR * i) / 12;
      for (let j = 0; j <= 10; j++) {
        const yL = lensY - rCone + (2 * rCone * j) / 10;
        const mIn = (yL - yS) / u;
        const mOut = mIn - (yL - lensY) / f;
        const yOcc = yS + mIn * (occX + u);
        if (isPointOccluded(occ, yOcc, 0)) continue;
        if (Math.abs(yOcc - occY) > ONE_OCCLUDER_SPEC.plateHalfHeightCm + 0.05) {
          bypassChecked += 1;
        }
        for (const xCheck of [0, 10, 20, 30]) {
          const yRay = yL + mOut * xCheck;
          const insideAny = allSegs.some((segs) => {
            if (segs.length === 0) return false;
            const env = evalEnvelopeAt(segs, xCheck);
            return yRay >= env.yMin - 1e-4 && yRay <= env.yMax + 1e-4;
          });
          expect(insideAny).toBe(true);
        }
      }
    }
    expect(bypassChecked).toBeGreaterThan(0);
  });

  it('handles half-card occluder (mode 1) with simultaneous off-axis sourceY and lensOffsetY', () => {
    const u = 22;
    const f = 10;
    const screenX = 28;
    const occX = -9;
    const occY = 1.1;
    const lensY = 1.2;
    const srcY = -0.8;
    const srcR = 5.5;
    const lensR = 4.2;
    const rCone = lensR * 0.9;
    const cardH = 8.0;

    const polys = computeExtendedDiskPassingPolygons({
      objectDistanceCm: u,
      sourceYCm: srcY,
      sourceRadiusCm: srcR,
      lensRadiusCm: lensR,
      lensOffsetYCm: lensY,
      focalLengthCm: f,
      screenXCm: screenX,
      occluderMode: 1,
      occluderXCm: occX,
      occluderOffsetYCm: occY,
      halfCardHeightCm: cardH,
    });
    const allSegs = polys.map((poly) => buildEnvelopeSegmentsForRays(0, screenX, poly));
    const cutY = lensY + occY;

    let checked = 0;
    for (let i = 0; i <= 12; i++) {
      const yS = srcY - srcR + (2 * srcR * i) / 12;
      for (let j = 0; j <= 10; j++) {
        const yL = lensY - rCone + (2 * rCone * j) / 10;
        const mIn = (yL - yS) / u;
        const mOut = mIn - (yL - lensY) / f;
        const yOcc = yS + mIn * (occX + u);
        if (yOcc >= cutY && yOcc <= cutY + cardH) continue;
        checked += 1;
        for (const xCheck of [0, 8, 18, screenX]) {
          const yRay = yL + mOut * xCheck;
          const insideAny = allSegs.some((segs) => {
            if (segs.length === 0) return false;
            const env = evalEnvelopeAt(segs, xCheck);
            return yRay >= env.yMin - 1e-4 && yRay <= env.yMax + 1e-4;
          });
          expect(insideAny).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
