import type { Joint, Point } from "../camera/types";

export interface Camera {
  readonly width: number;
  readonly height: number;
  readonly center: Joint;
  readonly angles: Joint;
  readonly mirrored: boolean;
  readonly halfFov?: number;
}

const halfFov = (35.2 * Math.PI) / 180;

export function nominal(width = 1280, height = 720, mirrored = true): Camera {
  return {
    width,
    height,
    mirrored,
    center: { x: 0, y: 360, z: -490 },
    angles: { x: (40 * Math.PI) / 180, y: 0, z: 0 },
  };
}

function rotate(a: number, b: number, angle: number): [number, number] {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [a * c - b * s, a * s + b * c];
}

export function halfAngle(camera: Camera) {
  return camera.halfFov ?? halfFov;
}

export function focal(camera: Camera) {
  return camera.width / (2 * Math.tan(halfAngle(camera)));
}

function horizontal(camera: Camera, x: number) {
  return camera.mirrored ? x : -x;
}

export function project(camera: Camera, p: Joint) {
  const { center, angles } = camera;
  const [forward, across] = rotate(p.z - center.z, p.x - center.x, -angles.y);
  const [up, depth] = rotate(p.y - center.y, forward, -angles.x);
  const [x, y] = rotate(across, up, -angles.z);
  const scale = focal(camera) / depth;
  return {
    x: camera.width / 2 + horizontal(camera, x) * scale,
    y: camera.height / 2 - y * scale,
    depth,
  };
}

export function orient(camera: Camera, v: Joint): Joint {
  const { angles } = camera;
  const [across, up] = rotate(horizontal(camera, v.x), -v.y, angles.z);
  const [y, forward] = rotate(up, v.z, angles.x);
  const [z, x] = rotate(forward, across, angles.y);
  return { x, y, z };
}

export function ray(camera: Camera, p: Point): Joint {
  const { width, height } = camera;
  const { x, y, z } = orient(camera, {
    x: p.x - width / 2,
    y: p.y - height / 2,
    z: focal(camera),
  });
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
}

export function backProject(camera: Camera, p: Point, y: number): Joint {
  const direction = ray(camera, p);
  const { center } = camera;
  const distance = (y - center.y) / direction.y;
  if (!(distance > 0) || Math.abs(direction.y) < 1e-9)
    return { x: NaN, y, z: NaN };
  return {
    x: center.x + distance * direction.x,
    y,
    z: center.z + distance * direction.z,
  };
}
