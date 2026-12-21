import { expect, it, vi } from "vitest";
import {
  DoubleSide,
  Mesh,
  Points,
  Vector3,
  type BufferGeometry,
  type MeshStandardMaterial,
  type PointsMaterial,
} from "three";
import { handSurface, view } from "../../test/support/hand-surface";
import { similarity, type Surface } from "../hands3d/mano";
import {
  lockFrames,
  manoProfiles,
  modelRequest,
  prepareModels,
} from "../hands3d/mano-profile";
import { liveHands } from "../play3d/live-hands";
import { handPipeline } from "../signal/pipeline";
import type { Hand } from "../tracking/session";
import { alignDepth } from "../world/alignment";
import { pitchMm, toWorld } from "../world/keys";
import { pointCloud } from "../world/point-cloud";
import {
  frameData,
  sceneRefinement,
  type RefinedFrame,
} from "../world/refinement";
import { videoObservations, type DepthPair } from "./depth";
import { handMask } from "./hand-mask";
import {
  refinementQueue,
  type Work,
  type WorkerPort,
} from "./refinement-queue";
import type { WilorResult } from "./wilor-signal";
import type { Side } from "./types";

function sample(side: Side = "R", shape: "curl" | "open" = "curl") {
  const { output: pose, raster, frame } = handSurface(false, shape, side);
  for (let i = 0; i < raster.rgba.length; i += 4)
    raster.rgba.set([177, 99, 55, 255], i);
  raster.rgba[0] = 7;
  const mask = handMask(raster, frame.hands);
  const pixels = pointCloud(view, raster, mask);
  const aligned = alignDepth(pose, pixels, frame);
  if (!pixels || !aligned) throw new Error("Expected depth");
  const pair: DepthPair = {
    captureId: 1,
    capturedAtMs: frame.atMs,
    raster,
    data: raster,
    camera: view,
    pose,
    frame,
    aligned,
    pixels,
    mask,
  };
  const hand = aligned.hands[0] as Hand;
  const joints = hand.joints.map((p) =>
    new Vector3().copy(toWorld(p)).multiplyScalar(0.001),
  );
  const mesh: Surface = {
    side,
    confidence: 0.98,
    joints,
    vertices: Array.from({ length: 778 }, (_, i) =>
      (joints[i % 21] as Vector3).clone().addScalar(0.001),
    ),
    faces: Array.from({ length: 1538 }, () =>
      side === "R" ? [0, 1, 2] : [2, 1, 0],
    ),
    betas: Array.from({ length: 10 }, () => 1),
  };
  return { pair, mesh, hand };
}

function setup(scanning?: () => boolean) {
  const send = vi.fn<(frame: ReturnType<typeof frameData>) => void>();
  const stop = vi.fn();
  const worker: WorkerPort = {
    postMessage: vi.fn((data: Work) => {
      if ("models" in data) {
        const samples = structuredClone(prepareModels(structuredClone(data)));
        worker.onmessage?.(new MessageEvent("message", { data: samples }));
      } else send(structuredClone(data));
    }),
    onmessage: null,
    onerror: null,
    terminate: stop,
  };
  const refine = sceneRefinement();
  const offer = vi.fn(() => true);
  const report = vi.fn();
  let now = 0;
  let receive: ((result: WilorResult) => void) | undefined;
  const queue = refinementQueue(
    {
      status: () => "active",
      refine: (raster, capturedAtMs, callback) => {
        expect(raster.rgba[4 * (raster.width - 1)]).toBe(7);
        expect(capturedAtMs).toBeGreaterThan(0);
        receive = callback;
        return offer();
      },
    },
    () => worker,
    { report, handMode: () => "mano" },
    () => now,
    scanning,
  );
  function finish(patch: Partial<RefinedFrame> = {}) {
    const input = send.mock.calls.at(-1)?.[0];
    if (!input) throw new Error("Expected worker input");
    const data = structuredClone({ ...refine(input), ...patch });
    now += 7;
    worker.onmessage?.(new MessageEvent("message", { data }));
  }
  return {
    queue,
    send,
    stop,
    finish,
    offer,
    report,
    reply: (mesh: Surface) => receive?.({ hands: [mesh] }),
  };
}

it("fits a metric similarity and transports the measured surface to another orientation", () => {
  const { mesh } = sample();
  const source = mesh.joints.map((p) => new Vector3().copy(p));
  const transform = (point: Vector3) =>
    point
      .clone()
      .applyAxisAngle(new Vector3(1, 0, 0), Math.PI)
      .multiplyScalar(1.24)
      .addScalar(50);
  const fit = similarity(source, source.map(transform));
  expect(fit.scale).toBeCloseTo(1.24, 6);
  expect(
    fit.apply(new Vector3(1, 2, 3)).distanceTo(transform(new Vector3(1, 2, 3))),
  ).toBeLessThan(0.00001);
});

it("bounds outstanding frames, skips old captures, and invalidates delayed model updates on reset", () => {
  const { queue, send, finish, reply, stop, report } = setup();
  const { pair, mesh, hand } = sample();
  const publish = vi.fn();
  for (let id = 1; id <= 7; id++)
    queue.submit({ ...pair, captureId: id }, publish);
  expect(queue.progress().buffered).toBe(4);
  expect(send).toHaveBeenCalledOnce();
  finish({ captureId: 8 });
  expect(report).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(queue.progress().scene).toBe(0);
  for (let i = 0; i < 4; i++) finish();
  expect(publish).toHaveBeenCalledTimes(4);
  expect(report.mock.calls).toEqual(
    [14, 21, 28, 35].map((ms) => [
      { kind: "refinement", handMode: "mano", ms },
    ]),
  );
  expect(send.mock.calls.map(([p]) => p.captureId)).toEqual([1, 5, 6, 7]);
  expect(queue.progress()).toEqual({
    scene: 4,
    hand: 4,
    buffered: 0,
    model: 0,
  });
  expect(queue.read(99)).toBeUndefined();
  expect(queue.read(100)?.hands[0]?.indices.length).toBeGreaterThan(21 * 9);
  expect(queue.read(2301)).toBeUndefined();
  expect(queue.learned()).toBe(true);
  expect(queue.background()?.positionsMm.length).toBeGreaterThan(0);
  expect(queue.changed(view, pair.raster)).toBe(false);
  expect(queue.changed(view, { ...pair.raster, width: 1 })).toBe(true);
  queue.reset();
  reply(mesh);
  expect(queue.profiles.read(hand)).toBeUndefined();
  expect(queue.background()).toBeUndefined();
  expect(stop).toHaveBeenCalledOnce();
});

it("rejects off-keyboard captures before fitting or moving hand splats", () => {
  const { pair, hand } = sample();
  const { queue, finish, offer } = setup();
  const outside = {
    ...hand,
    joints: hand.joints.map((p) => ({ ...p, z: p.z + 100 })),
  };
  const aligned = { ...pair.aligned, hands: [outside] };
  queue.submit({ ...pair, aligned }, vi.fn());
  finish();
  expect(queue.read(100)?.hands).toEqual([]);
  expect(offer).not.toHaveBeenCalled();
  expect(queue.progress()).toMatchObject({ hand: 0, scene: 1 });
});

it("keeps the static model visible when dynamic depth fails and updates the same profile across poses", async () => {
  const { queue, finish, reply, offer } = setup();
  const { pair, mesh, hand } = sample();
  let now = 100;
  const infer = vi.fn(() => Promise.resolve(pair.data.inverse.slice()));
  const store = videoObservations(
    infer,
    false,
    () => now,
    "full",
    undefined,
    queue,
  );
  for (const t of [100, 300, 500]) {
    now = t;
    await store.submit(
      pair.raster,
      { ...pair.frame, atMs: t },
      view,
      pair.pose,
    );
    if (t === 100) {
      expect(store.status(view, now)).toBe("waiting");
      expect(
        store.align(pair.pose, now)?.hands[0]?.cloudAnchored,
      ).toBeUndefined();
    }
    finish();
    expect(store.align(pair.pose, now)?.hands[0]?.cloudAnchored).toBe(true);
    reply(mesh);
  }
  expect(offer).toHaveBeenCalledTimes(3);
  expect(queue.progress().model).toBe(3);
  expect(queue.profiles.read(hand)?.frames).toBe(3);
  expect(store.read(view, now)).toBe(queue.read(now)?.scene);
  now = 700;
  infer.mockRejectedValueOnce(new TypeError());
  await store.submit(
    pair.raster,
    { ...pair.frame, atMs: now },
    view,
    pair.pose,
  );
  expect(store.status(view, now)).toBe("unavailable");
  expect(store.depth(now)).toBeUndefined();
  expect(queue.read(now)).toBeUndefined();
  expect(store.align(pair.pose, now)?.hands[0]?.cloudAnchored).toBe(true);
  expect(queue.profiles.read(hand)?.frames).toBe(3);
  expect(store.read(view, now)).toBe(queue.background());
  store.reset();
  expect(queue.read(now)).toBeUndefined();
  expect(queue.profiles.read(hand)).toBeUndefined();
  expect(store.align(pair.pose, now)?.hands[0]?.cloudAnchored).toBeUndefined();
});

function measurements(pair: DepthPair, result: WilorResult) {
  const { hands } = sceneRefinement()(frameData(pair));
  return structuredClone(prepareModels(modelRequest(pair, hands, result)));
}

it.each(["L", "R"] as const)(
  "binds only %s to the matching player and averages shape, scale, color and cloud offset",
  (side) => {
    const profiles = manoProfiles();
    const update = (pair: DepthPair, result: WilorResult) =>
      profiles.update(measurements(pair, result));
    const { pair, mesh, hand } = sample(side);
    const next = sample(side, "open");
    expect(update(pair, { hands: [{ ...mesh, confidence: 0.1 }] })).toBe(false);
    expect(update(pair, { hands: [mesh, { ...mesh }] })).toBe(false);
    expect(update(pair, { hands: [{ ...mesh, vertices: undefined }] })).toBe(
      false,
    );
    expect(
      update(pair, {
        hands: [{ ...mesh, joints: mesh.joints.map(() => new Vector3()) }],
      }),
    ).toBe(false);
    expect(update(pair, { hands: [mesh] })).toBe(true);
    expect(profiles.read(hand)?.color.getHex()).toBe(0xb16337);
    next.pair.raster.rgba.fill(222);
    const scaled = next.mesh.joints.map((p) =>
      new Vector3().copy(p).divideScalar(1.2),
    );
    expect(
      update(next.pair, {
        hands: [
          { ...next.mesh, joints: scaled, betas: mesh.betas?.map(() => 3) },
        ],
      }),
    ).toBe(true);
    const profile = profiles.read(hand);
    expect(profile?.frames).toBe(2);
    expect(profile?.betas).toEqual(mesh.betas?.map(() => 2));
    expect(profile?.scale).toBeCloseTo(1.1);
    expect(profile?.color.getHex()).not.toBe(0xb16337);
    expect(profile?.offset.length()).toBeLessThanOrEqual(8);
    expect(profiles.read({ ...hand, playerId: "two" })).toBeUndefined();
  },
);

it("keeps the measured cloud, moves the mesh with the live pose, and coasts only at the last admitted position", () => {
  const { pair, mesh, hand } = sample("L");
  const { hands } = sceneRefinement()(frameData(pair));
  const profiles = manoProfiles();
  profiles.update(measurements(pair, { hands: [mesh] }));
  const layer = liveHands();
  const pipeline = handPipeline(() => false, undefined, true);
  const filtered = pipeline.update(pair.aligned, 100);
  const view = {
    mode: "mano",
    patches: hands,
    profile: profiles.read,
  } as const;
  layer.update(filtered, 100, view);
  expect(layer.poses(filtered)[0]?.bones).toHaveLength(15);
  expect(layer.poses(filtered)[0]?.visible).toBe(true);
  const parts = layer.group.children[0]?.children;
  const surface = parts?.find(
    (p): p is Mesh<BufferGeometry, MeshStandardMaterial> => p instanceof Mesh,
  );
  const points = parts?.find(
    (p): p is Points<BufferGeometry, PointsMaterial> => p instanceof Points,
  );
  if (!(surface instanceof Mesh) || !(points instanceof Points))
    throw new Error("Missing hand");
  expect(surface.visible).toBe(true);
  expect(surface.material.side).toBe(DoubleSide);
  expect(surface.geometry.index?.count).toBe(1538 * 3);
  expect(surface.geometry.index?.getX(0)).toBe(2);
  const position = surface.geometry.getAttribute("position");
  expect(position.count).toBe(778);
  const x = position.getX(0);
  const shifted = (dx: number) => ({
    ...hand,
    joints: hand.joints.map((p) => ({ ...p, x: p.x + dx })),
  });
  const moved = {
    ...pair.aligned,
    hands: [{ ...shifted(1), cloudAnchored: false }],
  };
  layer.update({ ...filtered, output: moved }, 100, { mode: "mano" });
  expect(surface.visible).toBe(true);
  expect(points.visible).toBe(true);
  expect(position.getX(0) - x).toBeCloseTo(pitchMm);
  layer.update(filtered, 100, { mode: "cloud", patches: [] });
  expect(surface.visible).toBe(false);
  expect(points.visible).toBe(true);
  const exit = { ...pair.aligned, hands: [shifted(100)] };
  expect(pipeline.update(exit, 400).fade(hand)).toBe(1);
  const coasting = pipeline.update(exit, 625);
  expect(coasting.output?.hands[0]?.state).toBe("stale");
  expect(coasting.output?.hands[0]?.joints).toEqual(
    filtered.output?.hands[0]?.joints,
  );
  expect(coasting.fade(hand)).toBeCloseTo(0.5);
  layer.update(coasting, 100, { mode: "cloud", patches: [] });
  expect(points.visible).toBe(true);
  expect(points.material.opacity).toBeCloseTo(0.5 * filtered.visibility.L);
  layer.update(coasting, 100, { mode: "mano" });
  expect(layer.poses(coasting)[0]?.visible).toBe(true);
  expect(surface.visible).toBe(true);
  layer.update(pipeline.update(exit, 800), 100, view);
  expect(layer.group.children).toHaveLength(0);
});

it("queries WiLoR only while scanning or until the shape locks, and again after a re-scan", () => {
  let scanning = true;
  const { queue, finish, offer, reply } = setup(() => scanning);
  const { pair, mesh, hand } = sample();
  const measure = (id: number) => {
    queue.submit({ ...pair, captureId: id }, vi.fn());
    const before = offer.mock.calls.length;
    finish();
    if (offer.mock.calls.length > before) reply(mesh);
  };
  for (let id = 1; id <= lockFrames; id++) {
    expect(queue.profiles.locked()).toBe(false);
    measure(id);
  }
  expect(offer).toHaveBeenCalledTimes(lockFrames);
  expect(queue.profiles.locked()).toBe(true);
  scanning = false;
  measure(10);
  expect(offer).toHaveBeenCalledTimes(lockFrames);
  expect(queue.profiles.read(hand)?.frames).toBe(lockFrames);
  queue.reset();
  measure(11);
  expect(offer).toHaveBeenCalledTimes(lockFrames + 1);
  scanning = true;
  queue.reset();
  measure(12);
  expect(offer).toHaveBeenCalledTimes(lockFrames + 2);
});
