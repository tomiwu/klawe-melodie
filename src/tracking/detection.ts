import type { Detection } from "../camera/detect";
import { createFrameBuffer } from "../camera/frame-buffer";
import { handScan } from "../hands3d/scan";
import {
  keyboardTransform,
  type Anchor,
  type Calibration,
} from "../camera/mapping";
import type { HandFrame, Side, TrackedHand } from "../camera/types";
import { midiToNoteEvent } from "../input/bus";
import { backProject, nominal, project, type Camera } from "../world/camera";
import type { Tag } from "../camera/aruco";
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
    if (
      pitch === 84 &&
      low &&
      Math.hypot(point.x - low.point.x, point.y - low.point.y) > 0.05
    ) {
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
      if (!current.includes(hand) || t - last > proposed.gapMs)
        return { ...hand, state: "stale" };
      return hand;
    });
  };
}

type Settings = Pick<Session, "mirrored" | "offsetMs" | "tagOffset"> & {
  entries?: never;
  imageSize?: [number, number];
};

export function detector(settings: Settings) {
  let update = tracking(settings);
  let tagOffset = settings.tagOffset;
  return (e: Arrival) => {
    if (e.kind === "reset") update = tracking({ ...settings, tagOffset });
    const output = update(e);
    tagOffset = output.tagOffset;
    return output;
  };
}

function projectedAnchors(camera: Camera): Calibration {
  const anchor = (pitch: number) => {
    const p = project(camera, { x: keyAt(pitch).x, y: 0, z: -24 });
    return { pitch, point: { x: p.x / camera.width, y: p.y / camera.height } };
  };
  return { low: anchor(60), high: anchor(84) };
}

function tracking({ mirrored, offsetMs, imageSize, tagOffset }: Settings) {
  const anatomy = handScan();
  let playing = false;
  let pose = registration(
    nominal(imageSize?.[0], imageSize?.[1], mirrored),
    tagOffset,
  );
  let tags: Tag[] = [];
  let tagSize: number | undefined;
  const buffer = createFrameBuffer(1000);
  const held = new Map<number, Decision>();
  const cal = calibration(() => (pose.locked() ? pose.camera() : null));
  const track = history();
  let keyboard: Detection | null = null;
  let blocked = false;
  let reflected = false;
  const initial = () => keyboardTransform(cal.value(), keyboard, reflected);
  let model = refinement(initial());
  let latest: HandFrame = { atMs: 0, hands: [] };
  let previous: HandFrame = latest;
  function register() {
    if (blocked) return;
    const anchors =
      cal.value() ?? (pose.locked() ? projectedAnchors(pose.camera()) : null);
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
    const anchor = playing
      ? undefined
      : cal.tap(pitch, frame, keyboard, reflected);
    if (anchor && pose.source() !== "aruco") {
      if (cal.drift()) {
        const { width, height } = pose.camera();
        pose = registration(nominal(width, height, mirrored), pose.offset());
      }
      model = refinement(initial());
      register();
      releaseMoved(hands(latest), 0);
      if (outside(pitch)) return { decision: { ...base, reason: "outOfView" } };
    }
    const sources = new Map<Side, TrackedHand>();
    const tips = hands(frame, sources).flatMap((h) => h.tips);
    const before =
      previous.atMs < frame.atMs ? hands(previous).flatMap((h) => h.tips) : [];
    const down = [...held.values()];
    const decision = assign(base, tips, down, before);
    if (!decision.chosen || (anchor && pose.source() !== "aruco"))
      return { decision };
    const source = sources.get(decision.chosen.side);
    if (pose.locked()) {
      const point = source?.tips[decision.chosen.finger - 1];
      if (point && !playing) pose.refine(pitch, point);
      return { decision };
    }
    return {
      decision,
      refinement: source && model.add(decision, source.tips),
    };
  }
  function midi(e: Extract<Arrival, { kind: "midi" }>) {
    const note = midiToNoteEvent(e.event.data);
    if (!note) return { changes: [] };
    const old = held.get(note.note);
    held.delete(note.note);
    if (note.type === "noteOff") return { changes: old ? [old] : [] };
    if (note.note !== cal.next()) {
      anatomy.lock();
      playing = pose.locked();
    }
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
  function resize(size?: [number, number]) {
    if (!size || pose.locked()) return;
    const { width, height } = pose.camera();
    if (size[0] !== width || size[1] !== height)
      pose = registration(nominal(...size, mirrored), pose.offset());
  }
  function scan(e: Extract<Arrival, { kind: "keyboard" }>) {
    resize(e.imageSize);
    tags = e.result.tags ?? [];
    tagSize = e.tagSize ?? 25;
    if (playing) return;
    const flip = mirrored !== (e.mirrored ?? mirrored);
    pose.observe(tags, tagSize, flip);
    blocked = e.blocked ?? false;
    if (blocked) return;
    keyboard = e.result;
    reflected = flip;
    register();
    if (keyboard.found && !pose.locked()) model.rebase(initial());
  }
  function observed(cameraFrame: boolean) {
    const sources = new Map<Side, TrackedHand>();
    const current = hands(latest, sources);
    if (cameraFrame)
      for (const [side, hand] of sources) anatomy.add(side, hand, latest.atMs);
    for (const hand of current) {
      const profile = anatomy.profile(hand.side);
      if (profile) hand.profile = profile;
    }
    return current;
  }
  return (e: Arrival): Output => {
    if (e.kind === "resetOffset") {
      playing = false;
      pose.resetOffset();
    }
    if (e.kind === "keyboard") scan(e);
    if (e.kind === "camera") {
      resize(e.imageSize);
      previous = latest;
      latest = { ...e.frame, atMs: e.frame.atMs + offsetMs };
      buffer.push(latest);
    }
    const result = e.kind === "midi" ? midi(e) : { changes: [] as Decision[] };
    const current = observed(e.kind === "camera");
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
      scanning: anatomy.scanning(),
      camera: pose.camera(),
      tags,
      ...(tagSize && { tagSize }),
      ...(pose.offset() && { tagOffset: pose.offset() }),
      poseSource: pose.source(),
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
