import { expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { handSurface, view } from "../../test/support/hand-surface";
import type { Hand, Output } from "../tracking/session";
import { alignDepth, depthAnchors, depthTimeoutMs } from "../world/alignment";
import { environmentCloud } from "../world/environment-cloud";
import { pitchMm } from "../world/keys";
import { videoObservations, type DepthPair } from "./depth";
import type { Joint } from "./types";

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

it.each([160, 200, 400, 500, depthTimeoutMs])(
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
    for (let dt = 50; dt <= 500; dt += 50) store.align(output, now + dt);
    const moved = store.align(live, now + 500);
    expect(moved?.t).toBe(live.t);
    expect(moved?.changes).toBe(live.changes);
    expect(moved?.held).toBe(live.held);
    const hand = first(moved);
    expect(hand.cloudAnchored).toBe(true);
    const bias = new Vector3()
      .subVectors(
        fitted.depthWrist as Joint,
        first(pair.pose).joints[0] as Joint,
      )
      .clampLength(0, 12 / pitchMm);
    expect(bias.length()).toBeGreaterThan(0);
    hand.joints.forEach((point, i) => {
      const delta = new Vector3().subVectors(
        point,
        first(live).joints[i] as Joint,
      );
      expect(delta.distanceTo(bias)).toBeLessThan(0.05 * bias.length());
    });
    expect(hand.tips[0]?.measured).toBe(hand.joints[4]);
    expect(store.read(view, now)).toBeDefined();
    expect(store.status(view, now)).toBe("ready");
    expect(store.status(view, now + depthTimeoutMs)).toBe("ready");
    expect(store.status(view, now + depthTimeoutMs + 1)).toBe("delayed");
    expect(first(store.align(live, now - 1)).cloudAnchored).toBeUndefined();
    const stale = first(store.align(live, now + depthTimeoutMs + 1));
    expect(stale.cloudAnchored).toBeUndefined();
    expect(stale.joints).toBe(first(live).joints);
    expect(stale.profile).toBe(hand.profile);
    expect(store.read(view, now + depthTimeoutMs + 1)).toBeUndefined();
    expect(store.depth(now + depthTimeoutMs + 1)).toBeUndefined();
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

it("holds the measured pose throughout successive 500 ms refreshes", async () => {
  const { store, submit, output, raster, pending, onPair, advance } = capture();
  pending.resolve(raster.inverse);
  let now = 100;
  for (let i = 0; i < 3; i++) {
    const result = submit();
    for (let j = 0; j < 10; j++) {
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
      [2, 600],
      [3, 1100],
    ],
  );
});

it.each([-1, depthTimeoutMs + 1])(
  "drops an inference received at age %i ms",
  async (age) => {
    const { submit, advance, store, pending, raster, onPair, output } =
      capture();
    const result = submit();
    const now = advance(age);
    if (age > 0) expect(store.status(view, now)).toBe("delayed");
    pending.resolve(raster.inverse);
    await result;
    expect(onPair).not.toHaveBeenCalled();
    expect(store.read(view, now)).toBeUndefined();
    expect(store.depth(now)).toBeUndefined();
    expect(first(store.align(output, now)).cloudAnchored).toBeUndefined();
  },
);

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
  anchors.update(output, fitted(0.25), 100, 420);
  const before = wrist(420);
  for (let t = 440; t < 750; t += 20) wrist(t);
  anchors.update(output, fitted(0.5), 430, 750);
  const after = wrist(750);
  expect(after - before).toBeCloseTo(0.25, 1);
  expect(wrist(750)).toBe(after);
  expect((wrist(770) - after) * pitchMm).toBeLessThan(3.6);
  anchors.update(output, fitted(-1), 430, 800);
  for (let t = 800; t < 1100; t += 20) wrist(t);
  anchors.update(output, fitted(Infinity), 760, 1100);
  expect(wrist(1100) - before).toBeCloseTo(0.5, 1);
  const lost = shifted(output, 0, { state: "lost" });
  anchors.update(lost, lost, 1000, 1110);
  expect(first(anchors.apply(lost, 1110)).cloudAnchored).toBeUndefined();
  expect(wrist(1110) - before).toBeCloseTo(0.5, 1);
  expect(first(anchors.apply(output, 1311)).cloudAnchored).toBeUndefined();
});

it("keeps each player's current articulation during delayed depth updates", () => {
  const { output } = handSurface(false, "open");
  const anchors = depthAnchors();
  function moving(t: number) {
    const hands = [-1, 1].map((sign) => {
      const hand = first(shifted(output, (sign * t) / 500));
      const joints = hand.joints.map((p, i) => ({
        ...p,
        y: p.y + (i / 50) * Math.sin(t / 80),
      }));
      return { ...hand, playerId: String(sign), joints };
    });
    return { ...output, t, hands };
  }
  for (let now = 500; now <= 2000; now += 50) {
    if (now % 500 === 0) {
      const capture = moving(now - 500);
      const hands = capture.hands.map((hand) => ({
        ...hand,
        cloudAnchored: true,
        joints: hand.joints.map((p, i) => ({
          ...p,
          x: p.x + Number(hand.playerId) * 0.25,
          z: p.z + (i % 2),
        })),
      }));
      anchors.update(capture, { ...capture, hands }, capture.t, now);
    }
    const current = moving(now);
    const corrected = anchors.apply(current, now);
    corrected.hands.forEach((hand, index) => {
      const expected = current.hands[index] as Hand;
      const fraction =
        1 - (1 + (now - 500) * 0.012) * Math.exp(-(now - 500) * 0.012);
      hand.joints.forEach((p, i) => {
        const point = expected.joints[i] as Joint;
        expect(p.x - point.x).toBeCloseTo(
          Number(hand.playerId) * fraction * 0.25,
          9,
        );
        expect(p.y).toBe(point.y);
        expect(p.z).toBe(point.z);
      });
    });
  }
});
