import { expect, it } from "vitest";
import { handSurface, view } from "../../test/support/hand-surface";
import { videoObservations } from "../camera/depth";
import { fixtureFrame } from "../camera/fixture";
import type { TrackedHand } from "../camera/types";
import { detector } from "../tracking/detection";
import { handScan } from "./scan";

it("locks independent hand sizes and equally weights each hand for the player tone", () => {
  const scan = handScan();
  const adult = handSurface(false, "open").frame.hands[0] as TrackedHand;
  const child = handSurface(true, "curl").frame.hands[0] as TrackedHand;
  function add(ms: number) {
    scan.add("R", adult, ms);
    scan.add("L", child, ms);
    scan.add("extra", adult, ms);
    scan.add("R", { ...child, playerId: "two" }, ms);
    scan.tint("L", 0x805030);
    scan.tint("R", 0xc07050);
    scan.tint("R", 0xc07050);
    scan.tint("R", 0x442211, "two");
  }
  for (let i = 0; i < 10; i++) add(200 * i);
  expect(scan.scanning()).toBe(true);
  expect(scan.color()).toBeUndefined();
  add(2200);
  expect(scan.scanning()).toBe(false);
  const right = scan.profile("R");
  expect(right?.widthMm).toBeCloseTo(95);
  expect(scan.profile("L")?.widthMm).toBeCloseTo(55);
  expect(scan.profile("extra")).toEqual(right);
  expect(scan.profile("R", "two")?.widthMm).toBeCloseTo(55);
  expect(scan.estimate("L", "two")).toBe(scan.profile("R", "two"));
  expect(scan.color()).toBe(0xa06040);
  expect(scan.color("two")).toBe(0x442211);
  scan.add("R", child, 4000);
  scan.tint("L", 0xffffff);
  expect(scan.color()).toBe(0xa06040);
  expect(scan.profile("R")).toBe(right);
  scan.rescan();
  expect(scan.profile("R")).toBeUndefined();
  expect(scan.color("two")).toBeUndefined();
  expect(scan.scanning()).toBe(true);
  for (let i = 0; i < 8; i++) scan.add("R", child, 5000 + i * 100);
  scan.tint("R", 0x765432);
  scan.lock();
  expect(scan.profile("R")?.widthMm).toBeCloseTo(55);
  expect(scan.color()).toBe(0x765432);
});

it("captures all player and hand IDs when three hands have the same side", () => {
  const run = detector({ mirrored: false, offsetMs: 0 });
  const base = fixtureFrame(0, 3000).hands[1] as TrackedHand;
  const hands = [
    base,
    { ...base, playerId: "two" },
    { ...base, playerId: "two", handId: "extra" },
  ];
  const observe = (atMs: number) =>
    run({
      kind: "camera",
      seq: atMs,
      receivedMs: atMs,
      estimatedTime: false,
      frame: { atMs, hands },
    });
  for (let i = 0; i < 2200; i += 100) observe(i);
  const locked = observe(2200);
  expect(locked.hands).toHaveLength(3);
  expect(new Set(locked.hands.map((h) => h.profile)).size).toBe(3);
  expect(locked.hands.every((h) => h.profile)).toBe(true);
});

it("keeps the locked scan across depth resets and changes it only after a re-scan", async () => {
  const store = videoObservations();
  const adult = handSurface(false, "open");
  const child = handSurface(true, "open");
  async function capture(sample: typeof adult, start: number, value: number) {
    sample.raster.rgba.fill(value);
    for (let dt = 0; dt <= 2200; dt += 200)
      await store.submit(
        sample.raster,
        { ...sample.frame, atMs: start + dt },
        view,
      );
    return store.align(sample.output, start + 2200)?.hands[0]?.profile;
  }
  const profile = await capture(adult, 0, 128);
  expect(profile?.widthMm).toBeCloseTo(95);
  expect(store.color()).toBe(0x808080);
  store.reset();
  expect(await capture(child, 3000, 160)).toBe(profile);
  expect(store.color()).toBe(0x808080);
  store.rescan();
  expect(store.scanning()).toBe(true);
  expect((await capture(child, 6000, 192))?.widthMm).toBeCloseTo(55);
  expect(store.color()).toBe(0xc0c0c0);
});

it("does not end a live re-scan on a MIDI note or unlock when tracking resets", () => {
  const anatomy = handScan();
  const run = detector({ mirrored: false, offsetMs: 0, anatomy });
  const camera = (atMs: number) =>
    run({
      kind: "camera",
      seq: atMs,
      receivedMs: atMs,
      estimatedTime: false,
      frame: fixtureFrame(atMs, 3000),
    });
  for (let i = 0; i <= 2200; i += 100) camera(i);
  const locked = anatomy.profile("R");
  expect(locked).toBeDefined();
  run({ kind: "reset", t: 2300, seq: 2300, receivedMs: 2300 });
  expect(camera(2400).hands.find((h) => h.side === "R")?.profile).toBe(locked);
  anatomy.rescan();
  camera(2500);
  run({
    kind: "midi",
    seq: 2600,
    receivedMs: 2600,
    event: { t: 2600, data: [144, 67, 80] },
  });
  expect(anatomy.scanning()).toBe(true);
  expect(camera(2700).hands[0]?.profile).toBeUndefined();
});
