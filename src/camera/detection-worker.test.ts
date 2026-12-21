import { afterEach, expect, it, vi } from "vitest";

const scan = vi.hoisted(() => vi.fn());
vi.mock("./scan", () => ({ scanKeyboard: scan }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  scan.mockReset();
});

it("reads keyboard pixels in the worker and closes the transferred bitmap", async () => {
  const port = {
    onmessage: vi.fn<(event: { data: object }) => void>(),
    postMessage: vi.fn(),
  };
  class Pixels {
    readonly tag = true;
  }
  const pixels = new Pixels();
  const bitmap = { width: 320, height: 180, close: vi.fn() };
  const drawImage = vi.fn();
  const getImageData = vi.fn(() => pixels);
  const context = { drawImage, getImageData };
  vi.stubGlobal("self", port);
  vi.stubGlobal("ImageData", Pixels);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => context;
    },
  );
  await import("./detection-worker");
  port.onmessage({ data: bitmap });
  port.onmessage({ data: pixels });
  expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0);
  expect(getImageData).toHaveBeenCalledWith(0, 0, 320, 180);
  expect(bitmap.close).toHaveBeenCalledOnce();
  expect(scan.mock.calls).toEqual([[pixels], [pixels]]);
  expect(port.postMessage).toHaveBeenCalledTimes(2);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => null;
    },
  );
  expect(() => {
    port.onmessage({ data: bitmap });
  }).toThrow("No scan canvas");
});
