import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  ELEVATION_DEG,
  FOV,
  KEYBOARD_BACK_Z,
  KEYBOARD_FRONT_Z,
  VISIBLE_LANE_LENGTH,
  fitCamera,
} from "./camera";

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
