import { expect, it } from "vitest";
import { handKey, type Joint } from "../camera/types";
import { handPipeline } from "../signal/pipeline";
import type { Hand, Id, Output } from "../tracking/session";
import { toStage } from "./keys";
import { overKeys, playingZone } from "./playing-zone";

function hand(
  point: Partial<Joint> = {},
  playerId = "one",
  handId = "right",
): Hand {
  const measured = toStage({ x: 0, y: 45, z: 0, ...point });
  return {
    side: "R",
    playerId,
    handId,
    state: "tracked",
    scale: 4,
    joints: Array.from({ length: 21 }, () => measured),
    tips: Array.from({ length: 5 }, (_, i) => ({
      finger: (i + 1) as Id["finger"],
      side: "R",
      measured,
      under: null,
    })),
  };
}

it.each([
  { x: -459, y: 0, z: -136 },
  { x: 459, y: 240, z: 140 },
  { x: 0, y: 60, z: 167.31230907683042 },
])("admits a palm at $x, $y, $z mm", (p) => {
  expect(overKeys(p, false)).toBe(true);
});

it.each([
  { x: 470 },
  { x: -470 },
  { y: -10 },
  { y: 250 },
  { z: 215 },
  { z: -145 },
])("applies hysteresis at %o", (p) => {
  const border = hand(p);
  const entered = playingZone(new Map(), [hand()], 0);
  expect(playingZone(new Map(), [border], 0).size).toBe(0);
  expect(playingZone(entered, [border], 200).size).toBe(1);
  expect(playingZone(entered, [border], 699).size).toBe(1);
  expect(playingZone(entered, [border], 700).size).toBe(0);
});

it.each([
  { x: 510 },
  { x: -510 },
  { y: -220 },
  { y: 290 },
  { z: 225 },
  { z: -185 },
  { x: NaN },
])(
  "removes a detected hand outside the playing area immediately at %o",
  (p) => {
    const entered = playingZone(new Map(), [hand()], 0);
    const outside = playingZone(entered, [hand(p)], 1);
    expect(outside.size).toBe(0);
    expect(playingZone(outside, [], 2).size).toBe(0);
    expect(entered.size).toBe(1);
  },
);

it("keeps independent grace timers for multiple hands and players", () => {
  const a = hand();
  const b = hand({}, "two");
  const c = hand({}, "two", "extra");
  const initial = playingZone(new Map(), [a, b, c], 50);
  expect(initial.size).toBe(3);
  const lost = playingZone(
    initial,
    [{ ...a, state: "lost" }, b, { ...c, joints: [] }],
    120,
  );
  expect(lost.get(handKey(a))?.hand.state).toBe("stale");
  const back = playingZone(lost, [a, { ...c, state: "stale" }], 270);
  expect(back.size).toBe(3);
  expect(back.get(handKey(a))?.hand).toBe(a);
  const after = playingZone(back, [], 750);
  expect(after.has(handKey(c))).toBe(false);
  expect(after.size).toBe(2);
  expect(playingZone(after, [], 820).size).toBe(1);
  expect(playingZone(after, [], 0).size).toBe(0);
});

it("gates before the filter bounds or coasts an off-keyboard pose", () => {
  const pipeline = handPipeline();
  const render = (t: number, ...hands: Hand[]) => {
    const output: Output = {
      t,
      hands,
      held: [],
      changes: [],
      drift: false,
      calibration: null,
    };
    return pipeline.update(output, t);
  };
  expect(render(0, hand({ z: 390 })).visibility.R).toBe(0);
  expect(render(20, hand()).visibility.R).toBeGreaterThan(0);
  expect(pipeline.update(undefined, 60).output?.hands).toHaveLength(1);
  expect(render(100).output?.hands).toHaveLength(1);
  expect(render(720).output?.hands).toHaveLength(0);
  expect(render(750, hand()).visibility.R).toBeGreaterThan(0);
  expect(render(760, hand({ y: -100 })).visibility.R).toBe(0);
  expect(render(780).output?.hands).toHaveLength(0);
  const group = [
    hand(),
    hand({ x: 100 }, "two"),
    hand({ x: 200 }, "two", "extra"),
  ];
  expect(render(800, ...group).output?.hands).toHaveLength(3);
  expect(
    render(820, hand({ y: -100 })).output?.hands.map((h) => h.playerId),
  ).toEqual(["two", "two"]);
  expect(pipeline.update(undefined, 1500).output).toBeUndefined();
});
