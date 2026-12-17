import { describe, expect, it } from "vitest";
import { SONGS } from "../../test/support/songs";
import { fingerOf, planHand, POSITIONS } from "./positions";

function greedyMoves(pitches: readonly number[]): number {
  let current = -1;
  let moves = 0;
  for (const pitch of pitches) {
    const holders = POSITIONS.flatMap((position, index) =>
      position.keys.includes(pitch) ? [index] : [],
    );
    if (holders.length === 0 || holders.includes(current)) continue;
    const next = holders.reduce((best, at) =>
      Math.abs(at - current) < Math.abs(best - current) ? at : best,
    );
    if (current !== -1) moves += 1;
    current = next;
  }
  return moves;
}

function movesOf(pitches: readonly number[]): number {
  const plan = planHand(pitches);
  return plan.filter(
    (step, at) => at > 0 && step.position !== plan[at - 1]?.position,
  ).length;
}

const pitchesOf = (id: string): number[] =>
  (SONGS.find((song) => song.id === id)?.notes ?? []).map((note) => note.pitch);

describe("hand positions", () => {
  it("has the positions P1 to P4 of the issue and the E position P5", () => {
    expect(POSITIONS.map((position) => position.name)).toEqual([
      "P1",
      "P2",
      "P3",
      "P4",
      "P5",
    ]);
    expect(POSITIONS[0]?.keys).toEqual([60, 62, 64, 65, 67]);
    expect(POSITIONS[1]?.keys).toEqual([67, 69, 71, 72, 74]);
    expect(POSITIONS[2]?.keys).toEqual([72, 74, 76, 77, 79]);
    expect(POSITIONS[3]?.keys).toEqual([79, 81, 83, 84]);
    expect(POSITIONS[4]?.keys).toEqual([64, 65, 67, 69, 71]);
  });
});

describe("finger of a key", () => {
  it("counts the thumb as 1 and the pinky as 5", () => {
    expect(fingerOf(0, 60)).toBe(1);
    expect(fingerOf(0, 64)).toBe(3);
    expect(fingerOf(0, 67)).toBe(5);
    expect(fingerOf(2, 79)).toBe(5);
    expect(fingerOf(3, 84)).toBe(4);
  });

  it("gives no finger for a key outside the position", () => {
    expect(fingerOf(0, 69)).toBeNull();
    expect(fingerOf(3, 60)).toBeNull();
  });
});

describe("look-ahead plan for one hand", () => {
  it("gives a position, a finger and the thumb key for each note", () => {
    expect(planHand([67, 64, 60, 69])).toEqual([
      { position: 0, finger: 5, hand: null, thumb: 60 },
      { position: 0, finger: 3, hand: null, thumb: 60 },
      { position: 0, finger: 1, hand: null, thumb: 60 },
      { position: 1, finger: 2, hand: null, thumb: 67 },
    ]);
  });

  it("prefers the position where the first note is not played with finger 5", () => {
    expect(planHand([67, 64]).map((step) => step.finger)).toEqual([3, 1]);
    expect(planHand([67, 60]).map((step) => step.finger)).toEqual([5, 1]);
  });

  it("moves once, as late as the look-ahead allows", () => {
    const plan = planHand([60, 62, 74, 72]);
    expect(plan.map((step) => step.position)).toEqual([0, 0, 1, 1]);
  });

  it("does not move for a black key and gives it no finger", () => {
    const plan = planHand([62, 66, 64]);
    expect(plan.map((step) => step.position)).toEqual([0, 0, 0]);
    expect(plan[1]?.finger).toBeNull();
  });

  it("gives an empty plan for no notes", () => {
    expect(planHand([])).toEqual([]);
  });

  it.each([
    ["cicha-noc", 7],
    ["lulajze-jezuniu", 7],
    ["gdy-sliczna-panna", 4],
  ])("plans %s with %i hand moves", (id, moves) => {
    expect(movesOf(pitchesOf(id))).toBe(moves);
  });

  it.each(SONGS.map((song) => song.id))(
    "does not move more than the old rule in %s",
    (id) => {
      expect(movesOf(pitchesOf(id))).toBeLessThanOrEqual(
        greedyMoves(pitchesOf(id)),
      );
    },
  );

  it("gives every note of the six carols a finger from 1 to 5", () => {
    for (const song of SONGS) {
      for (const step of planHand(song.notes.map((note) => note.pitch))) {
        expect(step.finger).toBeGreaterThanOrEqual(1);
        expect(step.finger).toBeLessThanOrEqual(5);
      }
    }
  });
});
