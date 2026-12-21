import type { Camera } from "./camera";
import {
  eachPixel,
  type PixelCloud,
  type PointCloud,
  type Raster,
} from "./point-cloud";
import { poseDelta } from "./solver";

export const stableFrames = 3;
const maxWeight = 24;
const distanceMm = 18;
const channelLimit = 24;
const handMargin = 6;

export function dilate(
  mask: Uint8Array,
  { width, height }: Pick<PixelCloud, "width" | "height">,
  radius: number,
) {
  const out = new Uint8Array(mask.length);
  mask.forEach((value, i) => {
    if (!value) return;
    const x = i % width;
    const y = Math.floor(i / width);
    const rows = Math.min(height - 1, y + radius);
    for (let r = Math.max(0, y - radius); r <= rows; r++)
      out.fill(
        1,
        r * width + Math.max(0, x - radius),
        r * width + Math.min(width - 1, x + radius) + 1,
      );
  });
  return out;
}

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

function recolored(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  for (let c = 0; c < 3; c++) {
    const change =
      Number(cloud.rgb[offset + c]) - Number(map.colors[3 * i + c]);
    if (Math.abs(change) > channelLimit) return true;
  }
  return false;
}

function matches(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  if (recolored(map, i, cloud, offset)) return false;
  let squared = 0;
  for (let c = 0; c < 3; c++) {
    const j = 3 * i + c;
    const k = offset + c;
    squared += (Number(cloud.positionsMm[k]) - Number(map.positions[j])) ** 2;
  }
  return squared <= distanceMm ** 2;
}

function held(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  return (
    Number(map.weight[i]) >= stableFrames && matches(map, i, cloud, offset)
  );
}

function evict(map: Grid, i: number, cloud: PixelCloud, offset: number) {
  if (Number(map.weight[i]) < stableFrames) return;
  if (recolored(map, i, cloud, offset)) map.weight[i] = 0;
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

function closeNeighbors(map: Grid, a: number, b: number) {
  if (Number(map.weight[b]) < stableFrames) return false;
  let squared = 0;
  for (let c = 0; c < 3; c++) {
    const x = 3 * a + c;
    const y = 3 * b + c;
    if (Math.abs(Number(map.colors[x]) - Number(map.colors[y])) > channelLimit)
      return false;
    squared += (Number(map.positions[x]) - Number(map.positions[y])) ** 2;
  }
  return squared <= distanceMm ** 2;
}

function savedPoints(map: Grid, dense: boolean): PointCloud | undefined {
  const positions = new Float32Array(map.positions.length * (dense ? 2 : 1));
  const rgb = new Uint8Array(positions.length);
  let end = 0;
  function append(a: number, b: number) {
    for (let c = 0; c < 3; c++) {
      const x = 3 * a + c;
      const y = 3 * b + c;
      positions[end] =
        (Number(map.positions[x]) + Number(map.positions[y])) / 2;
      rgb[end++] = Math.round(
        (Number(map.colors[x]) + Number(map.colors[y])) / 2,
      );
    }
  }
  map.weight.forEach((weight, i) => {
    if (weight < stableFrames) return;
    append(i, i);
    if (!dense || (i + 1) % map.width === 0) return;
    if (closeNeighbors(map, i, i + 1)) append(i, i + 1);
  });
  if (!end) return;
  return {
    positionsMm: positions.subarray(0, end),
    rgb: rgb.subarray(0, end),
    heightAt: () => undefined,
  };
}

function bordered(mask: Uint8Array | undefined, cloud: PixelCloud) {
  return mask ? dilate(mask, cloud, handMargin) : undefined;
}

function merge(
  map: Grid,
  cloud: PixelCloud,
  mask?: Uint8Array,
  saved?: PointCloud,
  separateHands = false,
) {
  const near = bordered(mask, cloud);
  const capacity =
    cloud.positionsMm.length + map.positions.length * (separateHands ? 2 : 1);
  const positions = new Float32Array(capacity);
  const rgb = new Uint8Array(capacity);
  let end = 0;
  function add(i: number) {
    const offset = Number(cloud.offsets[i]);
    if (offset < 0) {
      skip(map, i);
      return;
    }
    if (mask?.[i]) {
      skip(map, i);
      if (separateHands && Number(cloud.positionsMm[offset + 1]) > 5) return;
    } else if (isBackground(i, offset)) return;
    for (let c = 0; c < 3; c++) {
      positions[end] = Number(cloud.positionsMm[offset + c]);
      rgb[end++] = Number(cloud.rgb[offset + c]);
    }
  }
  function isBackground(i: number, offset: number) {
    if (near?.[i]) {
      skip(map, i);
      return held(map, i, cloud, offset);
    }
    evict(map, i, cloud, offset);
    if (separateHands) {
      refine(map, i, cloud, offset);
      return Number(map.weight[i]) >= stableFrames;
    }
    if (!cloud.rect) return refine(map, i, cloud, offset);
    const stable = Number(map.weight[i]) >= stableFrames;
    return stable && matches(map, i, cloud, offset);
  }
  eachPixel(cloud, add, cloud.rect);
  const background =
    cloud.rect && !separateHands ? saved : savedPoints(map, separateHands);
  if (background) {
    positions.set(background.positionsMm, end);
    rgb.set(background.rgb, end);
    end += background.rgb.length;
  }
  return {
    background,
    combined: {
      positionsMm: positions.subarray(0, end),
      rgb: rgb.subarray(0, end),
      heightAt: cloud.heightAt,
      surfaceAt: cloud.surfaceAt,
      nearestHand: cloud.nearestHand,
    },
  };
}

export function environmentCloud(separateHands = false) {
  let map: Grid | undefined;
  let background: PointCloud | undefined;
  let learned = false;
  function reset() {
    map = undefined;
    background = undefined;
    learned = false;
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
    if (!map || changed(camera, cloud)) {
      reset();
      map = grid(camera, cloud);
    }
    const result = merge(map, cloud, mask, background, separateHands);
    background = result.background;
    if (background && background.rgb.length >= cloud.rgb.length / 4)
      learned = true;
    return result.combined;
  }
  return {
    update,
    reset,
    changed,
    miss,
    learned: () => learned,
    background: () => background,
  };
}
