import type { Tag } from "../camera/aruco";
import type { Joint } from "../camera/types";
import type { Camera } from "./camera";
import { keyAt } from "./keys";
import { fitRigid, type Pair } from "./solver";

export type Offset = { dx: number; dy: number; dz: number; yaw: number };

const degree = Math.PI / 180;

function rotate({ x, y, z }: Joint, angle: number) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return { x: x * c + z * s, y, z: z * c - x * s };
}

function transform(p: Joint, offset?: Offset) {
  if (!offset) return p;
  const { x, y, z } = rotate(p, offset.yaw * degree);
  return { x: x + offset.dx, y: y + offset.dy, z: z + offset.dz };
}

export function tagCorners(id: 0 | 1, size: number, offset?: Offset): Joint[] {
  const center = keyAt(id === 0 ? 48 : 84).x;
  const h = size / 2;
  const corner = (x: number, z: number) =>
    transform({ x: center + x, y: 12, z: -156.8 + z }, offset);
  return [corner(-h, -h), corner(h, -h), corner(h, h), corner(-h, h)];
}

function measurements(
  camera: Camera,
  tag: Tag,
  size: number,
  reflected: boolean,
  offset?: Offset,
): Pair[] {
  if (tag.corners.length !== 4) return [];
  const points = tagCorners(tag.id, size, offset);
  return tag.corners.map(({ x, y }, i) => ({
    world: points[i] as Joint,
    pixel: { x: (reflected ? 1 - x : x) * camera.width, y: y * camera.height },
  }));
}

export function locate(
  camera: Camera,
  tags: Tag[],
  size: number,
  reflected: boolean,
  offset?: Offset,
) {
  if (!(size > 0)) return;
  const pairs = tags.flatMap((tag) =>
    measurements(camera, tag, size, reflected, offset),
  );
  if (!pairs.length) return;
  const pose = fitRigid(camera, pairs);
  if (pose && pose.center.z < -136.8) return { pose, pairs };
}

export function bounded(offset?: Offset) {
  if (!offset) return;
  const { dx, dy, dz, yaw } = offset;
  if (
    Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) <= 30 &&
    Math.abs(yaw) <= 5
  )
    return offset;
}

export function alignment(camera: Camera, pairs: Pair[]) {
  const xs = pairs.map((p) => p.world.x);
  if (new Set(xs).size < 3 || Math.max(...xs) - Math.min(...xs) < 120) return;
  const pose = fitRigid(camera, pairs, true);
  if (!pose) return;
  const angle = pose.angles.y - camera.angles.y;
  const origin = rotate(camera.center, angle);
  const offset = bounded({
    dx: pose.center.x - origin.x,
    dy: pose.center.y - origin.y,
    dz: pose.center.z - origin.z,
    yaw: angle / degree,
  });
  if (offset)
    return {
      offset,
      pose,
      transform: (p: Pair) => ({ ...p, world: transform(p.world, offset) }),
    };
}
