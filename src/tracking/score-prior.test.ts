import { expect, it } from "vitest";
import { PRIOR_BONUS, expectedFrom, priorBonus } from "./score-prior";

const R2 = { side: "R", finger: 2 } as const;
const REACH = 0.65;

it("adds a bounded bonus for the expected finger within reach", () => {
  const prior = [{ pitch: 60, side: "R", finger: 2 }] as const;
  const bonus = priorBonus(prior, 60, R2, 0.2, REACH);
  expect(bonus).toBe(PRIOR_BONUS);
  expect(bonus).toBeLessThanOrEqual(0.05);
});

it("adds nothing out of reach, for another pitch or finger, or with no prior", () => {
  const prior = [{ pitch: 60, side: "R", finger: 2 }] as const;
  expect(priorBonus(prior, 60, R2, REACH + 0.01, REACH)).toBe(0);
  expect(priorBonus(prior, 62, R2, 0.1, REACH)).toBe(0);
  expect(priorBonus(prior, 60, { side: "R", finger: 3 }, 0.1, REACH)).toBe(0);
  expect(priorBonus(prior, 60, { side: "L", finger: 2 }, 0.1, REACH)).toBe(0);
  expect(priorBonus(undefined, 60, R2, 0.1, REACH)).toBe(0);
  expect(priorBonus([], 60, R2, 0.1, REACH)).toBe(0);
});

it("needs a finger to give a bonus and accepts an open side", () => {
  expect(priorBonus([{ pitch: 60 }], 60, R2, 0.1, REACH)).toBe(0);
  expect(priorBonus([{ pitch: 60, finger: 2 }], 60, R2, 0.1, REACH)).toBe(
    PRIOR_BONUS,
  );
});

it("builds an expectation from a teacher cue", () => {
  expect(expectedFrom({ pitch: 60, hand: "R", finger: 2 })).toEqual({
    pitch: 60,
    side: "R",
    finger: 2,
  });
  expect(expectedFrom({ pitch: 60, hand: null, finger: null })).toEqual({
    pitch: 60,
  });
  expect(expectedFrom({ pitch: 60, hand: "L", finger: 9 })).toEqual({
    pitch: 60,
    side: "L",
  });
});
