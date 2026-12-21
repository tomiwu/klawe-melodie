export type DepthBackend = "webgpu" | "wasm";

export interface DepthFrameRequest {
  kind: "frame";
  id: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export type DepthRequest =
  { kind: "open"; webgpu: boolean } | DepthFrameRequest | { kind: "close" };

export type DepthReply =
  | { kind: "ready"; backend: DepthBackend }
  | { kind: "failed" }
  | { kind: "depth"; id: number; inverse: Float32Array; ms: number }
  | { kind: "error"; id: number }
  | { kind: "closed" };

export type DepthStatus =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "failed" }
  | {
      state: "ready";
      backend: DepthBackend | "local";
      ms: number;
    };
