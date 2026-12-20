import { SkinnedMesh, Vector3, type Object3D } from "three";
import type { Joint } from "../camera/types";
import { vertex } from "../hands3d/contact";
import { nominal, project } from "../world/camera";
import { board, keyPatches, toWorld, type Key } from "../world/keys";
import { pointCloud } from "../world/point-cloud";

export function cloudFixture(roots: Object3D[], keys = board()) {
  const camera = {
    ...nominal(420, 210),
    center: { x: 0, y: 560, z: -390 },
    angles: { x: 0.97, y: 0, z: 0 },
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
  const center = new Vector3();
  const color = [238, 164, 121, 255];
  for (const p of positions) sample(toWorld(p), color);
  for (let i = 0; i < (index?.count ?? positions.length); i += 3) {
    center
      .copy(at(i))
      .add(at(i + 1))
      .add(at(i + 2))
      .divideScalar(3);
    sample(toWorld(center), color);
  }
}

const keyColor = (key: Key) =>
  key.black ? [76, 89, 108, 255] : [222, 213, 189, 255];

function sampleKeys(
  keys: readonly Key[],
  sample: (p: Joint, color: number[]) => void,
) {
  for (const key of keys) {
    const color = keyColor(key);
    for (const patch of keyPatches(key))
      for (let z = patch.near; z > patch.far; z -= 1.5)
        for (let x = patch.left; x < patch.right; x += 1.5)
          sample(patch.point(x, z), color);
  }
}
