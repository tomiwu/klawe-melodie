import { describe, expect, it } from "vitest";
import { createProbeRunner } from "./probe-runner";
import type { ProbeEffect, ProbeState } from "./probe";

function setup() {
  let time = 0;
  const sent: ProbeEffect[] = [];
  const states: ProbeState[] = [];
  const saved: number[] = [];
  const runner = createProbeRunner({
    clock: { now: () => time },
    send: (effect) => sent.push(effect),
    onChange: (state) => states.push(state),
    onSaved: (channel) => saved.push(channel),
  });
  return {
    runner,
    sent,
    states,
    saved,
    // Tick every 50 ms, as the browser timer does.
    advance: (ms: number) => {
      for (let spent = 0; spent < ms; spent += 50) {
        time += 50;
        runner.tick();
      }
    },
  };
}

describe("probe runner", () => {
  it("starts idle", () => {
    expect(setup().runner.state()).toEqual({ kind: "idle" });
  });

  it("starts at channel 1 and sends the effect", () => {
    const { runner, sent } = setup();
    runner.start();
    expect(runner.state()).toMatchObject({ kind: "playing", channel: 1 });
    expect(sent).toEqual([{ type: "noteOn", channel: 1 }]);
  });

  it("walks to the heard channel, confirms and saves", () => {
    const { runner, sent, saved, advance } = setup();
    runner.start();
    advance(2000);
    runner.hear();
    advance(400 + 3 * 600);
    expect(runner.state()).toEqual({ kind: "confirming", channel: 3 });
    runner.answer(true);
    expect(runner.state()).toEqual({ kind: "saved", channel: 3 });
    expect(saved).toEqual([3]);
    expect(
      sent.filter((e) => e.type === "noteOn").map((e) => e.channel),
    ).toEqual([1, 2, 3, 3, 3, 3]);
  });

  it("starts again after No", () => {
    const { runner, saved, advance } = setup();
    runner.start();
    runner.hear();
    advance(2200);
    runner.answer(false);
    expect(runner.state()).toEqual({ kind: "restart" });
    advance(10);
    expect(runner.state()).toMatchObject({ kind: "playing", channel: 1 });
    expect(saved).toEqual([]);
  });

  it("stops and goes idle", () => {
    const { runner, sent } = setup();
    runner.start();
    runner.stop();
    expect(runner.state()).toEqual({ kind: "idle" });
    expect(sent).toEqual([
      { type: "noteOn", channel: 1 },
      { type: "noteOff", channel: 1 },
    ]);
  });

  it("reports every state change", () => {
    const { runner, states } = setup();
    runner.start();
    runner.stop();
    expect(states.map((s) => s.kind)).toEqual(["playing", "idle"]);
  });
});
