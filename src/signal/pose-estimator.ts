import { Quaternion, Vector3 } from "three";
import { handKey } from "../camera/types";
import {
  projectPose,
  solvePose,
  type AnatomicalPose,
} from "../hands3d/anatomy";
import type { Hand, Output, Tip } from "../tracking/session";
import { poseSmoother, type PoseSmoother } from "./pose-smoother";
import { keyContact, pitchMm } from "../world/keys";
import {
  liveWindow,
  playingZone,
  zoneOpacity,
  type ZoneState,
} from "../world/playing-zone";

type State = {
  pose: AnatomicalPose;
  stamp: number;
  velocity: Vector3;
  rotation: Vector3;
  rates: Float64Array;
};
const continuityMs = 250;
type Track = { state: State; id: number; smoother: PoseSmoother };

export type EstimatorOptions = { oneEuro: boolean; predict: boolean };

const defaultOptions = (): EstimatorOptions => ({
  oneEuro: false,
  predict: true,
});

function acquire(pose: AnatomicalPose, stamp: number): State {
  return {
    pose,
    stamp,
    velocity: new Vector3(),
    rotation: new Vector3(),
    rates: new Float64Array(18),
  };
}

function gain(change: number, dt: number) {
  const tau = 4 + 21 / (1 + change * change);
  return 1 - Math.exp(-dt / tau);
}

function angularStep(from: Quaternion, to: Quaternion) {
  const q = to.clone().multiply(from.clone().invert());
  const axis = new Vector3(q.x, q.y, q.z);
  return axis.setLength(Math.sign(q.w) * from.angleTo(to));
}

function rate(delta: Vector3, previous: Vector3, dt: number, limit: number) {
  if (delta.dot(previous) < 0) return delta.setScalar(0);
  return delta.divideScalar(dt).clampLength(0, limit);
}

function articulate(angle: number, i: number, state: State, dt: number) {
  const before = state.pose.angles[i] as number;
  return before + (angle - before) * gain((angle - before) / 0.08, dt);
}

function advance(state: State, sample: AnatomicalPose, stamp: number): State {
  const dt = stamp - state.stamp;
  const { wrist, orientation } = state.pose;
  const distance = wrist.distanceTo(sample.wrist);
  const theta = orientation.angleTo(sample.orientation);
  const pose = {
    wrist: wrist.clone().lerp(sample.wrist, gain((distance * pitchMm) / 4, dt)),
    orientation: orientation
      .clone()
      .slerp(sample.orientation, gain(theta / 0.08, dt)),
    angles: sample.angles.map((angle, i) => articulate(angle, i, state, dt)),
  };
  const displacement = pose.wrist.clone().sub(wrist);
  const turn = angularStep(orientation, pose.orientation);
  return {
    pose,
    stamp,
    velocity: rate(displacement, state.velocity, dt, 0.09),
    rotation: rate(turn, state.rotation, dt, 0.01),
    rates: pose.angles.map((angle, i) => {
      const v = (angle - (state.pose.angles[i] as number)) / dt;
      if (Math.abs(v) < 0.0001 || v * (state.rates[i] as number) < 0) return 0;
      return Math.max(-0.015, Math.min(0.015, v));
    }),
  };
}

function continuous(stamp: number, last?: State): last is State {
  return (
    last !== undefined &&
    stamp > last.stamp &&
    stamp - last.stamp <= continuityMs
  );
}

function filtered(smoother: PoseSmoother, on: boolean) {
  if (on)
    return (pose: AnatomicalPose, ms: number) => smoother.next(pose, ms / 1000);
  smoother.reset();
  return (pose: AnatomicalPose) => pose;
}

function solve(
  hand: Hand,
  stamp: number,
  track: Track | undefined,
  on: boolean,
) {
  const smoother = track?.smoother ?? poseSmoother();
  const smooth = filtered(smoother, on);
  const last = track?.state;
  if (continuous(stamp, last)) {
    const sample = smooth(solvePose(hand, last.pose), stamp - last.stamp);
    return { state: advance(last, sample, stamp), smoother };
  }
  smoother.reset();
  return { state: acquire(smooth(solvePose(hand), 0), stamp), smoother };
}

function limit(state: State) {
  if (state.velocity.lengthSq()) return 16;
  if (state.rotation.lengthSq()) return 10;
  return state.rates.some(Boolean) ? 8 : 0;
}

function horizon(state: State, now: number, weight: number) {
  const age = Math.max(0, now - state.stamp);
  return Math.min(age, limit(state)) * weight;
}

function predicted(state: State, ms: number): AnatomicalPose {
  const { pose, rotation, velocity, rates } = state;
  const turn = new Quaternion().setFromAxisAngle(
    rotation.clone().normalize(),
    rotation.length() * Math.min(ms, 10),
  );
  return {
    wrist: pose.wrist.clone().addScaledVector(velocity, ms),
    orientation: turn.multiply(pose.orientation),
    angles: pose.angles.map((angle, i) => {
      const limit = i >= 12 && i < 16 ? 4 : 8;
      return angle + (rates[i] as number) * Math.min(ms, limit);
    }),
  };
}

function clearance({ under, measured }: Tip) {
  if (under === null) return measured.y;
  const surface = keyContact(under, measured, 0);
  const edge = Math.hypot(measured.x - surface.x, measured.z - surface.z);
  return measured.y - surface.y * Math.max(0, 1 - edge * 5);
}

function present(hand: Hand, state: State, ms: number) {
  const pose = predicted(state, ms);
  const projected = projectPose(hand, pose);
  const floor = Math.min(...projected.tips.map(clearance));
  if (floor >= 0) return projected;
  pose.wrist.y -= floor;
  return projectPose(hand, pose);
}

export function poseEstimator(
  options: () => EstimatorOptions = defaultOptions,
) {
  let zone: ZoneState = new Map();
  const tracks = new Map<string, Track>();
  let captureId: number | undefined;
  function update(stamp: number, id: number) {
    for (const key of tracks.keys()) if (!zone.has(key)) tracks.delete(key);
    for (const [key, { hand }] of zone) {
      if (hand.state !== "tracked") continue;
      const next = solve(hand, stamp, tracks.get(key), options().oneEuro);
      tracks.set(key, { ...next, id });
    }
  }
  function measure(output: Output, stamp: number, arrivedMs = stamp) {
    if (output.captureId === undefined || output.captureId <= (captureId ?? -1))
      return;
    captureId = output.captureId;
    zone = playingZone(zone, output.hands, arrivedMs, false, liveWindow);
    update(stamp, captureId);
  }
  function display(output: Output | undefined, now: number) {
    const hands: Hand[] = [];
    const visibility = { L: 0, R: 0 };
    let predictionHorizonMs = 0;
    let poseCaptureId: number | undefined;
    for (const { hand } of zone.values()) {
      const opacity = zoneOpacity(zone, hand, now, liveWindow);
      if (!opacity) continue;
      const { state, id } = tracks.get(handKey(hand)) as Track;
      poseCaptureId = Math.max(poseCaptureId ?? id, id);
      const weight =
        hand.state === "tracked" && options().predict ? opacity : 0;
      const ms = horizon(state, now, weight);
      predictionHorizonMs = Math.max(predictionHorizonMs, ms);
      hands.push(present(hand, state, ms));
      visibility[hand.side] = opacity;
    }
    return {
      output: output && { ...output, hands },
      visibility,
      predictionHorizonMs,
      poseCaptureId,
    };
  }
  function reset() {
    tracks.clear();
    zone.clear();
    captureId = undefined;
  }
  return { measure, display, reset };
}
