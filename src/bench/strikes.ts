import type { Joint } from "../camera/types";
import { parseMessage } from "../midi/parse.ts";
import type { Entry, Hand, Id } from "../tracking/session";
import { board, pitchMm, toWorld } from "../world/keys.ts";
import type { Frame } from "./motion";
import { percentiles } from "./statistics.ts";

type Pad = Id & Joint;
type Sample = { t: number; pads: Pad[] };
const centers = new Map(
  board().map(({ midi, x, depth, top }) => {
    const { y, z } = top[0] as Joint;
    return [midi, { x, y, z: z - depth / 2 }];
  }),
);

function pads(hand: Hand): Pad[] {
  if (hand.state !== "tracked") return [];
  if (hand.tips.length)
    return hand.tips.map(({ side, finger, measured }) => ({
      side,
      finger,
      ...measured,
    }));
  const fingers = [1, 2, 3, 4, 5] as const;
  return fingers.flatMap((finger) => {
    const point = hand.joints[finger * 4];
    return point ? [{ side: hand.side, finger, ...point }] : [];
  });
}

function samples(entries: Entry[], frames: Frame[]): Sample[] {
  const measured = frames.map(({ t, hands }) => ({
    t,
    pads: hands.flatMap(pads),
  }));
  if (measured.some((frame) => frame.pads.length)) return measured;
  return entries.filter((entry) => entry.kind === "render");
}

function decisions(entries: Entry[], field: "changes" | "held") {
  return entries
    .filter((entry) => entry.kind === "output")
    .flatMap(({ value }) => value[field]);
}

function assignments(entries: Entry[]) {
  const choices = new Map<number, Id | null>();
  for (const { chosen, onSeq } of decisions(entries, "changes"))
    if (chosen && !choices.has(onSeq)) choices.set(onSeq, chosen);
  for (const label of entries.filter((entry) => entry.kind === "label"))
    choices.set(label.onSeq, label.actual);
  return choices;
}

function nearest(frames: Sample[], t: number) {
  let best: Sample | undefined;
  let gap = Infinity;
  for (const frame of frames) {
    const delta = Math.abs(frame.t - t);
    if (delta >= gap) continue;
    gap = delta;
    best = frame;
  }
  return gap <= 100 ? best : undefined;
}

function distance(center: Joint, pad: Pad) {
  const { x, y, z } = toWorld(pad);
  const lateral = Math.abs(x - center.x);
  return { lateral, spatial: Math.hypot(lateral, y - center.y, z - center.z) };
}

function candidates(frame: Sample, id?: Id) {
  if (!id) return frame.pads;
  return frame.pads.filter(
    (pad) => pad.side === id.side && pad.finger === id.finger,
  );
}

function strike(note: number, frame?: Sample, id?: Id | null) {
  if (id === null) return;
  const center = centers.get(note);
  if (!center || !frame) return;
  return candidates(frame, id)
    .map((pad) => distance(center, pad))
    .sort((a, b) => a.spatial - b.spatial)[0];
}

function errorMm(values: number[]) {
  const p = percentiles(values);
  return { p50: p(50), p90: p(90) };
}

function ranked(entries: Entry[]) {
  const first = new Map<number, number>();
  for (const { onSeq, ranked } of decisions(entries, "held")) {
    const best = ranked[0];
    if (best && !first.has(onSeq)) first.set(onSeq, best.distanceW * pitchMm);
  }
  return { n: first.size, ...errorMm([...first.values()]) };
}

export function midiErrors(entries: Entry[], frames: Frame[]) {
  const choices = assignments(entries);
  const points = samples(entries, frames);
  const notes = entries
    .filter((entry) => entry.kind === "midi")
    .map(({ seq, event, message }) => ({
      seq,
      t: event.t,
      message: message ?? parseMessage(event.data),
    }))
    .filter(({ message }) => message.kind === "noteOn" && message.velocity > 0);
  const errors = notes
    .map(({ seq, t, message }) =>
      strike(message.note, nearest(points, t), choices.get(seq)),
    )
    .filter((error) => error !== undefined);
  return {
    noteOns: notes.length,
    n: errors.length,
    heldMm: ranked(entries),
    lateralMm: errorMm(errors.map((error) => error.lateral)),
    spatialMm: errorMm(errors.map((error) => error.spatial)),
  };
}
