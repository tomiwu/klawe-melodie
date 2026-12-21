import {
  Matrix4,
  Quaternion,
  Vector3,
  type Bone,
  type SkinnedMesh,
} from "three";
import {
  chordFinger,
  DEFAULT_THUMB,
  finger as fingerPose,
  opposedThumb,
  outerFinger,
  thumb,
  type ThumbConfig,
} from "./kinematics";
import type { Joint } from "../camera/types";
import type { Contact } from "../signal/midi-fusion";
import type { Proportions } from "./scan";
import { fingerSeed, type Digit } from "./controller";
import { pitchMm } from "../world/keys";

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

function anatomy(bones: Bone[], chain: Bone[], finger: number) {
  const at = (index: number) =>
    (bones[index] as Bone).getWorldPosition(new Vector3());
  const span = at(21).distanceTo(at(6));
  const length = at(11).distanceTo(at(0));
  const palm = at(11);
  const points = chain.map((b) => b.getWorldPosition(new Vector3()));
  const start = finger ? 1 : 0;
  const base = points[start] as Vector3;
  const total = points
    .slice(start + 1)
    .reduce((sum, p, i) => sum + p.distanceTo(points[i + start] as Vector3), 0);
  const local = ((chain[0] as Bone).parent as Bone).matrixWorld
    .clone()
    .invert();
  return (profile: Proportions, scale: number) => {
    const unit = pitchMm * scale;
    const widthRatio = profile.widthMm / (span * unit);
    const palmRatio = profile.lengthMm / (length * unit);
    const ratio = (profile.fingersMm[finger] as number) / (total * unit);
    const anchor = palm
      .clone()
      .multiplyScalar(palmRatio - widthRatio)
      .addScaledVector(base, widthRatio);
    return points.map((p, i) =>
      p
        .clone()
        .sub(base)
        .multiplyScalar(i < start ? palmRatio : ratio)
        .add(anchor)
        .applyMatrix4(local),
    );
  };
}

function orientChain(rest: Vector3[], points: Vector3[]) {
  const axis = (list: Vector3[], i: number) =>
    new Vector3()
      .subVectors(list[i + 1] as Vector3, list[i] as Vector3)
      .normalize();
  return points.map((_, i) => {
    const link = Math.min(i, points.length - 2);
    return new Quaternion().setFromUnitVectors(
      axis(rest, link),
      axis(points, link),
    );
  });
}

function metacarpal(wrist: Vector3, rest: Vector3[]) {
  const knuckle = (rest[1] as Vector3).clone().sub(wrist);
  const base = (rest[0] as Vector3).clone().sub(wrist);
  const length = knuckle.length();
  knuckle.normalize();
  return (point: Vector3) => {
    const delta = point.clone().sub(wrist);
    const scale = delta.length() / length;
    const turn = new Quaternion().setFromUnitVectors(
      knuckle,
      delta.normalize(),
    );
    return base.clone().multiplyScalar(scale).applyQuaternion(turn).add(wrist);
  };
}

function reachPad(points: Vector3[], delta: Vector3) {
  const base = (points[0] as Vector3).clone();
  const lengths = points
    .slice(1)
    .map((p, i) => p.distanceTo(points[i] as Vector3));
  const tip = points[3] as Vector3;
  const goal = tip.clone().add(delta);
  const place = (i: number, j: number) => {
    const neighbor = points[j] as Vector3;
    (points[i] as Vector3)
      .sub(neighbor)
      .setLength(lengths[Math.min(i, j)] as number)
      .add(neighbor);
  };
  for (let step = 0; step < 6; step++) {
    tip.copy(goal);
    for (let i = 2; i >= 0; i--) place(i, i + 1);
    if (step === 5) break;
    (points[0] as Vector3).copy(base);
    for (let i = 1; i <= 3; i++) place(i, i - 1);
  }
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
  const original = chain.map((b) => b.position.clone());
  const wrist = parent.worldToLocal(
    (bones[0] as Bone).getWorldPosition(new Vector3()),
  );
  const palmBase = metacarpal(wrist, original);
  const resize = anatomy(bones, chain, finger);
  let rest = original;
  let profile: Proportions | undefined;
  function size(next: Proportions | undefined, scale: number) {
    if (profile === next) return;
    profile = next;
    rest = next ? resize(next, scale) : original;
  }
  let posedRest = rest;
  const rotations = chain.map((b) => b.quaternion.clone());
  let config = thumbConfig;
  let direction: Vector3 | undefined;
  let base: Joint | undefined;
  let freedom = 1;
  let bend = 0;
  let local: Vector3 | undefined;
  const solvers = [
    (r: Vector3[], g: Vector3, d: Vector3) =>
      local ? opposedThumb(r, g, d, local, config) : thumb(r, g, d, config),
    outerFinger,
    fingerPose,
    fingerPose,
    outerFinger,
  ];
  const relaxed = solvers[finger] as typeof fingerPose;
  let solve = relaxed;
  const inverse = new Matrix4();
  const down = new Vector3();
  let aim = new Vector3();
  function apply(pose: ReturnType<typeof fingerPose>) {
    chain.forEach((bone, i) => {
      bone.position.copy(pose.positions[i] as Vector3);
      bone.quaternion
        .copy(rotations[i] as Quaternion)
        .premultiply(pose.rotations[i] as Quaternion);
    });
  }
  function fit() {
    apply(solve(posedRest, aim.clone().applyMatrix4(inverse), down));
  }
  function follow(points: Vector3[]) {
    const positions = points.map((p) => p.clone().applyMatrix4(inverse));
    if (finger) positions.unshift(palmBase(positions[0] as Vector3));
    apply({ positions, rotations: orientChain(original, positions) });
    for (const bone of chain) bone.updateMatrixWorld(true);
  }
  function trace(points: Vector3[], contact?: Contact) {
    inverse.copy(parent.matrixWorld).invert();
    follow(points);
    const goal = pad();
    if (!contact) return goal;
    goal.lerp(contact.point, contact.weight);
    for (let step = 0; step < 8; step++) {
      const error = goal.clone().sub(pad());
      if (error.length() < 0.001) break;
      reachPad(points, error);
      follow(points);
    }
    return goal;
  }
  let best = { aim: new Vector3(), error: Infinity };
  let stalled = 0;
  function anchor(observed: Joint, target: Joint) {
    const origin = (rest[0] as Vector3)
      .clone()
      .applyMatrix4(parent.matrixWorld);
    const offset = vector(observed).sub(origin).setY(0);
    const compression = Math.max(0, target.z + 2.4 - origin.z);
    const tucked = bend * Math.min(1, compression, Math.max(0, offset.z));
    const limit = 0.86 + tucked;
    const travel = Math.min(
      limit,
      Math.max(0.16, 0.65 + (0.5 + 0.2 * tucked) * offset.z),
    );
    offset.clampLength(0, travel);
    offset.y = 0.25 * tucked;
    local?.addScaledVector(down, 0.29 * tucked * freedom);
    origin.addScaledVector(offset, 0.78 * freedom).applyMatrix4(inverse);
    const delta = origin.sub(rest[0] as Vector3);
    return rest.map((p) => p.clone().add(delta));
  }
  function start(target: Joint, stretch = false, digit?: Digit) {
    solve = stretch && finger > 0 ? chordFinger : relaxed;
    stalled = 0;
    inverse.copy(parent.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inverse);
    local = direction?.clone().transformDirection(inverse);
    posedRest = base ? anchor(base, target) : rest;
    aim = vector(target);
    aim.y += 0.3;
    if (digit)
      aim.lerp(
        fingerSeed(digit, posedRest, down).applyMatrix4(parent.matrixWorld),
        0.35,
      );
    best = { aim: aim.clone(), error: Infinity };
    fit();
  }
  function correct(target: Joint) {
    const error = vector(target).sub(pad());
    const distance = error.length();
    stalled = distance < best.error - 1e-5 ? 0 : stalled + 1;
    if (distance < best.error) best = { aim: aim.clone(), error: distance };
    if (distance < 0.001 || stalled >= 3) return false;
    aim.addScaledVector(error, 0.6);
    fit();
    return true;
  }
  function settle() {
    aim.copy(best.aim);
    fit();
  }
  function configure(
    next: ThumbConfig,
    axis?: Vector3,
    origin?: Joint,
    weight = 0,
    inward = 0,
  ) {
    config = next;
    direction = axis;
    base = origin;
    freedom = 1 - weight;
    bend = inward;
  }
  function distalError(observed: Joint | undefined) {
    if (!observed) return 0;
    const distal = chain.at(-2) as Bone;
    const p = distal.getWorldPosition(new Vector3());
    return Math.hypot(observed.x - p.x, observed.z - p.z);
  }
  return { start, correct, settle, pad, configure, distalError, size, trace };
}
