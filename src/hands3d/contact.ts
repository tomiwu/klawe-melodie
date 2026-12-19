import { Quaternion, Vector3, type Bone, type SkinnedMesh } from "three";
import {
  DEFAULT_THUMB,
  finger as fingerPose,
  outerFinger,
  thumb,
  type ThumbConfig,
} from "./kinematics";
import type { Joint } from "../camera/types";

const vector = (p: Joint) => new Vector3(p.x, p.y, p.z);

export function vertex(mesh: SkinnedMesh, i: number) {
  return mesh
    .getVertexPosition(i, new Vector3())
    .applyMatrix4(mesh.matrixWorld);
}

const CONTACT = 55 * (Math.PI / 180);

function ownership(mesh: SkinnedMesh, bones: Bone[]) {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  const wanted = bones.map((b) => mesh.skeleton.bones.indexOf(b));
  return (i: number) => {
    const best = [0, 1, 2, 3].reduce((a, k) =>
      weights.getComponent(i, k) > weights.getComponent(i, a) ? k : a,
    );
    return wanted.includes(joints.getComponent(i, best));
  };
}

function padReader(mesh: SkinnedMesh, chain: Bone[]) {
  const tip = chain.at(-1) as Bone;
  const center = tip.getWorldPosition(new Vector3());
  const forward = center
    .clone()
    .sub((chain.at(-3) as Bone).getWorldPosition(new Vector3()))
    .normalize();
  const normal = new Vector3(0, -Math.cos(CONTACT), 0).addScaledVector(
    forward,
    Math.sin(CONTACT),
  );
  const owned = ownership(mesh, chain.slice(-2));
  const count = mesh.geometry.getAttribute("position").count;
  const reach = (i: number) => vertex(mesh, i).sub(center).dot(normal);
  const index = Array.from({ length: count }, (_, i) => i)
    .filter((i) => owned(i) && vertex(mesh, i).distanceTo(center) < 0.37)
    .reduce((a, b) => (reach(a) > reach(b) ? a : b));
  return () => vertex(mesh, index);
}

export function fingerChain(
  mesh: SkinnedMesh,
  bones: Bone[],
  finger: number,
  thumbConfig: ThumbConfig = DEFAULT_THUMB,
) {
  const chain = bones.slice(Math.max(1, finger * 5), 5 + finger * 5);
  const pad = padReader(mesh, chain);
  const parent = (chain[0] as Bone).parent as Bone;
  const rest = chain.map((b) => b.position.clone());
  const rotations = chain.map((b) => b.quaternion.clone());
  let config = thumbConfig;
  const solvers = [
    (r: Vector3[], g: Vector3, d: Vector3) => thumb(r, g, d, config),
    outerFinger,
    fingerPose,
    fingerPose,
    outerFinger,
  ];
  const solve = solvers[finger] as typeof fingerPose;
  let aim = new Vector3();
  function fit() {
    const down = new Vector3(0, -1, 0).transformDirection(
      parent.matrixWorld.clone().invert(),
    );
    const pose = solve(rest, parent.worldToLocal(aim.clone()), down);
    chain.forEach((bone, i) => {
      bone.position.copy(pose.positions[i] as Vector3);
      bone.quaternion
        .copy(rotations[i] as Quaternion)
        .premultiply(pose.rotations[i] as Quaternion);
    });
  }
  let best = { aim: new Vector3(), error: Infinity };
  function start(target: Joint) {
    aim = vector(target);
    aim.y += 0.3;
    best = { aim: aim.clone(), error: Infinity };
    fit();
  }
  function correct(target: Joint) {
    const error = vector(target).sub(pad());
    if (error.length() < best.error)
      best = { aim: aim.clone(), error: error.length() };
    if (error.length() < 0.001) return false;
    aim.addScaledVector(error, 0.6);
    fit();
    return true;
  }
  function settle() {
    aim.copy(best.aim);
    fit();
  }
  function configure(next: ThumbConfig) {
    config = next;
  }
  return { start, correct, settle, pad, configure };
}
