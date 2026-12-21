import { expect, it } from "vitest";
import type { Joint, Side } from "../camera/types";
import type { Hand, Id, Output } from "../tracking/session";
import {
  COAST_MS,
  FADE_MS,
  MAX_Z,
  MIN_Z,
  bound,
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

it.each([-1, 1])("tracks a sweep and reversal at 30 Hz, sign %i", (sign) => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  const steps = [1, 2, 3, 4, 3, 2, 1, 0];
  for (const [index, step] of steps.entries()) {
    const x = 5 + sign * step;
    const frame = output(hand("R", x));
    const current = filter.update(frame, (index + 1) * 33).output?.hands[0];
    expect(current?.joints[0]?.x).toBeCloseTo(x, 0);
    expect(current?.tips[2]?.measured.x).toBeCloseTo(x + 3, 0);
  }
});

it("does not carry the palm with fingers that move alone", () => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  const reach = { ...hand("R"), tips: hand("R", 6).tips };
  const next = filter.update(output(reach), 33).output?.hands[0];
  expect(next?.joints[0]?.x).toBe(5);
  expect(next?.tips[0]?.measured.x).toBeLessThan(6.3);
});

it("keeps the slow path for incomplete landmarks", () => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  const partial = { ...hand("R", 6), joints: [] };
  const next = filter.update(output(partial), 33).output?.hands[0];
  expect(next?.tips[0]?.measured.x).toBeLessThan(6.3);
});

it("filters small alternating motion after a sweep", () => {
  const filter = handFilter();
  filter.update(output(hand("L")), 0);
  const { at } = settle(filter, output(hand("L", 6)), 33, 60);
  for (let i = 1; i <= 40; i++) {
    const frame = output(hand("L", 6 + (-1) ** i * 0.08));
    const current = filter.update(frame, at + i * 33).output?.hands[0];
    expect(current?.joints[0]?.x).toBeCloseTo(6, 1);
  }
});

it("damps small jitter on a still hand", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R", 5)), 0, 30);
  const noisy = filter.update(output(hand("R", 5.05)), at + 16).output;
  const x = noisy?.hands[0]?.joints[0]?.x ?? 0;
  expect(x).toBeGreaterThan(5);
  expect(x).toBeLessThan(5.025);
});

it("lags steady finger motion by 30 to 50 ms without delaying a key", () => {
  const filter = handFilter();
  for (let t = 0; t < 1000; t += 10)
    filter.update(output(hand("R", 5 + t / 1000)), t);
  const frame = output(hand("R", 6));
  frame.held = [
    { pitch: 60, chosen: null, contact: null } as Output["held"][number],
  ];
  const current = filter.update(frame, 1000).output;
  const lag = 1000 * (7 - (current?.hands[0]?.tips[0]?.measured.x ?? 0));
  expect(lag).toBeGreaterThan(30);
  expect(lag).toBeLessThan(50);
  expect(current?.held).toBe(frame.held);
});

it("smooths the hand scale", () => {
  const filter = handFilter();
  settle(filter, output(hand("R")), 0, 5);
  const bigger = { ...hand("R"), scale: 5 };
  const scale = filter.update(output(bigger), 200).output?.hands[0]?.scale;
  expect(scale).toBeGreaterThan(4);
  expect(scale).toBeLessThan(5);
});

it("coasts at full visibility and then fades out in 750 ms", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R")), 0, 30);
  const before = filter.update(output(hand("R")), at + 16).output?.hands[0];
  const lost = output(hand("R", 5, "stale"));
  const early = filter.update(lost, at + 16 + 100);
  expect(early.output?.hands[0]?.state).toBe("stale");
  expect(early.output?.hands[0]?.joints).toEqual(before?.joints);
  expect(early.visibility.R).toBeGreaterThan(0.99);
  const mid = filter.update(output(), at + 16 + 575);
  expect(mid.visibility.R).toBeGreaterThan(0.2);
  expect(mid.visibility.R).toBeLessThan(0.9);
  expect(mid.output?.hands).toHaveLength(1);
  const gone = filter.update(output(), at + 16 + 800);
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

function stale(side: Side, seenMs: number): Hand {
  return { ...hand(side), state: "stale", seenMs };
}

it("keeps a hand alive on stale frames that carry a fresh camera stamp", () => {
  const filter = handFilter();
  let at = 0;
  filter.update(output(hand("R")), at);
  let result = filter.update(output(stale("R", 1)), (at += 16));
  for (let i = 2; i < 40; i++)
    result = filter.update(output(stale("R", i)), (at += 300));
  expect(result.visibility.R).toBeGreaterThan(0.99);
  expect(result.output?.hands[0]?.state).toBe("stale");
});

it("coasts a stale hand without a fresh stamp and then fades it", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R")), 0, 30);
  const early = filter.update(output(stale("R", 0)), at + COAST_MS - 50);
  expect(early.visibility.R).toBeGreaterThan(0.99);
  const mid = filter.update(output(stale("R", 0)), at + COAST_MS + FADE_MS / 2);
  expect(mid.visibility.R).toBeGreaterThan(0);
  expect(mid.visibility.R).toBeLessThan(1);
  const gone = filter.update(
    output(stale("R", 0)),
    at + COAST_MS + FADE_MS * 3,
  );
  expect(gone.visibility.R).toBe(0);
  expect(gone.output?.hands).toEqual([]);
});

it("never drops a lost hand into the live path", () => {
  const filter = handFilter();
  filter.update(output(hand("R")), 0);
  const lost = { ...hand("R"), state: "lost" as const, seenMs: 99 };
  const result = filter.update(output(lost), 16);
  expect(result.output?.hands[0]?.state).toBe("stale");
});

it("keeps coasting while a note is held by that side", () => {
  const filter = handFilter();
  const { at } = settle(filter, output(hand("R")), 0, 30);
  const held: Output = {
    ...output(),
    held: [{ chosen: { side: "R" } } as Output["held"][number]],
  };
  const result = filter.update(held, at + 10_000);
  const later = filter.update(held, at + 20_000);
  expect(result.visibility.R).toBeGreaterThan(0.99);
  expect(later.visibility.R).toBeGreaterThan(0.99);
  expect(later.output?.hands).toHaveLength(1);
  const other = filter.update(output(), at + 30_000);
  expect(other.visibility.R).toBeLessThan(1);
});

it("preserves palm direction when the wrist and knuckles are beyond the keys", () => {
  const frame = hand("R");
  const depths: Record<number, number> = { 0: 10.16, 9: 5.1, 12: 1.28 };
  frame.joints = frame.joints.map((p, i) => ({ ...p, z: depths[i] ?? p.z }));
  const result = handFilter().update(output(frame), 0).output?.hands[0];
  expect(result?.joints[0]?.z).toBe(10.16);
  expect(result?.joints[9]?.z).toBe(5.1);
  expect(result?.joints[12]?.z).toBe(1.28);
});

it("clamps fingertip and joint depth spikes into the play bounds", () => {
  expect(bound({ x: 1, y: 9, z: 4.55 })).toEqual({ x: 1, y: 2.2, z: MAX_Z });
  expect(bound({ x: 1, y: -3, z: -2 })).toEqual({ x: 1, y: -0.2, z: MIN_Z });
  const base = hand("R");
  const spike: Hand = {
    ...base,
    tips: base.tips.map((tip) => ({
      ...tip,
      measured: { ...tip.measured, z: 4.55 },
    })),
    joints: base.joints.map((joint) => ({ ...joint, z: 4.55 })),
  };
  const out = handFilter().update(output(spike), 0).output?.hands[0];
  for (const tip of out?.tips ?? [])
    expect(tip.measured.z).toBeLessThanOrEqual(MAX_Z);
  for (const joint of out?.joints ?? [])
    expect(joint.z).toBeLessThanOrEqual(MAX_Z);
});
