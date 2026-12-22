import { imagePoint, type Detection } from "../camera/detect";
import { fit, project as transfer } from "../camera/homography";
import type { Point } from "../camera/types";
import { backProject, type Camera } from "./camera";
import { board, type Key } from "./keys";
import { iterate, supported, type Pair } from "./solver";

type Line = Detection["keys"][number];
type Band = Required<Pick<Detection, "bandTop" | "bandBottom">> & Detection;

interface Seen {
  note: string;
  front: Point;
  back: Point;
}

interface Fit {
  pairs: Pair[];
  score: number;
}

const minimum = 6;
const reachMm = 80;
const placeMm = 12;
const edgeMm = 5;
const front = { y: 11, z: -54.8 };
const back = { y: 5.5, z: -136.8 };
const names = ["", "C#", "", "D#", "", "", "F#", "", "G#", "", "A#"];
const reversed = ["", "D#", "", "C#", "", "", "A#", "", "G#", "", "F#"];
const blacks = board().filter((key) => key.black);
const growth = [3, 6, 9, 12, blacks.length, blacks.length];

function complete(d: Detection): d is Band {
  return (
    d.found &&
    d.keys.length >= minimum &&
    d.bandTop !== undefined &&
    d.bandBottom !== undefined
  );
}

function crossing(d: Detection, key: Line, level: number, tilt = 0) {
  const start = key.x - key.lean * (d.mid + 0.5);
  const y = (level + tilt * (start - d.width / 2)) / (1 - tilt * key.lean);
  return { x: start + key.lean * y, y };
}

function visible(camera: Camera, d: Band, reflected: boolean): Seen[] {
  const pixel = (p: Point) => {
    const { x, y } = imagePoint(d, p, reflected);
    return { x: x * camera.width, y: y * camera.height };
  };
  return d.keys.map((key) => {
    const a = pixel(crossing(d, key, d.bandTop, d.bandTilts?.[0]));
    const b = pixel(crossing(d, key, d.bandBottom, d.bandTilts?.[1]));
    const [near, far] =
      backProject(camera, a, front.y).z > backProject(camera, b, front.y).z
        ? [a, b]
        : [b, a];
    return { note: key.note, front: near, back: far };
  });
}

function nearest(x: number, keys: readonly Key[], limit: number) {
  const best = keys.toSorted(
    (a, b) => Math.abs(a.x - x) - Math.abs(b.x - x),
  )[0];
  return best && Math.abs(best.x - x) < limit ? best : undefined;
}

function ends(x: number, key: Seen): [Pair, Pair] {
  return [
    { world: { x, ...front }, pixel: key.front },
    { world: { x, ...back }, pixel: key.back },
  ];
}

function named(camera: Camera, seen: readonly Seen[]) {
  const xs = seen.map((key) => backProject(camera, key.back, back.y).x);
  const order = Number(xs.at(-1)) < Number(xs[0]) ? reversed : names;
  return seen.map((key, i) => {
    const pitchClass = order.indexOf(key.note);
    const same = blacks.filter(({ midi }) => midi % 12 === pitchClass);
    const match = nearest(Number(xs[i]), same, reachMm);
    return match ? ends(match.x, key) : [];
  });
}

function locateKeys(from: Fit, seen: readonly Seen[]) {
  const plane = fit(
    from.pairs.map(({ world: { x, z }, pixel }) => ({ point: pixel, x, z })),
  );
  if (!plane) return [];
  return seen.flatMap((key) => {
    const xs = [key.front, key.back].map((p) => transfer(plane, p).x);
    const middle = xs.reduce((sum, x) => sum + x / 2, 0);
    const match = nearest(middle, blacks, placeMm);
    if (!match) return [];
    return ends(match.x, key).map((pair, i) => ({
      pair,
      miss: Math.abs(Number(xs[i]) - match.x) / edgeMm,
    }));
  });
}

function rematch(from: Fit, seen: readonly Seen[]): Fit {
  const near = locateKeys(from, seen).filter(({ miss }) => miss <= 1);
  return {
    pairs: near.map(({ pair }) => pair),
    score: near.reduce((sum, { miss }) => sum + 1 - miss ** 2, 0),
  };
}

function grow(pairs: Pair[], seen: readonly Seen[], start: number) {
  let next: Fit = { pairs, score: 0 };
  for (const extra of growth) {
    const from = Math.max(0, start - extra);
    next = rematch(next, seen.slice(from, start + minimum + extra));
  }
  return next;
}

function matchKeys(camera: Camera, seen: readonly Seen[]) {
  const labels = named(camera, seen);
  const fits = labels
    .slice(minimum - 1)
    .map((_, i) => grow(labels.slice(i, i + minimum).flat(), seen, i));
  return fits.reduce((a, b) => (b.score > a.score ? b : a)).pairs;
}

export function fitBlackKeys(camera: Camera, d: Detection, reflected: boolean) {
  if (!complete(d)) return;
  const seen = visible(camera, d, reflected);
  const pairs = matchKeys(camera, seen);
  if (pairs.length < Math.max(2 * minimum, seen.length)) return;
  const pose = iterate(camera, pairs);
  if (pose && supported(pose, pairs, camera.width / 160))
    return { pose, pairs };
}
