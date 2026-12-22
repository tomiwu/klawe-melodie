import { midiToNoteEvent } from "../input/bus";
import { detector } from "../tracking/detection";
import { defaults, presentation } from "../tracking/display";
import { replay, type Arrival } from "../tracking/replay";
import { alignment, type Output, type Session } from "../tracking/session";

export type Press = (pitch: number, on: boolean) => void;

export type ReplayOptions = {
  createDetector?: (session: Session) => (entry: Arrival) => Output;
};

export function createReplay3d(press: Press, options: ReplayOptions = {}) {
  const down = new Set<number>();
  let cursor: ReturnType<typeof replay> | undefined;
  let latest: Output | undefined;
  let clock = 0;
  function mark(entry: Arrival) {
    if (entry.kind === "reset") release();
    if (entry.kind !== "midi") return;
    const note = midiToNoteEvent(entry.event.data);
    if (!note) return;
    const on = note.type === "noteOn";
    if (on) down.add(note.note);
    else down.delete(note.note);
    press(note.note, on);
  }
  function release() {
    for (const pitch of down) press(pitch, false);
    down.clear();
  }
  function stop() {
    release();
    cursor = undefined;
    latest = undefined;
    clock = 0;
  }
  function start(session: Session) {
    stop();
    const frames = presentation();
    let controls = session.controls ?? defaults;
    const detect =
      options.createDetector?.(session) ?? detector(alignment(session));
    cursor = replay(
      session,
      (entry) => {
        if (entry.kind === "reset") frames.clear();
        frames.push(detect(entry), entry.kind === "camera");
        latest = frames.read(controls);
        mark(entry);
      },
      (entry) => {
        if (entry.kind !== "controls") return;
        controls = entry.value;
        latest = frames.read(controls);
      },
    );
  }
  function advance(untilMs: number) {
    clock = untilMs;
    cursor?.advance(untilMs);
    return latest;
  }
  return {
    start,
    advance,
    stop,
    output: () => latest,
    time: () => (cursor ? clock : (latest?.t ?? 0)),
    active: () => cursor !== undefined,
  };
}
