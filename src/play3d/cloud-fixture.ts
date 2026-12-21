import { SkinnedMesh, Vector3, type Object3D } from "three";
import type { Joint } from "../camera/types";
import { vertex } from "../hands3d/contact";
import { colourOf } from "../notes/colours";
import { nominal, project } from "../world/camera";
import { environmentCloud, stableFrames } from "../world/environment-cloud";
import { board, keyPatches, pitchMm, toWorld, type Key } from "../world/keys";
import { pointCloud, type DepthFrame } from "../world/point-cloud";

type Sample = (p: Joint, color: number[]) => void;

const camera = {
  ...nominal(360, 204),
  center: { x: 0, y: 560, z: 390 },
  angles: { x: Math.PI - 0.97, y: 0, z: 0 },
};
const trim = [108, 132, 153, 255];
const body = [46, 66, 91, 255];

function desk(sample: Sample) {
  for (let z = -390; z <= 145; z += 1.5) {
    const grain = 5 * Math.sin(z * 0.61) + 3 * Math.sin(z * 0.14);
    const wood = [97 + grain, 69 + grain, 59 + grain, 255];
    for (let x = -600; x <= 600; x += 1.5) sample({ x, y: -58, z }, wood);
  }
}

function casing(sample: Sample) {
  for (let x = -441; x <= 441; x += 2) {
    const front = Math.abs(x) <= 410 ? -138 : 0;
    for (let z = -222; z <= front; z += 2) sample({ x, y: 13, z }, body);
    for (let y = -56; y < -2; y += 2) sample({ x, y, z: 2 }, body);
    sample({ x, y: -2, z: 2 }, trim);
  }
}

function sampler(
  { width, height, inverse, rgba }: DepthFrame,
  mask?: Uint8Array,
): Sample {
  return (p, color) => {
    const { x, y, depth } = project(camera, p);
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = Math.floor(y) * width + Math.floor(x);
    const value = 1000 / depth - 1;
    if ((inverse[i] as number) >= value) return;
    inverse[i] = value;
    if (mask) mask[i] = 1;
    rgba.set(color, 4 * i);
  };
}

function surroundings() {
  const { width, height } = camera;
  const inverse = new Float32Array(width * height).fill(NaN);
  const rgba = new Uint8ClampedArray(4 * width * height);
  const sample = sampler({ width, height, inverse, rgba });
  desk(sample);
  casing(sample);
  return { width, height, inverse, rgba };
}

let room: DepthFrame | undefined;

function sampleHands(roots: Object3D[], sample: Sample) {
  for (const root of roots) {
    const skin = root.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(skin instanceof SkinnedMesh)) continue;
    sampleSkin(skin, sample);
  }
}

export function cloudFixture(
  roots: Object3D[],
  keys = board(),
  environment = environmentCloud(),
) {
  room ??= surroundings();
  const frame = {
    ...room,
    inverse: room.inverse.slice(),
    rgba: room.rgba.slice(),
  };
  sampleKeys(keys, sampler(frame));
  if (!environment.background()) {
    const clear = pointCloud(camera, frame);
    if (!clear) return;
    for (let i = 0; i < stableFrames; i++) environment.update(camera, clear);
  }
  const mask = new Uint8Array(frame.inverse.length);
  sampleHands(roots, sampler(frame, mask));
  const pixels = pointCloud(camera, frame, mask);
  return pixels && environment.update(camera, pixels, mask);
}

function sampleSkin(skin: SkinnedMesh, sample: Sample) {
  const index = skin.geometry.index;
  const positions = Array.from(
    { length: skin.geometry.getAttribute("position").count },
    (_, i) => vertex(skin, i),
  );
  const at = (i: number) => positions[index?.getX(i) ?? i] as Vector3;
  const u = new Vector3();
  const v = new Vector3();
  const normal = new Vector3();
  const point = new Vector3();
  for (let i = 0; i < (index?.count ?? positions.length); i += 3) {
    const a = at(i);
    u.subVectors(at(i + 1), a);
    v.subVectors(at(i + 2), a);
    normal.crossVectors(u, v).normalize();
    const light = 0.62 + 0.38 * Math.abs(normal.y);
    const color = [238 * light, 146 * light, 98 * light, 255];
    const steps = Math.max(
      1,
      Math.ceil((Math.max(u.length(), v.length()) * pitchMm) / 1.5),
    );
    for (let j = 0; j <= steps; j++)
      for (let k = 0; k <= steps - j; k++) {
        point
          .copy(a)
          .addScaledVector(u, j / steps)
          .addScaledVector(v, k / steps);
        sample(toWorld(point), color);
      }
  }
}

function keyColor(key: Key) {
  const top = key.black ? [65, 85, 113, 255] : [171, 196, 214, 255];
  const rgb = Number.parseInt(colourOf(key.midi).slice(1), 16);
  const sticker = [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255];
  return (x: number, z: number) =>
    Math.abs(x - key.x) < key.width * 0.35 &&
    Math.abs(z + 0.4 * pitchMm) < key.depth * 0.05
      ? sticker
      : top;
}

function sampleKeys(keys: readonly Key[], sample: Sample) {
  for (const key of keys) {
    const color = keyColor(key);
    for (const patch of keyPatches(key))
      for (let z = patch.near; z > patch.far; z -= 1.5)
        for (let x = patch.left; x < patch.right; x += 1.5)
          sample(patch.point(x, z), color(x, z));
  }
}
