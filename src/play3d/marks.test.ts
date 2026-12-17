import { describe, expect, it } from "vitest";
import { BADGE_MARGIN, BADGE_MAX, badgeSize, layoutMarks } from "./marks";

describe("badge size", () => {
  it("fits inside a narrow bar and stops at the maximum", () => {
    expect(badgeSize(0.5)).toBeLessThan(0.5);
    expect(badgeSize(5)).toBe(BADGE_MAX);
  });
});

describe("bar marks", () => {
  it("keeps the label in the middle when there is no finger number", () => {
    const marks = layoutMarks(3, 0.8, false);
    expect(marks.badgeVisible).toBe(false);
    expect(marks.labelVisible).toBe(true);
    expect(marks.labelZ).toBe(0);
  });

  it("puts the badge at the front end, inside the bar", () => {
    const marks = layoutMarks(3, 0.8, true);
    expect(marks.badgeVisible).toBe(true);
    expect(marks.badgeZ + marks.badgeSize / 2 + BADGE_MARGIN).toBeCloseTo(1.5);
    expect(marks.badgeZ - marks.badgeSize / 2).toBeGreaterThan(-1.5);
  });

  it("moves the label back so that it does not touch the badge", () => {
    const marks = layoutMarks(3, 0.8, true);
    const labelFront = marks.labelZ + 0.4;
    const badgeBack = marks.badgeZ - marks.badgeSize / 2;
    expect(labelFront).toBeLessThanOrEqual(badgeBack);
  });

  it("hides the badge when the bar is too short, and the label when it does not fit", () => {
    const short = layoutMarks(0.5, 0.8, true);
    expect(short.badgeVisible).toBe(false);
    expect(short.labelVisible).toBe(false);
    const medium = layoutMarks(1.1, 0.8, true);
    expect(medium.badgeVisible).toBe(true);
    expect(medium.labelVisible).toBe(false);
    expect(layoutMarks(1.1, 0.8, false).labelVisible).toBe(true);
  });
});
