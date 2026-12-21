import { Matrix4, Quaternion, Vector3 } from "three";
import type { Joint } from "../camera/types";
import type { WilorHand } from "../camera/wilor-signal";

export type Surface = WilorHand &
  Required<Pick<WilorHand, "vertices" | "faces">>;

const at = (points: Vector3[], i: number) => points[i] as Vector3;
const vector = (p: Joint) => new Vector3().copy(p);
const mm = (p: Joint) => vector(p).multiplyScalar(1000);

function centered(points: Vector3[]) {
  const center = points
    .reduce((v, p) => v.add(p), new Vector3())
    .divideScalar(points.length);
  return { center, points: points.map((p) => p.clone().sub(center)) };
}

function palm(points: Vector3[]) {
  const x = at(points, 17).clone().sub(at(points, 5)).normalize();
  const y = at(points, 9)
    .clone()
    .sub(at(points, 0))
    .projectOnPlane(x)
    .normalize();
  return new Quaternion()
    .setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)))
    .normalize();
}

function fitRotation(from: Vector3[], to: Vector3[]) {
  const rotation = palm(to).multiply(palm(from).invert());
  const energy = from.reduce(
    (sum, p, i) => sum + p.length() * at(to, i).length(),
    0,
  );
  const v = new Vector3();
  const turn = new Quaternion();
  for (let step = 0; step < 16; step++) {
    const axis = new Vector3();
    from.forEach((p, i) =>
      axis.add(v.copy(p).applyQuaternion(rotation).cross(at(to, i))),
    );
    const angle = axis.length() / energy;
    if (!(angle > 1e-6)) break;
    rotation.premultiply(turn.setFromAxisAngle(axis.normalize(), angle));
  }
  return rotation;
}

export function similarity(source: Vector3[], target: Vector3[]) {
  const from = centered(source);
  const to = centered(target);
  const rotation = fitRotation(from.points, to.points);
  const rotated = from.points.map((p) => p.applyQuaternion(rotation));
  const norm = rotated.reduce((sum, p) => sum + p.lengthSq(), 0);
  const scale =
    rotated.reduce((sum, p, i) => sum + p.dot(at(to.points, i)), 0) / norm;
  function apply(point: Vector3) {
    return point
      .clone()
      .sub(from.center)
      .applyQuaternion(rotation)
      .multiplyScalar(scale)
      .add(to.center);
  }
  return { scale, rotation, apply };
}

function segments(points: Vector3[]) {
  return points.slice(1).map((end, i) => {
    const start = at(points, i % 4 ? i : 0);
    const delta = end.clone().sub(start);
    return { start, delta, direction: delta.clone().normalize() };
  });
}

type Segment = ReturnType<typeof segments>[number];

function influence(point: Vector3, segment: Segment, index: number) {
  const { start, delta } = segment;
  const offset = point.clone().sub(start);
  const t = Math.min(
    1,
    Math.max(0, offset.dot(delta) / Math.max(1e-6, delta.lengthSq())),
  );
  offset.addScaledVector(delta, -t);
  return { index, offset, t, weight: 1 / (16 + offset.lengthSq()) ** 2 };
}

function bind(point: Vector3, bones: Segment[]) {
  const weights = bones
    .map((b, i) => influence(point, b, i))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);
  const sum = weights.reduce((s, w) => s + w.weight, 0);
  return weights.map((w) => ({ ...w, weight: w.weight / sum }));
}

function motion(
  bones: Segment[],
  target: Vector3[],
  orientation: Quaternion,
  scale: number,
) {
  const joints = [at(target, 0).clone()];
  return segments(target).map((aim, i) => {
    const rest = bones[i] as Segment;
    const start = at(joints, i % 4 ? i : 0);
    const delta = aim.direction
      .clone()
      .multiplyScalar(rest.delta.length() * scale);
    joints.push(start.clone().add(delta));
    const direction = rest.direction.clone().applyQuaternion(orientation);
    const rotation = new Quaternion()
      .setFromUnitVectors(direction, aim.direction)
      .multiply(orientation);
    return { start, delta, rotation };
  });
}

export function bindMano(mesh: Surface, prepared?: ReturnType<typeof bind>[]) {
  const joints = mesh.joints.map(mm);
  const bones = segments(joints);
  const weights = prepared ?? mesh.vertices.map((p) => bind(mm(p), bones));
  const point = new Vector3();
  const part = new Vector3();
  function deform(
    targetMm: Joint[],
    scale: number,
    offset: Joint,
    positions: Float32Array,
  ) {
    const target = targetMm.map(vector);
    const { rotation } = similarity(joints, target);
    const moved = motion(bones, target, rotation, scale);
    weights.forEach((blend, i) => {
      point.copy(offset);
      for (const w of blend) {
        const bone = moved[w.index] as (typeof moved)[number];
        part
          .copy(w.offset)
          .applyQuaternion(bone.rotation)
          .multiplyScalar(scale);
        part.add(bone.start).addScaledVector(bone.delta, w.t);
        point.addScaledVector(part, w.weight);
      }
      point.toArray(positions, i * 3);
    });
  }
  return { joints, weights, deform };
}
