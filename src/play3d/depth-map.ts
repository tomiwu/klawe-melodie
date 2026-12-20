import { depthHeight, depthWidth, type DepthMap } from "../camera/depth";

export function depthOptions(query: URLSearchParams) {
  const debug = query.get("debug") === "1";
  return { debug, visible: debug && query.get("depth") === "1" };
}

export async function fixtureDepth(): Promise<DepthMap> {
  const result = await fetch(new URL("./depth-fixture.bin", import.meta.url));
  if (!result.ok) throw new Error("Depth fixture unavailable");
  const inverse = new Uint8Array(await result.arrayBuffer());
  if (inverse.length !== depthWidth * depthHeight)
    throw new Error("Invalid depth fixture size");
  return { width: depthWidth, height: depthHeight, inverse };
}

const viridis = [
  "#440154",
  "#472d7b",
  "#3b528b",
  "#2c728e",
  "#21918c",
  "#28ae80",
  "#5ec962",
  "#addc30",
  "#fde725",
];

export const depthGradient = `linear-gradient(to right, ${viridis.join(",")})`;

function colorAt(index: number) {
  const pos = (index * (viridis.length - 1)) / 255;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  const channel = (stop: number, offset: number) =>
    parseInt((viridis[stop] as string).slice(offset, offset + 2), 16);
  const mix = (offset: number) => {
    const a = channel(low, offset);
    return Math.round(a + (channel(high, offset) - a) * (pos - low));
  };
  return [mix(1), mix(3), mix(5), 255];
}

const colors = Array.from({ length: 256 }, (_, i) => colorAt(i));

function normalize(values: DepthMap["inverse"]) {
  let low = Infinity;
  let high = -Infinity;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  return (value: number) =>
    high === low ? 128 : Math.round(((value - low) / (high - low)) * 255);
}

export function depthPixels({ inverse }: DepthMap) {
  const data = new Uint8ClampedArray(inverse.length * 4);
  const scale = normalize(inverse);
  inverse.forEach((value, i) => {
    if (Number.isFinite(value))
      data.set(colors[scale(value)] as number[], 4 * i);
  });
  return data;
}
