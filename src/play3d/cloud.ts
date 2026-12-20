import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  PointsMaterial,
  SRGBColorSpace,
} from "three";
import { pitchMm, toStage, toWorld, type Key } from "../world/keys";
import type { PointCloud } from "../world/point-cloud";
import { completePoints, type PointSamples } from "../world/point-completion";
import type { AlignedHand } from "./skeleton";

const highlight = new Color(0x00ffbc);

function geometry({ positionsMm, rgb }: PointSamples, tint: boolean) {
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
      .lerp(highlight, tint ? 0.86 : 0)
      .toArray(colors, i);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setAttribute("position", new BufferAttribute(positionsMm, 3));
  return g;
}

export function cloudLayer(tint = false) {
  const points = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      vertexColors: true,
      size: tint ? 2 : 2.3,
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
  let current: PointSamples | undefined;
  function update(cloud: PointSamples | undefined, visible: boolean) {
    points.visible = !!cloud && visible;
    if (cloud === current) return;
    points.geometry.dispose();
    points.geometry = cloud ? geometry(cloud, tint) : new BufferGeometry();
    current = cloud;
  }
  return { points, update };
}

export function completionLayer(debug: boolean) {
  const layer = cloudLayer(debug);
  const { points } = layer;
  points.material.depthTest = !debug;
  points.material.opacity = debug ? 0.58 : 0.68;
  points.renderOrder = 5;
  let previous: PointCloud | undefined;
  function update(
    cloud: PointCloud | undefined,
    hands: AlignedHand[],
    keys: readonly Key[],
  ) {
    if (previous === cloud) return;
    previous = cloud;
    const joints = hands.map((hand) => hand.joints.map(toWorld));
    const result = cloud && completePoints(cloud, joints, keys);
    layer.update(result?.generated, true);
  }
  return { points, update };
}
