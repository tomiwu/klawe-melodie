import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  PointsMaterial,
  SRGBColorSpace,
} from "three";
import { pitchMm, toStage } from "../world/keys";
import type { PointCloud } from "../world/point-cloud";

function geometry({ positionsMm, rgb }: PointCloud) {
  const g = new BufferGeometry();
  const colors = new Float32Array(rgb.length);
  const color = new Color();
  for (let i = 0; i < rgb.length; i += 3) {
    color
      .setRGB(
        (rgb[i] as number) / 255,
        (rgb[i + 1] as number) / 255,
        (rgb[i + 2] as number) / 255,
        SRGBColorSpace,
      )
      .toArray(colors, i);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setAttribute("position", new BufferAttribute(positionsMm, 3));
  return g;
}

export function cloudLayer() {
  const points = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      vertexColors: true,
      size: 2.3,
      sizeAttenuation: false,
      toneMapped: false,
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    }),
  );
  const origin = toStage({ x: 0, y: 0, z: 0 });
  points.position.copy(origin);
  points.scale.setScalar(1 / pitchMm);
  points.visible = false;
  let current: PointCloud | undefined;
  function update(cloud: PointCloud | undefined, visible: boolean) {
    points.visible = !!cloud && visible;
    if (cloud === current) return;
    points.geometry.dispose();
    points.geometry = cloud ? geometry(cloud) : new BufferGeometry();
    current = cloud;
  }
  return { points, update };
}
