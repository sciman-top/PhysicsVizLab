import {
  ConeGeometry,
  CubicBezierCurve3,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  TubeGeometry,
  Vector3,
} from 'three';
import type { TerminalId } from './helixMath';
import v3Spec from '../../../assets/models/rheostat/rheostat.source.json';

export type ExternalLeadEntry = {
  group: Group;
  curve: CubicBezierCurve3;
  arrow: Group;
};

export type ExternalLeadsSystem = {
  root: Group;
  leads: Record<TerminalId, ExternalLeadEntry>;
  update: (visible: boolean, inTerm: TerminalId, outTerm: TerminalId) => void;
  /** Applies subtle physical pendular sway (radians) to active flexible leads during slider motion. */
  setSway: (swayRad: number) => void;
};

/**
 * 3D external cyan circuit leads + insulated rubber boots & brass collars +
 * inset glowing pink/red directional cone arrows attached to A, B, C, D.
 */
export function createExternalLeadsSystem(): ExternalLeadsSystem {
  const root = new Group();
  root.name = 'ExternalLeadsSystem_V3';

  // Silicone-insulated laboratory test lead with soft clearcoat sheen
  const wireMat = new MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
  });
  // Crisp high-contrast directional current cone with satin enamel finish
  const arrowMat = new MeshPhysicalMaterial({
    color: 0xff1e56,
    emissive: 0xe11d48,
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.12,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
  });
  const plugBootMat = new MeshPhysicalMaterial({
    color: 0x111827,
    roughness: 0.42,
    metalness: 0.08,
    clearcoat: 0.2,
    clearcoatRoughness: 0.35,
  });
  const plugBrassMat = new MeshPhysicalMaterial({
    color: 0xe0b94a,
    roughness: 0.20,
    metalness: 0.94,
    anisotropy: 0.48,
    anisotropyRotation: 0,
    envMapIntensity: 1.35,
  });

  const abTermX = v3Spec.length / 2 + 0.14;
  const defs: Record<TerminalId, [Vector3, Vector3, Vector3, Vector3]> = {
    A: [
      new Vector3(-abTermX, -1.24, 1.48),
      new Vector3(-(abTermX + 1.15), -1.75, 2.3),
      new Vector3(-6.0, -2.55, 3.0),
      new Vector3(-9.2, -3.5, 3.6),
    ],
    B: [
      new Vector3(abTermX, -1.24, 1.48),
      new Vector3(abTermX + 1.15, -1.75, 2.3),
      new Vector3(6.0, -2.55, 3.0),
      new Vector3(9.2, -3.5, 3.6),
    ],
    C: [
      new Vector3(-4.12, 1.78, 0),
      new Vector3(-5.2, 2.25, -0.25),
      new Vector3(-7.0, 3.1, -0.6),
      new Vector3(-9.6, 4.2, -0.9),
    ],
    D: [
      new Vector3(4.12, 1.78, 0),
      new Vector3(5.2, 2.25, -0.25),
      new Vector3(7.0, 3.1, -0.6),
      new Vector3(9.6, 4.2, -0.9),
    ],
  };

  const leads = {} as Record<TerminalId, ExternalLeadEntry>;
  const yAxis = new Vector3(0, 1, 0);

  for (const id of ['A', 'B', 'C', 'D'] as const) {
    const [p0, p1, p2, p3] = defs[id];
    const curve = new CubicBezierCurve3(p0, p1, p2, p3);
    const group = new Group();
    group.name = `ExternalLead_${id}`;

    const tube = new Mesh(new TubeGeometry(curve, 36, 0.062, 12, false), wireMat);
    group.add(tube);

    // Insulated rubber boot + brass crimp collar at binding post entry (t = 0)
    const entryDir = curve.getTangent(0.01).normalize();
    const plug = new Group();
    const brassRing = new Mesh(new CylinderGeometry(0.088, 0.088, 0.14, 16), plugBrassMat);
    brassRing.position.y = 0.05;
    const boot = new Mesh(new CylinderGeometry(0.082, 0.105, 0.28, 16), plugBootMat);
    boot.position.y = 0.24;
    plug.add(brassRing, boot);
    plug.position.copy(p0);
    plug.quaternion.setFromUnitVectors(yAxis, entryDir);
    group.add(plug);

    const arrow = new Group();
    const cone = new Mesh(new ConeGeometry(0.18, 0.46, 20), arrowMat);
    cone.position.y = 0.14;
    const collar = new Mesh(new CylinderGeometry(0.095, 0.095, 0.14, 18), arrowMat);
    collar.position.y = -0.14;
    arrow.add(cone, collar);

    arrow.position.copy(curve.getPoint(0.24));
    group.add(arrow);
    group.visible = false;
    root.add(group);
    leads[id] = { group, curve, arrow };
  }

  return {
    root,
    leads,
    update(visible, inTerm, outTerm) {
      for (const id of ['A', 'B', 'C', 'D'] as const) {
        const entry = leads[id];
        if (!visible || (id !== inTerm && id !== outTerm)) {
          entry.group.visible = false;
          continue;
        }
        entry.group.visible = true;
        const tangent = entry.curve.getTangent(0.24).normalize();
        const dir = id === inTerm ? tangent.clone().negate() : tangent;
        entry.arrow.quaternion.setFromUnitVectors(yAxis, dir);
      }
    },
    setSway(swayRad: number) {
      const clamped = Math.max(-0.045, Math.min(0.045, swayRad));
      leads.A.group.rotation.z = clamped;
      leads.B.group.rotation.z = clamped;
      leads.C.group.rotation.z = clamped * 0.65;
      leads.D.group.rotation.z = clamped * 0.65;
    },
  };
}

/**
 * Computes exact perpendicular-upward surface normal on a 3D wire curve
 * so the runner's boot soles always plant flush on the top surface of slanted leads.
 */
export function sampleExternalLeadSurface(
  lead: Pick<ExternalLeadEntry, 'curve'>,
  uLead: number,
  inflow: boolean,
): { pos: Vector3; fwd: Vector3; up: Vector3 } {
  const tSpan = 0.72;
  const tCurve = inflow ? tSpan * (1 - uLead) : tSpan * uLead;
  const pt = lead.curve.getPoint(tCurve);
  const tang = lead.curve.getTangent(tCurve).normalize();
  const fwd = inflow ? tang.clone().negate() : tang;
  const worldUp = new Vector3(0, 1, 0);
  const up = worldUp.clone().addScaledVector(fwd, -worldUp.dot(fwd));
  if (up.lengthSq() < 1e-4) up.set(0, 0, 1);
  else up.normalize();
  const pos = pt.clone().addScaledVector(up, 0.062);
  return { pos, fwd, up };
}
