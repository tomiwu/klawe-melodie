import type { HandFrame, Joint, Point } from "../camera/types";
import type { Hand, Output } from "../tracking/session";
import { backProject, project, type Camera } from "./camera";
import { toStage, toWorld } from "./keys";
import { surfaceCue, type PointCloud } from "./point-cloud";

function matches(
  frame: HandFrame,
  side: Hand["side"],
  uv: Point,
  index: number,
) {
  return frame.hands.some((h) => {
    if (h.side !== side) return false;
    const p = h.image?.[index];
    return p && Math.hypot(p.x - uv.x, p.y - uv.y) < 0.009;
  });
}

function align(
  hand: Hand,
  camera: Camera,
  cloud: PointCloud,
  reference?: HandFrame,
) {
  function adjust(point: Joint, index: number) {
    const world = toWorld(point);
    const pixel = project(camera, world);
    const uv = {
      x: pixel.x / camera.width,
      y: pixel.y / camera.height,
    };
    if (reference && !matches(reference, hand.side, uv, index)) return point;
    const thickness = index > 0 && index % 4 === 0 ? 12 : 9;
    const y = surfaceCue(world.y, cloud.heightAt(uv), thickness);
    if (y === world.y) return point;
    const next = backProject(camera, pixel, Math.max(0, y));
    return Number.isFinite(next.x) ? toStage(next) : point;
  }
  const joints = hand.joints.map(adjust);
  const tips = hand.tips.map((t) => ({
    ...t,
    measured: joints[4 * t.finger] ?? adjust(t.measured, 4 * t.finger),
  }));
  return { ...hand, joints, tips };
}

export function alignDepth(
  output: Output | undefined,
  cloud: PointCloud | undefined,
  reference?: HandFrame,
) {
  const camera = output?.camera;
  if (!camera || !cloud || !output.registered) return output;
  return {
    ...output,
    hands: output.hands.map((hand) => align(hand, camera, cloud, reference)),
  };
}
