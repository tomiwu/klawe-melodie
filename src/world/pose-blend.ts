import type { Joint, PoseCue } from "../camera/types";

export const MAX_POSE_WEIGHT = 0.4;
const MAX_DEVIATION_M = 0.04;

function centered(joints: readonly Joint[]) {
  const wrist = joints[0] ?? { x: 0, y: 0, z: 0 };
  return joints.map((j) => ({
    x: j.x - wrist.x,
    y: j.y - wrist.y,
    z: j.z - wrist.z,
  }));
}

function distance(a: Joint, b: Joint) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function deviation(a: readonly Joint[], b: readonly Joint[]) {
  const total = a.reduce((sum, p, i) => sum + distance(p, b[i] as Joint), 0);
  return total / Math.max(1, a.length);
}

function mix(a: Joint, b: Joint, weight: number): Joint {
  return {
    x: a.x + (b.x - a.x) * weight,
    y: a.y + (b.y - a.y) * weight,
    z: a.z + (b.z - a.z) * weight,
  };
}

function usable(world: readonly Joint[], pose: PoseCue | undefined) {
  return pose !== undefined && pose.joints.length === world.length;
}

export function blendPose(
  world: readonly Joint[],
  pose: PoseCue | undefined,
): readonly Joint[] {
  if (!pose || !usable(world, pose)) return world;
  const own = centered(world);
  const other = centered(pose.joints);
  if (deviation(own, other) > MAX_DEVIATION_M) return world;
  const weight = Math.min(MAX_POSE_WEIGHT, Math.max(0, pose.weight));
  return own.map((p, i) => mix(p, other[i] as Joint, weight));
}
