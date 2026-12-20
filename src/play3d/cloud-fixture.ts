import { SkinnedMesh, type Object3D } from "three";
import type { Joint } from "../camera/types";
import { vertex } from "../hands3d/contact";
import { nominal, project } from "../world/camera";
import { board, toWorld } from "../world/keys";
import { pointCloud } from "../world/point-cloud";

export function cloudFixture(roots: Object3D[]) {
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
  sampleKeys(sample);
  for (const root of roots) {
    const skin = root.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(skin instanceof SkinnedMesh)) continue;
    for (let i = 0; i < skin.geometry.getAttribute("position").count; i++)
      sample(toWorld(vertex(skin, i)), [238, 164, 121, 255]);
  }
  return pointCloud(camera, { width, height, inverse, rgba });
}

function sampleKeys(sample: (p: Joint, color: number[]) => void) {
  for (const key of board()) {
    const top = key.top[0] as Joint;
    const color = key.black ? [76, 89, 108, 255] : [222, 213, 189, 255];
    for (let z = top.z; z > top.z - key.depth; z -= 1.5)
      for (let x = top.x; x < top.x + key.width; x += 1.5)
        sample({ x, y: top.y, z }, color);
  }
}
