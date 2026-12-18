import { test, expect } from "vitest";
import { decode } from "jpeg-js";
import { readFileSync } from "node:fs";
import { driftMonitor, moved } from "./drift";
import { detectKeyboard } from "./detect";
import { fixtureFrame } from "./fixture";
import { keyboardMap } from "../hands3d/retarget";

test("counts only observed notes in a sliding five-note window", () => {
  const note = driftMonitor(),
    frame = fixtureFrame(0, 0),
    map = keyboardMap(null, null);
  expect([84, 65, 84, 65, 84].map((p) => note(p, frame, map))).toEqual([
    false,
    false,
    false,
    false,
    true,
  ]);
  expect(note(65, null, map)).toBe(true);
  expect(note(65, frame, map)).toBe(false);
});

test("distinguishes small motion from a displaced keyboard", () => {
  const d = detectKeyboard(
    decode(readFileSync("test/fixtures/camera/cam-1.jpg")),
  );
  expect(moved(d, { ...d, mid: d.mid - 2 })).toBe(false);
  expect(moved(d, { ...d, mid: d.mid - 20 })).toBe(true);
  expect(moved(d, { ...d, offset: 0.2 })).toBe(true);
  expect(moved(d, { ...d, unit: 8 })).toBe(true);
});
