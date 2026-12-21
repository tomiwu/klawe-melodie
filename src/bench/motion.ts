import { handKey, type Joint } from "../camera/types.ts";
import type { Hand, Session } from "../tracking/session";
import { pitchMm } from "../world/keys.ts";
import { percentage, percentiles, rms } from "./statistics.ts";

export type Frame = { t: number; hands: Hand[] };
const fingers = ["thumb", "index", "middle", "ring", "pinky"];
const palm = [0, 5, 9, 13, 17];
const maxGapMs = 100;
const quietStepMm = 5;

export function measuredFrames({ entries, offsetMs }: Session) {
  const frames: Frame[] = [];
  const hasCamera = entries.some((entry) => entry.kind === "camera");
  entries.forEach((entry, index) => {
    if (entry.kind === "reset") frames.push({ t: entry.t, hands: [] });
    if (entry.kind === "output" && !hasCamera) frames.push(entry.value);
    if (entry.kind !== "camera") return;
    const next = entries[index + 1];
    const hands = next?.kind === "output" ? next.value.hands : [];
    frames.push({
      t: entry.frame.atMs + (Number.isFinite(offsetMs) ? offsetMs : 0),
      hands,
    });
  });
  return frames;
}

function steps(previous: Hand, current: Hand) {
  return current.joints.map(({ x, y, z }, index) => {
    const point = previous.joints[index] as Joint;
    return pitchMm * Math.hypot(x - point.x, y - point.y, z - point.z);
  });
}

function tracks(frame: Frame) {
  const valid = frame.hands.filter(
    (hand) => hand.state === "tracked" && hand.joints.length === 21,
  );
  return new Map(valid.map((hand) => [handKey(hand), hand]));
}

function eachStep(frames: Frame[], add: (distances: number[]) => void) {
  let previous = new Map<string, Hand>();
  let last = -Infinity;
  for (const frame of frames) {
    const current = tracks(frame);
    const elapsed = frame.t - last;
    if (elapsed > 0 && elapsed <= maxGapMs) {
      current.forEach((hand, key) => {
        const before = previous.get(key);
        if (before) add(steps(before, hand));
      });
    }
    last = frame.t;
    previous = current;
  }
}

function jitter(values: number[]) {
  return {
    n: values.length,
    rmsMm: rms(values),
    p95Mm: percentiles(values)(95),
  };
}

function fingerSamples(name: string, index: number) {
  const quiet: number[] = [];
  let jumps = 0;
  let n = 0;
  return {
    add(distances: number[], lowMotion: boolean) {
      const tip = distances[4 * (index + 1)] as number;
      n++;
      if (tip > 25) jumps++;
      if (lowMotion) quiet.push(tip);
    },
    result: () => ({
      name,
      n,
      jumpPct: percentage(jumps, n),
      rmsMm: rms(quiet),
    }),
  };
}

export function motion(frames: Frame[]) {
  const wrist: number[] = [];
  const landmarks: number[] = [];
  const samples = fingers.map(fingerSamples);
  eachStep(frames, (distances) => {
    const travel = palm.map((index) => distances[index] as number);
    const quiet = travel.filter((step) => step <= quietStepMm).length >= 3;
    for (const finger of samples) finger.add(distances, quiet);
    if (!quiet) return;
    wrist.push(distances[0] as number);
    landmarks.push(...distances);
  });
  return {
    wrist: jitter(wrist),
    landmarks: jitter(landmarks),
    fingers: samples.map((sample) => sample.result()),
  };
}
