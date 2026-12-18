import { expect, it } from "vitest";
import { guide, protocols, targetKeys } from "./protocol";
import type { Sample } from "./session";

it("covers both hands, black keys, octave pairs and five exits per side", () => {
  expect(protocols.map((tasks) => tasks.length)).toEqual([50, 6, 50, 10, 20]);
  expect(
    protocols.map((tasks) => tasks.slice(0, 1).flatMap(targetKeys)),
  ).toEqual([[60], [60, 62, 64, 65, 67], [60, 62, 64, 65, 67], [60, 72], []]);
  for (const side of ["R", "L"]) {
    expect(protocols[0]?.filter((t) => t.side === side)).toHaveLength(25);
    expect(
      protocols[4]?.filter((t) => t.side === side && t.kind === "exit"),
    ).toHaveLength(5);
  }
  expect(
    protocols[2]?.filter((t) => t.kind === "shift" && t.pitches.includes(66)),
  ).toHaveLength(10);
});

it("retains a corrected answer, a mark and the original chord IDs", () => {
  const saved: Sample[] = [];
  const run = guide(
    protocols[3] ?? [],
    (s) => saved.push(s),
    () => 25,
  );
  const note = {
    seq: 7,
    type: "noteOn",
    note: 60,
    t: 10,
    velocity: 90,
  } as const;
  run.mark("setup");
  run.receive(note);
  const task = run.task();
  if (!task) throw new Error("Missing pair");
  expect(run.remaining(task)).toEqual([72]);
  run.receive({ ...note, note: 72, seq: 9 });
  expect(run.remaining(task)).toEqual([]);
  run.receive({ ...note, type: "noteOff" });
  expect(run.pressed()).toBe(1);
  expect(run.question()).toBeUndefined();
  run.receive({ ...note, type: "noteOff", note: 72 });
  run.mark("miss");
  run.answer(null);
  expect(run.ready()).toBe(false);
  run.correct();
  run.answer({ side: "L", finger: 2 });
  expect(run.question()?.seq).toBe(9);
  run.answer({ side: "R", finger: 4 });
  expect(run.ready()).toBe(true);
  run.next();
  expect(run.index()).toBe(1);
  expect(run.task()).toMatchObject({ pitch: 62 });
  expect(run.answered()).toBe(0);
  expect(saved).toEqual([
    { kind: "mark", t: 25, text: "setup" },
    { kind: "mark", t: 25, text: "miss", onSeq: 7 },
    { kind: "label", onSeq: 7, actual: null },
    { kind: "label", onSeq: 7, actual: { side: "L", finger: 2 } },
    { kind: "label", onSeq: 9, actual: { side: "R", finger: 4 } },
  ]);
});

it("does not invent labels when a player repeats a trial", () => {
  for (const [i, n] of [1, 5, 5, 2].entries()) {
    const saved: Sample[] = [];
    const run = guide(
      protocols[i] ?? [],
      (s) => saved.push(s),
      () => 10,
    );
    const note = {
      seq: 8,
      type: "noteOn",
      note: 60,
      velocity: 80,
      t: 8,
    } as const;
    run.receive(note);
    run.retry();
    run.answer(null);
    expect(saved).toHaveLength(0);
    for (let j = 0; j < n; j++) {
      expect(run.ready()).toBe(false);
      run.receive({ ...note, seq: 10 + j });
      run.receive({ ...note, type: "noteOff" });
      run.answer(null);
    }
    expect(run.ready()).toBe(true);
  }
});
