import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  LinearFilter,
  Points,
  PointsMaterial,
  SRGBColorSpace,
} from "three";
import { pitchMm, toStage, toWorld, type Key } from "../world/keys";
import type { PointCloud } from "../world/point-cloud";
import { completePoints, type PointSamples } from "../world/point-completion";
import type { AlignedHand } from "./skeleton";

const highlight = new Color(0x00ffbc);

function disc() {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) + 0.5 - size / 2;
    const y = Math.floor(i / size) + 0.5 - size / 2;
    if (Math.hypot(x, y) > 14) pixels[i * 4 + 3] = 0;
  }
  const texture = new DataTexture(pixels, size, size);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const pointMap = disc();
const linear = Float32Array.from(
  { length: 256 },
  (_, i) => new Color().setRGB(i / 255, 0, 0, SRGBColorSpace).r,
);

function geometry({ positionsMm, rgb }: PointSamples, tint: boolean) {
  const g = new BufferGeometry();
  const colors = new Float32Array(rgb.length);
  for (let i = 0; i < rgb.length; i++)
    colors[i] = linear[rgb[i] as number] as number;
  if (tint) {
    const color = new Color();
    for (let i = 0; i < rgb.length; i += 3)
      color.fromArray(colors, i).lerp(highlight, 0.86).toArray(colors, i);
  }
  const positions = new BufferAttribute(positionsMm, 3);
  const lowToHigh = Array.from({ length: positions.count }, (_, i) => i);
  lowToHigh.sort((a, b) => positions.getY(a) - positions.getY(b));
  g.setIndex(lowToHigh);
  g.setAttribute("color", new BufferAttribute(colors, 3));
  g.setAttribute("position", positions);
  return g;
}

export function cloudLayer(tint = false) {
  const points = new Points(
    new BufferGeometry(),
    new PointsMaterial({
      vertexColors: true,
      map: pointMap,
      size: tint ? 2.4 : 3.4,
      sizeAttenuation: false,
      toneMapped: false,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
    }),
  );
  const origin = toStage({ x: 0, y: 0, z: 0 });
  points.position.copy(origin);
  points.scale.setScalar(1 / pitchMm);
  points.visible = false;
  let current: PointSamples | undefined;
  function update(cloud: PointSamples | undefined, visible: boolean) {
    points.visible = visible && !!cloud?.positionsMm.length;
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
