import type { Tag } from "../camera/aruco";
import { imagePoint, type Detection } from "../camera/detect";
import type { Calibration } from "../camera/mapping";
import type { Point } from "../camera/types";
import { fitBlackKeys } from "./black-keys";
import { backProject, project, type Camera } from "./camera";
import { board, keyAt, keyContact, pitchMm, toStage, toWorld } from "./keys";
import { poseFilter, tierOf, type Tier } from "./pose-filter";
import { fitPose, fitRigid, refinePose, type Pair } from "./solver";
import { alignment, bounded, locate, type Offset } from "./tags";

const keys = board();
const names = ["", "C#", "", "D#", "", "", "F#", "", "G#", "", "A#"];
const reversed = ["", "D#", "", "C#", "", "", "A#", "", "G#", "", "F#"];

export function pixel(camera: Camera, p: Point) {
  return { x: p.x * camera.width, y: p.y * camera.height };
}

function match(
  camera: Camera,
  calibration: Calibration,
  point: Point,
  pitchClass: number,
  reflected: boolean,
) {
  const { low, high } = calibration;
  const x = reflected ? 1 - point.x : point.x;
  const dx = (high.point.x - low.point.x) * camera.width;
  const dy = (high.point.y - low.point.y) * camera.height;
  const along =
    (x - low.point.x) * camera.width * dx +
    (point.y - low.point.y) * camera.height * dy;
  const ratio = along / (dx * dx + dy * dy);
  const start = keyAt(low.pitch).x;
  const expected = start + ratio * (keyAt(high.pitch).x - start);
  const key = keys.find(
    (k) => k.midi % 12 === pitchClass && Math.abs(k.x - expected) < 3 * pitchMm,
  );
  if (!key) return [];
  const world = { x: key.x, y: key.black ? 11 : 0, z: key.black ? -95.8 : -24 };
  return [{ world, pixel: pixel(camera, { x, y: point.y }) }];
}

function blackNotes(
  d: Detection,
  { low, high }: Calibration,
  reflected: boolean,
) {
  const axis = d.vertical ? "y" : "x";
  const start = imagePoint(d, { x: d.keys[0]?.x ?? 0, y: d.mid }, reflected);
  const end = imagePoint(d, { x: d.keys.at(-1)?.x ?? 0, y: d.mid }, reflected);
  const span = high.point[axis] - low.point[axis];
  return (end[axis] - start[axis]) * span < 0 ? reversed : names;
}

function landmarks(
  camera: Camera,
  cal: Calibration,
  d: Detection,
  reflected: boolean,
) {
  const stickers = (d.stickers ?? []).flatMap((s) =>
    match(camera, cal, s, s.pitchClass, reflected),
  );
  const notes = blackNotes(d, cal, reflected);
  const black = d.keys.flatMap((k) =>
    match(
      camera,
      cal,
      imagePoint(d, { x: k.x, y: d.mid }),
      notes.indexOf(k.note),
      reflected,
    ),
  );
  return { stickers, black };
}

function residual(camera: Camera, pairs: readonly Pair[]) {
  if (!pairs.length) return null;
  let px = 0,
    mm = 0;
  for (const { pixel: p, world: w } of pairs) {
    const q = project(camera, w);
    const r = backProject(camera, p, w.y);
    px += (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    mm += (r.x - w.x) ** 2 + (r.z - w.z) ** 2;
  }
  return { px: Math.sqrt(px / pairs.length), mm: Math.sqrt(mm / pairs.length) };
}

function anchorPairs(camera: Camera, cal: Calibration) {
  return [cal.low, cal.high].map(({ pitch, point }) => ({
    world: { x: keyAt(pitch).x, y: -6, z: -54 },
    pixel: pixel(camera, point),
  }));
}

function stickerRow(stickers: Pair[], { low, high }: Calibration) {
  const left = keyAt(low.pitch).x,
    right = keyAt(high.pitch).x;
  const unique = stickers.filter(
    (p) =>
      !stickers.some((other) => other !== p && other.world.x === p.world.x),
  );
  const inside = unique.filter(
    ({ world }) => world.x >= left && world.x <= right,
  );
  const row = inside.length >= 8 ? inside : stickers;
  const stride = Math.ceil(row.length / 8);
  return row
    .toSorted((a, b) => a.world.x - b.world.x)
    .filter((_, i) => i % stride === 0);
}

export function registration(initial: Camera, offset?: Offset) {
  let camera = initial;
  let fixed: Pair[] = [];
  let taps: Pair[] = [];
  let locked = false;
  let correction = bounded(offset);
  let tagsPose: Camera | undefined;
  const filter = poseFilter();
  function update(next: Camera, pairs: Pair[], tier: Tier) {
    const filtered = filter.update(tier, next);
    if (filtered === next && next !== camera) taps = [];
    camera = filtered;
    fixed = pairs;
    locked = true;
  }
  function observe(
    tags: Tag[],
    size: number,
    reflected: boolean,
    d?: Detection,
  ) {
    const result = locate(camera, tags, size, reflected, correction);
    if (Boolean(tagsPose) !== Boolean(result)) {
      taps = [];
      fixed = [];
    }
    tagsPose = result?.pose;
    if (!result) return;
    const refined = d && fitBlackKeys(result.pose, d, reflected);
    if (refined) {
      correction = undefined;
      update(refined.pose, refined.pairs, "keys");
    } else if (filter.tier() !== "keys")
      update(result.pose, result.pairs, tierOf(tags.length));
  }
  function align(pairs: Pair[]) {
    if (correction || !tagsPose || filter.tier() === "keys") return;
    const fit = alignment(tagsPose, pairs);
    if (!fit) return;
    correction = fit.offset;
    tagsPose = camera = fit.pose;
    filter.set(fit.pose);
    fixed = fixed.map(fit.transform);
    taps = [];
  }
  function register(cal: Calibration, d: Detection, reflected: boolean) {
    const { stickers, black } = landmarks(camera, cal, d, reflected);
    if (tagsPose) {
      align(stickers);
      return;
    }
    let features = [...stickers, ...black];
    let next = fitPose(camera, features);
    if (next === camera && !locked) {
      if (stickers.length >= 4) features = stickerRow(stickers, cal);
      next = fitPose(camera, [...features, ...anchorPairs(camera, cal)]);
    }
    if (next === camera && locked && stickers.length >= 4)
      next = fitRigid(camera, stickers, true) ?? camera;
    if (next === camera) return;
    update(next, features, "stickers");
  }
  function tagTap(midi: number, p: Point) {
    if (correction) return;
    const key = keyAt(midi);
    const world = {
      x: key.x,
      y: key.black ? 7 : -6,
      z: key.black ? -95.8 : -54,
    };
    taps = [...taps.slice(-7), { world, pixel: p }];
    align(taps);
  }
  function stickerTap(midi: number, p: Point) {
    const key = keyAt(midi);
    const guess = toStage(backProject(camera, p, key.black ? 7 : -6));
    const target = toWorld(keyContact(midi, guess));
    taps = [...taps.slice(-39), { world: target, pixel: p }];
    const next = refinePose(camera, [...fixed, ...taps]);
    const error = residual(next, fixed);
    if (!error || error.px > (residual(camera, fixed)?.px ?? 0) + 0.01) return;
    camera = next;
    filter.set(next);
  }
  function refine(midi: number, point: Point) {
    if (!locked || fixed.length < 4) return;
    const p = pixel(camera, point);
    if (tagsPose) tagTap(midi, p);
    else if (!filter.pinned()) stickerTap(midi, p);
  }
  return {
    observe,
    source: (): "aruco" | "stickers" => (tagsPose ? "aruco" : "stickers"),
    offset: () => correction,
    resetOffset() {
      correction = undefined;
      filter.reset();
      taps = [];
      tagsPose = undefined;
      fixed = [];
    },
    register,
    refine,
    camera: () => camera,
    locked: () => locked,
    error: () => residual(camera, fixed),
  };
}
