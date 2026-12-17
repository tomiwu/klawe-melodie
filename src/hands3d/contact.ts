import { Quaternion, Vector3, type Bone, type SkinnedMesh } from "three";
import type { Joint } from "../camera/types";

const vector = (p: Joint) => new Vector3(p.x, p.y, p.z);
function constrain(point: Vector3, origin: Vector3, length: number) {
  point.sub(origin).setLength(length).add(origin);
}

function solve(points: Vector3[], lengths: number[], target: Vector3) {
  const base = (points[0] as Vector3).clone();
  const end = points.at(-1) as Vector3;
  for (let step = 0; step < 24; step++) {
    end.copy(target);
    for (let i = lengths.length - 1; i >= 0; i--)
      constrain(
        points[i] as Vector3,
        points[i + 1] as Vector3,
        lengths[i] as number,
      );
    (points[0] as Vector3).copy(base);
    for (const [i, length] of lengths.entries())
      constrain(points[i + 1] as Vector3, points[i] as Vector3, length);
    if (end.distanceTo(target) < 0.000001) break;
  }
}

export function vertex(mesh: SkinnedMesh, i: number) {
  return mesh
    .getVertexPosition(i, new Vector3())
    .applyMatrix4(mesh.matrixWorld);
}

function padReader(mesh: SkinnedMesh, tip: Bone) {
  const center = tip.getWorldPosition(new Vector3());
  const count = mesh.geometry.getAttribute("position").count;
  const indices = Array.from({ length: count }, (_, i) => i).filter(
    (i) => vertex(mesh, i).distanceTo(center) < 0.37,
  );
  return () =>
    indices.map((i) => vertex(mesh, i)).reduce((a, b) => (a.y < b.y ? a : b));
}

export function fingerChain(mesh: SkinnedMesh, bones: Bone[], finger: number) {
  const chain = bones.slice(Math.max(1, finger * 5), 5 + finger * 5);
  const pad = padReader(mesh, chain.at(-1) as Bone);
  const parent = (chain[0] as Bone).parent as Bone;
  const rest = chain.map((b) => b.position.clone());
  const rotations = chain.map((b) => b.quaternion.clone());
  const axes = rest.slice(1).map((p, i) => p.clone().sub(rest[i] as Vector3));
  const lengths = axes.map((v) => v.length());
  const points = rest.map((p) => p.clone());
  const delta = new Quaternion();
  let aim = new Vector3();
  function fit() {
    const end = parent.worldToLocal(aim.clone());
    const lift =
      finger === 0
        ? new Vector3(
            Math.sign(
              parent.localToWorld((points[0] as Vector3).clone()).x - aim.x,
            ) * 0.6,
            0.55,
            1,
          )
        : new Vector3(0, 1, 0.25);
    const distal = parent.worldToLocal(aim.clone().add(lift));
    constrain(distal, end, lengths.at(-1) as number);
    solve(points.slice(0, -1), lengths.slice(0, -1), distal);
    const joint = points.at(-2) as Vector3;
    (points.at(-1) as Vector3).copy(end).sub(distal).add(joint);
    axes.forEach((axis, i) => {
      const bone = chain[i] as Bone;
      const p = points[i] as Vector3;
      const q = points[i + 1] as Vector3;
      delta.setFromUnitVectors(
        axis.clone().normalize(),
        q.clone().sub(p).normalize(),
      );
      bone.position.copy(p);
      bone.quaternion.copy(rotations[i] as Quaternion).premultiply(delta);
      (chain[i + 1] as Bone).position.copy(q);
    });
    (chain.at(-1) as Bone).quaternion
      .copy(rotations.at(-1) as Quaternion)
      .premultiply(delta);
  }
  function start(target: Joint, landmarks: Joint[]) {
    aim = vector(target);
    aim.y += 0.19;
    points.forEach((p, i) => {
      p.copy(rest[i] as Vector3);
      if (i === 0) return;
      const joint = landmarks[4 * finger + i + Number(finger === 0)];
      p.lerp(parent.worldToLocal(aim.clone()), 0.5);
      p.lerp(rest[0] as Vector3, 0.5 * (1 - i / lengths.length));
      if (joint) p.lerp(parent.worldToLocal(vector(joint)), 0.16);
      const world = parent.localToWorld(p);
      world.y +=
        (finger === 0 ? 0.1 : 0.75) * Math.sin((i * Math.PI) / lengths.length);
      parent.worldToLocal(world);
    });
    fit();
  }
  function correct(target: Joint) {
    const error = vector(target).sub(pad());
    if (error.length() < 0.001) return false;
    aim.add(error);
    fit();
    return true;
  }
  return { start, correct, pad };
}
