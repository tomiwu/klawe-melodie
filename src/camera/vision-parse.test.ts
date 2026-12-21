import { expect, it } from "vitest";
import { finite, isRecord, listOf, unavailable, unit } from "./vision-parse";

it("accepts only plain objects as records", () => {
  expect(isRecord({})).toBe(true);
  expect(isRecord([])).toBe(false);
  expect(isRecord(null)).toBe(false);
  expect(isRecord("x")).toBe(false);
});

it("reads finite numbers and unit numbers", () => {
  expect(finite(2)).toBe(2);
  expect(finite(Number.NaN)).toBeUndefined();
  expect(finite("2")).toBeUndefined();
  expect(unit(0.5)).toBe(0.5);
  expect(unit(1.1)).toBeUndefined();
  expect(unit(-0.1)).toBeUndefined();
  expect(unit(undefined)).toBeUndefined();
});

it("detects an unavailable reply", () => {
  expect(unavailable({ available: false })).toBe(true);
  expect(unavailable({ available: true })).toBe(false);
  expect(unavailable("no")).toBe(false);
});

it("parses lists and rejects bad items or long lists", () => {
  expect(listOf([1, 2], finite, 3)).toEqual([1, 2]);
  expect(listOf([1, "x"], finite, 3)).toBeUndefined();
  expect(listOf([1, 2, 3], finite, 2)).toBeUndefined();
  expect(listOf("no", finite, 2)).toBeUndefined();
});
