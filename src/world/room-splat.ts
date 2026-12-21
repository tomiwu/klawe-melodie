import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  Points,
  PointsMaterial,
  SRGBColorSpace,
} from "three";
import type { RoomBuild } from "../play3d/room-layer";
import type { Camera } from "./camera";
import { median } from "./cloud-sample";
import { pitchMm } from "./keys";
import type { ParsedPly } from "./room-ply";
import { registerRoom, type RegisteredPoints } from "./room-register";

export interface Tuning {
  sizeMm: number;
  opacity: number;
}

const minimumOpacity = 0.05;
const pointsTuning: Tuning = { sizeMm: 14, opacity: 0.9 };
const sizeRange = { low: 4, high: 48 };
const opacityRange = { low: 0.6, high: 1 };

function gaussianDisc() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5 - size / 2) / (size / 2);
    const y = (Math.floor(i / size) + 0.5 - size / 2) / (size / 2);
    const alpha = Math.exp(-(x * x + y * y) * 4);
    pixels[i * 4 + 3] = Math.round(255 * alpha);
  }
  const texture = new DataTexture(pixels, size, size);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const softMap = gaussianDisc();

const linear = Float32Array.from(
  { length: 256 },
  (_, i) => new Color().setRGB(i / 255, 0, 0, SRGBColorSpace).r,
);

const clamp = (v: number, low: number, high: number) =>
  Math.max(low, Math.min(high, v));

function pick(source: ArrayLike<number>, width: number, indices: number[]) {
  const out = new Float32Array(indices.length * width);
  indices.forEach((from, to) => {
    for (let k = 0; k < width; k++)
      out[to * width + k] = source[from * width + k] as number;
  });
  return out;
}

function solidIndices(parsed: ParsedPly) {
  const { opacity, count } = parsed;
  return Array.from({ length: count }, (_, i) => i).filter(
    (i) => (opacity?.[i] ?? 1) >= minimumOpacity,
  );
}

function solidPart(parsed: ParsedPly): ParsedPly {
  const indices = solidIndices(parsed);
  const { opacity, scale } = parsed;
  return {
    kind: parsed.kind,
    count: indices.length,
    positions: pick(parsed.positions, 3, indices),
    rgb: Uint8Array.from(pick(parsed.rgb, 3, indices)),
    opacity: opacity && pick(opacity, 1, indices),
    scale: scale && pick(scale, 1, indices),
  };
}

function gather(values: Float32Array | undefined, indices: Uint32Array) {
  return values ? Array.from(indices, (i) => values[i] as number) : [];
}

export function tuneSplat(
  parsed: ParsedPly,
  registered: RegisteredPoints,
): Tuning {
  const scales = gather(parsed.scale, registered.indices);
  const opacities = gather(parsed.opacity, registered.indices);
  const size =
    scales.length > 0
      ? 2 * median(scales) * registered.scaleMmPerUnit
      : pointsTuning.sizeMm;
  const opacity =
    opacities.length > 0 ? median(opacities) : pointsTuning.opacity;
  return {
    sizeMm: clamp(size, sizeRange.low, sizeRange.high),
    opacity: clamp(opacity, opacityRange.low, opacityRange.high),
  };
}

function geometry({ positionsMm, rgb }: RegisteredPoints) {
  const colors = new Float32Array(rgb.length);
  for (let i = 0; i < rgb.length; i++)
    colors[i] = linear[rgb[i] as number] as number;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(positionsMm, 3));
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

function material({ sizeMm, opacity }: Tuning) {
  return new PointsMaterial({
    vertexColors: true,
    map: softMap,
    size: sizeMm / pitchMm,
    sizeAttenuation: true,
    toneMapped: false,
    transparent: true,
    opacity,
    depthWrite: false,
  });
}

export function buildRoomWorld(
  parsed: ParsedPly | undefined,
  camera: Camera,
  scaleOverride?: number,
): RoomBuild | undefined {
  if (!parsed || parsed.count === 0) return;
  const solid = solidPart(parsed);
  const registered = registerRoom(
    camera,
    solid.positions,
    solid.rgb,
    scaleOverride,
  );
  if (registered.indices.length === 0) return;
  const points = new Points(
    geometry(registered),
    material(tuneSplat(solid, registered)),
  );
  points.name = "room-world-points";
  points.renderOrder = 1;
  const group = new Group();
  group.name = "room-world";
  group.add(points);
  return { group, border: undefined };
}
