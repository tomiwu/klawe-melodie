import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { Input, Output, Session } from "../tracking/session";
import { createReplay3d } from "./replay3d";

function session(inputs: Input[]): Session {
  return {
    build: "test",
    model: "fixture",
    version: 1,
    mirrored: true,
    imageSize: [320, 240],
    offsetMs: 0,
    entries: inputs.map((e, i) => ({ ...e, seq: i + 1, receivedMs: 10 * i })),
  };
}

const camera: Input = {
  kind: "camera",
  frame: fixtureFrame(0, 3000),
  estimatedTime: false,
};
const midi = (data: number[], t: number): Input => ({
  kind: "midi",
  event: { t, data },
});

it("does nothing before it starts", () => {
  const log: string[] = [];
  const driver = createReplay3d((p, on) =>
    log.push(`${String(p)} ${String(on)}`),
  );
  expect(driver.active()).toBe(false);
  expect(driver.advance(100)).toBeUndefined();
  expect(log).toEqual([]);
});

it("detects each input and marks the piano keys", () => {
  const log: string[] = [];
  const driver = createReplay3d((p, on) =>
    log.push(`${String(p)} ${String(on)}`),
  );
  driver.start(
    session([
      camera,
      midi([144, 77, 90], 10),
      midi([176, 7, 1], 15),
      midi([128, 77, 0], 20),
    ]),
  );
  expect(driver.active()).toBe(true);
  expect(driver.advance(10)?.held[0]?.pitch).toBe(77);
  expect(driver.output()?.hands.length).toBeGreaterThan(0);
  expect(log).toEqual(["77 true"]);
  expect(driver.advance(100)?.held).toEqual([]);
  expect(log).toEqual(["77 true", "77 false"]);
});

it("releases held keys when it stops", () => {
  const log: string[] = [];
  const driver = createReplay3d((p, on) =>
    log.push(`${String(p)} ${String(on)}`),
  );
  driver.start(session([camera, midi([144, 60, 90], 10)]));
  driver.advance(100);
  driver.stop();
  expect(log).toEqual(["60 true", "60 false"]);
  expect(driver.active()).toBe(false);
  expect(driver.output()).toBeUndefined();
});

it("restarts from the first entry and clears old keys", () => {
  const log: string[] = [];
  const driver = createReplay3d((p, on) =>
    log.push(`${String(p)} ${String(on)}`),
  );
  const data = session([camera, midi([144, 60, 90], 10)]);
  driver.start(data);
  driver.advance(100);
  driver.start(data);
  expect(driver.output()).toBeUndefined();
  expect(log).toEqual(["60 true", "60 false"]);
});

it("uses an injected detector factory", () => {
  const seen: string[] = [];
  const output: Output = {
    t: 7,
    hands: [],
    held: [],
    changes: [],
    calibration: null,
    drift: false,
  };
  const driver = createReplay3d(() => undefined, {
    createDetector: (given) => (entry) => {
      seen.push(`${given.build} ${entry.kind}`);
      return output;
    },
  });
  driver.start(session([camera]));
  expect(driver.advance(100)).toBe(output);
  expect(seen).toEqual(["test camera"]);
});
