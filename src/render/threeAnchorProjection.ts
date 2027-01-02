import { Box3, Vector3, type Camera, type Object3D } from 'three';
import type { SceneAnchorResult } from '../runtime/sceneDirector';

const _v = new Vector3();
const _box = new Box3();

function ndcToViewportNorm(
  ndcX: number,
  ndcY: number,
  canvas: HTMLCanvasElement,
): [number, number] {
  const rect = canvas.getBoundingClientRect();
  const vw = Math.max(1, window.innerWidth);
  const vh = Math.max(1, window.innerHeight);
  const px = rect.left + (ndcX * 0.5 + 0.5) * rect.width;
  const py = rect.top + (-ndcY * 0.5 + 0.5) * rect.height;
  return [Number((px / vw).toFixed(5)), Number((py / vh).toFixed(5))];
}

/**
 * Project a 3D world point through a Three.js camera into viewport-normalized [0..1, 0..1] coords.
 */
export function projectWorldPoint(
  worldPos: Vector3 | [number, number, number],
  camera: Camera,
  canvas: HTMLCanvasElement,
): SceneAnchorResult | null {
  camera.updateMatrixWorld();
  if (Array.isArray(worldPos)) {
    _v.set(worldPos[0], worldPos[1], worldPos[2]);
  } else {
    _v.copy(worldPos);
  }
  _v.project(camera);
  if (!Number.isFinite(_v.x) || !Number.isFinite(_v.y) || _v.z < -1 || _v.z > 1) {
    return null;
  }
  return {
    point: ndcToViewportNorm(_v.x, _v.y, canvas),
    visible: true,
  };
}

/**
 * Project a 3D world Box3 (all 8 corners) into a tight viewport-normalized bounding rect [x1, y1, x2, y2].
 */
export function projectWorldBox(
  box: Box3,
  camera: Camera,
  canvas: HTMLCanvasElement,
  padNorm = 0,
): SceneAnchorResult | null {
  if (box.isEmpty()) return null;
  camera.updateMatrixWorld();
  const xs = [box.min.x, box.max.x];
  const ys = [box.min.y, box.max.y];
  const zs = [box.min.z, box.max.z];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let anyInFront = false;

  for (let ix = 0; ix < 2; ix += 1) {
    for (let iy = 0; iy < 2; iy += 1) {
      for (let iz = 0; iz < 2; iz += 1) {
        _v.set(xs[ix]!, ys[iy]!, zs[iz]!).project(camera);
        if (!Number.isFinite(_v.x) || !Number.isFinite(_v.y)) continue;
        if (_v.z <= 1) anyInFront = true;
        const [nx, ny] = ndcToViewportNorm(_v.x, _v.y, canvas);
        if (nx < minX) minX = nx;
        if (ny < minY) minY = ny;
        if (nx > maxX) maxX = nx;
        if (ny > maxY) maxY = ny;
      }
    }
  }

  if (!anyInFront || !Number.isFinite(minX)) return null;
  const x1 = Math.max(0, Math.min(1, minX - padNorm));
  const y1 = Math.max(0, Math.min(1, minY - padNorm));
  const x2 = Math.max(0, Math.min(1, maxX + padNorm));
  const y2 = Math.max(0, Math.min(1, maxY + padNorm));
  if (x2 - x1 < 0.002 || y2 - y1 < 0.002) return null;
  return {
    point: [Number(((x1 + x2) * 0.5).toFixed(5)), Number(((y1 + y2) * 0.5).toFixed(5))],
    rect: [Number(x1.toFixed(5)), Number(y1.toFixed(5)), Number(x2.toFixed(5)), Number(y2.toFixed(5))],
    visible: true,
  };
}

/**
 * Project a Three.js Object3D's current world-space bounding box into viewport-normalized coords.
 */
export function projectObjectBounds(
  obj: Object3D,
  camera: Camera,
  canvas: HTMLCanvasElement,
  padNorm = 0,
): SceneAnchorResult | null {
  obj.updateWorldMatrix(true, true);
  _box.setFromObject(obj);
  return projectWorldBox(_box, camera, canvas, padNorm);
}
