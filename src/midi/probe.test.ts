import { describe, expect, it } from "vitest";
import {
  IDLE,
  answer,
  hear,
  pulseAt,
  startProbe,
  stopProbe,
  tick,
  type ProbeState,
  type ProbeStep,
} from "./probe";

const on = (channel: number) => ({ type: "noteOn", channel });
const off = (channel: number) => ({ type: "noteOff", channel });

describe("pulseAt", () => {
  it("has not started before time 0", () => {
    expect(pulseAt(-1, 1000, 400, 3)).toEqual({
      started: 0,
      sounding: false,
      done: false,
    });
  });

  it("sounds during the note and rests after it", () => {
    expect(pulseAt(0, 1000, 400, 3)).toMatchObject({
      started: 1,
      sounding: true,
    });
    expect(pulseAt(399, 1000, 400, 3)).toMatchObject({
      started: 1,
      sounding: true,
    });
    expect(pulseAt(400, 1000, 400, 3)).toMatchObject({
      started: 1,
      sounding: false,
    });
  });

  it("starts the next pulse at the period", () => {
    expect(pulseAt(1000, 1000, 400, 3)).toMatchObject({
      started: 2,
      sounding: true,
    });
  });

  it("is done after the last period", () => {
    expect(pulseAt(2999, 1000, 400, 3).done).toBe(false);
    expect(pulseAt(3000, 1000, 400, 3)).toEqual({
      started: 3,
      sounding: false,
      done: true,
    });
  });
});

describe("startProbe", () => {
  it("plays channel 1 at once", () => {
    expect(startProbe(100)).toEqual({
      state: { kind: "playing", channel: 1, sounding: true, since: 100 },
      effects: [on(1)],
    });
  });
});

describe("tick while playing", () => {
  const begin = startProbe(0).state;

  it("changes nothing before 400 ms", () => {
    expect(tick(begin, 399)).toEqual({ state: begin, effects: [] });
  });

  it("stops the note at 400 ms", () => {
    const step = tick(begin, 400);
    expect(step.effects).toEqual([off(1)]);
    expect(step.state).toMatchObject({ channel: 1, sounding: false });
  });

  it("goes to channel 2 at 1000 ms", () => {
    const quiet = tick(begin, 400).state;
    const step = tick(quiet, 1000);
    expect(step.effects).toEqual([on(2)]);
    expect(step.state).toMatchObject({ channel: 2, sounding: true });
  });

  it("stops a still sounding note before the next channel", () => {
    expect(tick(begin, 1000).effects).toEqual([off(1), on(2)]);
  });

  it("stops a note that started and ended inside one late tick", () => {
    const first = tick(begin, 1500);
    expect(first.effects).toEqual([off(1), on(2), off(2)]);
    expect(first.state).toMatchObject({ channel: 2, sounding: false });
    expect(tick(first.state, 1510).effects).toEqual([]);
  });

  it("reaches channel 16 and then restarts", () => {
    const at16 = tick(begin, 15_000).state;
    expect(at16).toMatchObject({ kind: "playing", channel: 16 });
    const step = tick(at16, 16_000);
    expect(step.state).toEqual({ kind: "restart" });
    expect(step.effects).toEqual([off(16)]);
  });

  it("sends no effect when the restart finds a silent port", () => {
    const quiet = tick(tick(begin, 15_000).state, 15_400).state;
    expect(tick(quiet, 16_000)).toEqual({
      state: { kind: "restart" },
      effects: [],
    });
  });
});

describe("hear", () => {
  const playing = startProbe(0).state;

  it("stops the sounding note and starts the confirmation", () => {
    expect(hear(playing, 200)).toEqual({
      state: {
        kind: "heard",
        channel: 1,
        sent: 0,
        sounding: false,
        since: 200,
      },
      effects: [off(1)],
    });
  });

  it("sends no Note Off when the note is already silent", () => {
    const quiet = tick(playing, 500).state;
    expect(hear(quiet, 600).effects).toEqual([]);
  });

  it("ignores the click in other states", () => {
    expect(hear(IDLE, 0)).toEqual({ state: IDLE, effects: [] });
  });
});

describe("tick while heard", () => {
  const heard = hear(tick(startProbe(0).state, 2000).state, 2100).state;

  it("is silent during the gap", () => {
    expect(tick(heard, 2400)).toEqual({ state: heard, effects: [] });
  });

  it("plays three notes on the heard channel, then waits for the answer", () => {
    const sent: unknown[] = [];
    let state: ProbeState = heard;
    for (let time = 2100; time <= 4600; time += 50) {
      const step: ProbeStep = tick(state, time);
      sent.push(...step.effects);
      state = step.state;
    }
    expect(sent).toEqual([on(3), off(3), on(3), off(3), on(3), off(3)]);
    expect(state).toEqual({ kind: "confirming", channel: 3 });
  });

  it("closes a note that a late tick starts and ends at once", () => {
    const late = tick(heard, 4300);
    expect(late.effects).toEqual([on(3), off(3)]);
    expect(late.state).toEqual({ kind: "confirming", channel: 3 });
  });
});

describe("answer", () => {
  const confirming: ProbeState = { kind: "confirming", channel: 5 };

  it("saves the channel on yes", () => {
    expect(answer(confirming, true)).toEqual({
      state: { kind: "saved", channel: 5 },
      effects: [],
    });
  });

  it("restarts on no", () => {
    expect(answer(confirming, false)).toEqual({
      state: { kind: "restart" },
      effects: [],
    });
  });

  it("ignores answers in other states", () => {
    expect(answer(IDLE, true)).toEqual({ state: IDLE, effects: [] });
  });
});

describe("restart and stop", () => {
  it("tick in restart begins again at channel 1", () => {
    expect(tick({ kind: "restart" }, 7000)).toEqual(startProbe(7000));
  });

  it("tick in idle, confirming and saved changes nothing", () => {
    const states: ProbeState[] = [
      IDLE,
      { kind: "confirming", channel: 2 },
      { kind: "saved", channel: 2 },
    ];
    for (const state of states) {
      expect(tick(state, 1)).toEqual({ state, effects: [] });
    }
  });

  it("stop ends a sounding note and goes idle", () => {
    expect(stopProbe(startProbe(0).state)).toEqual({
      state: IDLE,
      effects: [off(1)],
    });
  });

  it("stop in a silent state only goes idle", () => {
    expect(stopProbe({ kind: "saved", channel: 4 })).toEqual({
      state: IDLE,
      effects: [],
    });
  });

  it("stop while a confirmation note sounds ends it", () => {
    const heard = hear(startProbe(0).state, 0).state;
    const sounding = tick(heard, 400).state;
    expect(stopProbe(sounding).effects).toEqual([off(1)]);
  });
});
