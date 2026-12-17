import { describe, expect, it } from "vitest";
import { planStates } from "./planner";

const zero = (): number => 0;

describe("plan the states with fewest changes", () => {
  it("gives an empty plan for no notes", () => {
    expect(planStates({ allowed: [], count: 3, rank: zero })).toEqual([]);
  });

  it("looks ahead: stays in the state that most notes share", () => {
    const allowed = [[0, 1], [1], [1, 2], [2]];
    expect(planStates({ allowed, count: 3, rank: zero })).toEqual([1, 1, 1, 2]);
  });

  it("breaks a tie on the first note with the rank", () => {
    const allowed = [
      [0, 1],
      [0, 1],
    ];
    expect(planStates({ allowed, count: 2, rank: (s) => 1 - s })).toEqual([
      1, 1,
    ]);
  });

  it("lets a note that no state holds stay in the state before it", () => {
    const allowed = [[2], [], [2]];
    expect(planStates({ allowed, count: 3, rank: zero })).toEqual([2, 2, 2]);
  });
});
