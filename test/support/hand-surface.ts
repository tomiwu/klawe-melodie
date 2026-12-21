import { Euler, Vector3 } from "three";
import type { Side, TrackedHand } from "../../src/camera/types";
import { backProject, nominal, project } from "../../src/world/camera";
import { lift } from "../../src/world/lift";
import type { Output } from "../../src/tracking/session";

export const view = {
  ...nominal(259, 147),
  center: { x: 0, y: 500, z: -200 },
  angles: { x: 1.25, y: 0, z: 0 },
};

type Shape = "open" | "curl" | "chord" | "thumb";

function skeleton(child: boolean, shape: Shape, side: Side) {
  const width = child ? 55 : 95;
  const length = child ? 65 : 110;
  const lengths = child ? [48, 54, 60, 55, 43] : [85, 91, 100, 93, 74];
  const bases = [
    [-0.36, 0.32],
    [-0.5, 0.88],
    [0, 1],
    [0.25, 0.95],
    [0.5, 0.88],
  ] as const;
  const points = [new Vector3()];
  bases.forEach(([x, z], i) => {
    const p = new Vector3(width * x, 0, -length * z);
    points.push(p.clone());
    const spread = shape === "chord" ? 0.36 : 0.09;
    const yaw =
      i === 0 ? (shape === "thumb" ? -1.52 : -0.85) : (i - 2) * spread;
    const angles = shape === "curl" ? [-0.15, 0.74, 1.38] : [0.04, 0.13, 0.2];
    angles.forEach((angle, j) => {
      const reach = (lengths[i] as number) * ([0.46, 0.31, 0.23][j] as number);
      p.add(
        new Vector3(
          Math.sin(yaw) * Math.cos(angle),
          -Math.sin(angle),
          -Math.cos(yaw) * Math.cos(angle),
        ).multiplyScalar(reach),
      );
      points.push(p.clone());
    });
  });
  const tilt = new Euler(0.11, -0.16, 0.18);
  for (const p of points) {
    if (side === "L") p.x *= -1;
    p.applyEuler(tilt).add(new Vector3(0, 68, 68));
  }
  return { points, width, length, lengths };
}

function raster(points: Vector3[], hidden: number[]) {
  const { width, height } = view;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const inverse = new Float32Array(width * height);
  function write(x: number, y: number, h: number) {
    const pixel = { x: x + 0.5, y: y + 0.5 };
    const p = backProject(view, pixel, h);
    inverse[y * width + x] = 1250 / project(view, p).depth - 0.45;
  }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) write(x, y, 0);
  points.forEach((p, i) => {
    if (hidden.includes(i)) return;
    const pixel = project(view, p);
    const inset =
      i < 2 ? 15.5 : i === 2 ? 12.5 : ([7.6, 12.3, 10.4, 8.5][i % 4] as number);
    const surface =
      p.y + (inset * (view.center.y - p.y)) / p.distanceTo(view.center);
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        const noise = x === 0 && y === 0 ? 85 : (x - y) * 0.35;
        write(
          Math.floor(pixel.x) + x,
          Math.floor(pixel.y) + y,
          surface + noise,
        );
      }
  });
  return { width, height, inverse, rgba };
}

export function handSurface(
  child: boolean,
  shape: Shape,
  side: Side = "R",
  hidden: number[] = [],
) {
  const truth = skeleton(child, shape, side);
  const image = truth.points.map((p) => {
    const pixel = project(view, p);
    return { x: pixel.x / view.width, y: pixel.y / view.height, z: 0 };
  });
  const hand: TrackedHand = {
    image,
    world: truth.points.map((p) =>
      p
        .clone()
        .applyAxisAngle(new Vector3(1, 0, 0), view.angles.x)
        .multiply(new Vector3(0.001, -0.001, -0.001)),
    ),
    tips: image.filter((_, i) => i > 0 && i % 4 === 0),
    side,
    score: 1,
  };
  const output: Output = {
    camera: view,
    registered: true,
    hands: [lift(view, hand)],
    held: [],
    changes: [],
    calibration: null,
    drift: false,
    t: 100,
  };
  return {
    ...truth,
    output,
    frame: { hands: [hand], atMs: 100 },
    raster: raster(truth.points, hidden),
  };
}
