import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { COLORS, canvasFont, canvasMathFont } from '../design/tokens';
import {
  minClearanceToObstacles3D,
  type SolidObstacle3D,
} from './clearance3d';
import { createPedagogicalVectorMaterial } from './studioLookDev';

export type Motor3DVectorArrow = {
  group: Group;
  shaft: Mesh;
  head: Mesh;
  label: Sprite;
  setEndpoints: (from: Vector3, to: Vector3, labelOffset?: Vector3) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
};

const UP_AXIS = new Vector3(0, 1, 0);
const _tmpDir = new Vector3();
const _tmpMid = new Vector3();
const _tmpQuat = new Quaternion();

function createMathSpriteTexture(
  text: string,
  colorHex: string,
  isVector: boolean,
): CanvasTexture {
  const dpr = 2;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = canvasMathFont(72, isVector ? 800 : 700, 'italic');
    ctx.lineWidth = 14;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(7, 17, 31, 0.92)';
    ctx.strokeText(text, size * 0.5, size * 0.52);
    ctx.fillStyle = colorHex;
    ctx.fillText(text, size * 0.5, size * 0.52);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

export function createVectorArrow3D(
  colorHex: string,
  labelText: string,
  isVector: boolean,
  shaftRadius = 0.026,
  headRadius = 0.068,
  headLength = 0.19,
  labelScale = 0.44,
): Motor3DVectorArrow {
  const group = new Group();
  const mat = createPedagogicalVectorMaterial({
    color: colorHex,
    emissiveIntensity: 0.42,
    clearcoat: 0.72,
  });

  const shaftGeo = new CylinderGeometry(shaftRadius, shaftRadius, 1, 14);
  const headGeo = new ConeGeometry(headRadius, headLength, 16);
  const shaft = new Mesh(shaftGeo, mat);
  const head = new Mesh(headGeo, mat);
  group.add(shaft, head);

  const labelTex = createMathSpriteTexture(labelText, colorHex, isVector);
  const labelMat = new SpriteMaterial({
    map: labelTex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const label = new Sprite(labelMat);
  label.scale.set(labelScale, labelScale, 1);
  label.renderOrder = 20;
  group.add(label);

  const setEndpoints = (from: Vector3, to: Vector3, labelOffset?: Vector3) => {
    _tmpDir.subVectors(to, from);
    const totalLen = _tmpDir.length();
    if (totalLen < 1e-4) {
      group.visible = false;
      return;
    }
    _tmpDir.divideScalar(totalLen);
    _tmpQuat.setFromUnitVectors(UP_AXIS, _tmpDir);

    const actualHeadLen = Math.min(headLength, totalLen * 0.48);
    const shaftLen = Math.max(0.01, totalLen - actualHeadLen);

    shaft.scale.set(1, shaftLen, 1);
    shaft.quaternion.copy(_tmpQuat);
    shaft.position.copy(from).addScaledVector(_tmpDir, shaftLen * 0.5);

    head.scale.set(1, actualHeadLen / headLength, 1);
    head.quaternion.copy(_tmpQuat);
    head.position.copy(from).addScaledVector(_tmpDir, shaftLen + actualHeadLen * 0.5);

    _tmpMid.copy(from).add(to).multiplyScalar(0.5);
    if (labelOffset) _tmpMid.add(labelOffset);
    label.position.copy(_tmpMid);
  };

  return {
    group,
    shaft,
    head,
    label,
    setEndpoints,
    setVisible: (visible: boolean) => {
      group.visible = visible;
    },
    dispose: () => {
      shaftGeo.dispose();
      headGeo.dispose();
      mat.dispose();
      labelTex.dispose();
      labelMat.dispose();
    },
  };
}

export type PoleBadgeHandle = {
  mesh: Mesh;
  setLabel: (text: string, colorHex?: string) => void;
  dispose: () => void;
};

export function createFaceBadge(
  width: number,
  height: number,
  initialText: string,
  textColor = '#ffffff',
  fontSize = 160,
): PoleBadgeHandle {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 16;

  let currentText = '';
  let currentColor = '';
  const draw = (text: string, color: string) => {
    if (text === currentText && color === currentColor) return;
    currentText = text;
    currentColor = color;
    if (!ctx) return;
    ctx.clearRect(0, 0, 256, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = canvasFont(fontSize, 800);
    ctx.lineWidth = 14;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(2, 6, 18, 0.72)';
    ctx.strokeText(text, 128, 134);
    ctx.fillStyle = color;
    ctx.fillText(text, 128, 134);
    tex.needsUpdate = true;
  };
  draw(initialText, textColor);

  const geo = new PlaneGeometry(width, height);
  const mat = new MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const mesh = new Mesh(geo, mat);
  return {
    mesh,
    setLabel: (text: string, colorHex = textColor) => draw(text, colorHex),
    dispose: () => {
      geo.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}

export type CurrentBeadsHandle = {
  group: Group;
  update: (
    theta: number,
    coilRadius: number,
    coilHalfLength: number,
    currentDir: -1 | 0 | 1,
    phase: number,
    visible: boolean,
  ) => void;
  dispose: () => void;
};

export function createCurrentBeadsSystem(beadsPerArm = 3): CurrentBeadsHandle {
  const group = new Group();
  // Directional glowing mini-cones oriented along instantaneous current flow (-Z or +Z)
  // so students can immediately read current direction both in motion and when paused.
  const coneGeo = new ConeGeometry(0.088, 0.24, 14);
  const coneMat = new MeshBasicMaterial({
    color: new Color('#fef08a'),
  });
  const haloGeo = new ConeGeometry(0.118, 0.29, 14);
  const haloMat = new MeshBasicMaterial({
    color: new Color(COLORS.vectorI),
    transparent: true,
    opacity: 0.34,
    blending: AdditiveBlending,
    depthWrite: false,
  });

  const redBeads: Group[] = [];
  const blueBeads: Group[] = [];
  for (let i = 0; i < beadsPerArm; i += 1) {
    for (const bucket of [redBeads, blueBeads]) {
      const node = new Group();
      node.add(new Mesh(coneGeo, coneMat), new Mesh(haloGeo, haloMat));
      group.add(node);
      bucket.push(node);
    }
  }

  return {
    group,
    update: (theta, coilRadius, coilHalfLength, currentDir, phase, visible) => {
      const active = visible && currentDir !== 0;
      group.visible = active;
      if (!active) return;

      const rx = coilRadius * Math.sin(theta);
      const ry = coilRadius * Math.cos(theta);
      const bx = -rx;
      const by = -ry;
      const zFront = coilHalfLength - 0.08;
      const zBack = -coilHalfLength + 0.08;
      const normPhase = ((phase % 1) + 1) % 1;

      // Default ConeGeometry apex points +Y:
      // rotation.x = -PI/2 -> apex points -Z (into screen)
      // rotation.x = +PI/2 -> apex points +Z (out of screen)
      const redRotX = currentDir > 0 ? -Math.PI / 2 : Math.PI / 2;
      const blueRotX = currentDir > 0 ? Math.PI / 2 : -Math.PI / 2;

      for (let i = 0; i < beadsPerArm; i += 1) {
        const frac = (normPhase + i / beadsPerArm) % 1;
        // currentDir === +1 -> Red arm flows front (+Z) to back (-Z); Blue arm back (-Z) to front (+Z)
        const redZ = currentDir > 0
          ? zFront + (zBack - zFront) * frac
          : zBack + (zFront - zBack) * frac;
        const blueZ = currentDir > 0
          ? zBack + (zFront - zBack) * frac
          : zFront + (zBack - zFront) * frac;

        const rNode = redBeads[i]!;
        rNode.position.set(rx, ry, redZ);
        rNode.rotation.set(redRotX, 0, 0);

        const bNode = blueBeads[i]!;
        bNode.position.set(bx, by, blueZ);
        bNode.rotation.set(blueRotX, 0, 0);
      }
    },
    dispose: () => {
      coneGeo.dispose();
      coneMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
    },
  };
}

export type FlexWireObstacles = {
  leadZ: number;
  wireRadius: number;
  shaftRadius: number;
  shaftZFront: number;
  bearingRadius: number;
  bearingZMin: number;
  bearingZMax: number;
  pillarHalfWidth: number;
  pillarTopY: number;
  pillarZMin: number;
  pillarZMax: number;
};

/**
 * Exact front-end obstacle bounds derived from `tools/blender/build_dc_motor.py`
 * (shaft + front index key, bronze bearing ring, and front bearing support pillar).
 */
export const DEFAULT_DC_MOTOR_WIRE_OBSTACLES: FlexWireObstacles = {
  leadZ: 2.53,
  wireRadius: 0.048,
  shaftRadius: 0.115,
  shaftZFront: 2.94,
  bearingRadius: 0.185,
  bearingZMin: 2.63,
  bearingZMax: 2.85,
  pillarHalfWidth: 0.14,
  pillarTopY: -0.15,
  pillarZMin: 2.65,
  pillarZMax: 2.83,
};

/**
 * Single-source rigid front-end obstacle primitives for the DC motor GLB,
 * shared by the runtime C-infinity wire solver and Vitest 360-degree clearance tests.
 */
export const DEFAULT_DC_MOTOR_SOLID_OBSTACLES: readonly SolidObstacle3D[] = [
  // 1. Central steel shaft + front index key
  { kind: 'cylinderZ', cx: 0, cy: 0, radius: 0.115, minZ: -1.48, maxZ: 2.94 },
  // 2. Front bronze bearing ring
  { kind: 'cylinderZ', cx: 0, cy: 0, radius: 0.185, minZ: 2.63, maxZ: 2.85 },
  // 3. Front bearing support pillar
  { kind: 'box', minX: -0.14, maxX: 0.14, minY: -1.52, maxY: -0.15, minZ: 2.65, maxZ: 2.83 },
  // 4. Base tie-bar
  { kind: 'box', minX: -0.25, maxX: 0.25, minY: -1.52, maxY: -1.38, minZ: 0.64, maxZ: 2.84 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const k = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return k * k * (3 - 2 * k);
}

function minClearanceToFrontObstacles(
  x: number,
  y: number,
  z: number,
  obs: FlexWireObstacles,
): number {
  if (obs === DEFAULT_DC_MOTOR_WIRE_OBSTACLES) {
    return minClearanceToObstacles3D(x, y, z, obs.wireRadius, DEFAULT_DC_MOTOR_SOLID_OBSTACLES);
  }
  return minClearanceToObstacles3D(x, y, z, obs.wireRadius, [
    { kind: 'cylinderZ', cx: 0, cy: 0, radius: obs.shaftRadius, minZ: -1.48, maxZ: obs.shaftZFront },
    { kind: 'cylinderZ', cx: 0, cy: 0, radius: obs.bearingRadius, minZ: obs.bearingZMin, maxZ: obs.bearingZMax },
    { kind: 'box', minX: -obs.pillarHalfWidth, maxX: obs.pillarHalfWidth, minY: -1.52, maxY: obs.pillarTopY, minZ: obs.pillarZMin, maxZ: obs.pillarZMax },
    { kind: 'box', minX: -0.25, maxX: 0.25, minY: -1.52, maxY: -1.38, minZ: 0.64, maxZ: 2.84 },
  ]);
}

/**
 * Zero-GC 360-degree collision-free flexible wire centerline solver for non-commutator modes.
 * Evaluates a pure C-infinity quartic Bezier from power terminal `p0` to rotating coil lead `(tx, ty, leadZ)`,
 * iteratively inflating ONLY the interior Bezier control points whenever any sample approaches a front
 * obstacle (bearing ring, bearing support pillar, or central shaft). Because individual sample vertices
 * are never hard-clamped, the rendered wire stays 100% silky-smooth with zero kinks or elbows.
 */
export function computeSafeFlexWirePath(
  p0x: number,
  p0y: number,
  p0z: number,
  tx: number,
  ty: number,
  termSign: -1 | 1,
  outFlatXYZ: Float32Array,
  pointCount: number,
  obs: FlexWireObstacles = DEFAULT_DC_MOTOR_WIRE_OBSTACLES,
): void {
  const r = Math.hypot(tx, ty) || 1;
  const ux = tx / r;
  const uy = ty / r;
  const sameSide = ux * termSign;
  const crossFactor = Math.max(0, -sameSide);

  // Stay on terminal's side near bottom-center so oscillating around theta=0 never snaps across pillar
  const lateralSign = sameSide >= -0.55 ? termSign : -termSign;
  const belowSmooth = smoothstep(0.35, -0.50, uy);

  // Control point A (near lead tip): smooth tangent continuation flaring past pillar when below shaft
  let ax = tx + ux * 0.22 + lateralSign * 0.36 * belowSmooth;
  let ay = ty + uy * 0.22 * (1 - 0.55 * belowSmooth);
  let az = obs.leadZ + 0.14 + 0.16 * (1 - belowSmooth);

  // Control point B (mid-arc): sweeps generously around bearing & in front of shaft tip
  let bx = ux * 0.52 + termSign * (0.28 + 0.12 * belowSmooth);
  if (belowSmooth > 0.1 && bx * lateralSign < 0.50) {
    bx = lateralSign * 0.50;
  }
  let by = uy * 0.52 + 0.18 * (1 - belowSmooth) - 0.22 * belowSmooth;
  let bz = obs.shaftZFront + 0.28 + 0.34 * crossFactor + 0.10 * (1 - belowSmooth);

  // Control point C (near power terminal): smooth vertical entry into binding post
  const cx = termSign * 0.92;
  const cy = -0.36 + 0.22 * Math.max(0, uy);
  const cz = p0z - 0.04;

  const p4z = obs.leadZ;
  const lastIdx = pointCount - 1;

  for (let attempt = 0; attempt < 10; attempt += 1) {
    let minC = Number.POSITIVE_INFINITY;
    let worstX = 0;
    let worstY = 0;
    let worstZ = 0;

    for (let i = 0; i < pointCount; i += 1) {
      const t = i / lastIdx;
      const u = 1 - t;
      const uu = u * u;
      const tt = t * t;
      const b0 = uu * uu;
      const b1 = 4 * uu * u * t;
      const b2 = 6 * uu * tt;
      const b3 = 4 * u * tt * t;
      const b4 = tt * tt;
      const x = b0 * p0x + b1 * cx + b2 * bx + b3 * ax + b4 * tx;
      const y = b0 * p0y + b1 * cy + b2 * by + b3 * ay + b4 * ty;
      const z = b0 * p0z + b1 * cz + b2 * bz + b3 * az + b4 * p4z;
      const base = i * 3;
      outFlatXYZ[base] = x;
      outFlatXYZ[base + 1] = y;
      outFlatXYZ[base + 2] = z;

      if (i > 0 && i < lastIdx) {
        const c = minClearanceToFrontObstacles(x, y, z, obs);
        if (c < minC) {
          minC = c;
          worstX = x;
          worstY = y;
          worstZ = z;
        }
      }
    }

    if (minC >= 0.042) break;

    const deficit = (0.048 - minC) * 1.5;
    if (worstY < -0.06 && Math.abs(worstX) < 0.26) {
      // Near front bearing pillar: widen smoothly laterally
      ax += lateralSign * deficit * 1.4;
      bx += lateralSign * deficit * 1.1;
      az = Math.max(obs.leadZ + 0.04, az - deficit * 0.35);
    } else {
      // Near bronze bearing / shaft tip: inflate radially & forward in Z
      const wr = Math.hypot(worstX, worstY) || 1;
      const pushX = wr > 0.05 ? worstX / wr : lateralSign;
      const pushY = wr > 0.05 ? worstY / wr : (uy >= 0 ? 1 : -0.2);
      ax += pushX * deficit * 0.85;
      ay += pushY * deficit * 0.85;
      bx += pushX * deficit * 0.95;
      by += pushY * deficit * 0.95;
      if (worstZ > 2.74) bz += deficit * 0.65;
    }
  }
}

export type DynamicWireHandle = {
  mesh: Mesh;
  updateCurve: (p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3) => void;
  updatePolyline: (flatPointsXYZ: Float32Array) => void;
  setColor: (hex: string) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
};

/**
 * Zero-GC dynamic 3D cylindrical wire updated in-place along a cubic Bezier curve.
 * Pre-allocates vertex buffers once so flexing leads in `basic` / `manual_swap`
 * never allocate or rebuild TubeGeometry per frame.
 */
export function createDynamicWire3D(
  colorHex: string,
  radius = 0.036,
  tubularSegments = 24,
  radialSegments = 10,
): DynamicWireHandle {
  const ringCount = tubularSegments + 1;
  const vertCount = ringCount * radialSegments;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  for (let i = 0; i < tubularSegments; i += 1) {
    const rowA = i * radialSegments;
    const rowB = (i + 1) * radialSegments;
    for (let j = 0; j < radialSegments; j += 1) {
      const jn = (j + 1) % radialSegments;
      indices.push(rowA + j, rowB + j, rowB + jn);
      indices.push(rowA + j, rowB + jn, rowA + jn);
    }
  }

  const geo = new BufferGeometry();
  const posAttr = new BufferAttribute(positions, 3);
  const normAttr = new BufferAttribute(normals, 3);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', normAttr);
  geo.setIndex(indices);

  const mat = new MeshStandardMaterial({
    color: new Color(colorHex),
    roughness: 0.36,
    metalness: 0.25,
  });
  const mesh = new Mesh(geo, mat);
  mesh.frustumCulled = false;

  const p = new Vector3();
  const tan = new Vector3();
  const norm = new Vector3();
  const binorm = new Vector3();
  const refVec = new Vector3();

  const evalCubic = (
    t: number,
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
    outP: Vector3,
    outT: Vector3,
  ) => {
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    outP.set(
      uuu * a.x + 3 * uu * t * b.x + 3 * u * tt * c.x + ttt * d.x,
      uuu * a.y + 3 * uu * t * b.y + 3 * u * tt * c.y + ttt * d.y,
      uuu * a.z + 3 * uu * t * b.z + 3 * u * tt * c.z + ttt * d.z,
    );
    outT.set(
      3 * uu * (b.x - a.x) + 6 * u * t * (c.x - b.x) + 3 * tt * (d.x - c.x),
      3 * uu * (b.y - a.y) + 6 * u * t * (c.y - b.y) + 3 * tt * (d.y - c.y),
      3 * uu * (b.z - a.z) + 6 * u * t * (c.z - b.z) + 3 * tt * (d.z - c.z),
    );
    if (outT.lengthSq() < 1e-8) outT.set(0, 0, 1);
    else outT.normalize();
  };

  let lastColor = colorHex;
  const cosTable = Array.from({ length: radialSegments }, (_, j) => Math.cos((j / radialSegments) * Math.PI * 2));
  const sinTable = Array.from({ length: radialSegments }, (_, j) => Math.sin((j / radialSegments) * Math.PI * 2));

  const updateCurve = (p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3) => {
    let hasPrev = false;
    for (let i = 0; i < ringCount; i += 1) {
      const t = i / tubularSegments;
      evalCubic(t, p0, p1, p2, p3, p, tan);
      if (!hasPrev) {
        refVec.set(Math.abs(tan.y) < 0.9 ? 0 : 1, Math.abs(tan.y) < 0.9 ? 1 : 0, 0);
        norm.crossVectors(tan, refVec).normalize();
        hasPrev = true;
      } else {
        norm.addScaledVector(tan, -norm.dot(tan));
        if (norm.lengthSq() < 1e-8) {
          refVec.set(Math.abs(tan.y) < 0.9 ? 0 : 1, Math.abs(tan.y) < 0.9 ? 1 : 0, 0);
          norm.crossVectors(tan, refVec).normalize();
        } else {
          norm.normalize();
        }
      }
      binorm.crossVectors(tan, norm).normalize();

      const base = i * radialSegments;
      for (let j = 0; j < radialSegments; j += 1) {
        const c = cosTable[j]!;
        const s = sinTable[j]!;
        const nx = norm.x * c + binorm.x * s;
        const ny = norm.y * c + binorm.y * s;
        const nz = norm.z * c + binorm.z * s;
        const idx = (base + j) * 3;
        positions[idx] = p.x + nx * radius;
        positions[idx + 1] = p.y + ny * radius;
        positions[idx + 2] = p.z + nz * radius;
        normals[idx] = nx;
        normals[idx + 1] = ny;
        normals[idx + 2] = nz;
      }
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
  };

  const updatePolyline = (flatPointsXYZ: Float32Array) => {
    let hasPrev = false;
    const lastRing = ringCount - 1;
    for (let i = 0; i < ringCount; i += 1) {
      const i3 = i * 3;
      p.set(flatPointsXYZ[i3]!, flatPointsXYZ[i3 + 1]!, flatPointsXYZ[i3 + 2]!);
      if (i === 0) {
        tan.set(
          flatPointsXYZ[3]! - flatPointsXYZ[0]!,
          flatPointsXYZ[4]! - flatPointsXYZ[1]!,
          flatPointsXYZ[5]! - flatPointsXYZ[2]!,
        );
      } else if (i === lastRing) {
        const prev3 = (lastRing - 1) * 3;
        tan.set(
          flatPointsXYZ[i3]! - flatPointsXYZ[prev3]!,
          flatPointsXYZ[i3 + 1]! - flatPointsXYZ[prev3 + 1]!,
          flatPointsXYZ[i3 + 2]! - flatPointsXYZ[prev3 + 2]!,
        );
      } else {
        const prev3 = (i - 1) * 3;
        const next3 = (i + 1) * 3;
        tan.set(
          flatPointsXYZ[next3]! - flatPointsXYZ[prev3]!,
          flatPointsXYZ[next3 + 1]! - flatPointsXYZ[prev3 + 1]!,
          flatPointsXYZ[next3 + 2]! - flatPointsXYZ[prev3 + 2]!,
        );
      }
      if (tan.lengthSq() < 1e-8) tan.set(0, 0, 1);
      else tan.normalize();

      if (!hasPrev) {
        refVec.set(Math.abs(tan.y) < 0.9 ? 0 : 1, Math.abs(tan.y) < 0.9 ? 1 : 0, 0);
        norm.crossVectors(tan, refVec).normalize();
        hasPrev = true;
      } else {
        norm.addScaledVector(tan, -norm.dot(tan));
        if (norm.lengthSq() < 1e-8) {
          refVec.set(Math.abs(tan.y) < 0.9 ? 0 : 1, Math.abs(tan.y) < 0.9 ? 1 : 0, 0);
          norm.crossVectors(tan, refVec).normalize();
        } else {
          norm.normalize();
        }
      }
      binorm.crossVectors(tan, norm).normalize();

      const base = i * radialSegments;
      for (let j = 0; j < radialSegments; j += 1) {
        const c = cosTable[j]!;
        const s = sinTable[j]!;
        const nx = norm.x * c + binorm.x * s;
        const ny = norm.y * c + binorm.y * s;
        const nz = norm.z * c + binorm.z * s;
        const idx = (base + j) * 3;
        positions[idx] = p.x + nx * radius;
        positions[idx + 1] = p.y + ny * radius;
        positions[idx + 2] = p.z + nz * radius;
        normals[idx] = nx;
        normals[idx + 1] = ny;
        normals[idx + 2] = nz;
      }
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
  };

  return {
    mesh,
    updateCurve,
    updatePolyline,
    setColor: (hex: string) => {
      if (hex !== lastColor) {
        lastColor = hex;
        mat.color.set(hex);
      }
    },
    setVisible: (visible: boolean) => {
      mesh.visible = visible;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

export type SparkSystemHandle = {
  group: Group;
  update: (sparkIntensity: number, timeSeconds: number, visible: boolean) => void;
  dispose: () => void;
};

export function createCommutationSparkSystem(contactX: number, contactZ: number): SparkSystemHandle {
  const group = new Group();
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 58);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.28, 'rgba(125, 211, 252, 0.92)');
    grad.addColorStop(0.62, 'rgba(250, 204, 21, 0.45)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    ctx.strokeStyle = 'rgba(224, 242, 254, 0.95)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const len = i % 2 === 0 ? 52 : 34;
      ctx.beginPath();
      ctx.moveTo(64, 64);
      ctx.lineTo(64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
      ctx.stroke();
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;

  const matL = new SpriteMaterial({
    map: tex,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    depthTest: false,
  });
  const matR = matL.clone();
  const spriteL = new Sprite(matL);
  const spriteR = new Sprite(matR);
  spriteL.position.set(-contactX, 0, contactZ);
  spriteR.position.set(contactX, 0, contactZ);
  spriteL.renderOrder = 25;
  spriteR.renderOrder = 25;

  // Short-range zero-shadow transient arc flash lighting nearby commutator & carbon brushes
  const arcLight = new PointLight(0x93d5ff, 0, 2.8, 2.0);
  arcLight.position.set(0, 0.08, contactZ + 0.16);
  arcLight.castShadow = false;
  group.add(spriteL, spriteR, arcLight);

  // Zero-GC pre-allocated micro-spark embers flung tangentially from both carbon brushes
  const EMBER_COUNT = 6;
  const emberMats: SpriteMaterial[] = [];
  const emberSprites: Sprite[] = [];
  const emberDirs: ReadonlyArray<readonly [number, number, number, number]> = [
    [-1, 0.85, 0.52, 0.15],
    [-1, 0.32, -0.88, 0.42],
    [-1, -0.58, 0.72, 0.71],
    [1, 0.82, 0.56, 0.24],
    [1, 0.36, -0.84, 0.53],
    [1, -0.54, 0.76, 0.82],
  ];
  for (let i = 0; i < EMBER_COUNT; i += 1) {
    const emMat = new SpriteMaterial({
      map: tex,
      color: i % 2 === 0 ? 0xfef08a : 0xbae6fd,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      opacity: 0,
    });
    const emSprite = new Sprite(emMat);
    emSprite.renderOrder = 26;
    group.add(emSprite);
    emberMats.push(emMat);
    emberSprites.push(emSprite);
  }

  return {
    group,
    update: (sparkIntensity, timeSeconds, visible) => {
      const active = visible && sparkIntensity > 0.04;
      group.visible = active;
      if (!active) {
        arcLight.intensity = 0;
        return;
      }
      const scale = 0.24 + 0.34 * sparkIntensity;
      spriteL.scale.set(scale, scale, 1);
      spriteR.scale.set(scale, scale, 1);
      matL.opacity = Math.min(1, sparkIntensity * 1.05);
      matR.opacity = Math.min(1, sparkIntensity * 1.05);
      matL.rotation = timeSeconds * 11;
      matR.rotation = -timeSeconds * 11;
      const flicker = 0.82 + 0.18 * Math.sin(timeSeconds * 53.0);
      arcLight.intensity = sparkIntensity * 4.2 * flicker;

      for (let i = 0; i < EMBER_COUNT; i += 1) {
        const [side, dy, dz, phaseOff] = emberDirs[i]!;
        const life = (timeSeconds * 7.5 + phaseOff) % 1;
        const reach = 0.06 + life * (0.28 + 0.22 * sparkIntensity);
        const em = emberSprites[i]!;
        em.position.set(
          side * (contactX + reach * 0.55),
          dy * reach - 0.12 * life * life,
          contactZ + dz * reach * 0.45,
        );
        const emScale = (0.065 + 0.055 * sparkIntensity) * (1 - life * 0.72);
        em.scale.set(emScale, emScale, 1);
        emberMats[i]!.opacity = Math.min(1, sparkIntensity * 1.15 * (1 - life));
      }
    },
    dispose: () => {
      tex.dispose();
      matL.dispose();
      matR.dispose();
      for (const emMat of emberMats) emMat.dispose();
    },
  };
}

/** Shared helper for creating a subtle translucent magnetic field arrow set. */
export function createMagneticFieldArrows(): {
  group: Group;
  update: (bDir: -1 | 1, visible: boolean) => void;
  dispose: () => void;
} {
  const group = new Group();
  const topArrow = createVectorArrow3D(COLORS.vectorB, 'B', true, 0.024, 0.064, 0.18, 0.44);
  const botArrow = createVectorArrow3D(COLORS.vectorB, 'B', true, 0.024, 0.064, 0.18, 0.44);

  group.add(topArrow.group, botArrow.group);

  const fromTop = new Vector3();
  const toTop = new Vector3();
  const fromBot = new Vector3();
  const toBot = new Vector3();
  const offTop = new Vector3(0, 0.22, 0);
  const offBot = new Vector3(0, -0.22, 0);

  return {
    group,
    update: (bDir, visible) => {
      group.visible = visible;
      if (!visible) return;
      // bDir = -1 means N on right (+X) -> S on left (-X)
      const xStart = -0.96 * bDir;
      const xEnd = 0.96 * bDir;
      fromTop.set(xStart, 1.16, 0.12);
      toTop.set(xEnd, 1.16, 0.12);
      fromBot.set(xStart, -1.16, 0.12);
      toBot.set(xEnd, -1.16, 0.12);
      topArrow.setEndpoints(fromTop, toTop, offTop);
      botArrow.setEndpoints(fromBot, toBot, offBot);
      topArrow.setVisible(true);
      botArrow.setVisible(true);
    },
    dispose: () => {
      topArrow.dispose();
      botArrow.dispose();
    },
  };
}
