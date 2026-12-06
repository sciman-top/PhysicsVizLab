import {
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';

const CHIBI_SCALE = 0.58;

export type ChibiRunner = {
  root: Group;
  /** Updates procedural gait with continuous speedFactor in [0, 1] (or boolean isFast). */
  updateGait: (phase: number, speedFactor: number | boolean) => void;
};

/**
 * Computes exact lowest local Y of a leg's boot sole given hip & knee X rotations.
 * Three.js +X rotation on downward vector (0, -L, 0):
 *   y' = -L * cos(a),  z' = -L * sin(a)
 * Positive knee rotation bends the calf BACKWARD (-Z), matching real human knees.
 */
export function computeLegSoleMinY(hipA: number, kneeA: number): number {
  const hipY = 0.46;
  const thighL = 0.22;
  const soleY = -0.2425;
  const heelZ = -0.095;
  const toeZ = 0.175;

  const kneeY = hipY - thighL * Math.cos(hipA);
  const tot = hipA + kneeA;
  const cosT = Math.cos(tot);
  const sinT = Math.sin(tot);

  const yHeel = kneeY + soleY * cosT - heelZ * sinT;
  const yToe = kneeY + soleY * cosT - toeZ * sinT;
  return Math.min(yHeel, yToe);
}

/**
 * Full chibi current-explorer character with anatomically accurate forward kinematics:
 * - Anatomically backward-bending knees & seamless spherical joints
 * - Exact analytical ground-contact solver pinning stance boot sole to local Y = 0
 * - Raised back-tilted safety helmet keeping expressive eyes & brows 100% visible
 * - Lightning bolt chest emblem + dynamically fluttering red scarf tail
 */
export function createChibiRunner(): ChibiRunner {
  const charGroup = new Group();
  charGroup.name = 'V3_ChibiExplorer';

  const rigGroup = new Group();
  charGroup.add(rigGroup);

  const skinMat = new MeshStandardMaterial({ color: 0xffe2d6, roughness: 0.34 });
  const eyeMat = new MeshBasicMaterial({ color: 0x0f172a });
  const eyeIrisMat = new MeshBasicMaterial({ color: 0x1d4ed8 });
  const eyeWhiteMat = new MeshBasicMaterial({ color: 0xffffff });
  const blushMat = new MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.55 });
  const mouthMat = new MeshBasicMaterial({ color: 0xe11d48 });
  const hairMat = new MeshStandardMaterial({ color: 0x451a03, roughness: 0.72 });

  const helmetMat = new MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.15, metalness: 0.10 });
  const helmetStripeMat = new MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.15 });
  const lampLedMat = new MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 1.3 });
  const jacketMat = new MeshStandardMaterial({ color: 0x0284c7, roughness: 0.36 });
  const collarMat = new MeshStandardMaterial({ color: 0x0369a1, roughness: 0.45 });
  const hiVisMat = new MeshStandardMaterial({ color: 0xfde047, emissive: 0xfacc15, emissiveIntensity: 0.25, roughness: 0.3 });
  const scarfMat = new MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.45 });
  const pantMat = new MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.48 });
  const bootMat = new MeshStandardMaterial({ color: 0xea580c, roughness: 0.38 });
  const bootCuffMat = new MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.65 });
  const soleMat = new MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 });
  const packMat = new MeshStandardMaterial({ color: 0x854d0e, roughness: 0.65 });
  const bedrollMat = new MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 });
  const brassMat = new MeshStandardMaterial({ color: 0xd4af37, roughness: 0.22, metalness: 0.92 });
  const probeRedMat = new MeshStandardMaterial({ color: 0xef4444, roughness: 0.28 });
  const probeLedMat = new MeshStandardMaterial({ color: 0xff0033, emissive: 0xff0033, emissiveIntensity: 1.2 });

  // 1. Articulated legs with spherical joints & rounded hiking boots
  const createLeg = (isRight: boolean) => {
    const hip = new Group();
    hip.position.set(isRight ? 0.15 : -0.15, 0.46, 0);

    hip.add(new Mesh(new SphereGeometry(0.092, 12, 10), pantMat));

    const thighGeo = new CylinderGeometry(0.088, 0.076, 0.22, 14);
    thighGeo.translate(0, -0.11, 0);
    hip.add(new Mesh(thighGeo, pantMat));

    const knee = new Group();
    knee.position.set(0, -0.22, 0);

    knee.add(new Mesh(new SphereGeometry(0.078, 12, 10), pantMat));
    const pad = new Mesh(new SphereGeometry(0.045, 10, 8), bootMat);
    pad.scale.set(1.1, 0.9, 0.55);
    pad.position.set(0, 0, 0.062);
    knee.add(pad);

    const calfGeo = new CylinderGeometry(0.074, 0.068, 0.15, 14);
    calfGeo.translate(0, -0.075, 0);
    knee.add(new Mesh(calfGeo, pantMat));

    const cuffGeo = new CylinderGeometry(0.086, 0.088, 0.055, 14);
    cuffGeo.translate(0, -0.13, 0);
    knee.add(new Mesh(cuffGeo, bootCuffMat));

    const heelGeo = new CylinderGeometry(0.085, 0.09, 0.09, 14);
    heelGeo.translate(0, -0.175, -0.01);
    knee.add(new Mesh(heelGeo, bootMat));

    const midBootGeo = new BoxGeometry(0.165, 0.085, 0.12);
    midBootGeo.translate(0, -0.178, 0.045);
    knee.add(new Mesh(midBootGeo, bootMat));

    const toeCap = new Mesh(new SphereGeometry(0.084, 14, 12), bootMat);
    toeCap.scale.set(1.0, 0.62, 1.12);
    toeCap.position.set(0, -0.184, 0.105);
    knee.add(toeCap);

    for (const lz of [0.055, 0.09]) {
      const lace = new Mesh(new CylinderGeometry(0.01, 0.01, 0.095, 8), eyeWhiteMat);
      lace.rotation.z = Math.PI / 2;
      lace.position.set(0, -0.145, lz);
      knee.add(lace);
    }

    const midsole = new Mesh(new CylinderGeometry(0.094, 0.096, 0.024, 16), eyeWhiteMat);
    midsole.scale.set(1.0, 1.0, 1.42);
    midsole.position.set(0, -0.214, 0.042);
    knee.add(midsole);

    const sole = new Mesh(new CylinderGeometry(0.098, 0.098, 0.025, 16), soleMat);
    sole.scale.set(1.0, 1.0, 1.44);
    sole.position.set(0, -0.230, 0.042);
    knee.add(sole);

    hip.add(knee);
    return { hip, knee };
  };
  const leftLeg = createLeg(false);
  const rightLeg = createLeg(true);
  rigGroup.add(leftLeg.hip, rightLeg.hip);

  // 2. Unified upper body
  const bodyGroup = new Group();
  bodyGroup.position.y = 0.46;

  const beltGeo = new CylinderGeometry(0.26, 0.26, 0.08, 18);
  beltGeo.translate(0, 0.04, 0);
  bodyGroup.add(new Mesh(beltGeo, bootMat));

  const buckleGeo = new BoxGeometry(0.09, 0.065, 0.04);
  buckleGeo.translate(0, 0.04, 0.26);
  bodyGroup.add(new Mesh(buckleGeo, brassMat));

  const jacketGeo = new CylinderGeometry(0.295, 0.255, 0.38, 18);
  jacketGeo.translate(0, 0.23, 0);
  bodyGroup.add(new Mesh(jacketGeo, jacketMat));

  const collarGeo = new CylinderGeometry(0.21, 0.24, 0.08, 16);
  collarGeo.translate(0, 0.42, 0);
  bodyGroup.add(new Mesh(collarGeo, collarMat));

  for (const sx of [-0.12, 0.12]) {
    const strap = new Mesh(new BoxGeometry(0.045, 0.34, 0.03), hiVisMat);
    strap.position.set(sx, 0.24, 0.265);
    bodyGroup.add(strap);
  }

  const boltTop = new Mesh(new ConeGeometry(0.055, 0.11, 4), hiVisMat);
  boltTop.position.set(0.012, 0.275, 0.285);
  boltTop.rotation.z = -0.35;
  const boltBot = new Mesh(new ConeGeometry(0.055, 0.11, 4), hiVisMat);
  boltBot.position.set(-0.012, 0.215, 0.285);
  boltBot.rotation.z = Math.PI - 0.35;
  bodyGroup.add(boltTop, boltBot);

  const scarfRing = new Mesh(new TorusGeometry(0.215, 0.048, 10, 20), scarfMat);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 0.415, 0.01);
  bodyGroup.add(scarfRing);

  const scarfTail1 = new Group();
  scarfTail1.position.set(0.05, 0.40, -0.20);
  const tail1Geo = new BoxGeometry(0.11, 0.032, 0.24);
  tail1Geo.translate(0, 0, -0.12);
  scarfTail1.add(new Mesh(tail1Geo, scarfMat));

  const scarfTail2 = new Group();
  scarfTail2.position.set(0, 0, -0.23);
  const tail2Geo = new BoxGeometry(0.095, 0.026, 0.22);
  tail2Geo.translate(0, 0, -0.11);
  scarfTail2.add(new Mesh(tail2Geo, scarfMat));
  scarfTail1.add(scarfTail2);
  bodyGroup.add(scarfTail1);

  const packGeo = new BoxGeometry(0.28, 0.34, 0.21);
  packGeo.translate(0, 0.21, -0.22);
  bodyGroup.add(new Mesh(packGeo, packMat));

  const packLatch = new Mesh(new BoxGeometry(0.08, 0.05, 0.03), brassMat);
  packLatch.position.set(0, 0.24, -0.33);
  bodyGroup.add(packLatch);

  const bedrollGeo = new CylinderGeometry(0.085, 0.085, 0.35, 16);
  bedrollGeo.rotateZ(Math.PI / 2);
  bedrollGeo.translate(0, 0.42, -0.22);
  bodyGroup.add(new Mesh(bedrollGeo, bedrollMat));

  // 3. Articulated arms
  const createArm = (isRight: boolean) => {
    const shoulder = new Group();
    shoulder.position.set(isRight ? 0.33 : -0.33, 0.32, 0);

    shoulder.add(new Mesh(new SphereGeometry(0.086, 12, 10), jacketMat));

    const upperGeo = new CylinderGeometry(0.078, 0.068, 0.21, 14);
    upperGeo.translate(0, -0.105, 0);
    shoulder.add(new Mesh(upperGeo, jacketMat));

    const elbow = new Group();
    elbow.position.set(0, -0.21, 0);
    elbow.rotation.x = -0.95;

    elbow.add(new Mesh(new SphereGeometry(0.070, 12, 10), jacketMat));

    const foreGeo = new CylinderGeometry(0.068, 0.064, 0.16, 14);
    foreGeo.translate(0, -0.08, 0);
    elbow.add(new Mesh(foreGeo, jacketMat));

    const cuff = new Mesh(new CylinderGeometry(0.074, 0.074, 0.032, 14), eyeWhiteMat);
    cuff.position.set(0, -0.165, 0);
    elbow.add(cuff);

    const fistGeo = new SphereGeometry(0.086, 14, 12);
    fistGeo.translate(0, -0.215, 0);
    elbow.add(new Mesh(fistGeo, skinMat));

    shoulder.add(elbow);
    return { shoulder, elbow };
  };
  const leftArm = createArm(false);
  const rightArm = createArm(true);
  bodyGroup.add(leftArm.shoulder, rightArm.shoulder);

  const probeGroup = new Group();
  const probeBodyGeo = new CylinderGeometry(0.025, 0.025, 0.28, 12);
  probeBodyGeo.rotateX(Math.PI / 3);
  probeBodyGeo.translate(0, -0.17, 0.12);
  probeGroup.add(new Mesh(probeBodyGeo, probeRedMat));

  const probeTipGeo = new ConeGeometry(0.02, 0.08, 12);
  probeTipGeo.rotateX(Math.PI / 3);
  probeTipGeo.translate(0, -0.07, 0.22);
  probeGroup.add(new Mesh(probeTipGeo, brassMat));

  const probeLedGeo = new SphereGeometry(0.02, 10, 10);
  probeLedGeo.translate(0, -0.03, 0.25);
  probeGroup.add(new Mesh(probeLedGeo, probeLedMat));
  rightArm.elbow.add(probeGroup);

  // 4. Sculpted expressive chibi head
  const headGroup = new Group();
  headGroup.position.set(0, 0.49, 0.02);
  headGroup.add(new Mesh(new SphereGeometry(0.38, 28, 24), skinMat));

  for (const ox of [-0.365, 0.365]) {
    const ear = new Mesh(new SphereGeometry(0.08, 12, 10), skinMat);
    ear.scale.set(0.65, 1.0, 0.8);
    ear.position.set(ox, -0.02, 0.0);
    headGroup.add(ear);
  }

  const nose = new Mesh(new SphereGeometry(0.032, 10, 8), skinMat);
  nose.position.set(0, -0.035, 0.375);
  headGroup.add(nose);

  for (const ox of [-0.135, 0.135]) {
    const eye = new Mesh(new SphereGeometry(0.076, 16, 14), eyeMat);
    eye.scale.set(0.86, 1.25, 0.42);
    eye.position.set(ox, 0.02, 0.352);
    headGroup.add(eye);

    const iris = new Mesh(new SphereGeometry(0.044, 12, 10), eyeIrisMat);
    iris.scale.set(0.85, 0.9, 0.35);
    iris.position.set(ox, -0.015, 0.372);
    headGroup.add(iris);

    const hi = new Mesh(new SphereGeometry(0.030, 10, 10), eyeWhiteMat);
    hi.position.set(ox - 0.022, 0.062, 0.382);
    headGroup.add(hi);

    const hiSub = new Mesh(new SphereGeometry(0.015, 10, 10), eyeWhiteMat);
    hiSub.position.set(ox + 0.024, -0.008, 0.380);
    headGroup.add(hiSub);

    const blush = new Mesh(new CircleGeometry(0.066, 16), blushMat);
    blush.position.set(ox * 1.32, -0.09, 0.352);
    blush.rotation.y = ox > 0 ? 0.32 : -0.32;
    headGroup.add(blush);

    const browGeo = new TorusGeometry(0.052, 0.013, 8, 14, Math.PI * 0.56);
    browGeo.rotateZ(Math.PI * 0.22);
    const brow = new Mesh(browGeo, hairMat);
    brow.position.set(ox, 0.115, 0.352);
    brow.rotation.z = ox > 0 ? -0.14 : 0.14;
    headGroup.add(brow);
  }

  const mouthGeo = new TorusGeometry(0.068, 0.016, 8, 16, Math.PI * 0.78);
  mouthGeo.rotateZ(Math.PI * 1.11);
  const mouth = new Mesh(mouthGeo, mouthMat);
  mouth.position.set(0, -0.105, 0.362);
  headGroup.add(mouth);

  const backHairGeo = new SphereGeometry(0.392, 24, 18, Math.PI * 0.92, Math.PI * 1.16, Math.PI * 0.28, Math.PI * 0.56);
  headGroup.add(new Mesh(backHairGeo, hairMat));

  for (const bx of [-0.14, 0, 0.14]) {
    const bang = new Mesh(new ConeGeometry(0.065, 0.14, 10), hairMat);
    bang.position.set(bx, 0.19, 0.31);
    bang.rotation.x = Math.PI + 0.25;
    bang.rotation.z = bx * 1.1;
    headGroup.add(bang);
  }
  for (const ox of [-0.33, 0.33]) {
    const hairLock = new Mesh(new ConeGeometry(0.09, 0.22, 10), hairMat);
    hairLock.position.set(ox, -0.04, 0.12);
    hairLock.rotation.z = ox > 0 ? -0.38 : 0.38;
    headGroup.add(hairLock);
  }

  const helmetGroup = new Group();
  helmetGroup.position.set(0, 0.155, -0.03);
  helmetGroup.rotation.x = -0.22;

  const capGeo = new SphereGeometry(0.425, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.49);
  helmetGroup.add(new Mesh(capGeo, helmetMat));

  const ridgeGeo = new TorusGeometry(0.415, 0.042, 10, 24, Math.PI * 0.84);
  ridgeGeo.rotateY(Math.PI / 2);
  ridgeGeo.rotateX(Math.PI * 0.08);
  helmetGroup.add(new Mesh(ridgeGeo, helmetMat));

  const brimGeo = new CylinderGeometry(0.51, 0.525, 0.042, 32);
  brimGeo.translate(0, 0.01, 0.075);
  helmetGroup.add(new Mesh(brimGeo, helmetMat));

  const bandGeo = new CylinderGeometry(0.432, 0.432, 0.045, 28, 1, true);
  bandGeo.translate(0, 0.065, 0);
  helmetGroup.add(new Mesh(bandGeo, helmetStripeMat));

  const lampBaseGeo = new CylinderGeometry(0.115, 0.125, 0.10, 28);
  lampBaseGeo.rotateX(Math.PI / 2);
  lampBaseGeo.translate(0, 0.19, 0.41);
  helmetGroup.add(new Mesh(lampBaseGeo, brassMat));

  const lampLens = new Mesh(new SphereGeometry(0.095, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), lampLedMat);
  lampLens.rotation.x = Math.PI / 2;
  lampLens.scale.set(1, 0.45, 1);
  lampLens.position.set(0, 0.19, 0.455);
  helmetGroup.add(lampLens);

  headGroup.add(helmetGroup);

  bodyGroup.add(headGroup);
  rigGroup.add(bodyGroup);
  charGroup.scale.setScalar(CHIBI_SCALE);

  return {
    root: charGroup,
    updateGait(phase: number, speedFactor: number | boolean) {
      const s = typeof speedFactor === 'boolean'
        ? (speedFactor ? 1 : 0)
        : Math.max(0, Math.min(1, speedFactor));
      const strideAmp = 0.92 + 0.14 * s;
      const armAmp = 0.96 + 0.22 * s;

      const lSin = Math.sin(phase);
      const lCos = Math.cos(phase);
      const rSin = -lSin;
      const rCos = -lCos;

      const lHip = -lSin * strideAmp;
      const rHip = -rSin * strideAmp;

      const lSwing = Math.max(0, lCos);
      const rSwing = Math.max(0, rCos);
      const lKnee = 0.12 + 1.08 * Math.pow(lSwing, 1.3);
      const rKnee = 0.12 + 1.08 * Math.pow(rSwing, 1.3);

      leftLeg.hip.rotation.x = lHip;
      rightLeg.hip.rotation.x = rHip;
      leftLeg.knee.rotation.x = lKnee;
      rightLeg.knee.rotation.x = rKnee;

      const lowestSoleY = Math.min(
        computeLegSoleMinY(lHip, lKnee),
        computeLegSoleMinY(rHip, rKnee),
      );
      const sprintFlight = s * Math.max(0, Math.abs(lSin) - 0.86) * 0.25;
      rigGroup.position.y = -lowestSoleY + sprintFlight;

      leftArm.shoulder.rotation.x = lSin * armAmp;
      rightArm.shoulder.rotation.x = rSin * armAmp;
      leftArm.elbow.rotation.x = -0.78 - Math.max(0, -lSin) * 0.55;
      rightArm.elbow.rotation.x = -0.78 - Math.max(0, -rSin) * 0.55;

      const baseLean = 0.19 + 0.09 * s;
      bodyGroup.rotation.x = baseLean + Math.abs(lSin) * 0.05;
      bodyGroup.rotation.y = -lSin * (0.09 + 0.05 * s);
      bodyGroup.rotation.z = lSin * (0.07 - 0.02 * s);

      headGroup.rotation.x = -baseLean * 0.65 + Math.cos(phase * 2) * 0.04;
      headGroup.rotation.y = lSin * 0.07;

      scarfTail1.rotation.x = (-0.36 + 0.54 * s) + Math.sin(phase * 2) * (0.08 + 0.08 * s);
      scarfTail1.rotation.y = Math.cos(phase) * (0.14 + 0.14 * s);
      scarfTail2.rotation.x = Math.sin(phase * 2 - 0.9) * (0.14 + 0.14 * s);
      scarfTail2.rotation.y = Math.sin(phase - 0.7) * (0.16 + 0.18 * s);

      lampLedMat.emissiveIntensity = 1.15 + 0.7 * s;
    },
  };
}

const _basisRight = new Vector3();
const _basisUp = new Vector3();
const _basisFwd = new Vector3();
const _basisMat = new Matrix4();
const _basisQuat = new Quaternion();

/**
 * Aligns the chibi runner on any 3D surface:
 *   local +Z = forward running direction
 *   local +Y = outward surface normal (feet planted on wire/slider/rod, head outward)
 * When `slerpAlpha < 1`, smoothly interpolates rotation via spherical slerp so
 * tight geometric junctions never produce a single-frame orientation snap.
 */
export function setCharacterOrientation(
  root: Group,
  pos: Vector3,
  fwd: Vector3,
  up: Vector3,
  slerpAlpha = 1,
): void {
  _basisFwd.copy(fwd).normalize();
  _basisUp.copy(up).normalize();
  _basisRight.crossVectors(_basisUp, _basisFwd);
  if (_basisRight.lengthSq() < 1e-6) {
    _basisRight.set(1, 0, 0);
  } else {
    _basisRight.normalize();
  }
  _basisUp.crossVectors(_basisFwd, _basisRight).normalize();
  _basisMat.makeBasis(_basisRight, _basisUp, _basisFwd);
  _basisQuat.setFromRotationMatrix(_basisMat);
  root.position.copy(pos);
  if (slerpAlpha >= 0.999) {
    root.quaternion.copy(_basisQuat);
  } else {
    root.quaternion.slerp(_basisQuat, Math.max(0.05, Math.min(1, slerpAlpha)));
  }
}
