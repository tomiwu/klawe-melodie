import type { DepthBackend } from "./browser-depth-protocol";

export const DEPTH_MODEL = "onnx-community/depth-anything-v2-small";

export interface Attempt {
  backend: DepthBackend;
  device: "webgpu" | "wasm";
  dtype: "q4f16" | "q8";
}

export const ATTEMPTS: readonly Attempt[] = [
  { backend: "webgpu", device: "webgpu", dtype: "q4f16" },
  { backend: "wasm", device: "wasm", dtype: "q8" },
];

export interface DepthOutput {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

export interface Input {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export type Run = (input: Input) => Promise<DepthOutput>;
export type Load = (attempt: Attempt) => Promise<Run>;

export function attemptsFor(webgpu: boolean) {
  return webgpu ? ATTEMPTS : ATTEMPTS.filter((a) => a.backend !== "webgpu");
}

export async function openEstimator(load: Load, webgpu: boolean) {
  for (const attempt of attemptsFor(webgpu)) {
    try {
      return { backend: attempt.backend, run: await load(attempt) };
    } catch {
      continue;
    }
  }
  throw new Error("Depth model unavailable");
}

export function resample(
  { width, height, data }: DepthOutput,
  to: { width: number; height: number },
) {
  const out = new Float32Array(to.width * to.height);
  for (let y = 0; y < to.height; y++) {
    const row = Math.min(height - 1, Math.floor((y * height) / to.height));
    for (let x = 0; x < to.width; x++) {
      const column = Math.min(width - 1, Math.floor((x * width) / to.width));
      out[y * to.width + x] = Number(data[row * width + column]);
    }
  }
  return out;
}
