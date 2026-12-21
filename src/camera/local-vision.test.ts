import { expect, it, vi } from "vitest";
import { nominal } from "../world/camera";
import { fixtureFrame } from "./fixture";
import { visionClient, type Fetcher } from "./local-vision-client";
import { encodeFrame, localVision, toBase64 } from "./local-vision";

const camera = nominal(1280, 720);
const frame = fixtureFrame(0, 1000);
const raster = {
  width: 2,
  height: 1,
  rgba: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]),
};

const health = {
  status: "ok",
  mirage: { available: true },
  wilor: { available: true },
};

function setup(replies: Record<string, unknown> = {}) {
  const calls: { path: string; body: unknown }[] = [];
  const fetcher: Fetcher = (input, init) => {
    const path = new URL(input).pathname;
    calls.push({ path, body: init.body });
    const body = path === "/health" ? health : replies[path];
    return Promise.resolve({
      ok: true,
      json: () => Promise.resolve(body),
    } as Response);
  };
  let clock = 0;
  const client = visionClient({
    origin: "http://127.0.0.1:8767",
    fetcher,
    now: () => clock,
  });
  const vision = localVision(client, () => clock);
  return { vision, calls, tick: (ms: number) => (clock += ms) };
}

const bodyOf = (
  call: { body: unknown } | undefined,
): Record<string, unknown> => {
  const data: unknown = JSON.parse(String(call?.body));
  return typeof data === "object" && data !== null
    ? Object.fromEntries(Object.entries(data))
    : {};
};

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const on = { mirageModel: true, wilorModel: true };
const off = { mirageModel: false, wilorModel: false };

it("encodes the raster as base64 JSON with an optional region", () => {
  expect(toBase64(raster.rgba)).toBe(btoa("\x01\x02\x03\xff\x04\x05\x06\xff"));
  expect(JSON.parse(encodeFrame(raster, undefined))).toEqual({
    width: 2,
    height: 1,
    rgba: toBase64(raster.rgba),
  });
  expect(
    Reflect.get(
      JSON.parse(encodeFrame(raster, [0, 0.5, 1, 0.5])) as object,
      "roi",
    ),
  ).toEqual([0, 0.5, 1, 0.5]);
});

it("encodes large rasters in chunks", () => {
  const big = new Uint8ClampedArray(0x8000 * 2 + 5).fill(7);
  expect(atob(toBase64(big))).toHaveLength(big.length);
});

it("sends nothing while both models are off", async () => {
  const { vision, calls } = setup();
  vision.sync(off);
  expect(vision.process(raster, frame, camera)).toBe(frame);
  await settled();
  expect(calls).toEqual([]);
  expect(vision.status("mirage")).toBe("off");
});

it("reports status changes to subscribers", async () => {
  const { vision } = setup();
  const listener = vi.fn();
  vision.subscribe(listener);
  vision.sync(on);
  expect(vision.status("wilor")).toBe("connecting");
  await settled();
  expect(vision.status("wilor")).toBe("active");
  expect(listener).toHaveBeenCalled();
});

it("never submits a frame without a real hand", async () => {
  const { vision, calls } = setup();
  vision.sync(on);
  await settled();
  const empty = { atMs: 0, hands: [] };
  expect(vision.process(raster, empty, camera)).toBe(empty);
  await settled();
  expect(calls.map((c) => c.path)).toEqual(["/health", "/health"]);
});

it("posts to both models and applies their results", async () => {
  const hand = frame.hands[0];
  const points = hand?.image ?? [];
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const mirage = {
    hands: [
      {
        box: [
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs) - Math.min(...xs),
          Math.max(...ys) - Math.min(...ys),
        ],
        confidence: 0.9,
      },
    ],
    handCount: 1,
    keyboardOcclusion: 0,
    activeZoneConfidence: 0.9,
  };
  const wilor = {
    hands: ["Left", "Right"].map((handedness) => ({
      handedness,
      confidence: 0.9,
      joints: (hand?.world ?? []).map((p) => [
        p.x * 1000,
        p.y * 1000,
        p.z * 1000,
      ]),
    })),
  };
  const { vision, calls, tick } = setup({ "/mirage": mirage, "/wilor": wilor });
  vision.sync(on);
  await settled();
  expect(vision.process(raster, frame, camera)).toBe(frame);
  await settled();
  expect(calls.filter((c) => c.path === "/mirage")).toHaveLength(1);
  expect(calls.filter((c) => c.path === "/wilor")).toHaveLength(1);
  expect(bodyOf(calls.find((c) => c.path === "/mirage"))["roi"]).toHaveLength(
    4,
  );
  tick(200);
  const refined = vision.process(raster, frame, camera);
  expect(refined.hands).toHaveLength(1);
  expect(refined.hands.some((h) => h.cue?.pose)).toBe(true);
  expect(
    refined.hands.every((h) => h.score >= (frame.hands[0]?.score ?? 0)),
  ).toBe(true);
  vision.reset();
  expect(vision.process(undefined, frame, undefined)).toBe(frame);
});

it("sends frames without a region while the camera is unregistered", async () => {
  const { vision, calls } = setup();
  vision.sync({ mirageModel: true, wilorModel: false });
  await settled();
  vision.process(raster, frame);
  await settled();
  const post = calls.find((c) => c.path === "/mirage");
  expect(bodyOf(post)).not.toHaveProperty("roi");
});

it("reuses the region for the same camera", async () => {
  const { vision, calls, tick } = setup();
  vision.sync({ mirageModel: true, wilorModel: false });
  await settled();
  vision.process(raster, frame, camera);
  await settled();
  tick(500);
  vision.process(raster, frame, camera);
  const bodies = calls.filter((c) => c.path === "/mirage").map((c) => c.body);
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe(bodies[1]);
});

it("skips submission when there is no raster", async () => {
  const { vision, calls } = setup();
  vision.sync(on);
  await settled();
  vision.process(undefined, frame, camera);
  await settled();
  expect(calls.map((c) => c.path)).toEqual(["/health", "/health"]);
});
