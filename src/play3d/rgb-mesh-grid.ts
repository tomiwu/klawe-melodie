import { BufferAttribute, BufferGeometry, Matrix3, Vector3 } from "three";
import type { Joint } from "../camera/types";
import { halfAngle, ray, type Camera } from "../world/camera";
import type { PixelCloud, PointCloud } from "../world/point-cloud";

export const GRID_STEP = 2;

export function isPixelCloud(
  cloud: PointCloud | undefined,
): cloud is PixelCloud {
  return !!cloud && "offsets" in cloud && "width" in cloud && "height" in cloud;
}

export function gridSize(length: number, step: number) {
  return Math.floor((length - 1) / step) + 1;
}

function gridPositions(width: number, height: number, step: number) {
  const cols = gridSize(width, step);
  const rows = gridSize(height, step);
  const positions = new Float32Array(cols * rows * 3);
  for (let i = 0; i < cols * rows; i++) {
    positions[3 * i] = Math.min((i % cols) * step, width - 1);
    positions[3 * i + 1] = Math.min(Math.floor(i / cols) * step, height - 1);
  }
  return positions;
}

function gridIndex(cols: number, rows: number) {
  const index = new Uint32Array(
    Math.max(0, cols - 1) * Math.max(0, rows - 1) * 6,
  );
  let at = 0;
  for (let row = 0; row < rows - 1; row++)
    for (let col = 0; col < cols - 1; col++) {
      const a = row * cols + col;
      index.set([a, a + cols, a + 1, a + 1, a + cols, a + cols + 1], at);
      at += 6;
    }
  return index;
}

export function gridGeometry(width: number, height: number, step = GRID_STEP) {
  const geometry = new BufferGeometry();
  const positions = gridPositions(width, height, step);
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(
    new BufferAttribute(
      gridIndex(gridSize(width, step), gridSize(height, step)),
      1,
    ),
  );
  return geometry;
}

function depthAlong(
  cloud: PixelCloud,
  offset: number,
  camera: Camera,
  axis: Joint,
) {
  const p = cloud.positionsMm;
  const c = camera.center;
  return (
    ((p[offset] as number) - c.x) * axis.x +
    ((p[offset + 1] as number) - c.y) * axis.y +
    ((p[offset + 2] as number) - c.z) * axis.z
  );
}

export function fillDepthGrid(
  data: Float32Array,
  camera: Camera,
  cloud: PixelCloud,
  keep?: Uint8Array,
) {
  const axis = ray(camera, { x: camera.width / 2, y: camera.height / 2 });
  data.fill(0);
  for (let i = 0; i < cloud.width * cloud.height; i++) {
    const offset = cloud.offsets[i] as number;
    if (offset < 0) continue;
    data[4 * i] = depthAlong(cloud, offset, camera, axis);
    data[4 * i + 1] = keep?.[i] ?? 1;
  }
  return data;
}

export function turnMatrix(camera: Camera) {
  const { x: ax, y: ay, z: az } = camera.angles;
  const turn = (v: Vector3) => {
    const across = v.x * Math.cos(az) - v.y * Math.sin(az);
    const up = v.x * Math.sin(az) + v.y * Math.cos(az);
    const lift = up * Math.cos(ax) - v.z * Math.sin(ax);
    const ahead = up * Math.sin(ax) + v.z * Math.cos(ax);
    return new Vector3(
      ahead * Math.sin(ay) + across * Math.cos(ay),
      lift,
      ahead * Math.cos(ay) - across * Math.sin(ay),
    );
  };
  const [a, b, c] = [
    turn(new Vector3(1, 0, 0)),
    turn(new Vector3(0, 1, 0)),
    turn(new Vector3(0, 0, 1)),
  ];
  return new Matrix3().set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
}

export function focalLength(camera: Camera) {
  return camera.width / (2 * Math.tan(halfAngle(camera)));
}
