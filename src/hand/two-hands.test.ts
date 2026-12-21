import { describe, expect, it } from "vitest";
import { SONGS } from "../../test/support/songs";
import { WHITE_PITCHES } from "./layout";
import { planTwoHands } from "./two-hands";

const pitchesOf = (id: string): number[] =>
  (SONGS.find((song) => song.id === id)?.notes ?? []).map((note) => note.pitch);

describe("two hands in turn", () => {
  it("gives the lower five keys to the left hand and the next five to the right hand", () => {
    const plan = planTwoHands([60, 62, 64, 65, 67, 69, 71, 72, 74, 76]);
    expect(plan.map((step) => step.hand)).toEqual([
      "L",
      "L",
      "L",
      "L",
      "L",
      "R",
      "R",
      "R",
      "R",
      "R",
    ]);
    expect(plan.map((step) => step.finger)).toEqual([
      5, 4, 3, 2, 1, 1, 2, 3, 4, 5,
    ]);
  });

  it("puts the thumbs on the two keys in the middle of the window", () => {
    const [left, right] = planTwoHands([67, 69]);
    expect(left?.thumb).toBe(67);
    expect(right?.thumb).toBe(69);
  });

  it("centres the window on the range of the song", () => {
    const plan = planTwoHands([64, 77]);
    expect(plan.map((step) => step.position)).toEqual([1, 1]);
  });

  it.each(SONGS.map((song) => song.id))(
    "gives every note of %s a hand and a finger, and never moves",
    (id) => {
      const plan = planTwoHands(pitchesOf(id));
      for (const step of plan) {
        expect(["L", "R"]).toContain(step.hand);
        expect(step.finger).toBeGreaterThanOrEqual(1);
        expect(step.finger).toBeLessThanOrEqual(5);
      }
      const positions = new Set(plan.map((step) => step.position));
      const whites = pitchesOf(id).map((pitch) => WHITE_PITCHES.indexOf(pitch));
      const fits = Math.max(...whites) - Math.min(...whites) < 10;
      if (fits) expect(positions.size).toBe(1);
    },
  );

  it("moves both hands with the look-ahead planner when the song is wider than two positions", () => {
    const plan = planTwoHands([60, 62, 84, 83]);
    const positions = plan.map((step) => step.position);
    expect(new Set(positions).size).toBe(2);
    expect(positions[0]).toBe(positions[1]);
    expect(positions[2]).toBe(positions[3]);
    for (const step of plan) expect(step.finger).not.toBeNull();
  });

  it("gives a black key no hand and no finger", () => {
    const [step] = planTwoHands([61]);
    expect(step).toMatchObject({ hand: null, finger: null });
  });

  it("gives an empty plan for no notes", () => {
    expect(planTwoHands([])).toEqual([]);
  });
});
