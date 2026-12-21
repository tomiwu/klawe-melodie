import { expect, it, vi } from "vitest";
import { handSurface, view } from "../../test/support/hand-surface";
import type { Hand, Output } from "../tracking/session";
import { alignDepth, depthAnchors } from "../world/alignment";
import { environmentCloud } from "../world/environment-cloud";
import { pitchMm } from "../world/keys";
import { videoObservations, type DepthPair } from "./depth";

function first(output?: Output) {
  const hand = output?.hands[0];
  if (!hand) throw new Error("Missing hand");
  return hand;
}

function shifted(output: Output, x: number, changes: Partial<Hand> = {}) {
  const hand = first(output);
  const joints = hand.joints.map((p) => ({ ...p, x: p.x + x }));
  return { ...output, hands: [{ ...hand, joints, ...changes }] };
}

function capture() {
  const sample = handSurface(false, "curl");
  const { raster, output, frame } = sample;
  const pending = Promise.withResolvers<typeof raster.inverse>();
  const infer = vi.fn(() => pending.promise);
  const onPair = vi.fn<(pair: DepthPair) => void>();
  const onReset = vi.fn();
  let now = frame.atMs;
  const store = videoObservations(infer, false, () => now, "full", undefined, {
    ...environmentCloud(),
    reset: onReset,
    submit(pair, publish) {
      onPair(pair);
      publish(pair, pair.pixels);
    },
  });
  const submit = (pose = output) =>
    store.submit(raster, { ...frame, atMs: now }, view, pose);
  function advance(ms: number) {
    now += ms;
    return now;
  }
  return { ...sample, store, infer, pending, onPair, onReset, submit, advance };
}

it.each([160, 200, 400, 500, 620, 650, 900, 2200])(
  "fits the submission and transfers its correction to moving hands after %i ms",
  async (delay) => {
    const { store, submit, output, raster, pending, advance, onPair, frame } =
      capture();
    output.t = 17;
    const result = submit();
    const now = advance(delay);
    const live = { ...shifted(output, 3), t: output.t + delay };
    await submit(live);
    expect(store.read(view, now)).toBeUndefined();
    pending.resolve(raster.inverse);
    await result;
    expect(onPair).toHaveBeenCalledOnce();
    const pair = onPair.mock.calls[0]?.[0];
    if (!pair) throw new Error("Missing pair");
    expect(pair.captureId).toBe(1);
    expect(pair.capturedAtMs).toBe(frame.atMs);
    expect(pair.frame.atMs).toBe(pair.capturedAtMs);
    expect(pair.pose.t).toBe(17);
    expect(pair.pose.camera).toBe(pair.camera);
    expect(pair.pixels.positionsMm.length).toBeGreaterThan(0);
    expect(pair.mask.includes(1)).toBe(true);
    expect(first(pair.pose).cloudAnchored).toBeUndefined();
    const fitted = first(pair.aligned);
    expect(fitted.cloudAnchored).toBe(true);
    const stationary = first(store.align(output, now));
    expect(stationary.cloudAnchored).toBe(true);
    expect(stationary.joints).toEqual(first(output).joints);
    for (let dt = 50; dt <= 1600; dt += 50) store.align(output, now + dt);
    const moved = store.align(live, now + 1600);
    expect(moved?.t).toBe(live.t);
    expect(moved?.changes).toBe(live.changes);
    expect(moved?.held).toBe(live.held);
    const hand = first(moved);
    expect(hand.cloudAnchored).toBe(true);
    hand.joints.forEach((point, i) => {
      expect(point.x).toBeCloseTo(Number(fitted.joints[i]?.x) + 3);
      expect(point.y).toBeCloseTo(Number(fitted.joints[i]?.y));
      expect(point.z).toBeCloseTo(Number(fitted.joints[i]?.z));
    });
    expect(hand.tips[0]?.measured).toBe(hand.joints[4]);
    expect(store.read(view, now)).toBeDefined();
    expect(store.status(view, now)).toBe("ready");
    expect(store.status(view, now + 2200)).toBe("ready");
    expect(store.status(view, now + 2201)).toBe("delayed");
    expect(first(store.align(live, now - 1)).cloudAnchored).toBeUndefined();
    expect(first(store.align(live, now + 2201)).cloudAnchored).toBeUndefined();
    expect(store.read(view, now + 2201)).toBeUndefined();
    expect(store.depth(now + 2201)).toBeUndefined();
  },
);

it("snapshots pixels, registration, frame and pose before inference", async () => {
  const { store, frame, raster, output, pending, onPair } = capture();
  const camera = structuredClone(view);
  const pose = { ...output, camera };
  const request = store.submit(raster, frame, camera, pose);
  raster.rgba[0] = 85;
  frame.hands.length = 0;
  first(pose).joints.length = 0;
  camera.center.y = 10;
  pending.resolve(raster.inverse);
  await request;
  const pair = onPair.mock.calls[0]?.[0];
  if (!pair) throw new Error("Missing snapshot");
  expect(pair.data.rgba[0]).toBe(0);
  expect(pair.raster.rgba[0]).toBe(0);
  expect(pair.frame.hands).toHaveLength(1);
  expect(first(pair.pose).joints).toHaveLength(21);
  expect(first(pair.aligned).cloudAnchored).toBe(true);
  expect(pair.camera).toEqual(view);
});

it("does not let a different live hand profile affect an in-flight fit", async () => {
  const { store, submit, output, frame, raster, pending, onPair, advance } =
    capture();
  const result = submit();
  const other = handSurface(true, "open").output;
  store.align(other, advance(300));
  pending.resolve(raster.inverse);
  await result;
  const pair = onPair.mock.calls[0]?.[0];
  if (!pair) throw new Error("Missing pair");
  const expected = alignDepth(output, pair.pixels, frame);
  expect(first(pair.aligned).joints).toEqual(first(expected).joints);
});

it("holds the measured pose throughout successive 650 ms refreshes", async () => {
  const { store, submit, output, raster, pending, onPair, advance } = capture();
  pending.resolve(raster.inverse);
  let now = 100;
  for (let i = 0; i < 3; i++) {
    const result = submit();
    for (let j = 0; j < 13; j++) {
      now = advance(50);
      if (i === 0) continue;
      expect(store.read(view, now)).toBeDefined();
      expect(first(store.align(output, now)).cloudAnchored).toBe(true);
    }
    await result;
    expect(first(store.align(output, now)).cloudAnchored).toBe(true);
  }
  expect(onPair.mock.calls.map(([p]) => [p.captureId, p.capturedAtMs])).toEqual(
    [
      [1, 100],
      [2, 750],
      [3, 1400],
    ],
  );
});

it.each([-1, 2201])("drops an inference received at age %i ms", async (age) => {
  const { submit, advance, store, pending, raster, onPair, output } = capture();
  const result = submit();
  const now = advance(age);
  if (age > 0) expect(store.status(view, now)).toBe("delayed");
  pending.resolve(raster.inverse);
  await result;
  expect(onPair).not.toHaveBeenCalled();
  expect(store.read(view, now)).toBeUndefined();
  expect(store.depth(now)).toBeUndefined();
  expect(first(store.align(output, now)).cloudAnchored).toBeUndefined();
});

it("rejects mismatched and unregistered poses as well as future captures", async () => {
  const { store, submit, raster, frame, output, infer } = capture();
  await submit({ ...output, registered: false });
  await submit({ ...output, camera: { ...view } });
  await store.submit(raster, { ...frame, atMs: 101 }, view, output);
  expect(infer).not.toHaveBeenCalled();
});

it("invalidates pending work when registration is lost and never reuses a capture id", async () => {
  const { store, submit, frame, raster, pending, onReset, onPair, advance } =
    capture();
  const abandoned = submit();
  await store.submit(raster, frame);
  expect(onReset).toHaveBeenCalledOnce();
  advance(1);
  const fresh = submit();
  pending.resolve(raster.inverse);
  await Promise.all([abandoned, fresh]);
  expect(onPair).toHaveBeenCalledOnce();
  expect(onPair.mock.calls[0]?.[0].captureId).toBe(2);
  store.setActive(false);
  expect(onReset).toHaveBeenCalledTimes(2);
  expect(store.read(view, 101)).toBeUndefined();
});

it("never attaches a correction to another hand or to implausible tracking", async () => {
  const { store, submit, output, raster, pending } = capture();
  pending.resolve(raster.inverse);
  await submit();
  const invalid = [
    shifted(output, 0, { playerId: "other" }),
    shifted(output, 0, { side: "L" }),
    shifted(output, 0, { state: "stale" }),
    shifted(output, 0, { joints: [] }),
    shifted(output, 15),
    shifted(output, NaN),
    { ...output, camera: { ...view } },
    { ...output, registered: false },
  ];
  for (const pose of invalid)
    expect(first(store.align(pose, 100)).cloudAnchored).toBeUndefined();
});

it("smooths the residual across refreshes and never renews it on a failed fit", () => {
  const { output } = handSurface(false, "curl");
  const anchors = depthAnchors();
  const fitted = (x: number) => shifted(output, x, { cloudAnchored: true });
  const wrist = (at: number) =>
    Number(first(anchors.apply(output, at)).joints[0]?.x);
  anchors.update(output, fitted(1), 100, 720);
  const before = wrist(720);
  for (let t = 740; t < 1350; t += 20) wrist(t);
  anchors.update(output, fitted(3), 730, 1350);
  const after = wrist(1350);
  expect(after - before).toBeCloseTo(1);
  expect(wrist(1350)).toBe(after);
  expect((wrist(1370) - after) * pitchMm).toBeLessThan(3.6);
  anchors.update(output, fitted(-1), 730, 1400);
  for (let t = 1400; t < 1980; t += 20) wrist(t);
  anchors.update(output, fitted(Infinity), 1360, 1980);
  expect(wrist(1980) - before).toBeCloseTo(3);
  const lost = shifted(output, 0, { state: "lost" });
  anchors.update(lost, lost, 2450, 2460);
  expect(first(anchors.apply(lost, 2460)).cloudAnchored).toBeUndefined();
  expect(wrist(2460) - before).toBeCloseTo(3);
  expect(first(anchors.apply(output, 3551)).cloudAnchored).toBeUndefined();
});
