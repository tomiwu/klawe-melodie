import { expect, it, vi } from "vitest";
import type { DepthSource } from "../live-options";
import { depthSource } from "./depth-source";

const raster = { width: 1, height: 1, rgba: new Uint8ClampedArray(4) };

function setup(initial: DepthSource) {
  let source = initial;
  const inverse = Float32Array.of(1);
  const local = vi.fn().mockResolvedValue(inverse);
  const client = { infer: vi.fn().mockResolvedValue(inverse), close: vi.fn() };
  const browser = vi.fn<(...args: unknown[]) => typeof client>(() => client);
  const report = vi.fn();
  let clock = 0;
  const now = () => (clock += 25);
  const chosen = depthSource({
    source: () => source,
    local,
    browser,
    report,
    now,
  });
  return {
    ...chosen,
    local,
    client,
    browser,
    report,
    inverse,
    pick: (next: DepthSource) => {
      source = next;
    },
  };
}

it("refuses requests while depth is off", async () => {
  const s = setup("off");
  await expect(s.infer(raster)).rejects.toThrow("off");
  expect(s.local).not.toHaveBeenCalled();
  expect(s.browser).not.toHaveBeenCalled();
});

it("uses the local server and reports its latency", async () => {
  const s = setup("local");
  expect(await s.infer(raster)).toBe(s.inverse);
  expect(s.report).toHaveBeenCalledWith({
    state: "ready",
    backend: "local",
    ms: 25,
  });
  expect(s.browser).not.toHaveBeenCalled();
});

it("reports a local failure and rethrows it", async () => {
  const s = setup("local");
  s.local.mockRejectedValueOnce(new Error("offline"));
  await expect(s.infer(raster)).rejects.toThrow("offline");
  expect(s.report).toHaveBeenCalledWith({ state: "failed" });
});

it("creates the browser client once and closes it when the source changes", async () => {
  const s = setup("browser");
  await s.infer(raster);
  await s.infer(raster);
  expect(s.browser).toHaveBeenCalledOnce();
  expect(s.client.infer).toHaveBeenCalledTimes(2);
  s.pick("local");
  await s.infer(raster);
  expect(s.client.close).toHaveBeenCalledOnce();
  s.pick("browser");
  await s.infer(raster);
  expect(s.browser).toHaveBeenCalledTimes(2);
  s.release();
  expect(s.client.close).toHaveBeenCalledTimes(2);
  s.release();
  expect(s.client.close).toHaveBeenCalledTimes(2);
});

it("measures local latency with the performance clock by default", async () => {
  const report = vi.fn();
  const chosen = depthSource({
    source: () => "local",
    local: vi.fn().mockResolvedValue(Float32Array.of(1)),
    browser: vi.fn(),
    report,
  });
  await chosen.infer(raster);
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({ state: "ready", backend: "local" }),
  );
});

it("opens a new browser client when the browser source changes to WASM", async () => {
  const s = setup("browser");
  await s.infer(raster);
  expect(s.browser).toHaveBeenLastCalledWith(s.report, "browser");
  s.pick("wasm");
  await s.infer(raster);
  expect(s.client.close).toHaveBeenCalledOnce();
  expect(s.browser).toHaveBeenCalledTimes(2);
  expect(s.browser).toHaveBeenLastCalledWith(s.report, "wasm");
});
