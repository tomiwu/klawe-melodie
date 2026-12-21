import type { PointSamples } from "./point-completion";

export type Region = (x: number, y: number, z: number) => boolean;

export function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? NaN;
}

export function indicesIn(cloud: PointSamples, region: Region) {
  const p = cloud.positionsMm;
  const found: number[] = [];
  for (let i = 0; i < p.length / 3; i++)
    if (
      region(p[3 * i] as number, p[3 * i + 1] as number, p[3 * i + 2] as number)
    )
      found.push(i);
  return found;
}

export function medianColor(
  cloud: PointSamples,
  indices: readonly number[],
  minimum = 8,
) {
  if (indices.length < minimum) return;
  const channel = (c: number) =>
    median(indices.map((i) => cloud.rgb[3 * i + c] as number));
  return (channel(0) << 16) + (channel(1) << 8) + channel(2);
}
