import type { Camera } from "./camera";
import type { PixelCloud, PointCloud, Raster } from "./point-cloud";
import { poseDelta } from "./solver";

export const stableFrames = 3;
const maxWeight = 24;
const distanceMm = 18;
const channelLimit = 24;

function grid(camera: Camera, { width, height }: PixelCloud) {
  const size = width * height;
  return {
    camera,
    width,
    height,
    weight: new Uint8Array(size),
    positions: new Float32Array(size * 3),
    colors: new Float32Array(size * 3),
  };
}

type Grid = ReturnType<typeof grid>;

export function cameraMoved(base: Camera, camera: Camera) {
  const delta = poseDelta(base, camera);
  return (
    base.mirrored !== camera.mirrored || delta.mm > 15 || delta.degrees > 2
  );
}

function matches(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  let squared = 0;
  for (let c = 0; c < 3; c++) {
    const j = 3 * i + c;
    const k = offset + c;
    const change = Number(cloud.rgb[k]) - Number(map.colors[j]);
    if (Math.abs(change) > channelLimit) return false;
    squared += (Number(cloud.positionsMm[k]) - Number(map.positions[j])) ** 2;
  }
  return squared <= distanceMm ** 2;
}

function foreground(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  const { x, y, z } = map.camera.center;
  const range = (points: Float32Array, at: number) =>
    Math.hypot(
      Number(points[at]) - x,
      Number(points[at + 1]) - y,
      Number(points[at + 2]) - z,
    );
  return range(map.positions, 3 * i) - range(cloud.positionsMm, offset) > 35;
}

function nextWeight(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  const weight = Number(map.weight[i]);
  if (!weight) return 1;
  if (matches(map, i, cloud, offset)) return Math.min(weight + 1, maxWeight);
  if (weight >= stableFrames || foreground(map, i, cloud, offset)) return 0;
  return 1;
}

function refine(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  const weight = nextWeight(map, i, cloud, offset);
  if (!weight) return false;
  map.weight[i] = weight;
  for (let c = 0; c < 3; c++) {
    const j = 3 * i + c;
    const k = offset + c;
    const p = Number(map.positions[j]);
    const color = Number(map.colors[j]);
    map.positions[j] = p + (Number(cloud.positionsMm[k]) - p) / weight;
    map.colors[j] = color + (Number(cloud.rgb[k]) - color) / weight;
  }
  return weight >= stableFrames;
}

function skip(map: Grid, i: number) {
  if (Number(map.weight[i]) < stableFrames) map.weight[i] = 0;
}

function merge(map: Grid, cloud: PixelCloud, mask?: Uint8Array) {
  const capacity = cloud.positionsMm.length + map.positions.length;
  const positions = new Float32Array(capacity);
  const rgb = new Uint8Array(capacity);
  let end = 0;
  cloud.offsets.forEach((offset, i) => {
    if (offset < 0 || mask?.[i]) skip(map, i);
    else if (refine(map, i, cloud, offset)) return;
    if (offset < 0) return;
    for (let c = 0; c < 3; c++) {
      positions[end] = Number(cloud.positionsMm[offset + c]);
      rgb[end++] = Number(cloud.rgb[offset + c]);
    }
  });
  const start = end;
  map.weight.forEach((weight, i) => {
    if (weight < stableFrames) return;
    for (let c = 0; c < 3; c++) {
      positions[end] = Number(map.positions[3 * i + c]);
      rgb[end++] = Math.round(Number(map.colors[3 * i + c]));
    }
  });
  const background: PointCloud | undefined =
    start === end
      ? undefined
      : {
          positionsMm: positions.subarray(start, end),
          rgb: rgb.subarray(start, end),
          heightAt: () => undefined,
        };
  return {
    background,
    combined: {
      positionsMm: positions.subarray(0, end),
      rgb: rgb.subarray(0, end),
      heightAt: cloud.heightAt,
      surfaceAt: cloud.surfaceAt,
    },
  };
}

export function environmentCloud() {
  let map: Grid | undefined;
  let background: PointCloud | undefined;
  function reset() {
    map = undefined;
    background = undefined;
  }
  function changed(camera: Camera, size: Pick<Raster, "width" | "height">) {
    if (!map) return false;
    return (
      cameraMoved(map.camera, camera) ||
      map.width !== size.width ||
      map.height !== size.height
    );
  }
  function miss() {
    const current = map;
    current?.weight.forEach((_, i) => {
      skip(current, i);
    });
  }
  function update(camera: Camera, cloud: PixelCloud, mask?: Uint8Array) {
    if (!map || changed(camera, cloud)) map = grid(camera, cloud);
    const result = merge(map, cloud, mask);
    background = result.background;
    return result.combined;
  }
  return { update, reset, changed, miss, background: () => background };
}
