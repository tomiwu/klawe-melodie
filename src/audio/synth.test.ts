import { describe, expect, it } from "vitest";
import {
  createLazySynth,
  createSynthSink,
  createWebAudioSynth,
  frequencyOf,
  type AudioContextLike,
  type Synth,
} from "./synth";

interface Call {
  type: "noteOn" | "noteOff" | "stopAll";
  pitch?: number;
  delayMs?: number;
}

function fakeSynth(): { synth: Synth; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    synth: {
      noteOn: (pitch, delayMs) =>
        calls.push({ type: "noteOn", pitch, delayMs }),
      noteOff: (pitch, delayMs) =>
        calls.push({ type: "noteOff", pitch, delayMs }),
      stopAll: () => calls.push({ type: "stopAll" }),
    },
  };
}

describe("createSynthSink", () => {
  const setup = () => {
    const { synth, calls } = fakeSynth();
    const sink = createSynthSink(synth, { now: () => 1000 });
    return { sink, calls };
  };

  it("plays a Note On after the delay to its timestamp", () => {
    const { sink, calls } = setup();
    sink.send([0x93, 60, 90], 1040);
    expect(calls).toEqual([{ type: "noteOn", pitch: 60, delayMs: 40 }]);
  });

  it("plays at once when the timestamp is in the past or missing", () => {
    const { sink, calls } = setup();
    sink.send([0x90, 60, 90], 900);
    sink.send([0x90, 62, 90]);
    expect(calls.map((call) => call.delayMs)).toEqual([0, 0]);
  });

  it("ends a note with Note Off", () => {
    const { sink, calls } = setup();
    sink.send([0x80, 60, 0], 1100);
    expect(calls).toEqual([{ type: "noteOff", pitch: 60, delayMs: 100 }]);
  });

  it("treats Note On with velocity 0 as Note Off", () => {
    const { sink, calls } = setup();
    sink.send([0x90, 60, 0], 1000);
    expect(calls).toEqual([{ type: "noteOff", pitch: 60, delayMs: 0 }]);
  });

  it("stops every voice on All Notes Off", () => {
    const { sink, calls } = setup();
    sink.send([0xb0, 123, 0], 1500);
    expect(calls).toEqual([{ type: "stopAll" }]);
  });

  it("ignores Program Change and other controllers", () => {
    const { sink, calls } = setup();
    sink.send([0xc0, 8]);
    sink.send([0xb0, 7, 100]);
    sink.send([]);
    expect(calls).toEqual([]);
  });
});

describe("frequencyOf", () => {
  it("is 440 Hz for A4 and 261.63 Hz for middle C", () => {
    expect(frequencyOf(69)).toBe(440);
    expect(frequencyOf(60)).toBeCloseTo(261.63, 2);
    expect(frequencyOf(81)).toBeCloseTo(880, 5);
  });
});

describe("createLazySynth", () => {
  it("makes the synth at the first Note On only", () => {
    let made = 0;
    const { synth, calls } = fakeSynth();
    const lazy = createLazySynth(() => {
      made += 1;
      return synth;
    });
    lazy.stopAll();
    lazy.noteOff(60, 0);
    expect(made).toBe(0);
    lazy.noteOn(60, 10);
    lazy.noteOff(60, 20);
    lazy.noteOn(62, 0);
    expect(made).toBe(1);
    expect(calls.map((call) => call.type)).toEqual([
      "noteOn",
      "noteOff",
      "noteOn",
    ]);
  });

  it("forwards stopAll once the synth exists", () => {
    const { synth, calls } = fakeSynth();
    const lazy = createLazySynth(() => synth);
    lazy.noteOn(60, 0);
    lazy.stopAll();
    expect(calls.at(-1)).toEqual({ type: "stopAll" });
  });
});

// A Web Audio context that records the calls.
function fakeContext() {
  const log: string[] = [];
  const oscillators: { type: string; frequency: { value: number } }[] = [];
  const context: AudioContextLike = {
    currentTime: 2,
    destination: { id: "destination" },
    resume: () => {
      log.push("resume");
      return Promise.resolve();
    },
    createGain: () => ({
      gain: {
        setValueAtTime: (value, time) =>
          log.push(`gain ${String(value)}@${String(time)}`),
        linearRampToValueAtTime: (value, time) =>
          log.push(`ramp ${String(value)}@${String(time)}`),
      },
      connect: () => log.push("gain.connect"),
      disconnect: () => log.push("gain.disconnect"),
    }),
    createOscillator: () => {
      const oscillator = {
        type: "sine",
        frequency: { value: 0 },
        connect: () => log.push("osc.connect"),
        disconnect: () => log.push("osc.disconnect"),
        start: (time: number) => log.push(`start@${String(time)}`),
        stop: (time?: number) => log.push(`stop@${String(time)}`),
      };
      oscillators.push(oscillator);
      return oscillator;
    },
  };
  return { context, log, oscillators };
}

describe("createWebAudioSynth", () => {
  it("resumes the context and plays a triangle wave at the pitch", () => {
    const { context, log, oscillators } = fakeContext();
    const synth = createWebAudioSynth(context);
    synth.noteOn(69, 500);
    expect(log[0]).toBe("resume");
    expect(oscillators[0]?.type).toBe("triangle");
    expect(oscillators[0]?.frequency.value).toBe(440);
    expect(log).toContain("start@2.5");
    expect(log).toContain("gain 0@2.5");
  });

  it("fades out a note at the time of Note Off", () => {
    const { context, log } = fakeContext();
    const synth = createWebAudioSynth(context);
    synth.noteOn(60, 0);
    log.length = 0;
    synth.noteOff(60, 1000);
    expect(log).toContain("ramp 0@3.03");
    expect(log).toContain("stop@3.03");
  });

  it("ignores Note Off for a note that does not sound", () => {
    const { context, log } = fakeContext();
    const synth = createWebAudioSynth(context);
    log.length = 0;
    synth.noteOff(60, 0);
    expect(log).toEqual([]);
  });

  it("stops and frees every voice", () => {
    const { context, log } = fakeContext();
    const synth = createWebAudioSynth(context);
    synth.noteOn(60, 0);
    synth.noteOn(62, 0);
    log.length = 0;
    synth.stopAll();
    expect(log.filter((line) => line === "stop@undefined")).toHaveLength(2);
    expect(log.filter((line) => line === "osc.disconnect")).toHaveLength(2);
    log.length = 0;
    synth.stopAll();
    expect(log).toEqual([]);
  });

  it("restarts a note that sounds again before its Note Off", () => {
    const { context, log } = fakeContext();
    const synth = createWebAudioSynth(context);
    synth.noteOn(60, 0);
    log.length = 0;
    synth.noteOn(60, 0);
    expect(log.filter((line) => line === "stop@undefined")).toHaveLength(1);
  });
});
