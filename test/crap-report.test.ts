import { describe, expect, it } from "vitest";
import { checkReport, extractJson } from "../scripts/crap-report";

function report(entries: object[]): string {
  return JSON.stringify({ tool: "crap4ts", entries }, null, 2);
}

const GOOD = {
  name: "f",
  module: "a.b",
  complexity: 2,
  coverage: 100,
  crap: 2,
};
const BAD = { name: "g", module: "a.b", complexity: 9, coverage: 50, crap: 6 };

describe("extractJson", () => {
  it("skips the test runner output before the JSON", () => {
    const text = `RUN v5\n Tests 1 passed\n${report([GOOD])}\n`;
    expect(extractJson(text)).toBe(report([GOOD]));
  });

  it("returns an empty string when there is no JSON", () => {
    expect(extractJson("no json here")).toBe("");
  });
});

describe("checkReport", () => {
  it("passes when every unit is below the limit", () => {
    const result = checkReport(report([GOOD]), 6);
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual(["a.b f complexity=2 coverage=100% crap=2"]);
  });

  it("fails when a unit has CRAP at the limit", () => {
    const result = checkReport(report([GOOD, BAD]), 6);
    expect(result.ok).toBe(false);
    expect(result.lines).toHaveLength(3);
    expect(result.lines.at(-1)).toContain("a.b g");
  });

  it("fails when no unit is analysed", () => {
    const result = checkReport(report([]), 6);
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("0 units");
  });

  it("fails when the limit is not a number", () => {
    const result = checkReport(report([BAD]), Number.NaN);
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain("limit");
  });

  it("fails when the report is not valid JSON", () => {
    const result = checkReport("", 6);
    expect(result.ok).toBe(false);
  });
});
