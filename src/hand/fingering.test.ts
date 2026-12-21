import { describe, expect, it } from "vitest";
import { songById } from "../../test/support/songs";
import type { Song } from "../songs/types";
import { planFingering } from "./fingering";

const cicha = songById("cicha-noc");

describe("plan the fingering of a song", () => {
  it("gives no plan without fingers", () => {
    expect(planFingering(cicha, "none")).toBeNull();
  });

  it("plans one hand with the look-ahead rule", () => {
    const plan = planFingering(cicha, "oneHand") ?? [];
    expect(plan).toHaveLength(cicha.notes.length);
    expect(plan.every((step) => step.hand === null)).toBe(true);
  });

  it("plans two hands in turn", () => {
    const plan = planFingering(cicha, "twoHands") ?? [];
    expect(plan.every((step) => step.hand !== null)).toBe(true);
  });

  it("uses the override of the song instead of the planner", () => {
    const song: Song = {
      ...cicha,
      notes: [
        { pitch: 67, start: 0, length: 1 },
        { pitch: 64, start: 1, length: 1 },
        { pitch: 61, start: 2, length: 1 },
      ],
      fingering: [
        { hand: "R", finger: 4 },
        { hand: "L", finger: 2 },
        { hand: "L", finger: 3 },
      ],
    };
    for (const method of ["oneHand", "twoHands"] as const) {
      const plan = planFingering(song, method) ?? [];
      expect(plan.map((step) => [step.hand, step.finger])).toEqual([
        ["R", 4],
        ["L", 2],
        ["L", 3],
      ]);
      expect(plan.map((step) => step.thumb)).toEqual([62, 65, 61]);
    }
  });
});
