import { SkinnedMesh, Vector3, type Object3D } from "three";
import type { Joint } from "../camera/types";
import { vertex } from "../hands3d/contact";
import { colourOf } from "../notes/colours";
import { nominal, project } from "../world/camera";
import { board, keyPatches, pitchMm, toWorld, type Key } from "../world/keys";
import { pointCloud } from "../world/point-cloud";

export function cloudFixture(roots: Object3D[], keys = board()) {
  const camera = {
    ...nominal(360, 204),
    center: { x: 0, y: 560, z: 390 },
    angles: { x: Math.PI - 0.97, y: 0, z: 0 },
  };
  const { width, height } = camera;
  const inverse = new Float32Array(width * height).fill(NaN);
  const rgba = new Uint8ClampedArray(4 * width * height);
  function sample(p: Joint, color: number[]) {
    const { x, y, depth } = project(camera, p);
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = Math.floor(y) * width + Math.floor(x);
    const value = 1000 / depth - 1;
    if ((inverse[i] as number) >= value) return;
    inverse[i] = value;
    rgba.set(color, 4 * i);
  }
  sampleKeys(keys, sample);
  for (const root of roots) {
    const skin = root.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(skin instanceof SkinnedMesh)) continue;
    sampleSkin(skin, sample);
  }
  return pointCloud(camera, { width, height, inverse, rgba });
}

function sampleSkin(
  skin: SkinnedMesh,
  sample: (p: Joint, color: number[]) => void,
) {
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

function sampleKeys(
  keys: readonly Key[],
  sample: (p: Joint, color: number[]) => void,
) {
  for (const key of keys) {
    const color = keyColor(key);
    for (const patch of keyPatches(key))
      for (let z = patch.near; z > patch.far; z -= 1.5)
        for (let x = patch.left; x < patch.right; x += 1.5)
          sample(patch.point(x, z), color(x, z));
  }
}
