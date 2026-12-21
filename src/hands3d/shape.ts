import { Vector3, type Object3D, type SkinnedMesh } from "three";
import { vertex } from "./contact";

const WRIST_PLANE = new Vector3(0, 0.35, 1);
const WRIST_SCALE = new Vector3(1.02, 1.01, 1);
const FOREARM_SCALE = new Vector3(1.29, 1.22, 1);

export function extendWrist(mesh: SkinnedMesh) {
  const position = mesh.geometry.getAttribute("position");
  const inverse = mesh.matrixWorld.clone().invert();
  for (let i = 0; i < position.count; i++) {
    const p = vertex(mesh, i);
    const depth = p.dot(WRIST_PLANE);
    if (depth < 0.15) continue;
    const end = depth > 0.42;
    p.multiply(end ? FOREARM_SCALE : WRIST_SCALE);
    p.z += end ? 2.2 : 0.22;
    p.applyMatrix4(inverse);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  position.needsUpdate = true;
}

const SLIM: Record<string, [number, number]> = {
  "thumb-phalanx-proximal": [1, 1.04],
  "thumb-phalanx-distal": [0.93, 0.88],
  "phalanx-proximal": [0.97, 0.95],
  "phalanx-intermediate": [0.95, 0.86],
  "phalanx-distal": [0.87, 0.81],
};
const PARTS = [
  "metacarpal",
  "phalanx-proximal",
  "phalanx-intermediate",
  "phalanx-distal",
  "tip",
];
const LONGER = [1, 1, 1.14, 1.1, 1.04];
const THUMB_LONGER = [1, 1.12, 1.07, 1.34];

function slimFor(name: string) {
  const key = Object.keys(SLIM).find((k) => name.endsWith(k));
  return key && name.startsWith("thumb") === key.startsWith("thumb")
    ? SLIM[key]
    : undefined;
}

type Segment = {
  slim: [number, number];
  a: Vector3;
  b: Vector3;
  waist: number;
};

function slimmed(v: Vector3, { slim, a, b, waist }: Segment) {
  const axis = b.clone().sub(a);
  const t = v.clone().sub(a).dot(axis) / axis.lengthSq();
  const radial = v.clone().sub(a).projectOnPlane(axis.normalize());
  const s = Math.min(1.3, Math.max(0, t));
  const factor =
    slim[0] +
    (slim[1] - slim[0]) * s -
    waist * Math.sin(Math.PI * Math.min(1, s)) ** 2;
  return v.clone().addScaledVector(radial, factor - 1);
}

function segments(mesh: SkinnedMesh) {
  const { bones, boneInverses } = mesh.skeleton;
  const unbind = mesh.bindMatrix.clone().invert();
  const origins = boneInverses.map((m) =>
    new Vector3().applyMatrix4(m.clone().invert()).applyMatrix4(unbind),
  );
  const index = new Map(bones.map((b, i) => [b.name, i]));
  return bones.map((bone, j): Segment | undefined => {
    const part = PARTS.find((p) => bone.name.endsWith(p)) ?? "";
    const next = PARTS.slice(PARTS.indexOf(part) + 1)
      .map((p) => index.get(bone.name.replace(part, p)))
      .find((i) => i !== undefined);
    const slim = slimFor(bone.name);
    const a = origins[j];
    const b = origins[next ?? -1];
    const waist = bone.name.includes("finger-phalanx-proximal") ? 0.065 : 0;
    return slim && a && b ? { slim, a, b, waist } : undefined;
  });
}

export function taper(mesh: SkinnedMesh) {
  const parts = segments(mesh);
  const position = mesh.geometry.getAttribute("position");
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  for (let i = 0; i < position.count; i++) {
    const v = new Vector3().fromBufferAttribute(position, i);
    const out = [0, 1, 2, 3].reduce((sum, k) => {
      const part = parts[joints.getComponent(i, k)];
      const w = weights.getComponent(i, k);
      return sum.addScaledVector(part ? slimmed(v, part) : v, w);
    }, new Vector3());
    position.setXYZ(i, out.x, out.y, out.z);
  }
  position.needsUpdate = true;
}

function stretch(model: Object3D, names: string[], factors: number[]) {
  const chain = names.map((name) => model.getObjectByName(name));
  const rest = chain.map((b) => b?.position.clone());
  chain.forEach((bone, i) => {
    const before = chain[i - 1];
    const from = rest[i - 1];
    const to = rest[i];
    if (!bone || !before || !from || !to) return;
    bone.position
      .copy(to)
      .sub(from)
      .multiplyScalar(factors[i] as number)
      .add(before.position);
  });
}

export function lengthen(model: Object3D) {
  for (const finger of ["index", "middle", "ring", "pinky"])
    stretch(
      model,
      PARTS.map((part) => `${finger}-finger-${part}`),
      LONGER,
    );
  stretch(
    model,
    [
      "thumb-metacarpal",
      "thumb-phalanx-proximal",
      "thumb-phalanx-distal",
      "thumb-tip",
    ],
    THUMB_LONGER,
  );
  model.updateMatrixWorld(true);
}

const LANDMARKS = [
  "wrist",
  "thumb-metacarpal",
  "thumb-phalanx-proximal",
  "index-finger-phalanx-proximal",
  "middle-finger-phalanx-proximal",
  "ring-finger-phalanx-proximal",
  "pinky-finger-phalanx-proximal",
];

function ridge(p: Vector3, from: Vector3, to: Vector3, width: number) {
  const s = from.clone().lerp(to, 0.12).setY(p.y);
  const axis = to.clone().setY(p.y).sub(s);
  const u = Math.max(
    0,
    Math.min(1, p.clone().sub(s).dot(axis) / axis.lengthSq()),
  );
  const d = p.distanceTo(s.clone().addScaledVector(axis, u)) / (width * 0.067);
  return 0.054 * Math.exp(-d * d) * Math.sin(Math.PI * u);
}

function lifter(points: Vector3[]) {
  const [wrist, base, thumb, index, middle, ring, pinky] = points as [
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
    Vector3,
  ];
  const width = index.distanceTo(pinky);
  const thenar = base.clone().lerp(thumb, 0.55);
  const hypothenar = wrist.clone().lerp(pinky, 0.5);
  const palm = wrist.clone().lerp(middle, 0.55);
  const vault = wrist.clone().lerp(middle, 0.78);
  const tendons = [index, middle, ring, pinky];
  const lift = (p: Vector3) => {
    const bump = (c: Vector3, r: number) =>
      Math.max(0, 1 - p.distanceTo(c) / (width * r)) ** 2;
    if (p.y < palm.y)
      return 0.2 * bump(thenar, 0.62) + 0.13 * bump(hypothenar, 0.5);
    return tendons.reduce(
      (sum, t) => sum + ridge(p, wrist, t, width),
      0.04 * bump(palm, 0.75) + 0.15 * bump(vault, 0.82),
    );
  };
  return { width, lift };
}

export function volume(mesh: SkinnedMesh, model: Object3D) {
  model.updateMatrixWorld(true);
  const points = LANDMARKS.map((name) =>
    model.getObjectByName(name)?.getWorldPosition(new Vector3()),
  );
  if (points.some((p) => !p)) return;
  const { width, lift } = lifter(points as Vector3[]);
  const position = mesh.geometry.getAttribute("position");
  const normal = mesh.geometry.getAttribute("normal");
  const scale = new Vector3().setFromMatrixScale(mesh.matrixWorld).x;
  const n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const amount = (lift(vertex(mesh, i)) * width) / scale;
    n.fromBufferAttribute(normal, i).multiplyScalar(amount);
    position.setXYZ(
      i,
      position.getX(i) + n.x,
      position.getY(i) + n.y,
      position.getZ(i) + n.z,
    );
  }
  position.needsUpdate = true;
}
