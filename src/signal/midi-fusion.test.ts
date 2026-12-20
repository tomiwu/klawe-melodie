import { expect, it } from "vitest";
import type { Joint, Side } from "../camera/types";
import type { Decision, Hand, Id, Output, Tip } from "../tracking/session";
import { keyAt, keyContact, pitchMm } from "../world/keys";
import {
  ATTACK_SECONDS,
  REACH,
  RELEASE_SECONDS,
  exact,
  grounded,
  keyOf,
  midiFusion,
  mix,
  nearest,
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

it("finds the closest tip inside reach", () => {
  const near = tip("R", 2, stage(60));
  const far = tip("R", 3, { ...stage(60), x: stage(60).x + 3 });
  expect(nearest(60, [far, near])?.tip).toBe(near);
  expect(nearest(60, [near, far])?.tip).toBe(near);
  expect(nearest(60, [far])).toBeUndefined();
  expect(nearest(60, [])).toBeUndefined();
  expect(REACH).toBe(0.85);
});

it("grounds an unmatched held note on the nearest free finger", () => {
  const near = tip("R", 2, stage(60));
  const other = tip("R", 3, { ...stage(60), x: stage(60).x + 0.7 });
  const map = grounded(output([hand("R", [near, other])], [decision(60)]));
  expect([...map.keys()]).toEqual(["R2"]);
});

it("does not take a finger that already has a match", () => {
  const first = tip("R", 2, stage(60));
  const second = tip("R", 3, { ...stage(60), x: stage(60).x + 0.5 });
  const held = [matched(60, R2), decision(60)];
  const map = grounded(output([hand("R", [first, second])], held));
  expect([...map.keys()].sort()).toEqual(["R2", "R3"]);
});

it("does not ground a finger for a note it left or that is out of view", () => {
  const near = tip("R", 2, stage(60));
  for (const reason of ["moved", "outOfView", "matched"]) {
    const held = [decision(60, { reason })];
    expect(grounded(output([hand("R", [near])], held)).size).toBe(0);
  }
});

it("does not ground when no finger is close", () => {
  const far = tip("R", 2, stage(84));
  expect(grounded(output([hand("R", [far])], [decision(60)])).size).toBe(0);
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

it("grounds a late match and then follows the exact match", () => {
  const fusion = midiFusion();
  const finger = tip("R", 2, stage(60));
  const open = output([hand("R", [finger])], [decision(60)]);
  fusion.update(open, 0);
  expect(fusion.update(open, 16).contact(R2)?.weight).toBeGreaterThan(0);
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
