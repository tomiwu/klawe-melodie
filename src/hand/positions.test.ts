import { describe, expect, it } from "vitest";
import { choosePosition, fingerOf, planHand, POSITIONS } from "./positions";

describe("hand positions", () => {
  it("has the four positions P1 to P4 of the issue", () => {
    expect(POSITIONS.map((position) => position.name)).toEqual([
      "P1",
      "P2",
      "P3",
      "P4",
    ]);
    expect(POSITIONS[0]?.keys).toEqual([60, 62, 64, 65, 67]);
    expect(POSITIONS[1]?.keys).toEqual([67, 69, 71, 72, 74]);
    expect(POSITIONS[2]?.keys).toEqual([72, 74, 76, 77, 79]);
    expect(POSITIONS[3]?.keys).toEqual([79, 81, 83, 84]);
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

describe("choose the position", () => {
  it("takes the lowest position for the first note", () => {
    expect(choosePosition(null, 67)).toBe(0);
    expect(choosePosition(null, 74)).toBe(1);
    expect(choosePosition(null, 84)).toBe(3);
  });

  it("keeps the position while it holds the note", () => {
    expect(choosePosition(1, 67)).toBe(1);
    expect(choosePosition(2, 74)).toBe(2);
  });

  it("moves to the nearest position that holds the note", () => {
    expect(choosePosition(0, 69)).toBe(1);
    expect(choosePosition(0, 79)).toBe(2);
    expect(choosePosition(3, 74)).toBe(2);
    expect(choosePosition(3, 67)).toBe(1);
  });

  it("keeps the position for a key that no position holds", () => {
    expect(choosePosition(2, 66)).toBe(2);
    expect(choosePosition(null, 66)).toBe(0);
  });
});

describe("plan the hand for a melody", () => {
  it("gives a position and a finger for each note, with a move and a stay", () => {
    // G4 E4 C4 stay in P1. A4 moves to P2. D5 stays in P2. G5 moves to P3.
    const plan = planHand([67, 64, 60, 69, 74, 79]);
    expect(plan).toEqual([
      { position: 0, finger: 5 },
      { position: 0, finger: 3 },
      { position: 0, finger: 1 },
      { position: 1, finger: 2 },
      { position: 1, finger: 5 },
      { position: 2, finger: 5 },
    ]);
  });

  it("moves to P4 for the top notes and gives the finger there", () => {
    expect(planHand([72, 81, 84])).toEqual([
      { position: 1, finger: 4 },
      { position: 3, finger: 2 },
      { position: 3, finger: 4 },
    ]);
  });

  it("has no finger for a black key and does not move", () => {
    expect(planHand([62, 66, 64])).toEqual([
      { position: 0, finger: 2 },
      { position: 0, finger: null },
      { position: 0, finger: 3 },
    ]);
  });

  it("gives an empty plan for no notes", () => {
    expect(planHand([])).toEqual([]);
  });
});
