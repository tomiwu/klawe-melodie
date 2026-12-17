import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeAccess, fakeInput } from "../../test/support/fake-midi";
import { songById } from "../../test/support/songs";
import { createApp } from "../app";
import { createBus } from "../input/bus";
import { pl } from "../i18n/pl";
import { planFingering } from "../hand/fingering";
import { validateRecording } from "../midi/recording";
import { createFingerCheck, type CheckView } from "./finger-check";
import type { HandFrame, TrackedHand } from "./types";

interface Pose {
  t: number;
  hands: { side: "L" | "R"; score: number; tips: [number, number][] }[];
}

interface Fixture {
  offsetMs: number;
  calibrationPresses: { t: number; pitch: number }[];
  wrongNotes: number[];
  poses: Pose[];
}

interface Timed {
  t: number;
  data: number[];
}

const NOTE_ON = 0x90;
const GRID_MS = 100;

const fixture = JSON.parse(
  readFileSync("test/fixtures/camera/cicha-noc-hand.json", "utf8"),
) as Fixture;

function recorded(): Timed[] {
  const result = validateRecording(
    JSON.parse(
      readFileSync("test/fixtures/midi/cicha-noc-correct.json", "utf8"),
    ),
  );
  if (!result.ok) throw new Error(result.error);
  return result.recording.events.map((event) => ({
    t: event.t + fixture.offsetMs,
    data: event.data,
  }));
}

function handsOf(pose: Pose): TrackedHand[] {
  return pose.hands.map((hand) => ({
    side: hand.side,
    score: hand.score,
    tips: hand.tips.map(([x, y]) => ({ x, y })),
  }));
}

type PoseAt = (nowMs: number) => TrackedHand[];

function poseNear(poses: readonly Pose[]): PoseAt {
  return (nowMs) => {
    const pose = poses.find((item) => Math.abs(item.t - nowMs) <= GRID_MS);
    return pose === undefined ? [] : handsOf(pose);
  };
}

async function replay(events: Timed[], poseAt: PoseAt) {
  let now = 0;
  const timers: { at: number; run: () => void; live: boolean }[] = [];
  const views: CheckView[] = [];
  let closed = 0;
  const input = fakeInput();
  const check = createFingerCheck({
    open: () =>
      Promise.resolve({
        detect: (nowMs): HandFrame => ({ atMs: nowMs, hands: poseAt(nowMs) }),
        close: () => {
          closed += 1;
        },
      }),
    clock: { now: () => now },
    schedule: (run, ms) => {
      const timer = { at: now + ms, run, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
    render: (view) => views.push(view),
  });
  const app = createApp({
    requestMidi: () => Promise.resolve(fakeAccess([input], [])),
    storage: { getItem: () => null, setItem: () => undefined },
    songs: [songById("cicha-noc")],
    synth: {
      noteOn: () => undefined,
      noteOff: () => undefined,
      stopAll: () => undefined,
    },
    clock: { now: () => now },
    bus: createBus(),
    render: () => undefined,
    onMidiIn: () => undefined,
    onTarget: () => undefined,
    onNoteIndex: () => undefined,
    onHand: () => undefined,
    check,
    debug: false,
    renderMonitor: () => undefined,
    download: () => undefined,
    fetch: () => Promise.reject(new Error("no network in tests")),
    schedule: () => () => undefined,
  });
  await app.start();
  app.setCameraAvailable(true);
  app.setCameraCheck(true);
  app.dispatch("play");
  await Promise.resolve();
  await Promise.resolve();
  const runTimers = (until: number): void => {
    for (;;) {
      const due = timers
        .filter((timer) => timer.live && timer.at <= until)
        .sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      due.live = false;
      timers.splice(0, timers.length, ...timers.filter((t) => t.live));
      now = Math.max(now, due.at);
      due.run();
    }
  };
  const outcomes: {
    t: number;
    step: string | null;
    feedback: string | null;
    kind: string | null;
  }[] = [];
  for (const event of events) {
    runTimers(event.t);
    now = event.t;
    const seen = views.length;
    input.emit(event.data);
    if (event.data[0] === NOTE_ON) {
      const added = views.slice(seen);
      const shown = added.find((view) => view.feedback !== null);
      outcomes.push({
        t: event.t,
        step: added.find((view) => view.visible)?.message ?? null,
        feedback: shown?.feedback?.text ?? null,
        kind: shown?.feedback?.kind ?? null,
      });
    }
  }
  return { outcomes, views, app, closed: () => closed };
}

function calibrationEvents(): Timed[] {
  return fixture.calibrationPresses.flatMap(({ t, pitch }) => [
    { t, data: [NOTE_ON, pitch, 90] },
    { t: t + 50, data: [0x80, pitch, 0] },
  ]);
}

describe("finger check replay (issue 36)", () => {
  const song = songById("cicha-noc");
  const plan = planFingering(song, "oneHand") ?? [];

  it("calibrates with two presses, then compares each note with the expected finger", async () => {
    const result = await replay(
      [...calibrationEvents(), ...recorded()],
      poseNear(fixture.poses),
    );
    const [low, high, ...notes] = result.outcomes;
    expect(low?.step).toBe(pl.camera.calibrateHigh);
    expect(high?.step).toBeNull();
    expect(notes.length).toBe(song.notes.length);
    notes.forEach((outcome, index) => {
      if (fixture.wrongNotes.includes(index)) {
        expect(outcome.kind).toBe("wrong");
        expect(outcome.feedback).toContain(
          pl.camera.wrong(plan[index]?.finger ?? 0, null),
        );
      } else {
        expect(outcome).toMatchObject({
          kind: "right",
          feedback: pl.camera.right,
        });
      }
    });
  });

  it("does not judge a note when the camera sees no hand", async () => {
    const result = await replay(
      [...calibrationEvents(), ...recorded()],
      (now) => (now < 2000 ? poseNear(fixture.poses)(now) : []),
    );
    const notes = result.outcomes.slice(2);
    expect(notes.every((outcome) => outcome.feedback === null)).toBe(true);
  });

  it("asks for the two keys again when the camera moves, then judges again", async () => {
    const MOVE_AT = 12;
    const DELAY_MS = 3000;
    const shift = { dx: 0.2, dy: -0.12 };
    const ons = recorded().filter((event) => event.data[0] === NOTE_ON);
    const moveT = ons[MOVE_AT]?.t ?? 0;
    const lastMissT = ons[MOVE_AT + 3]?.t ?? 0;
    const late = <T extends { t: number }>(item: T): T =>
      item.t > lastMissT + GRID_MS ? { ...item, t: item.t + DELAY_MS } : item;
    const move = (pose: Pose): Pose =>
      pose.t < moveT
        ? pose
        : {
            ...pose,
            hands: pose.hands.map((hand) => ({
              ...hand,
              tips: hand.tips.map(([x, y]) => [x + shift.dx, y + shift.dy]),
            })),
          };
    const [first, second] = fixture.calibrationPresses;
    if (first === undefined || second === undefined) throw new Error("fixture");
    const again = [first, second].map((press, index) => ({
      pitch: press.pitch,
      t: lastMissT + 1000 + index * 500,
      pose: fixture.poses[index],
    }));
    const againEvents = again.flatMap(({ t, pitch }) => [
      { t, data: [NOTE_ON, pitch, 90] },
      { t: t + 50, data: [0x80, pitch, 0] },
    ]);
    const againPoses = again.flatMap(({ t, pose }) =>
      pose === undefined ? [] : [move({ ...pose, t: Math.max(t, moveT) })],
    );
    const songPoses = fixture.poses.slice(2).map(late).map(move);
    const events = [...recorded().map(late), ...againEvents].sort(
      (a, b) => a.t - b.t,
    );
    const result = await replay(
      [...calibrationEvents(), ...events],
      poseNear([...fixture.poses.slice(0, 2), ...songPoses, ...againPoses]),
    );
    const notes = result.outcomes.slice(2);
    const kinds = notes.map((outcome) => outcome.kind);
    const asked = notes.findIndex(
      (outcome) => outcome.step === pl.camera.calibrateLow,
    );
    expect(asked).toBe(MOVE_AT + 3);
    const recalibration = MOVE_AT + 4;
    expect(notes[recalibration]?.step).toBe(pl.camera.calibrateHigh);
    expect(notes[recalibration + 1]?.step).toBeNull();
    const after = kinds.slice(recalibration + 2);
    expect(after.length).toBe(ons.length - MOVE_AT - 4);
    after.forEach((kind, index) => {
      const songIndex = MOVE_AT + 4 + index;
      const wrong = fixture.wrongNotes.includes(songIndex);
      expect(kind).toBe(wrong ? "wrong" : "right");
    });
  });

  it("stops the camera when the game ends", async () => {
    const result = await replay([], () => []);
    result.app.dispatch("finish");
    expect(result.closed()).toBe(1);
  });
});
