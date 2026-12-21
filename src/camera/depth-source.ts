import type { BrowserSource, DepthSource } from "../live-options";
import type { Raster } from "../world/point-cloud";
import type { BrowserDepth } from "./browser-depth-client";
import type { DepthStatus } from "./browser-depth-protocol";
import type { InferDepth } from "./depth";

export interface DepthSourceDeps {
  source: () => DepthSource;
  local: InferDepth;
  browser: (
    report: (status: DepthStatus) => void,
    source: BrowserSource,
  ) => BrowserDepth;
  report: (status: DepthStatus) => void;
  now?: () => number;
}

export function depthSource({
  source,
  local,
  browser,
  report,
  now = () => performance.now(),
}: DepthSourceDeps) {
  let client: BrowserDepth | undefined;
  let clientSource: BrowserSource | undefined;

  function release() {
    client?.close();
    client = undefined;
    clientSource = undefined;
  }

  async function measured(raster: Raster) {
    const start = now();
    try {
      const inverse = await local(raster);
      report({ state: "ready", backend: "local", ms: now() - start });
      return inverse;
    } catch (error) {
      report({ state: "failed" });
      throw error;
    }
  }

  function infer(raster: Raster) {
    const selected = source();
    if (selected === "off" || selected === "local") release();
    if (selected === "off") return Promise.reject(new Error("Depth is off"));
    if (selected === "local") return measured(raster);
    if (clientSource !== selected) release();
    client ??= browser(report, selected);
    clientSource = selected;
    return client.infer(raster);
  }

  return { infer, release };
}
