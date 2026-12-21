import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { handSurface, view } from "../../test/support/hand-surface";
import { videoObservations } from "../camera/depth";
import { handMask } from "../camera/hand-mask";
import type { Joint, Point, Side } from "../camera/types";
import { bind } from "../hands3d/rig";
import { control } from "../hands3d/controller";
import { handScan, proportions } from "../hands3d/scan";
import { defaultProportions } from "../tracking/anatomical-span";
import { handPipeline } from "../signal/pipeline";
import type { Id, Output } from "../tracking/session";
import { alignDepth, handSizes } from "./alignment";
import { constrainHand } from "./hand-constraints";
import { fitCloud } from "./hand-cloud-fit";
import { pitchMm, toWorld } from "./keys";
import { lift } from "./lift";
import { pointCloud } from "./point-cloud";

type Sample = ReturnType<typeof handSurface>;

function cloudOf({ raster, frame }: Sample) {
  const cloud = pointCloud(view, raster, handMask(raster, frame.hands));
  if (!cloud) throw Error("No calibrated cloud");
  return cloud;
}

async function rigFor(side: Side) {
  const name = side === "R" ? "right" : "left";
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
  return bind(scene);
}

function handOf(output?: Output) {
  const hand = output?.hands[0];
  if (!hand) throw Error("No hand");
  return hand;
}

function errorsMm(actual: Joint[], sample: Sample) {
  expect(actual).toHaveLength(21);
  const errors = sample.points.map((p, i) =>
    p.distanceTo(toWorld(actual[i] as Joint)),
  );
  return {
    mean: errors.reduce((a, b) => a + b) / 21,
    max: Math.max(...errors),
  };
}

it.each([
  { child: false, side: "R", shape: "open" },
  { child: true, side: "L", shape: "open" },
  { child: false, side: "R", shape: "curl" },
  { child: false, side: "L", shape: "chord" },
  { child: false, side: "R", shape: "thumb" },
] as const)(
  "fits $side $shape (child: $child) from a noisy depth raster",
  async ({ child, side, shape }) => {
    const sample = handSurface(child, shape, side);
    const rig = await rigFor(side);
    rig.apply(sample.output);
    const before = errorsMm(rig.landmarks(), sample);
    const store = videoObservations(
      () => Promise.resolve(sample.raster.inverse),
      false,
      () => 130,
    );
    await store.submit(sample.raster, sample.frame, view);
    for (let t = 140; t < 1000; t += 20) store.align(sample.output, t);
    const output = store.align(sample.output, 1000);
    const hand = handOf(output);
    expect(hand.cloudAnchored).toBe(true);
    const pipeline = handPipeline();
    const filtered = pipeline.update(output, 1000);
    rig.apply(filtered.output);
    const after = errorsMm(rig.landmarks(), sample);
    expect(after.mean).toBeLessThan(before.mean * 0.1);
    expect(after.mean).toBeCloseTo(0.419, 3);
    expect(after.max).toBeCloseTo(0.5, 3);
    const size = proportions(rig.landmarks(), pitchMm);
    if (!size) throw Error("Missing size");
    expect(Math.abs(size.widthMm - sample.width)).toBeCloseTo(
      child ? 0.035 : 0.062,
      3,
    );
    expect(Math.abs(size.lengthMm - sample.length)).toBeCloseTo(
      child ? 0.149 : 0.171,
      3,
    );
    if (shape === "open") {
      const totalMm = size.lengthMm + size.fingersMm[2];
      expect(Math.abs(totalMm - (child ? 125 : 210))).toBeCloseTo(
        child ? 0.364 : 0.296,
        3,
      );
    }
    sample.lengths.forEach((mm, i) => {
      expect(Math.abs(Number(size.fingersMm[i]) - mm)).toBeLessThan(0.4);
    });
    const normal = new Vector3()
      .subVectors(sample.points[5] as Vector3, sample.points[0] as Vector3)
      .cross(
        new Vector3().subVectors(
          sample.points[17] as Vector3,
          sample.points[0] as Vector3,
        ),
      )
      .normalize();
    expect(
      Math.abs(
        normal.dot(new Vector3(0, 1, 0).applyQuaternion(rig.root.quaternion)),
      ),
    ).toBeGreaterThan(0.999);
    expect(handOf(store.align(sample.output, 2330)).cloudAnchored).toBe(true);
    const stale = handOf(store.align(sample.output, 2331));
    expect(stale.cloudAnchored).toBeUndefined();
    expect(stale.profile).toBe(hand.profile);
    expect(stale.joints).toBe(handOf(sample.output).joints);
  },
);

it.each([true, false])(
  "honors an open scan with child size %s",
  async (child) => {
    const scan = handScan();
    const sample = handSurface(child, "open");
    for (const hand of sample.frame.hands)
      for (let i = 0; i < 8; i++) scan.add("R", hand, i * 100);
    scan.lock();
    const profile = scan.profile("R");
    expect(profile?.widthMm).toBeCloseTo(sample.width);
    expect(profile?.lengthMm).toBeCloseTo(sample.length);
    const moving = handSurface(child, "curl");
    const output = {
      ...moving.output,
      hands: moving.output.hands.map((h) => ({ ...h, profile })),
    };
    const aligned = alignDepth(output, cloudOf(moving));
    expect(handOf(aligned).profile).toBe(profile);
    const rig = await rigFor("R");
    rig.apply(aligned);
    const size = proportions(rig.landmarks(), pitchMm);
    expect(size?.widthMm).toBeCloseTo(sample.width);
    expect(size?.lengthMm).toBeCloseTo(sample.length);
    sample.lengths.forEach((mm, i) => {
      expect(size?.fingersMm[i]).toBeCloseTo(mm);
    });
  },
);

it("uses adjacent bone heights across holes and rejects a moved or absent hand", () => {
  const sample = handSurface(
    false,
    "curl",
    "R",
    [0, 2, 6, 7, 12, 17, 18, 19, 20],
  );
  const cloud = cloudOf(sample);
  const { output } = sample;
  const hand = handOf(alignDepth(output, cloud));
  expect(hand.cloudAnchored).toBe(true);
  expect(errorsMm(hand.joints, sample).max).toBeLessThan(3);
  const moved = handSurface(true, "thumb", "L");
  for (const frame of [moved.frame, { atMs: 100, hands: [] }]) {
    const fallback = handOf(alignDepth(output, cloud, frame));
    expect(fallback.cloudAnchored).toBeUndefined();
    expect(fallback.joints).toBe(handOf(output).joints);
  }
  const ray = handOf(alignDepth(output, undefined));
  expect(ray.profile).toBeDefined();
  expect(ray.joints).toBe(handOf(output).joints);
});

it("keeps the first size per hand until a new scan", () => {
  const sizes = handSizes();
  const adult = handSurface(false, "curl");
  const child = handSurface(true, "chord");
  const left = handSurface(true, "open", "L");
  const read = (sample: Sample, cloud = cloudOf(sample)) =>
    handOf(alignDepth(sample.output, cloud, sample.frame, sizes)).profile;
  const first = read(adult);
  const cloud = cloudOf(child);
  expect(read(child, cloud)?.widthMm).toBeCloseTo(first?.widthMm ?? NaN);
  expect(read(child, cloud)?.widthMm).toBeCloseTo(first?.widthMm ?? NaN);
  expect(read(left)?.widthMm).toBeCloseTo(55, 0);
  for (let i = 0; i < 20; i++) read(child);
  expect(read(child)).toBe(first);
  sizes.clear();
  expect(read(child)?.widthMm).toBeCloseTo(55, 0);
});

it("tolerates image drift at 250 ms but rejects a different player", () => {
  const sample = handSurface(false, "curl");
  const cloud = cloudOf(sample);
  const frame = {
    atMs: sample.output.t - 250,
    hands: sample.frame.hands.map((h) => ({
      ...h,
      image: h.image?.map((p) => ({ ...p, x: p.x + 0.035 })),
    })),
  };
  const hand = handOf(alignDepth(sample.output, cloud, frame));
  expect(hand.cloudAnchored).toBe(true);
  expect(errorsMm(hand.joints, sample).max).toBeLessThan(1);
  const hands = frame.hands.map((h) => ({ ...h, playerId: "other" }));
  expect(fitCloud(hand, view, cloud, { ...frame, hands })).toBeUndefined();
});

it("keeps a successful fit when the landmarks cannot form a scan profile", () => {
  const sample = handSurface(false, "curl");
  const cloud = { ...cloudOf(sample), surfaceAt: () => 3 };
  const raw = handOf(sample.output);
  const joints = raw.joints.map(() => raw.joints[9] as Joint);
  const hand = { ...raw, joints };
  const fitted = fitCloud(hand, view, cloud);
  expect(fitted).toHaveLength(21);
  expect(proportions(fitted ?? [], pitchMm)).toBeUndefined();
  const aligned = handOf(
    alignDepth({ ...sample.output, hands: [hand] }, cloud),
  );
  expect(aligned.cloudAnchored).toBe(true);
  expect(aligned.joints).toEqual(fitted);
  expect(aligned.profile).toBe(defaultProportions);
});

it("projects a stretched palm and all finger segments onto the locked lengths", () => {
  const sample = handSurface(false, "curl");
  const profile = proportions(sample.points, 1);
  if (!profile) throw Error("No profile");
  const stretched = sample.points.map((p, i) => ({
    x: p.x,
    y: p.y,
    z: p.z + (i % 2 === 0 ? 90 : 0),
  }));
  expect(proportions(stretched, 1)).toBeUndefined();
  const corrected = constrainHand(stretched, profile, 0);
  const size = proportions(corrected, 1);
  expect(size?.widthMm).toBeCloseTo(profile.widthMm);
  expect(size?.lengthMm).toBeCloseTo(profile.lengthMm);
  profile.fingersMm.forEach((length, i) => {
    expect(size?.fingersMm[i]).toBeCloseTo(length);
  });
});

it("matches the masked surface on shallow rays and traces joints without another size correction", () => {
  const sample = handSurface(true, "curl");
  const hand = { ...handOf(sample.output), profile: defaultProportions };
  const camera = { ...view, angles: { ...view.angles, x: 0.496 } };
  const cloud = cloudOf(sample);
  const surfaceAt = () => 60;
  const target = { x: 0, y: 60, z: 0 };
  const fitted = fitCloud(hand, camera, {
    ...cloud,
    surfaceAt,
    nearestHand: () => target,
  });
  expect(fitted).toHaveLength(21);
  expect(fitted).not.toEqual(
    fitCloud(hand, camera, {
      ...cloud,
      surfaceAt,
      nearestHand: () => undefined,
    }),
  );
  const measured = control({ ...hand, cloudAnchored: true }, 0, 0).measured;
  expect(measured?.flat()).toEqual(hand.joints.slice(1));
});

it("uses the depth pose when relative model heights are absent", () => {
  const sample = handSurface(false, "curl");
  const hands = sample.frame.hands.map((h) =>
    lift(view, { ...h, world: undefined }),
  );
  const hand = handOf(alignDepth({ ...sample.output, hands }, cloudOf(sample)));
  expect(hand.cloudAnchored).toBe(true);
  expect(errorsMm(hand.joints, sample).max).toBeLessThan(1);
});

it("rejects a local depth spike, a moved image and insufficient foreground", () => {
  const sample = handSurface(false, "curl");
  const cloud = cloudOf(sample);
  const { output, frame } = sample;
  const point = frame.hands[0]?.image?.[7];
  if (!point) throw Error("No joint");
  const spike = {
    ...cloud,
    surfaceAt: (uv: Point) => {
      const h = cloud.surfaceAt?.(uv);
      if (h && Math.hypot(point.x - uv.x, point.y - uv.y) < 0.001)
        return h + 41;
      return h;
    },
  };
  expect(
    errorsMm(handOf(alignDepth(output, spike)).joints, sample).max,
  ).toBeLessThan(2);
  const hands = frame.hands.map((hand) => ({
    ...hand,
    image: hand.image?.map((p, i) => ({ ...p, x: i < 2 ? p.x : p.x + 0.07 })),
  }));
  expect(
    handOf(alignDepth(output, cloud, { ...frame, hands })).cloudAnchored,
  ).toBeUndefined();
});

it("moves only the pressed pad to the key with contact fusion", async () => {
  const sample = handSurface(false, "curl");
  const output = alignDepth(sample.output, cloudOf(sample));
  const rig = await rigFor("R");
  const free = rig.apply(output);
  const before = rig.landmarks();
  const pad = free[2] as Joint;
  const point = { x: pad.x, y: 0, z: pad.z };
  function press(weight: number) {
    const fusion = {
      contact: ({ finger }: Id) =>
        finger === 3 ? { point, weight } : undefined,
    };
    return rig.apply(output, { fusion })[2];
  }
  expect(press(0.5)?.y).toBeCloseTo(pad.y / 2, 2);
  const pressed = press(1);
  expect(pressed?.unreachable).toBe(false);
  expect(pressed?.y).toBeCloseTo(0, 2);
  rig.landmarks().forEach((p, i) => {
    if (i < 9 || i > 12) expect(p).toEqual(before[i]);
  });
});
