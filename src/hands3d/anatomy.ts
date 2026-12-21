import { Matrix4, Quaternion, Vector3 } from "three";
import type { Joint, Side } from "../camera/types";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand } from "../tracking/session";
import { pitchMm } from "../world/keys";
import { clamp, type Limit } from "./kinematics";
import type { Proportions } from "./scan";

export type AnatomicalPose = {
  wrist: Vector3;
  orientation: Quaternion;
  angles: Float64Array;
};

const rad = Math.PI / 180;
const range = (low: number, high: number): Limit => [low * rad, high * rad];
const mcp = range(-20, 90);
const pip = range(0, 110);
const outer = range(-20, 20);
const central = range(-13, 13);
const limits = [
  mcp,
  pip,
  outer,
  mcp,
  pip,
  central,
  mcp,
  pip,
  central,
  mcp,
  pip,
  outer,
  range(-45, 90),
  range(-25, 65),
  range(0, 65),
  range(0, 80),
  range(-8, 22),
  range(-8, 24),
];
const fractions = [0.46, 0.31, 0.23];
const coupling = [0.6, 0.6, 0.6, 0.6];
const neutralThumb = -50 * rad;
const projected = new WeakMap<Joint[], Quaternion>();

function constrain(angles: Float64Array) {
  limits.forEach((limit, i) => {
    angles[i] = clamp(Number(angles[i]), limit);
  });
  for (let i = 0; i < 12; i += 3) {
    const narrow = 1 - 0.55 * Math.max(0, Math.sin(Number(angles[i])));
    const spread = (limits[i + 2] as Limit)[1] * narrow;
    angles[i + 2] = clamp(Number(angles[i + 2]), [-spread, spread]);
  }
  return angles;
}

function mirror(side: Side) {
  return side === "R" ? 1 : -1;
}

function palmBases(profile: Proportions) {
  const width = profile.widthMm / pitchMm;
  const length = profile.lengthMm / pitchMm;
  const index = new Vector3(-0.34 * width, 0, -0.96 * length);
  const axis = index.clone().normalize();
  const little = new Vector3(Math.cos(10 * rad), 0, Math.sin(10 * rad))
    .multiplyScalar(width)
    .add(index);
  return {
    axis,
    bases: [
      new Vector3(-0.34 * width, -0.1 * length, -0.36 * length),
      index,
      new Vector3(0, 0, -length),
      new Vector3(0.33 * width, 0, -0.95 * length),
      little,
    ] as const,
  };
}

function ray(yaw: number, bend: number) {
  return new Vector3(
    Math.sin(yaw) * Math.cos(bend),
    -Math.sin(bend),
    -Math.cos(yaw) * Math.cos(bend),
  );
}

function thumbFrame(yaw: number, elevation: number) {
  const radial = ray(yaw, elevation);
  const inward = new Vector3(Math.cos(yaw), 0, Math.sin(yaw));
  const flex = inward
    .multiplyScalar(Math.cos(35 * rad))
    .addScaledVector(ray(yaw, elevation + Math.PI / 2), Math.sin(35 * rad));
  return { radial, flex };
}

function thumbRays(q: Float64Array) {
  const { radial, flex } = thumbFrame(
    Number(q[12]) + neutralThumb,
    Number(q[13]),
  );
  const bend = (angle: number) =>
    radial
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(flex, Math.sin(angle));
  return [radial, bend(Number(q[14])), bend(Number(q[14]) + Number(q[15]))];
}

function fingerRays(q: Float64Array, finger: number) {
  const i = 3 * (finger - 1);
  const lead = Number(q[i]);
  const hinge = Number(q[i + 1]);
  const spread = Number(q[i + 2]);
  const dip = clamp(hinge * Number(coupling[finger - 1]), [0, 80 * rad]);
  return [
    ray(spread, lead),
    ray(spread, lead + hinge),
    ray(spread, lead + hinge + dip),
  ];
}

function skeleton(profile: Proportions, q: Float64Array) {
  const { axis, bases } = palmBases(profile);
  bases[3].applyAxisAngle(axis, 0.5 * Number(q[16]));
  bases[4].applyAxisAngle(axis, 0.7 * Number(q[16]) + Number(q[17]));
  const points = [new Vector3()];
  bases.forEach((base, finger) => {
    const length = Number(profile.fingersMm[finger]) / pitchMm;
    const rays = finger ? fingerRays(q, finger) : thumbRays(q);
    points.push(base);
    const cursor = base.clone();
    rays.forEach((direction, i) => {
      cursor.addScaledVector(direction, length * Number(fractions[i]));
      points.push(cursor.clone());
    });
  });
  return points;
}

export function projectPose(hand: Hand, pose: AnatomicalPose): Hand {
  const profile = hand.profile ?? defaultProportions;
  const joints = skeleton(profile, constrain(pose.angles.slice()));
  const orientation = pose.orientation.clone().normalize();
  for (const point of joints) {
    point.x *= mirror(hand.side);
    point.applyQuaternion(orientation).add(pose.wrist);
  }
  projected.set(joints, orientation);
  const tips = hand.tips.map((tip) => ({
    ...tip,
    measured: joints[4 * tip.finger] as Joint,
  }));
  return { ...hand, profile, joints, tips };
}

function observed(p: Joint | undefined): p is Joint {
  return !!p && Number.isFinite(p.x + p.y + p.z);
}

function basis(hand: Hand, wrist: Vector3) {
  const index = hand.joints[5];
  const middle = hand.joints[9];
  if (!observed(index) || !observed(middle)) return;
  const z = new Vector3().subVectors(wrist, middle).normalize();
  const x = new Vector3()
    .subVectors(wrist, index)
    .multiplyScalar(mirror(hand.side));
  const y = new Vector3().crossVectors(z, x);
  if (y.lengthSq() < 1e-6) return;
  y.normalize();
  x.crossVectors(y, z);
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, z),
  );
}

function localize(hand: Hand, pose: AnatomicalPose) {
  const inverse = pose.orientation.clone().invert();
  return hand.joints.map((p) => {
    if (!observed(p)) return;
    const v = new Vector3().subVectors(p, pose.wrist).applyQuaternion(inverse);
    v.x *= mirror(hand.side);
    return v;
  });
}

type Local = ReturnType<typeof localize>;

function palmRotation(axis: Vector3, point: Vector3) {
  return Math.atan2(-point.y, axis.x * point.z - axis.z * point.x);
}

function solvePalm(local: Local, q: Float64Array, profile: Proportions) {
  const { axis } = palmBases(profile);
  const ring = local[13];
  const little = local[17];
  if (ring) q[16] = 2 * palmRotation(axis, ring);
  if (little) q[17] = palmRotation(axis, little) - 0.7 * Number(q[16]);
}

function link(local: Local, start: number, expected: number) {
  const a = local[start];
  const b = local[start + 1];
  if (!a || !b) return;
  const direction = new Vector3().subVectors(b, a);
  const ratio = direction.length() / expected;
  if (ratio < 0.25 || ratio > 2.5) return;
  const weight = 1 / (1 + 8 * (ratio - 1) ** 2);
  return { direction: direction.normalize(), weight };
}

type Link = ReturnType<typeof link>;

function links(local: Local, finger: number, profile: Proportions) {
  const length = Number(profile.fingersMm[finger]) / pitchMm;
  return fractions.map((part, i) =>
    link(local, 4 * finger + 1 + i, part * length),
  );
}

function signedBend(direction: Vector3, forward: Vector3, flex: Vector3) {
  return Math.atan2(direction.dot(flex), direction.dot(forward));
}

function wrap(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function solveCmc(base: Link, q: Float64Array, hold: boolean) {
  if (!base || hold) return;
  const { x, y, z } = base.direction;
  q[12] = Math.atan2(x, -z) - neutralThumb;
  q[13] = Math.atan2(-y, Math.hypot(x, z));
}

function solveThumb(chain: Link[], q: Float64Array, warm: boolean) {
  const [base, proximal, distal] = chain;
  solveCmc(base, q, warm && !distal);
  if (!proximal) return;
  const { radial, flex } = thumbFrame(
    neutralThumb + Number(q[12]),
    Number(q[13]),
  );
  const bend = (link: NonNullable<Link>) =>
    signedBend(link.direction, radial, flex);
  q[14] = bend(proximal);
  if (distal) q[15] = wrap(bend(distal) - q[14]);
}

const normal = new Float64Array(5);
const down = new Vector3(0, -1, 0);

function accumulate(row: number, error: number, confidence: number) {
  const weight = confidence / (1 + (error / 0.5) ** 2);
  normal[0] = Number(normal[0]) + weight;
  normal[1] = Number(normal[1]) + weight * row;
  normal[2] = Number(normal[2]) + weight * row * row;
  normal[3] = Number(normal[3]) + weight * error;
  normal[4] = Number(normal[4]) + weight * row * error;
}

function refine(q: Float64Array, i: number) {
  const a = Number(normal[0]) + 0.05;
  const b = Number(normal[1]);
  const c = Number(normal[2]) + 0.05;
  const x = Number(normal[3]);
  const y = Number(normal[4]);
  const determinant = a * c - b * b;
  q[i] = Number(q[i]) + (c * x - b * y) / determinant;
  q[i + 1] = Number(q[i + 1]) + (a * y - b * x) / determinant;
}

function fingerSpread({ x, z }: Vector3, middle: Link, previous: number) {
  if (Math.hypot(x, z) > 1e-5) return Math.atan2(x, -z);
  const next = middle?.direction;
  if (!next || Math.hypot(next.x, next.z) < 1e-5) return previous;
  return Math.atan2(-next.x, next.z);
}

function solveFinger(chain: Link[], q: Float64Array, finger: number) {
  const [base, middle] = chain;
  if (!base) return;
  const i = 3 * (finger - 1);
  const { x, y, z } = base.direction;
  const spread = fingerSpread(base.direction, middle, Number(q[i + 2]));
  q[i + 2] = spread;
  q[i] = Math.atan2(-y, Math.hypot(x, z));
  const forward = ray(spread, 0);
  const bend = (link: NonNullable<Link>) =>
    signedBend(link.direction, forward, down);
  if (middle) q[i + 1] = clamp(wrap(bend(middle) - (q[i] ?? 0)), pip);
  normal.fill(0);
  chain.forEach((segment, j) => {
    if (!segment) return;
    const row = j === 2 ? 1 + (coupling[finger - 1] ?? 0) : j;
    const error = wrap(bend(segment) - Number(q[i]) - row * Number(q[i + 1]));
    accumulate(row, error, segment.weight);
  });
  refine(q, i);
}

function wristOf(origin: Joint | undefined, previous?: AnatomicalPose) {
  return observed(origin)
    ? new Vector3().copy(origin)
    : (previous?.wrist.clone() ?? new Vector3());
}

function locate(hand: Hand, previous?: AnatomicalPose) {
  const wrist = wristOf(hand.joints[0], previous);
  const orientation =
    basis(hand, wrist) ?? previous?.orientation.clone() ?? new Quaternion();
  return { wrist, orientation };
}

export function solvePose(
  hand: Hand,
  previous?: AnatomicalPose,
): AnatomicalPose {
  const angles = previous?.angles.slice() ?? new Float64Array(18);
  const pose = { ...locate(hand, previous), angles };
  const profile = hand.profile ?? defaultProportions;
  const local = localize(hand, pose);
  solvePalm(local, angles, profile);
  solveThumb(links(local, 0, profile), angles, previous !== undefined);
  for (let finger = 1; finger <= 4; finger++)
    solveFinger(links(local, finger, profile), angles, finger);
  constrain(angles);
  return pose;
}

export function tracePose(hand: Hand) {
  const fixed = projected.has(hand.joints)
    ? hand
    : projectPose(hand, solvePose(hand));
  const wrist =
    fixed.joints[0] instanceof Vector3
      ? fixed.joints[0]
      : wristOf(fixed.joints[0]);
  const orientation = projected.get(fixed.joints) as Quaternion;
  const measured = Array.from({ length: 5 }, (_, i) =>
    fixed.joints
      .slice(4 * i + 1, 4 * i + 5)
      .map((joint) => (joint instanceof Vector3 ? joint : wristOf(joint))),
  );
  return { wrist, orientation, measured };
}
