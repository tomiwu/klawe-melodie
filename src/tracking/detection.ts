import type { Detection } from "../camera/detect";
import { createFrameBuffer } from "../camera/frame-buffer";
import {
  keyboardTransform,
  type Anchor,
  type Calibration,
} from "../camera/mapping";
import type { HandFrame, Side, TrackedHand } from "../camera/types";
import { midiToNoteEvent } from "../input/bus";
import { backProject, nominal, type Camera } from "../world/camera";
import { lift } from "../world/lift";
import { pixel, registration } from "../world/registration";
import { keyAt, keyContact, pitchMm } from "../world/keys";
import { inView } from "../world/snapshot";
import { distance, fromTransform, measure, plane } from "./plane";
import { refinement } from "./refinement";
import type { Arrival } from "./replay";
import type { Decision, Hand, Id, Output, Session, Tip } from "./session";

export const proposed = {
  gapMs: 100,
  hideMs: 500,
  margin: 0.06,
  reach: 0.65,
  checkW: 0.3,
};
const same = (a: Id | null, b: Id) =>
  a?.side === b.side && a.finger === b.finger;
const visible = (frame: HandFrame) => frame.hands.filter((h) => h.score >= 0.5);

function calibration(registered: () => Camera | null) {
  let low: Anchor | undefined;
  let value: Calibration | null = null;
  let drift = false;
  let pending = false;
  function check(
    point: Anchor["point"],
    keyboard: Detection | null,
    reflected: boolean,
  ) {
    const camera = registered();
    const x = camera
      ? 4 + backProject(camera, pixel(camera, point), -6).x / pitchMm
      : plane(value, keyboard, reflected)(point).x;
    drift = Math.abs(x - 7.5) > proposed.checkW;
    pending = false;
    if (drift) {
      value = null;
      low = undefined;
    }
  }
  function tap(
    pitch: number,
    frame: HandFrame,
    keyboard: Detection | null,
    reflected: boolean,
  ) {
    const hands = visible(frame);
    const point = hands[0]?.tips[1];
    if (hands.length !== 1 || !point) return;
    if (value) {
      if (pitch === 72 && pending) check(point, keyboard, reflected);
      return drift;
    }
    if (pitch === 60) {
      low = { pitch, point };
      return true;
    }
    if (pitch === 84 && low && Math.abs(point.x - low.point.x) > 0.2) {
      value = { low, high: { pitch, point } };
      pending = true;
      drift = false;
      return true;
    }
  }
  function next() {
    if (value) return pending ? 72 : null;
    return low ? 84 : 60;
  }
  return {
    tap,
    low: () => low ?? null,
    value: () => value,
    drift: () => drift,
    next,
  };
}

function candidate(tip: Tip, pitch: number, previous: Tip[]) {
  const { side, finger, measured: p } = tip;
  const contact = keyContact(pitch, p);
  const distanceW = distance(p, contact);
  const down = (previous.find((t) => same(t, tip))?.measured.y ?? p.y) - p.y;
  const dx = Math.abs(p.x - (4 + keyAt(pitch).x / pitchMm));
  const score =
    1 -
    distanceW -
    0.3 * dx -
    0.2 * p.y +
    0.15 * Math.max(-1, Math.min(1, down));
  return { side, finger, score, distanceW, contact };
}

function reject(
  best: ReturnType<typeof candidate> | undefined,
  margin: number | null,
) {
  if (!best) return "busy";
  if (best.distanceW > proposed.reach) return "range";
  if (margin !== null && margin < proposed.margin) return "ambiguous";
  return "matched";
}

function scoreMargin([best, next]: ReturnType<typeof candidate>[]) {
  return best && next ? best.score - next.score : null;
}

function assign(
  decision: Decision,
  tips: Tip[],
  held: Decision[],
  previous: Tip[],
): Decision {
  const free = tips.filter((t) => !held.some((d) => same(d.chosen, t)));
  const ranked = free
    .map((t) => candidate(t, decision.pitch, previous))
    .sort((a, b) => b.score - a.score);
  const [best] = ranked;
  const margin = scoreMargin(ranked);
  const reason = reject(best, margin);
  const match = reason === "matched" ? best : undefined;
  return {
    ...decision,
    ranked: ranked.map(({ side, finger, distanceW, score }) => ({
      side,
      finger,
      distanceW,
      score,
    })),
    margin,
    reason,
    chosen: match ? { side: match.side, finger: match.finger } : null,
    contact: match?.contact ?? null,
  };
}

function expired(hand: Hand, t: number) {
  return hand.state !== "lost" && t - (hand.seenMs ?? t) >= proposed.hideMs;
}
function hide(hand: Hand): Hand {
  return { ...hand, state: "lost", tips: [], joints: [] };
}
function follow(d: Decision, tips: Tip[]): Decision {
  if (!d.contact) return d;
  const tip = tips.find((t) => same(d.chosen, t));
  if (tip && distance(tip.measured, d.contact) <= proposed.reach) return d;
  return {
    ...d,
    chosen: null,
    contact: null,
    reason: tip ? "moved" : "missing",
  };
}
export function atRender(output: Output | undefined, t: number) {
  if (!output?.hands.some((h) => expired(h, t))) return output;
  const hands = output.hands.map((h) => (expired(h, t) ? hide(h) : h));
  const tips = hands.flatMap((h) => h.tips);
  return {
    ...output,
    t,
    hands,
    held: output.held.map((d) => follow(d, tips)),
  };
}

function history() {
  const seen = new Map<Side, { hand: Hand; t: number }>();
  return (current: Hand[], stamp: number, t: number) => {
    for (const hand of current) {
      hand.seenMs = stamp;
      seen.set(hand.side, { hand, t: stamp });
    }
    return [...seen.values()].map(({ hand, t: last }): Hand => {
      if (expired(hand, t)) return hide(hand);
      if (!current.includes(hand))
        return current.length ? hide(hand) : { ...hand, state: "stale" };
      if (t - last > proposed.gapMs) return { ...hand, state: "stale" };
      return hand;
    });
  };
}

type Settings = Pick<Session, "mirrored" | "offsetMs"> & {
  entries?: never;
  imageSize?: [number, number];
};

export function detector(settings: Settings) {
  let update = tracking(settings);
  return (e: Arrival) => {
    if (e.kind === "reset") update = tracking(settings);
    return update(e);
  };
}
function tracking({ mirrored, offsetMs, imageSize }: Settings) {
  let pose = registration(nominal(imageSize?.[0], imageSize?.[1], mirrored));
  const buffer = createFrameBuffer(1000);
  const held = new Map<number, Decision>();
  const cal = calibration(() => (pose.locked() ? pose.camera() : null));
  const track = history();
  let keyboard: Detection | null = null;
  let reflected = false;
  const initial = () => keyboardTransform(cal.value(), keyboard, reflected);
  let model = refinement(initial());
  let latest: HandFrame = { atMs: 0, hands: [] };
  let previous: HandFrame = latest;
  function register() {
    const anchors = cal.value();
    if (keyboard && anchors) pose.register(anchors, keyboard, reflected);
  }
  function outside(pitch: number) {
    return pitch < 36 || pitch > 96 || !inView(pose.camera(), keyAt(pitch, 1));
  }
  function hands(frame: HandFrame, sources?: Map<Side, TrackedHand>) {
    const map = fromTransform(model.transform());
    const unique = new Map<Side, Hand>();
    for (const h of visible(frame).toSorted((a, b) => a.score - b.score)) {
      const hand = pose.locked() ? lift(pose.camera(), h) : measure(h, map);
      hand.scale = model.scale(hand.side);
      sources?.set(hand.side, h);
      unique.set(hand.side, hand);
    }
    return [...unique.values()];
  }
  function press(
    pitch: number,
    onSeq: number,
    t: number,
  ): { decision: Decision } & Pick<Output, "refinement"> {
    const frame = buffer.closest(t, Infinity);
    const base: Decision = {
      pitch,
      onSeq,
      frameMs: frame?.atMs ?? null,
      ranked: [],
      reason: "missing",
      margin: null,
      chosen: null,
      contact: null,
    };
    if (outside(pitch)) return { decision: { ...base, reason: "outOfView" } };
    if (!frame || !visible(frame).length) return { decision: base };
    if (Math.abs(frame.atMs - t) > proposed.gapMs)
      return { decision: { ...base, reason: "stale" } };
    const anchor = cal.tap(pitch, frame, keyboard, reflected);
    if (anchor) {
      held.clear();
      if (cal.drift()) {
        const { width, height } = pose.camera();
        pose = registration(nominal(width, height, mirrored));
      }
      model = refinement(initial());
      register();
      if (outside(pitch)) return { decision: { ...base, reason: "outOfView" } };
    }
    const sources = new Map<Side, TrackedHand>();
    const tips = hands(frame, sources).flatMap((h) => h.tips);
    const before =
      previous.atMs < frame.atMs ? hands(previous).flatMap((h) => h.tips) : [];
    const down = [...held.values()];
    const decision = assign(base, tips, down, before);
    if (anchor || !decision.chosen) return { decision };
    const source = sources.get(decision.chosen.side);
    if (pose.locked()) {
      const point = source?.tips[decision.chosen.finger - 1];
      if (point) pose.refine(pitch, point);
      return { decision };
    }
    return {
      decision,
      refinement: source && model.add(decision, source.tips, down),
    };
  }
  function midi(e: Extract<Arrival, { kind: "midi" }>) {
    const note = midiToNoteEvent(e.event.data);
    if (!note) return { changes: [] };
    const old = held.get(note.note);
    held.delete(note.note);
    if (note.type === "noteOff") return { changes: old ? [old] : [] };
    const { decision, refinement } = press(note.note, e.seq, e.event.t);
    held.set(note.note, decision);
    return { changes: [decision], ...(refinement ? { refinement } : {}) };
  }
  function releaseMoved(current: Hand[], gap: number) {
    const tips = gap >= proposed.hideMs ? [] : current.flatMap((h) => h.tips);
    const changes: Decision[] = [];
    for (const [pitch, d] of held) {
      const next = follow(d, tips);
      if (next === d) continue;
      held.set(pitch, next);
      changes.push(next);
    }
    return changes;
  }
  return (e: Arrival): Output => {
    if (e.kind === "keyboard") {
      keyboard = e.result;
      reflected = mirrored !== (e.mirrored ?? mirrored);
      register();
      if (e.result.found && !pose.locked()) model.rebase(initial());
    }
    if (e.kind === "camera") {
      if (
        e.imageSize &&
        !pose.locked() &&
        (e.imageSize[0] !== pose.camera().width ||
          e.imageSize[1] !== pose.camera().height)
      )
        pose = registration(nominal(...e.imageSize, mirrored));
      previous = latest;
      latest = { ...e.frame, atMs: e.frame.atMs + offsetMs };
      buffer.push(latest);
    }
    const result = e.kind === "midi" ? midi(e) : { changes: [] as Decision[] };
    const current = hands(latest);
    if (e.kind === "camera")
      result.changes = releaseMoved(current, latest.atMs - previous.atMs);
    for (const [pitch, d] of held) {
      if (!d.chosen || !outside(pitch)) continue;
      const next = { ...d, chosen: null, contact: null, reason: "outOfView" };
      held.set(pitch, next);
      result.changes.push(next);
    }
    const anchors = cal.value();
    return {
      t: e.receivedMs,
      camera: pose.camera(),
      registered: pose.locked(),
      reprojection: pose.error(),
      hands: track(current, latest.atMs, e.receivedMs),
      held: [...held.values()],
      ...result,
      lowAnchor: cal.low(),
      transform: model.transform(),
      calibration: anchors
        ? { ...anchors, transform: model.transform() }
        : null,
      nextAnchor: cal.next(),
      drift: cal.drift(),
    };
  };
}
