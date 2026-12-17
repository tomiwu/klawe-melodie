import { test, expect } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import { keyboardMap } from "./retarget";
import { presses, selectFinger } from "./press";

test("the nearest finger overrides the cue until note off", () => {
  const map = keyboardMap(null, null);
  const frame = fixtureFrame(0, 0);
  const expected = { hand: "R", finger: 3 } as const;
  const down = presses();
  down.press(65, selectFinger(65, expected, frame, map));
  expect(down.current("L")).toEqual({ finger: 3, x: 3.5 });
  down.release(65);
  expect(down.current("L")).toBeNull();
  expect(selectFinger(84, expected, frame, map)).toEqual({
    side: "R",
    finger: 3,
  });
  expect(selectFinger(60, { hand: "L", finger: 5 }, null, map)).toEqual({
    side: "L",
    finger: 5,
  });
  expect(selectFinger(61, expected, frame, map)).toBeNull();
  expect(selectFinger(65, null, frame, map)).toBeNull();
});
