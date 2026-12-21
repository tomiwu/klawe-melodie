import { expect, it } from "vitest";
import { noteRow, replay } from "./replay";
import type { Entry, Session } from "./session";

it("steps on recorded renders and sends only inputs on the virtual clock", () => {
  const session: Session = {
    version: 1,
    build: "test",
    model: "fixture",
    mirrored: false,
    imageSize: [320, 240],
    offsetMs: 0,
    entries: [
      {
        seq: 1,
        receivedMs: 5,
        kind: "camera",
        frame: { atMs: 1, hands: [] },
        estimatedTime: false,
      },
      {
        seq: 2,
        receivedMs: 5,
        kind: "midi",
        event: { t: 0, data: [144, 60, 92] },
      },
      { seq: 3, receivedMs: 6, kind: "label", actual: null, onSeq: 2 },
      { seq: 4, receivedMs: 7, kind: "render", t: 6, pads: [] },
      {
        seq: 5,
        receivedMs: 9,
        kind: "midi",
        event: { t: 7, data: [144, 60, 0] },
      },
    ],
  };
  const inputs: number[] = [];
  const shown: Entry[] = [];
  const clock = replay(
    session,
    (e) => inputs.push(e.seq),
    (e) => shown.push(e),
  );
  expect(clock.time()).toBe(0);
  clock.advance(5);
  expect(inputs).toEqual([1, 2]);
  clock.frame();
  expect(clock.time()).toBe(7);
  expect(clock.peek()?.seq).toBe(5);
  clock.frame();
  clock.step();
  expect(inputs).toEqual([1, 2, 5]);
  expect(shown).toEqual(session.entries);
  expect(shown.map(noteRow).filter(Boolean)).toEqual([
    { seq: 2, t: 0, note: 60, type: "noteOn", velocity: 92 },
    { seq: 5, t: 7, note: 60, type: "noteOff", velocity: 0 },
  ]);
});
