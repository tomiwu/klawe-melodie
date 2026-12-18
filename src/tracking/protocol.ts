import type { Side } from "../camera/types";
import type { Id, Sample } from "./session";
import type { noteRow } from "./replay";

const sides = ["R", "L"] as const;
const fingers = [1, 2, 3, 4, 5] as const;
const keys = [60, 62, 64, 65, 67];
const shifted = [67, 69, 71, 72, 74];
export type Task =
  | { kind: "tap"; side: Side; finger: Id["finger"]; pitch: number }
  | { kind: "hold"; side: Side }
  | { kind: "shift"; side: Side; pitches: number[] }
  | { kind: "pair"; side: Side; pitch: number }
  | { kind: "exit" | "return"; side: Side };

function shifts(i: number): Task[] {
  const side = i < 5 ? "R" : "L";
  return [keys, shifted, keys, [61], [66]].map((pitches) => ({
    kind: "shift",
    side,
    pitches,
  }));
}

export const protocols: Task[][] = [
  sides.flatMap((side) =>
    fingers.flatMap((finger) =>
      keys.map((pitch) => ({ kind: "tap" as const, side, finger, pitch })),
    ),
  ),
  sides.flatMap((side) =>
    Array.from({ length: 3 }, (): Task => ({ kind: "hold", side })),
  ),
  Array.from({ length: 10 }, (_, i) => shifts(i)).flat(),
  sides.flatMap((side) =>
    keys.map((pitch) => ({ kind: "pair" as const, side, pitch })),
  ),
  sides.flatMap((side) =>
    fingers.flatMap((): Task[] => [
      { kind: "exit", side },
      { kind: "return", side },
    ]),
  ),
];

type Note = NonNullable<ReturnType<typeof noteRow>>;
export function targetKeys(task: Task) {
  switch (task.kind) {
    case "tap":
      return [task.pitch];
    case "hold":
      return keys;
    case "pair":
      return [task.pitch, task.pitch + 12];
    case "shift":
      return task.pitches;
    default:
      return [];
  }
}

export function guide(
  tasks: Task[],
  write: (sample: Sample) => void,
  now: () => number,
) {
  let index = 0;
  const queue: Note[] = [];
  const down = new Set<number>();
  let answered = 0;
  let last: Note | undefined;
  function question() {
    if (down.size) return;
    return queue[answered];
  }
  function receive(note: Note) {
    if (note.type === "noteOff") {
      down.delete(note.note);
      return;
    }
    last = note;
    down.add(note.note);
    queue.push(note);
  }
  function next() {
    queue.length = answered = 0;
    index++;
  }
  function answer(actual: Id | null) {
    const note = question();
    if (!note) return;
    write({ kind: "label", onSeq: note.seq, actual });
    answered++;
  }
  function retry() {
    queue.length = answered = 0;
    down.clear();
  }
  function mark(text: string) {
    const onSeq = question()?.seq ?? last?.seq;
    write(
      onSeq === undefined
        ? { kind: "mark", text, t: now() }
        : { kind: "mark", text, t: now(), onSeq },
    );
  }
  function ready() {
    const task = tasks[index];
    if (!task || answered < queue.length) return false;
    return answered >= targetKeys(task).length;
  }
  function correct() {
    answered = Math.max(0, answered - 1);
  }
  return {
    receive,
    answer,
    question,
    mark,
    ready,
    correct,
    retry,
    next,
    index: () => index,
    task: () => tasks[index],
    answered: () => answered,
    pressed: () => down.size,
    remaining: (task: Task) =>
      targetKeys(task).filter((pitch) => !queue.some((n) => n.note === pitch)),
  };
}
