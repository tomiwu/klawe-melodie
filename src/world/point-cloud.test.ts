import { expect, it, vi } from "vitest";
import { Color, Vector3 } from "three";
import { inferDepth, videoObservations } from "../camera/depth";
import { cloudLayer } from "../play3d/cloud";
import type { Output } from "../tracking/session";
import { alignDepth } from "./alignment";
import { backProject, nominal, project } from "./camera";
import { pitchMm, toStage } from "./keys";
import { palmColor, pointCloud, surfaceCue } from "./point-cloud";

const width = 259;
const height = 147;
const camera = nominal(width, height);
const center = { x: 0.5, y: 0.5 };
const image = Array.from({ length: 21 }, () => ({ ...center, z: 0 }));
const frame = {
  atMs: 100,
  hands: [{ side: "L" as const, tips: [], score: 1, image }],
};
const middle = Math.floor((width * height) / 2);
function scene(mirrored = true) {
  const cam = { ...camera, mirrored };
  const rgba = new Uint8ClampedArray(4 * width * height);
  const inverse = new Float32Array(width * height);
  for (let i = 0; i < inverse.length; i++) {
    const uv = { x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 };
    const depth = project(
      cam,
      backProject(cam, uv, i === middle ? 40 : 0),
    ).depth;
    inverse[i] = 1320 / depth - 0.7;
  }
  rgba.set([180, 93, 16, 255], 4 * middle);
  return { rgba, inverse, width, height };
}

it.each([true, false])(
  "recovers a plane and a raised sample for mirror %s",
  (mirrored) => {
    const raster = scene(mirrored);
    const cam = { ...camera, mirrored };
    const cloud = pointCloud(cam, raster);
    if (!cloud) throw Error();
    expect(cloud.heightAt(center)).toBeCloseTo(40, 0);
    expect(cloud.heightAt({ x: 0.4, y: 0.5 })).toBeCloseTo(0, 0);
    expect(cloud.heightAt({ x: 1, y: 0 })).toBeUndefined();
    const offset = cloud.rgb.indexOf(180);
    const p = new Vector3().fromArray(cloud.positionsMm, offset);
    expect(project(cam, p).x).toBeCloseTo(width / 2);
    expect(project(cam, p).y).toBeCloseTo(height / 2);
    const layer = cloudLayer();
    layer.update(cloud, true);
    const { points } = layer;
    points.updateMatrixWorld();
    const stage = toStage(p);
    expect(points.localToWorld(p.clone()).toArray()).toEqual([
      expect.closeTo(stage.x),
      expect.closeTo(stage.y),
      expect.closeTo(stage.z),
    ]);
    const colors = points.geometry.getAttribute("color");
    expect(new Color().fromBufferAttribute(colors, offset / 3).getHex()).toBe(
      0xb45d10,
    );
    const dispose = vi.spyOn(points.geometry, "dispose");
    layer.update(cloud, false);
    expect(points.visible).toBe(false);
    expect(dispose).not.toHaveBeenCalled();
    layer.update(undefined, true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(points.visible).toBe(false);
  },
);

it("rejects malformed, flat or inverted depth and unreliable colors", () => {
  const raster = scene();
  expect(pointCloud(camera, { ...raster, width: 1 })).toBeUndefined();
  expect(
    pointCloud(camera, { ...raster, rgba: new Uint8ClampedArray() }),
  ).toBeUndefined();
  expect(
    pointCloud(camera, { ...raster, inverse: raster.inverse.map((v) => -v) }),
  ).toBeUndefined();
  expect(
    pointCloud(camera, { ...raster, inverse: raster.inverse.fill(1) }),
  ).toBeUndefined();
  expect(palmColor(raster, [])).toBeUndefined();
  expect(palmColor(raster, [center])).toBeUndefined();
  expect(
    palmColor(
      raster,
      image.map(() => ({ x: -1, y: 2 })),
    ),
  ).toBeUndefined();
  expect(palmColor(raster, image)).toBe(0xb45d10);
});

it("includes the nearby room but clips distant points and uses only clear key anchors", () => {
  const raster = scene();
  const corner = { x: 0.5 / width, y: 0.5 / height };
  const p = backProject(camera, { x: 0.5, y: 0.5 }, 0);
  expect(p.x).toBeLessThan(-500);
  expect(pointCloud(camera, raster)?.heightAt(corner)).toBeCloseTo(0, 0);
  raster.inverse[0] = -0.69;
  expect(pointCloud(camera, raster)?.heightAt(corner)).toBeUndefined();
  const covered = new Uint8Array(width * height).fill(1);
  expect(pointCloud(camera, raster, covered)).toBeUndefined();
});

it("shows only the environment if a live depth request fails or expires", async () => {
  const raster = scene();
  const infer = vi.fn().mockResolvedValue(raster.inverse);
  const store = videoObservations(infer, false, () => 1000);
  for (const atMs of [100, 300, 500])
    await store.submit(raster, { atMs, hands: [] }, camera);
  raster.rgba[4 * middle] = 222;
  await store.submit(raster, { ...frame, atMs: 700 }, camera);
  const cloud = store.read(camera, 1000);
  expect(cloud?.rgb.includes(222)).toBe(true);
  expect(cloud?.rgb.includes(180)).toBe(true);
  expect(store.read(camera, 4001)?.rgb.includes(222)).toBe(false);
  infer.mockRejectedValueOnce(Error());
  await store.submit(raster, { ...frame, atMs: 900 }, camera);
  const saved = store.read(camera, 1100);
  expect(saved?.rgb.includes(180)).toBe(true);
  expect(saved?.rgb.includes(222)).toBe(false);
  expect(saved?.heightAt(center)).toBeUndefined();
  const next = { ...camera, center: { ...camera.center, z: -470 } };
  infer.mockResolvedValueOnce(new Float32Array(width * height));
  await store.submit(raster, { ...frame, atMs: 1100 }, next);
  expect(store.read(next, 1200)).toBeUndefined();
  expect(store.read(camera, 1200)).toBeUndefined();
});

it("discards an in-flight result on reset and permits immediate capture", async () => {
  const raster = scene();
  const infer = vi.fn().mockResolvedValue(raster.inverse);
  const store = videoObservations(infer, true, () => 100);
  const pending = store.submit(raster, frame, camera);
  store.reset();
  await pending;
  expect(store.read(camera, 100)).toBeUndefined();
  expect(store.depth(100)).toBeUndefined();
  expect(store.color("L")).toBeUndefined();
  await store.submit(raster, frame, camera);
  expect(store.read(camera, 100)?.heightAt(center)).toBeCloseTo(40, 0);
  store.reset();
  expect(store.read(camera, 100)).toBeUndefined();
});

it("keeps the latest hands across small registered adjustments but rejects a pending frame after a move", async () => {
  const raster = scene();
  const infer = vi.fn().mockResolvedValue(raster.inverse);
  const store = videoObservations(infer, false, () => 3200);
  const pending = store.submit(raster, frame, camera);
  const next = { ...camera, center: { ...camera.center, x: 17 } };
  infer.mockRejectedValueOnce(Error());
  await store.submit(raster, frame, next);
  await pending;
  expect(store.read(next, 100)).toBeUndefined();
  expect(store.status(next, 100)).toBe("unavailable");
  await store.submit(raster, { ...frame, atMs: 3200 }, next);
  const latest = store.read(next, 3200);
  expect(latest).toBeDefined();
  const adjusted = { ...next, center: { ...next.center, x: 18 } };
  await store.submit(raster, { ...frame, atMs: 3210 }, adjusted);
  expect(store.read(adjusted, 3200)).toBe(latest);
});

it("uses bounded height evidence only on registered frames and keeps MIDI intact", () => {
  const cloud = pointCloud(camera, scene());
  const p = toStage(backProject(camera, { x: width / 2, y: height / 2 }, 0));
  const output: Output = {
    camera,
    t: 0,
    drift: false,
    held: [],
    changes: [],
    calibration: null,
    hands: [
      {
        side: "R",
        state: "tracked",
        scale: 4,
        joints: Array.from({ length: 21 }, () => p),
        tips: [{ measured: p, side: "R", finger: 1, under: null }],
      },
    ],
  };
  expect(alignDepth(output, cloud)).toBe(output);
  expect(alignDepth(undefined, cloud)).toBeUndefined();
  output.registered = true;
  expect(alignDepth(output, undefined)).toBe(output);
  const next = alignDepth(output, cloud);
  expect(alignDepth(output, cloud, frame)).toEqual(output);
  const matched = {
    ...frame,
    hands: frame.hands.map((h) => ({ ...h, side: "R" as const })),
  };
  expect(alignDepth(output, cloud, matched)).toEqual(next);
  const moved = {
    ...matched,
    hands: matched.hands.map((h) => ({
      ...h,
      image: image.map((p) => ({ ...p, x: 0.65 })),
    })),
  };
  expect(alignDepth(output, cloud, moved)).toEqual(output);
  expect(next?.held).toBe(output.held);
  const hand = next?.hands[0];
  expect(hand?.tips[0]?.measured.y).toBeCloseTo((0.35 * 28) / pitchMm, 1);
  expect(hand?.joints[0]?.z).toBeLessThan(p.z);
  expect(surfaceCue(0, 140, 10)).toBeCloseTo(0.7 * pitchMm);
  expect(surfaceCue(10, undefined, 10)).toBe(10);
  expect(surfaceCue(10, 200, 10)).toBe(10);
  expect(surfaceCue(10, 3, 10)).toBe(10);
});

it("keeps a slow result for three seconds after inference for the same camera", async () => {
  const raster = scene();
  const infer = vi.fn().mockResolvedValue(raster.inverse);
  let now = 100;
  const store = videoObservations(infer, false, () => now);
  expect(store.status(undefined, now)).toBe("unregistered");
  await store.submit(raster, frame);
  const first = store.submit(raster, frame, camera);
  expect(store.status(camera, now)).toBe("waiting");
  now = 1300;
  await store.submit(raster, frame, camera);
  await first;
  await store.submit(raster, frame, camera);
  expect(infer).toHaveBeenCalledTimes(1);
  expect(store.read(camera, 1300)?.heightAt(center)).toBeCloseTo(40, 0);
  expect(store.status(camera, 4300)).toBe("ready");
  expect(store.status(camera, 4301)).toBe("waiting");
  expect(store.reference(200)).toBeUndefined();
  expect(store.reference(400)).toEqual(frame);
  expect(store.color("L")).toBe(0xb45d10);
  expect(store.read({ ...camera }, now)).toBeUndefined();
  expect(store.read(camera, 1299)).toBeUndefined();
  expect(store.read(camera, 4301)).toBeUndefined();
});

it("reports a failed request, retries and clears the error after calibration", async () => {
  const raster = scene();
  const infer = vi.fn().mockResolvedValue(raster.inverse);
  const store = videoObservations(infer, false, () => 4000);
  infer.mockRejectedValueOnce(Error());
  await store.submit(raster, { atMs: 700, hands: [] }, camera);
  await store.submit(raster, { atMs: 1000, hands: [] }, camera);
  expect(infer).toHaveBeenCalledTimes(1);
  expect(store.status(camera, 1000)).toBe("unavailable");
  infer.mockResolvedValueOnce(new Float32Array(width * height));
  await store.submit(raster, { ...frame, atMs: 3700 }, camera);
  expect(store.status(camera, 3800)).toBe("calibrating");
  expect(store.status({ ...camera }, 3800)).toBe("waiting");
  await store.submit(raster, { ...frame, atMs: 3900 }, camera);
  expect(store.status(camera, 4000)).toBe("ready");
});

it("tints the anatomical hand even when the camera label is reversed", async () => {
  const store = videoObservations();
  const spread = image.map((p, i) => ({ ...p, x: i === 17 ? 0.6 : p.x }));
  await store.submit(
    scene(),
    { ...frame, hands: frame.hands.map((h) => ({ ...h, image: spread })) },
    camera,
  );
  expect(store.color("L")).toBeUndefined();
  expect(store.color("R")).toBe(0xb45d10);
});

it("uses the loopback binary endpoint without redirects", async () => {
  const raster = scene();
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const post = vi
    .fn()
    .mockResolvedValueOnce(new Response(raster.inverse.buffer))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", post);
  try {
    expect((await inferDepth(raster))[middle]).toBe(raster.inverse[middle]);
    expect(timeout).toHaveBeenCalledWith(5000);
    expect(post).toHaveBeenCalledWith(
      "http://127.0.0.1:8765/depth",
      expect.objectContaining({ redirect: "error" }),
    );
    await expect(inferDepth(raster)).rejects.toThrow();
  } finally {
    timeout.mockRestore();
    vi.unstubAllGlobals();
  }
});
