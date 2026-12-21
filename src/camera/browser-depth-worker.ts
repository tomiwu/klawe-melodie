import type {
  DepthFrameRequest,
  DepthReply,
  DepthRequest,
} from "./browser-depth-protocol";
import {
  DEPTH_MODEL,
  openEstimator,
  resample,
  type Load,
  type Run,
} from "./depth-estimator";

function reply(message: DepthReply, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}

const load: Load = async ({ device, dtype }) => {
  const library = await import("@huggingface/transformers");
  const estimator = await library.pipeline("depth-estimation", DEPTH_MODEL, {
    device,
    dtype,
  });
  const run: Run = async ({ width, height, rgba }) => {
    const image = new library.RawImage(rgba, width, height, 4);
    const { predicted_depth: depth } = await estimator(image);
    const [rows = height, columns = width] = depth.dims.slice(-2);
    return {
      width: columns,
      height: rows,
      data: Array.from(depth.data, Number),
    };
  };
  return run;
};

async function initialize(webgpu: boolean) {
  const { backend, run } = await openEstimator(load, webgpu);
  let open = true;

  async function depth({ id, width, height, rgba }: DepthFrameRequest) {
    const start = performance.now();
    try {
      const output = await run({ width, height, rgba });
      const inverse = resample(output, { width, height });
      reply({ kind: "depth", id, inverse, ms: performance.now() - start }, [
        inverse.buffer,
      ]);
    } catch {
      reply({ kind: "error", id });
    }
  }

  self.onmessage = ({ data }: MessageEvent<DepthRequest>) => {
    if (data.kind === "frame" && open) void depth(data);
    if (data.kind !== "close") return;
    open = false;
    reply({ kind: "closed" });
  };
  reply({ kind: "ready", backend });
}

self.onmessage = ({ data }: MessageEvent<DepthRequest>) => {
  if (data.kind !== "open") return;
  void initialize(data.webgpu).catch(() => {
    reply({ kind: "failed" });
  });
};
