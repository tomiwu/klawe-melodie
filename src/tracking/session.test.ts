import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import { readSession, recorder } from "./session";

it("preserves arrival order, empty frames, landmarks and original note bytes", () => {
  let now = 1000;
  const log = recorder(
    {
      build: "test",
      model: "fixture",
      mirrored: false,
      imageSize: [320, 240],
      offsetMs: 12,
    },
    () => now,
  );
  log.start();
  now += 32;
  log.add({
    kind: "camera",
    frame: fixtureFrame(log.time(1020), 0),
    estimatedTime: false,
  });
  log.add({ kind: "midi", event: { t: log.time(1010), data: [146, 60, 0] } });
  now++;
  log.add({
    kind: "camera",
    frame: fixtureFrame(log.time(), 5000),
    estimatedTime: true,
  });
  log.stop();
  log.add({ kind: "mark", t: log.time(), text: "after" });
  expect(log.active()).toBe(false);
  const copy = readSession(JSON.stringify(log.session()));
  expect(copy).toMatchObject({
    version: 2,
    sessionStartMs: 1000,
    sessionEndMs: 1033,
  });
  expect(readSession('{"version":1,"entries":[]}').entries).toEqual([]);
  expect(copy).toEqual(log.session());
  expect(copy.entries).toEqual([
    {
      seq: 1,
      receivedMs: 32,
      kind: "camera",
      frame: fixtureFrame(20, 0),
      estimatedTime: false,
    },
    {
      seq: 2,
      receivedMs: 32,
      kind: "midi",
      event: { t: 10, data: [146, 60, 0] },
    },
    {
      seq: 3,
      receivedMs: 33,
      kind: "camera",
      frame: { atMs: 33, hands: [] },
      estimatedTime: true,
    },
  ]);
  copy.entries.reverse();
  expect(() => readSession(JSON.stringify(copy))).toThrow();
  expect(() => readSession('{"version":1}')).toThrow();
  expect(() => readSession("{}")).toThrow();
});
