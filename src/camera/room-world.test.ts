import { afterEach, expect, it, vi } from "vitest";
import type { Raster } from "../world/point-cloud";
import {
  checkRoomHealth,
  DEFAULT_ROOM_SERVER,
  rasterToPngBytes,
  type PngEncoder,
  requestMultiviewRoom,
  requestSharpRoom,
  roomServerUrl,
  type FetchLike,
} from "./room-world";

const raster: Raster = {
  width: 2,
  height: 1,
  rgba: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]),
};
const encode: PngEncoder = () =>
  Promise.resolve(new Uint8Array([137, 80, 78, 71]));
const base = "http://127.0.0.1:8766";

function reply(body: BodyInit | null, init: ResponseInit = {}) {
  return vi.fn<FetchLike>(() => Promise.resolve(new Response(body, init)));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("accepts only loopback room servers", () => {
  const url = (value: string) =>
    roomServerUrl(new URLSearchParams({ roomServer: value }));
  expect(url("http://127.0.0.1:9000")).toBe("http://127.0.0.1:9000");
  expect(url("http://localhost:1234")).toBe("http://localhost:1234");
  expect(url("http://evil.example:8766")).toBe(DEFAULT_ROOM_SERVER);
  expect(url("http://127.0.0.1.evil.example:8766")).toBe(DEFAULT_ROOM_SERVER);
  expect(url("https://127.0.0.1:8766")).toBe(DEFAULT_ROOM_SERVER);
  expect(url("http://127.0.0.1:8766/path")).toBe(DEFAULT_ROOM_SERVER);
  expect(url("http://127.0.0.1")).toBe(DEFAULT_ROOM_SERVER);
  expect(roomServerUrl(new URLSearchParams(""))).toBe(DEFAULT_ROOM_SERVER);
});

it("reports a healthy server with its engines", async () => {
  const fetchImpl = reply(
    JSON.stringify({ engines: ["sharp", 3], outpaint: true, device: "mps" }),
  );
  expect(await checkRoomHealth(base, fetchImpl)).toEqual({
    ok: true,
    engines: ["sharp"],
    outpaint: true,
    device: "mps",
  });
  expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${base}/health`);
});

it("fills missing health fields with safe defaults", async () => {
  expect(await checkRoomHealth(base, reply("{}"))).toEqual({
    ok: true,
    engines: [],
    outpaint: false,
    device: "",
  });
});

it("reports an unhealthy server", async () => {
  expect(await checkRoomHealth(base, reply("{}", { status: 500 }))).toEqual({
    ok: false,
  });
  expect(await checkRoomHealth(base, reply("null"))).toEqual({ ok: false });
  expect(await checkRoomHealth(base, reply("nope"))).toEqual({ ok: false });
  const refused = vi.fn<FetchLike>(() => Promise.reject(new Error("refused")));
  expect(await checkRoomHealth(base, refused)).toEqual({ ok: false });
});

it("returns the splat room from the sharp engine", async () => {
  const fetchImpl = reply(new Uint8Array([1, 2, 3]), {
    headers: { "X-Room-Format": "splat-ply" },
  });
  const result = await requestSharpRoom(base, raster, { encode }, fetchImpl);
  expect(result.status).toBe("ok");
  expect(result.buffer?.byteLength).toBe(3);
  const [url, init] = fetchImpl.mock.calls[0] ?? [];
  expect(url).toBe(`${base}/room/sharp`);
  expect(init?.method).toBe("POST");
  expect(init?.headers).toEqual({ "Content-Type": "image/png" });
});

it("passes the outpaint options and defaults the room format", async () => {
  const fetchImpl = reply(new Uint8Array(1), {
    headers: { "X-Room-Format": "other" },
  });
  const result = await requestSharpRoom(
    base,
    raster,
    { encode, outpaint: true },
    fetchImpl,
  );
  expect(result).toMatchObject({ status: "ok", format: "splat-ply" });
  expect(fetchImpl.mock.calls[0]?.[0]).toBe(
    `${base}/room/sharp?outpaint=1&pad=0.5`,
  );
  const padded = reply(new Uint8Array(1));
  await requestSharpRoom(
    base,
    raster,
    { encode, outpaint: true, pad: 0.25 },
    padded,
  );
  expect(padded.mock.calls[0]?.[0]).toBe(
    `${base}/room/sharp?outpaint=1&pad=0.25`,
  );
});

it("maps sharp failures to typed statuses", async () => {
  const run = (fetchImpl: FetchLike) =>
    requestSharpRoom(base, raster, { encode }, fetchImpl);
  expect(await run(reply("{}", { status: 503 }))).toEqual({
    status: "missing-engine",
  });
  expect(await run(reply("{}", { status: 500 }))).toEqual({ status: "error" });
  const refused = vi.fn<FetchLike>(() => Promise.reject(new Error("refused")));
  expect(await run(refused)).toEqual({ status: "offline" });
  const cut = new Response("x");
  vi.spyOn(cut, "arrayBuffer").mockRejectedValue(new Error("cut"));
  const broken = vi.fn<FetchLike>(() => Promise.resolve(cut));
  expect(await run(broken)).toEqual({ status: "error" });
});

it("fails the sharp request when the image cannot be encoded", async () => {
  const fetchImpl = reply("x");
  const result = await requestSharpRoom(
    base,
    raster,
    { encode: () => Promise.resolve(undefined) },
    fetchImpl,
  );
  expect(result).toEqual({ status: "error" });
  expect(fetchImpl).not.toHaveBeenCalled();
});

it("sends base64 frames to the multiview engine", async () => {
  const fetchImpl = reply(new Uint8Array(2), {
    headers: { "X-Room-Format": "points-ply" },
  });
  const result = await requestMultiviewRoom(
    base,
    [raster, raster],
    fetchImpl,
    encode,
  );
  expect(result).toMatchObject({ status: "ok", format: "points-ply" });
  const [url, init] = fetchImpl.mock.calls[0] ?? [];
  expect(url).toBe(`${base}/room/multiview`);
  expect(init?.headers).toEqual({ "Content-Type": "application/json" });
  const frame = btoa(String.fromCharCode(137, 80, 78, 71));
  const body = typeof init?.body === "string" ? init.body : "";
  expect(JSON.parse(body)).toEqual({ frames: [frame, frame] });
});

it("maps multiview failures to typed statuses", async () => {
  const run = (fetchImpl: FetchLike, encoder = encode) =>
    requestMultiviewRoom(base, [raster, raster], fetchImpl, encoder);
  expect(await run(reply("{}", { status: 500 }))).toEqual({ status: "error" });
  expect(await run(reply("{}", { status: 503 }))).toEqual({
    status: "missing-engine",
  });
  const refused = vi.fn<FetchLike>(() => Promise.reject(new Error("refused")));
  expect(await run(refused)).toEqual({ status: "offline" });
  const none = () => Promise.resolve(undefined);
  expect(await run(reply("x"), none)).toEqual({ status: "error" });
});

it("falls back cleanly when no canvas exists", async () => {
  expect(await rasterToPngBytes(raster)).toBeUndefined();
});

function stubCanvas(context: unknown, blob: Blob | null) {
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toBlob: (done: (value: Blob | null) => void) => {
      done(blob);
    },
  };
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  return canvas;
}

it("encodes a raster through a canvas", async () => {
  const putImageData = vi.fn();
  const canvas = stubCanvas(
    { putImageData },
    new Blob([new Uint8Array([9, 8])]),
  );
  expect(await rasterToPngBytes(raster)).toEqual(new Uint8Array([9, 8]));
  expect([canvas.width, canvas.height]).toEqual([2, 1]);
  expect(putImageData).toHaveBeenCalledOnce();
});

it("returns nothing when the canvas has no context or no blob", async () => {
  stubCanvas(null, null);
  expect(await rasterToPngBytes(raster)).toBeUndefined();
  stubCanvas({ putImageData: vi.fn() }, null);
  expect(await rasterToPngBytes(raster)).toBeUndefined();
});
