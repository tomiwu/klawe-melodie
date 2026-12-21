import { expect, it } from "vitest";
import { scanWanted, type ScanState } from "./scan-policy";

const idle: ScanState = {
  setup: false,
  confirm: false,
  free: false,
  fast: true,
  ready: true,
  browserOnly: false,
  registered: false,
};

it("scans in fast latency mode until the keyboard is registered", () => {
  expect(scanWanted(idle)).toBe(true);
  expect(scanWanted({ ...idle, ready: false })).toBe(true);
  expect(scanWanted({ ...idle, registered: true })).toBe(false);
});

it("scans again in fast latency mode on setup, confirm and free lab", () => {
  const locked = { ...idle, registered: true };
  expect(scanWanted({ ...locked, setup: true })).toBe(true);
  expect(scanWanted({ ...locked, confirm: true })).toBe(true);
  expect(scanWanted({ ...locked, free: true })).toBe(true);
});

it("keeps the normal mode rules", () => {
  const normal = { ...idle, fast: false };
  expect(scanWanted(normal)).toBe(true);
  expect(scanWanted({ ...normal, browserOnly: true })).toBe(false);
  expect(scanWanted({ ...normal, registered: true })).toBe(false);
  expect(scanWanted({ ...normal, ready: false, registered: true })).toBe(true);
});
