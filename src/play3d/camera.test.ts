import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  ELEVATION_DEG,
  FOV,
  KEYBOARD_BACK_Z,
  KEYBOARD_FRONT_Z,
  VIEWPOINTS,
  VISIBLE_LANE_LENGTH,
  fitCamera,
  fitViewpoint,
  type CameraPose,
} from "./camera";

function elevationOf(pose: CameraPose): number {
  const run = Math.hypot(
    pose.position.x - pose.target.x,
    pose.position.z - pose.target.z,
  );
  return (Math.atan2(pose.position.y - pose.target.y, run) * 180) / Math.PI;
}

function cameraFor(aspect: number): PerspectiveCamera {
  const fit = fitCamera(aspect);
  const camera = new PerspectiveCamera(FOV, aspect, 1, 600);
  camera.position.set(fit.position.x, fit.position.y, fit.position.z);
  camera.lookAt(fit.target.x, fit.target.y, fit.target.z);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

function ndc(camera: PerspectiveCamera, x: number, y: number, z: number) {
  return new Vector3(x, y, z).project(camera);
}

const LANDSCAPE = 16 / 9;
const PORTRAIT = 9 / 16;

describe.each([
  ["landscape", LANDSCAPE],
  ["portrait", PORTRAIT],
  ["square", 1],
  ["very wide", 4],
])("camera fit, %s", (_name, aspect) => {
  it("shows all 61 keys across the width with bass on the left", () => {
    const camera = cameraFor(aspect);
    const left = ndc(camera, -14.5, 0, KEYBOARD_FRONT_Z);
    const right = ndc(camera, 22.5, 0, KEYBOARD_FRONT_Z);
    expect(left.x).toBeLessThan(right.x);
    expect(left.x).toBeGreaterThanOrEqual(-1);
    expect(right.x).toBeLessThanOrEqual(1);
  });

  it("shows the front of the keys above the bottom edge", () => {
    const camera = cameraFor(aspect);
    const front = ndc(camera, 4, 0, KEYBOARD_FRONT_Z);
    expect(front.y).toBeGreaterThanOrEqual(-1);
    expect(front.y).toBeLessThan(0);
  });

  it("shows the visible lanes behind the keys", () => {
    const camera = cameraFor(aspect);
    const farZ = KEYBOARD_BACK_Z - VISIBLE_LANE_LENGTH;
    expect(ndc(camera, -14.5, 0, farZ).y).toBeLessThanOrEqual(1);
    expect(ndc(camera, 22.5, 0, farZ).y).toBeLessThanOrEqual(1);
    expect(ndc(camera, 4, 0, farZ).y).toBeGreaterThan(-1);
  });

  it("centres the keyboard and looks forward and down", () => {
    const fit = fitCamera(aspect);
    expect(fit.position.x).toBe(4);
    expect(fit.position.z).toBeGreaterThan(fit.target.z);
    const rise = fit.position.y / (fit.position.z - fit.target.z);
    expect(Math.atan(rise)).toBeCloseTo((ELEVATION_DEG * Math.PI) / 180, 5);
  });
});

describe("camera distance", () => {
  it("is larger in portrait than in landscape", () => {
    expect(fitCamera(PORTRAIT).distance).toBeGreaterThan(
      fitCamera(LANDSCAPE).distance,
    );
  });

  it("uses the width in portrait and the lanes in a very wide window", () => {
    const portrait = fitCamera(PORTRAIT).distance;
    const narrower = fitCamera(PORTRAIT / 2).distance;
    expect(narrower / portrait).toBeCloseTo(2, 5);
    const wide = fitCamera(4).distance;
    const wider = fitCamera(8).distance;
    expect(wider).toBeCloseTo(wide, 5);
  });

  it("survives an aspect ratio of zero", () => {
    expect(Number.isFinite(fitCamera(0).distance)).toBe(true);
  });
});

describe("viewpoints", () => {
  const ASPECTS = [LANDSCAPE, PORTRAIT, 1, 4] as const;

  it("offers camera matching alongside the existing presets", () => {
    expect(VIEWPOINTS).toEqual([
      "top",
      "player",
      "side",
      "front",
      "cloud",
      "realistic",
      "matched",
    ]);
  });

  it.each(ASPECTS)(
    "matches the cloud and model framing at aspect %s",
    (aspect) => {
      const pose = fitViewpoint("cloud", aspect);
      expect(fitViewpoint("realistic", aspect)).toEqual(pose);
      expect(fitViewpoint("matched", aspect)).toEqual(pose);
      expect(elevationOf(pose)).toBeGreaterThan(40);
      expect(pose.position.z).toBeGreaterThan(pose.target.z);
      expect(pose.position.x).toBeLessThan(pose.target.x);
      const camera = new PerspectiveCamera(pose.fov, aspect, 1, 600);
      camera.position.copy(pose.position);
      camera.lookAt(new Vector3().copy(pose.target));
      camera.updateMatrixWorld();
      for (const x of [-15, 23])
        for (const z of [KEYBOARD_BACK_Z, KEYBOARD_FRONT_Z + 3])
          for (const y of [-1.8, 4.5]) {
            const point = ndc(camera, x, y, z);
            expect(Math.max(Math.abs(point.x), Math.abs(point.y))).toBeLessThan(
              1,
            );
          }
    },
  );

  it.each(ASPECTS)("keeps the top view equal to the fitted camera, %s", (a) => {
    const pose = fitViewpoint("top", a);
    expect(pose).toEqual({ ...fitCamera(a), fov: FOV });
  });

  it.each(ASPECTS)("frames every corner of each preset, %s", (aspect) => {
    for (const viewpoint of ["player", "side", "front"] as const) {
      const pose = fitViewpoint(viewpoint, aspect);
      const camera = new PerspectiveCamera(pose.fov, aspect, 1, 600);
      camera.position.set(pose.position.x, pose.position.y, pose.position.z);
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
      camera.updateMatrixWorld(true);
      for (const x of [-14, 22])
        for (const z of [KEYBOARD_BACK_Z - 3, KEYBOARD_FRONT_Z]) {
          const p = new Vector3(x, 0, z).project(camera);
          expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
          expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
        }
    }
  });

  it("looks from the player side, down at about 30 degrees", () => {
    const pose = fitViewpoint("player", LANDSCAPE);
    expect(pose.position.z).toBeGreaterThan(pose.target.z);
    expect(pose.position.x).toBeCloseTo(pose.target.x, 5);
    expect(elevationOf(pose)).toBeGreaterThan(28);
    expect(elevationOf(pose)).toBeLessThan(32);
    expect(pose.fov).toBeGreaterThanOrEqual(36);
    expect(pose.fov).toBeLessThanOrEqual(40);
  });

  it("looks from the treble side, outside the right cheek", () => {
    const pose = fitViewpoint("side", LANDSCAPE);
    expect(pose.position.x).toBeGreaterThan(22.5);
    expect(pose.position.z).toBeGreaterThan(pose.target.z);
    expect(elevationOf(pose)).toBeGreaterThan(16);
    expect(elevationOf(pose)).toBeLessThan(20);
    expect(pose.fov).toBe(35);
  });

  it("looks from behind the keyboard toward the player", () => {
    const pose = fitViewpoint("front", LANDSCAPE);
    expect(pose.position.z).toBeLessThan(pose.target.z);
    expect(pose.position.x).toBeCloseTo(pose.target.x, 5);
    expect(elevationOf(pose)).toBeGreaterThan(24);
    expect(elevationOf(pose)).toBeLessThan(28);
    expect(pose.fov).toBe(36);
  });

  it("moves back in portrait and survives a zero aspect", () => {
    for (const viewpoint of ["player", "side", "front"] as const) {
      expect(fitViewpoint(viewpoint, PORTRAIT).distance).toBeGreaterThan(
        fitViewpoint(viewpoint, LANDSCAPE).distance,
      );
      expect(Number.isFinite(fitViewpoint(viewpoint, 0).distance)).toBe(true);
    }
  });
});
