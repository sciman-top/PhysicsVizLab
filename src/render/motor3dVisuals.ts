import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { COLORS, canvasFont, canvasMathFont } from '../design/tokens';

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
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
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
  const mat = new MeshStandardMaterial({
    color: new Color(colorHex),
    emissive: new Color(colorHex),
    emissiveIntensity: 0.56,
    roughness: 0.28,
    metalness: 0.14,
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

export type DynamicWireHandle = {
  mesh: Mesh;
  updateCurve: (p0: Vector3, p1: Vector3, p2: Vector3, p3: Vector3) => void;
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

  return {
    mesh,
    updateCurve,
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

export type EquilibriumLeverHandle = {
  group: Group;
  update: (
    theta: number,
    coilRadius: number,
    leverArmFactor: number,
    showLever: boolean,
  ) => void;
  dispose: () => void;
};

export function createEquilibriumAndLeverSystem(): EquilibriumLeverHandle {
  const group = new Group();

  // 1. Vertical equilibrium dashed reference line
  const eqGeo = new BufferGeometry();
  eqGeo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1.18, 0, 0, 1.18, 0]), 3));
  const eqMat = new LineDashedMaterial({
    color: new Color('#94a3b8'),
    dashSize: 0.08,
    gapSize: 0.07,
    transparent: true,
    opacity: 0.42,
  });
  const eqLine = new Line(eqGeo, eqMat);
  eqLine.computeLineDistances();
  group.add(eqLine);

  // 2. Horizontal perpendicular lever arm (r * sin(theta)) from axis to vertical line of action
  const armPos = new Float32Array(6);
  const armGeo = new BufferGeometry();
  const armAttr = new BufferAttribute(armPos, 3);
  armGeo.setAttribute('position', armAttr);
  const armMat = new LineDashedMaterial({
    color: new Color('#38bdf8'),
    dashSize: 0.06,
    gapSize: 0.045,
    transparent: true,
    opacity: 0.9,
    depthTest: true,
  });
  const armLine = new Line(armGeo, armMat);
  armLine.renderOrder = 15;
  group.add(armLine);

  // 3. Vertical projection guide from arm foot to red coil arm
  const projPos = new Float32Array(6);
  const projGeo = new BufferGeometry();
  const projAttr = new BufferAttribute(projPos, 3);
  projGeo.setAttribute('position', projAttr);
  const projMat = new LineBasicMaterial({
    color: new Color(COLORS.vectorF),
    transparent: true,
    opacity: 0.48,
    depthTest: true,
  });
  const projLine = new Line(projGeo, projMat);
  projLine.renderOrder = 14;
  group.add(projLine);

  const footGeo = new SphereGeometry(0.042, 12, 10);
  const footMat = new MeshBasicMaterial({ color: new Color('#7dd3fc'), depthTest: true });
  const footDot = new Mesh(footGeo, footMat);
  footDot.renderOrder = 16;
  group.add(footDot);

  const nearColor = new Color('#fbbf24');
  const idleColor = new Color('#94a3b8');

  return {
    group,
    update: (theta, coilRadius, leverArmFactor, showLever) => {
      const nearEq = Math.abs(Math.sin(theta)) < 0.14;
      eqMat.color.copy(nearEq ? nearColor : idleColor);
      eqMat.opacity = nearEq ? 0.78 : 0.34;

      const visibleLever = showLever && leverArmFactor > 0.08;
      armLine.visible = visibleLever;
      projLine.visible = visibleLever;
      footDot.visible = visibleLever;
      if (!visibleLever) return;

      const rx = coilRadius * Math.sin(theta);
      const ry = coilRadius * Math.cos(theta);
      armPos[0] = 0; armPos[1] = 0; armPos[2] = 0;
      armPos[3] = rx; armPos[4] = 0; armPos[5] = 0;
      armAttr.needsUpdate = true;
      armLine.computeLineDistances();

      projPos[0] = rx; projPos[1] = 0; projPos[2] = 0;
      projPos[3] = rx; projPos[4] = ry; projPos[5] = 0;
      projAttr.needsUpdate = true;

      footDot.position.set(rx, 0, 0);
    },
    dispose: () => {
      eqGeo.dispose();
      eqMat.dispose();
      armGeo.dispose();
      armMat.dispose();
      projGeo.dispose();
      projMat.dispose();
      footGeo.dispose();
      footMat.dispose();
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
  group.add(spriteL, spriteR);

  return {
    group,
    update: (sparkIntensity, timeSeconds, visible) => {
      const active = visible && sparkIntensity > 0.04;
      group.visible = active;
      if (!active) return;
      const scale = 0.24 + 0.34 * sparkIntensity;
      spriteL.scale.set(scale, scale, 1);
      spriteR.scale.set(scale, scale, 1);
      matL.opacity = Math.min(1, sparkIntensity * 1.05);
      matR.opacity = Math.min(1, sparkIntensity * 1.05);
      matL.rotation = timeSeconds * 11;
      matR.rotation = -timeSeconds * 11;
    },
    dispose: () => {
      tex.dispose();
      matL.dispose();
      matR.dispose();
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
  // Subtle translucent mid-plane guide arrows (no duplicate text)
  const midBackGeo = new PlaneGeometry(1.72, 0.018);
  const midMat = new MeshBasicMaterial({
    color: new Color(COLORS.vectorB),
    transparent: true,
    opacity: 0.22,
    side: DoubleSide,
    depthWrite: false,
  });
  const midLineTop = new Mesh(midBackGeo, midMat);
  midLineTop.position.set(0, 0.56, -0.45);
  const midLineBot = new Mesh(midBackGeo, midMat);
  midLineBot.position.set(0, -0.56, -0.45);

  group.add(topArrow.group, botArrow.group, midLineTop, midLineBot);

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
      midBackGeo.dispose();
      midMat.dispose();
    },
  };
}
