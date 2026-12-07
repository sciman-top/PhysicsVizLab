/**
 * Zero-dependency 3D analytical signed-distance (SDF) & polyline smoothness primitives
 * shared across PhysicsVizLab 3D renderers and Vitest full-stroke clearance tests.
 *
 * Keep all functions pure and zero-GC so they can run inside 60 Hz rAF loops as well as
 * dense 360-degree unit-test sweeps without allocating temporary objects.
 */

export type BoxObstacle3D = {
  kind: 'box';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
};

export type CylinderZObstacle3D = {
  kind: 'cylinderZ';
  cx: number;
  cy: number;
  radius: number;
  minZ: number;
  maxZ: number;
};

export type SolidObstacle3D = BoxObstacle3D | CylinderZObstacle3D;

/**
 * Exact signed surface distance from point `(x, y, z)` to an axis-aligned 3D box.
 * Positive outside, zero on surface, negative inside.
 */
export function signedDistanceToBox3D(
  x: number,
  y: number,
  z: number,
  box: BoxObstacle3D,
): number {
  const dx = x < box.minX ? box.minX - x : x > box.maxX ? x - box.maxX : 0;
  const dy = y < box.minY ? box.minY - y : y > box.maxY ? y - box.maxY : 0;
  const dz = z < box.minZ ? box.minZ - z : z > box.maxZ ? z - box.maxZ : 0;
  if (dx > 0 || dy > 0 || dz > 0) {
    return Math.hypot(dx, dy, dz);
  }
  const penX = Math.min(x - box.minX, box.maxX - x);
  const penY = Math.min(y - box.minY, box.maxY - y);
  const penZ = Math.min(z - box.minZ, box.maxZ - z);
  return -Math.min(penX, penY, penZ);
}

/**
 * Exact signed surface distance from point `(x, y, z)` to a Z-aligned finite cylinder.
 * Positive outside, zero on surface, negative inside.
 */
export function signedDistanceToCylinderZ(
  x: number,
  y: number,
  z: number,
  cyl: CylinderZObstacle3D,
): number {
  const radial = Math.hypot(x - cyl.cx, y - cyl.cy) - cyl.radius;
  const axial = z < cyl.minZ ? cyl.minZ - z : z > cyl.maxZ ? z - cyl.maxZ : 0;
  if (radial > 0 || axial > 0) {
    return Math.hypot(Math.max(0, radial), axial);
  }
  const penZ = Math.min(z - cyl.minZ, cyl.maxZ - z);
  return Math.max(radial, -penZ);
}

/**
 * Minimum surface-to-surface clearance from a moving sphere/tube centerline `(x, y, z)`
 * of radius `moverRadius` to a set of rigid 3D obstacles.
 * Strictly positive means collision-free air gap; <= 0 indicates contact or penetration.
 */
export function minClearanceToObstacles3D(
  x: number,
  y: number,
  z: number,
  moverRadius: number,
  obstacles: readonly SolidObstacle3D[],
): number {
  let minC = Number.POSITIVE_INFINITY;
  for (let i = 0; i < obstacles.length; i += 1) {
    const obs = obstacles[i]!;
    const surfaceDist = obs.kind === 'box'
      ? signedDistanceToBox3D(x, y, z, obs)
      : signedDistanceToCylinderZ(x, y, z, obs);
    const clearance = surfaceDist - moverRadius;
    if (clearance < minC) minC = clearance;
  }
  return minC;
}

/**
 * Minimum cosine of adjacent segment directions along a flat `[x0, y0, z0, ...]` 3D polyline.
 * Values near `1.0` indicate silky-smooth curvature; sharp kinks/elbows drop significantly below `0.9`.
 */
export function minPolylineBendCos(flatPointsXYZ: Float32Array, pointCount: number): number {
  let minCos = 1;
  for (let i = 1; i < pointCount - 1; i += 1) {
    const prev = (i - 1) * 3;
    const curr = i * 3;
    const next = (i + 1) * 3;
    const v1x = flatPointsXYZ[curr]! - flatPointsXYZ[prev]!;
    const v1y = flatPointsXYZ[curr + 1]! - flatPointsXYZ[prev + 1]!;
    const v1z = flatPointsXYZ[curr + 2]! - flatPointsXYZ[prev + 2]!;
    const v2x = flatPointsXYZ[next]! - flatPointsXYZ[curr]!;
    const v2y = flatPointsXYZ[next + 1]! - flatPointsXYZ[curr + 1]!;
    const v2z = flatPointsXYZ[next + 2]! - flatPointsXYZ[curr + 2]!;
    const l1 = Math.hypot(v1x, v1y, v1z);
    const l2 = Math.hypot(v2x, v2y, v2z);
    if (l1 > 1e-8 && l2 > 1e-8) {
      const cos = (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2);
      if (cos < minCos) minCos = cos;
    }
  }
  return minCos;
}
