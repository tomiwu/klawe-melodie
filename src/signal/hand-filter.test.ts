import { expect, it } from "vitest";
import type { Joint, Side } from "../camera/types";
import type { Hand, Id, Output } from "../tracking/session";
import {
  COAST_MS,
  FADE_MS,
  MIN_STEP,
  fade,
  handFilter,
  limit,
  rise,
} from "./hand-filter";

function hand(side: Side, x = 5, state: Hand["state"] = "tracked"): Hand {
  const at = (i: number): Joint => ({ x: x + i * 0.1, y: 0.5, z: 1 });
  return {
    side,
    state,
    scale: 4,
    joints: Array.from({ length: 21 }, (_, i) => at(i)),
    tips: [1, 2, 3, 4, 5].map((finger) => ({
      side,
      finger: finger as Id["finger"],
      measured: { x: x + finger, y: 0.4, z: 1 },
      under: null,
    })),
  };
}

function output(...hands: Hand[]): Output {
  return {
    t: 0,
    hands,
    held: [],
    changes: [],
    calibration: null,
    drift: false,
  };
}

function settle(
  filter: ReturnType<typeof handFilter>,
  frame: Output,
  from: number,
  frames: number,
) {
  let at = from;
  let result = filter.update(frame, at);
  for (let i = 0; i < frames; i++) result = filter.update(frame, (at += 16));
  return { result, at };
}

it("limits a step to a maximum length", () => {
  const from = { x: 0, y: 0, z: 0 };
  expect(limit(from, { x: 0.2, y: 0, z: 0 }, 0.35)).toEqual({
    x: 0.2,
    y: 0,
    z: 0,
  });
  const clamped = limit(from, { x: 3, y: 4, z: 0 }, 1);
  expect(clamped.x).toBeCloseTo(0.6);
  expect(clamped.y).toBeCloseTo(0.8);
  expect(clamped.z).toBe(0);
});

it("ramps visibility up and fades it over the coast window", () => {
  expect(rise(0, 0.06)).toBeCloseTo(1 - Math.exp(-1));
  expect(rise(1, 0.06)).toBe(1);
  expect(fade(0)).toBe(1);
  expect(fade(COAST_MS)).toBe(1);
  expect(fade(COAST_MS + FADE_MS / 2)).toBeCloseTo(0.5);
  expect(fade(COAST_MS + FADE_MS)).toBe(0);
  expect(fade(5000)).toBe(0);
});

it("passes the first tracked hand through with all joints and tips", () => {
  const filter = handFilter();
  const { output: out, visibility } = filter.update(output(hand("R")), 0);
  const right = out?.hands[0];
  expect(right?.state).toBe("tracked");
  expect(right?.joints).toHaveLength(21);
  expect(right?.tips).toHaveLength(5);
  expect(right?.tips[0]?.measured.x).toBe(6);
  expect(visibility.R).toBeGreaterThan(0);
  expect(visibility.L).toBe(0);
});

it("keeps the held decisions and other fields", () => {
  const filter = handFilter();
  const frame = { ...output(hand("R")), t: 77 };
  const result = filter.update(frame, 0).output;
  expect(result?.t).toBe(77);
  expect(result?.held).toBe(frame.held);
});

it("returns nothing and resets for a missing output", () => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  expect(filter.update(undefined, 16)).toEqual({
    output: undefined,
    visibility: { L: 0, R: 0 },
  });
  expect(filter.update(output(), 32).output?.hands).toEqual([]);
});

it("ramps visibility to one with a short time constant", () => {
  const filter = handFilter();
  const frame = output(hand("R"));
  const first = filter.update(frame, 0).visibility.R;
  const later = settle(filter, frame, 0, 30).result.visibility.R;
  expect(first).toBeLessThan(0.5);
  expect(later).toBeGreaterThan(0.99);
});

it("does not let a single frame teleport move a joint far", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R", 5)), 0, 20);
  const jump = filter.update(output(hand("R", 25)), at + 16).output;
  const wrist = jump?.hands[0]?.joints[0];
  expect(wrist?.x).toBeLessThan(5 + MIN_STEP + 1e-6);
  const tip = jump?.hands[0]?.tips[0]?.measured;
  expect(tip?.x).toBeLessThan(6 + MIN_STEP + 1e-6);
});

it("follows a real move over time", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R", 5)), 0, 20);
  const end = settle(filter, output(hand("R", 8)), at, 200).result;
  expect(end.output?.hands[0]?.joints[0]?.x).toBeGreaterThan(7.9);
});

it("damps small jitter on a still hand", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R", 5)), 0, 30);
  const noisy = filter.update(output(hand("R", 5.05)), at + 16).output;
  const x = noisy?.hands[0]?.joints[0]?.x ?? 0;
  expect(x).toBeGreaterThan(5);
  expect(x).toBeLessThan(5.025);
});

it("smooths the hand scale", () => {
  const filter = handFilter();
  settle(filter, output(hand("R")), 0, 5);
  const bigger = { ...hand("R"), scale: 5 };
  const scale = filter.update(output(bigger), 200).output?.hands[0]?.scale;
  expect(scale).toBeGreaterThan(4);
  expect(scale).toBeLessThan(5);
});

it("coasts at full visibility and then fades out in 500 ms", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R")), 0, 30);
  const before = filter.update(output(hand("R")), at + 16).output?.hands[0];
  const lost = output(hand("R", 5, "stale"));
  const early = filter.update(lost, at + 16 + 100);
  expect(early.output?.hands[0]?.state).toBe("stale");
  expect(early.output?.hands[0]?.joints).toEqual(before?.joints);
  expect(early.visibility.R).toBeGreaterThan(0.99);
  const mid = filter.update(output(), at + 16 + 375);
  expect(mid.visibility.R).toBeGreaterThan(0.2);
  expect(mid.visibility.R).toBeLessThan(0.9);
  expect(mid.output?.hands).toHaveLength(1);
  const gone = filter.update(output(), at + 16 + 520);
  expect(gone.visibility.R).toBe(0);
  expect(gone.output?.hands).toEqual([]);
});

it("coasts a missing hand while the other hand stays tracked", () => {
  const filter = handFilter();
  const both = output(hand("L"), hand("R"));
  const { at } = settle(filter, both, 0, 20);
  const result = filter.update(output(hand("R")), at + 16);
  const sides = result.output?.hands.map((h) => [h.side, h.state]);
  expect(sides).toEqual([
    ["L", "stale"],
    ["R", "tracked"],
  ]);
  expect(result.visibility.L).toBeGreaterThan(0.99);
});

it("treats a lost hand as a dropout", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R")), 0, 20);
  const lost: Hand = { ...hand("R"), state: "lost", tips: [], joints: [] };
  const result = filter.update(output(lost), at + 16);
  expect(result.output?.hands[0]?.state).toBe("stale");
  expect(result.output?.hands[0]?.tips).toHaveLength(5);
});

it("does not pop to full visibility when a hand drops early", () => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  const early = filter.update(output(), 16);
  expect(early.visibility.R).toBeLessThan(0.5);
});

it("keeps filters on a short dropout and resets after a full fade", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R", 5)), 0, 20);
  filter.update(output(), at + 100);
  const back = filter.update(output(hand("R", 25)), at + 116).output;
  expect(back?.hands[0]?.joints[0]?.x).toBeLessThan(5 + MIN_STEP + 1e-6);
  filter.update(output(), at + 1000);
  filter.update(output(), at + 1016);
  const fresh = filter.update(output(hand("R", 25)), at + 1032).output;
  expect(fresh?.hands[0]?.joints[0]?.x).toBe(25);
});

it("clears its tracks on reset", () => {
  const filter = handFilter();
  settle(filter, output(hand("R")), 0, 5);
  filter.reset();
  expect(filter.update(output(), 200).output?.hands).toEqual([]);
});
