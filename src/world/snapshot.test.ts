import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import { detector } from "../tracking/detection";
import { nominal } from "./camera";
import { snapshot } from "./snapshot";

it("keeps all pitches and assigns fingers only within the sensor bounds", () => {
  const detect = detector({ mirrored: true, offsetMs: 0 });
  detect({
    seq: 1,
    receivedMs: 0,
    kind: "camera",
    estimatedTime: false,
    frame: fixtureFrame(0, 3000),
  });
  const tap = (pitch: number, seq: number) =>
    detect({
      kind: "midi",
      seq,
      receivedMs: 1,
      event: { t: 1, data: [144, pitch, 90] },
    });
  expect(tap(36, 2).held[0]).toMatchObject({
    pitch: 36,
    chosen: null,
    reason: "outOfView",
  });
  const output = tap(81, 3);
  const w = snapshot(output);
  expect(w.keys).toHaveLength(61);
  expect(w.visibleKeys).toContain(81);
  expect(w.visibleKeys).not.toContain(36);
  expect(w.visibleKeys).not.toContain(96);
  expect(w.visibleKeyRange).toEqual([w.visibleKeys[0], w.visibleKeys.at(-1)]);
  expect(w.contacts[1]?.target).toBeTruthy();
  expect(
    w.hands.find((h) => h.fused[12]?.y === w.contacts[1]?.target?.y)?.raw[12],
  ).not.toEqual(w.contacts[1]?.target);
  const camera = { ...nominal(), angles: { x: Math.PI, y: 0, z: 0 } };
  expect(snapshot({ ...output, camera }).visibleKeyRange).toBeNull();
  expect(snapshot().contacts).toEqual([]);
});
