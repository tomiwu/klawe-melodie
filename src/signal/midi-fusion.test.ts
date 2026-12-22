import { expect, it } from "vitest";
import type { Joint, Side } from "../camera/types";
import type { Decision, Hand, Id, Output, Tip } from "../tracking/session";
import { keyAt, keyContact, pitchMm } from "../world/keys";
import {
  ATTACK_SECONDS,
  RELEASE_SECONDS,
  exact,
  keyOf,
  midiFusion,
  mix,
} from "./midi-fusion";

const stage = (pitch: number): Joint => ({
  x: 4 + keyAt(pitch).x / pitchMm,
  y: 0.3,
  z: 0.4,
});

function tip(side: Side, finger: Id["finger"], at: Joint): Tip {
  return { side, finger, measured: at, under: null };
}

function hand(side: Side, tips: Tip[]): Hand {
  return { side, state: "tracked", scale: 4, joints: [], tips };
}

function decision(pitch: number, over: Partial<Decision> = {}): Decision {
  return {
    onSeq: 1,
    pitch,
    frameMs: 0,
    ranked: [],
    chosen: null,
    reason: "range",
    margin: null,
    contact: null,
    ...over,
  };
}

function output(hands: Hand[], held: Decision[]): Output {
  return { t: 0, hands, held, changes: [], calibration: null, drift: false };
}

function matched(pitch: number, id: Id): Decision {
  const point = keyContact(pitch, stage(pitch));
  return decision(pitch, { chosen: id, reason: "matched", contact: point });
}

const R2: Id = { side: "R", finger: 2 };

it("mixes two points by weight", () => {
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 2, y: 4, z: 6 };
  expect(mix(a, b, 0)).toEqual(a);
  expect(mix(a, b, 1)).toEqual(b);
  expect(mix(a, b, 0.25)).toEqual({ x: 0.5, y: 1, z: 1.5 });
});

it("names fingers by side and number", () => {
  expect(keyOf(R2)).toBe("R2");
});

it("collects exact matches and skips open decisions", () => {
  const map = exact([matched(60, R2), decision(62)]);
  expect([...map.keys()]).toEqual(["R2"]);
});

it.each([
  "ambiguous",
  "busy",
  "confidence",
  "missing",
  "moved",
  "outOfView",
  "range",
  "stale",
])("keeps a nearby finger free when the decision is %s", (reason) => {
  const near = tip("R", 2, stage(60));
  const frame = output([hand("R", [near])], [decision(60, { reason })]);
  const fusion = midiFusion();
  expect(fusion.update(frame, 0).contact(R2)).toBeUndefined();
  expect(fusion.update(frame, 16).contact(R2)).toBeUndefined();
});

it("drops a lost contact at once and keeps the other chord contact", () => {
  const fusion = midiFusion();
  const first = tip("R", 2, stage(60));
  const second = tip("R", 3, stage(62));
  const hands = [hand("R", [first, second])];
  const known = matched(62, second);
  const down = output(hands, [matched(60, first), known]);
  fusion.update(down, 0);
  expect(fusion.update(down, 16).contact(first)).toBeDefined();
  const lost = output(hands, [decision(60, { reason: "missing" }), known]);
  const result = fusion.update(lost, 32);
  expect(result.contact(first)).toBeUndefined();
  expect(result.contact(second)?.point).toEqual(known.contact);
});

it("attacks fast on note on and holds the exact key point", () => {
  const fusion = midiFusion();
  const finger = tip("R", 2, stage(60));
  const frame = output([hand("R", [finger])], [matched(60, R2)]);
  const start = fusion.update(frame, 0).contact(R2);
  expect(start?.weight).toBeLessThan(0.25);
  const first = fusion.update(frame, 16).contact(R2);
  expect(first?.weight).toBeGreaterThan(start?.weight ?? 1);
  expect(first?.point).toEqual(frame.held[0]?.contact);
  for (let i = 0; i < 20; i++) fusion.update(frame, 32 + i * 16);
  const late = fusion.update(frame, 400).contact(R2);
  expect(late?.weight).toBeGreaterThan(0.95);
});

it("releases slower than it attacks and then forgets the finger", () => {
  const fusion = midiFusion();
  const finger = tip("R", 2, stage(60));
  const down = output([hand("R", [finger])], [matched(60, R2)]);
  let at = 0;
  for (let i = 0; i < 30; i++) fusion.update(down, (at += 16));
  const up = output([hand("R", [finger])], []);
  const weight = fusion.update(up, (at += 16)).contact(R2)?.weight ?? 0;
  expect(weight).toBeLessThan(1);
  expect(weight).toBeGreaterThan(0.8);
  expect(1 - Math.exp(-0.016 / RELEASE_SECONDS)).toBeLessThan(
    1 - Math.exp(-0.016 / ATTACK_SECONDS),
  );
  for (let i = 0; i < 100; i++) fusion.update(up, (at += 16));
  expect(fusion.update(up, at + 16).contact(R2)).toBeUndefined();
});

it("keeps one envelope per finger and leaves other fingers free", () => {
  const fusion = midiFusion();
  const frame = output(
    [hand("R", [tip("R", 2, stage(60)), tip("R", 3, stage(62))])],
    [matched(60, R2)],
  );
  fusion.update(frame, 0);
  const result = fusion.update(frame, 16);
  expect(result.contact(R2)).toBeDefined();
  expect(result.contact({ side: "R", finger: 3 })).toBeUndefined();
  expect(result.contact({ side: "L", finger: 2 })).toBeUndefined();
});

it("waits for a match even if a finger appears above the held key", () => {
  const fusion = midiFusion();
  const finger = tip("R", 2, stage(60));
  const held = [decision(60, { reason: "missing" })];
  const hands = [hand("R", [finger])];
  fusion.update(output([], held), 0);
  expect(fusion.update(output(hands, held), 16).contact(R2)).toBeUndefined();
  const known = output(hands, [matched(60, R2)]);
  expect(fusion.update(known, 32).contact(R2)?.weight).toBeGreaterThan(0);
});

it("releases when the output goes away and on reset", () => {
  const fusion = midiFusion();
  const frame = output(
    [hand("R", [tip("R", 2, stage(60))])],
    [matched(60, R2)],
  );
  let at = 0;
  for (let i = 0; i < 20; i++) fusion.update(frame, (at += 16));
  const gone = fusion.update(undefined, at + 16).contact(R2)?.weight ?? 0;
  expect(gone).toBeLessThan(1);
  fusion.reset();
  expect(fusion.update(undefined, at + 32).contact(R2)).toBeUndefined();
});

function strikeOutput(velocity: number) {
  const near = tip("R", 2, stage(60));
  return output([hand("R", [near])], [{ ...matched(60, R2), velocity }]);
}

function weightAfter(velocity: number, physics: boolean) {
  const fusion = midiFusion(() => physics);
  const frame = strikeOutput(velocity);
  fusion.update(frame, 0);
  return fusion.update(frame, 16).contact(R2)?.weight ?? Number.NaN;
}

it("attacks faster for hard strikes only when physics is on", () => {
  const fixed = weightAfter(64, false);
  expect(weightAfter(127, false)).toBe(fixed);
  expect(weightAfter(127, true)).toBeGreaterThan(fixed);
  expect(weightAfter(1, true)).toBeLessThan(fixed);
  expect(weightAfter(127, true)).toBeGreaterThan(weightAfter(40, true));
});

it("keeps the fixed attack for a decision without velocity", () => {
  const frame = output(
    [hand("R", [tip("R", 2, stage(60))])],
    [matched(60, R2)],
  );
  const weight = (physics: boolean) => {
    const fusion = midiFusion(() => physics);
    fusion.update(frame, 0);
    return fusion.update(frame, 16).contact(R2)?.weight;
  };
  expect(weight(true)).toBe(weight(false));
});

it("pulls the contact height hard on note on and releases it smoothly", () => {
  const fusion = midiFusion(() => true);
  const frame = strikeOutput(100);
  fusion.update(frame, 0);
  const pressed = fusion.update(frame, 16).contact(R2);
  expect(pressed?.height).toBe(1);
  expect(pressed?.point.y).toBe(keyContact(60, stage(60)).y);
  const idle = output([hand("R", [tip("R", 2, stage(60))])], []);
  const heights = [32, 48, 64, 80, 96].map(
    (ms) => fusion.update(idle, ms).contact(R2)?.height ?? 0,
  );
  expect(heights[0]).toBeLessThanOrEqual(1);
  expect(heights.at(-1)).toBeLessThan(heights[0] ?? 0);
  expect(heights.at(-1)).toBeGreaterThan(0);
});

it("leaves the height weight out when physics is off", () => {
  const fusion = midiFusion();
  const frame = strikeOutput(100);
  fusion.update(frame, 0);
  expect(fusion.update(frame, 16).contact(R2)).not.toHaveProperty("height");
});

const finger = tip("R", 2, stage(60));
const down = output([hand("R", [finger])], [matched(60, R2)]);
const up = output([hand("R", [finger])], []);
const seen = (value: number) =>
  midiFusion(
    () => false,
    () => value,
  );

it("shortens the attack when the key shading confirms a press", () => {
  const plain = midiFusion();
  const shaded = seen(0.9);
  plain.update(down, 0);
  shaded.update(down, 0);
  const a = plain.update(down, 16).contact(R2)?.weight ?? 0;
  const b = shaded.update(down, 16).contact(R2)?.weight ?? 0;
  expect(b).toBeGreaterThan(a);
});

it("shortens the release when the key shading shows the key is up", () => {
  const plain = midiFusion();
  const raised = seen(0);
  for (const fusion of [plain, raised]) {
    fusion.update(down, 0);
    fusion.update(down, 100);
    fusion.update(down, 200);
  }
  const a = plain.update(up, 216).contact(R2)?.weight ?? 0;
  const b = raised.update(up, 216).contact(R2)?.weight ?? 0;
  expect(a).toBeGreaterThan(0);
  expect(b).toBeLessThan(a);
});

it("never makes a contact from key shading alone", () => {
  const fusion = seen(1);
  expect(fusion.update(up, 0).contact(R2)).toBeUndefined();
  expect(fusion.update(up, 16).contact(R2)).toBeUndefined();
});
