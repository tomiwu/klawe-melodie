import { afterEach, expect, it, vi } from "vitest";
import {
  Color,
  InstancedMesh,
  Matrix4,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from "three";
import { nominal, project } from "./camera";
import { board } from "./keys";
import { tagCorners, type Offset } from "./tags";
import { createWorldView } from "./view";

const render = vi.fn<(scene: Scene, eye: PerspectiveCamera) => void>();
const setSize = vi.fn();
const disconnect = vi.fn();
const dispose = vi.fn();
let resize: () => void;
let orbit: () => void;

vi.mock("three", async (original) => ({
  ...(await original<typeof import("three")>()),
  WebGLRenderer: class {
    render = render;
    setSize = setSize;
    setPixelRatio = vi.fn();
    dispose = dispose;
  },
}));

vi.mock("three/addons/controls/OrbitControls.js", async (original) => {
  const controls =
    await original<typeof import("three/addons/controls/OrbitControls.js")>();
  return {
    OrbitControls: class extends controls.OrbitControls {
      constructor(eye: PerspectiveCamera) {
        super(eye);
        orbit = () => {
          eye.position.x += 100;
          this.update();
        };
      }
      dispose = dispose;
    },
  };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function mount() {
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const canvas = { clientWidth: 900, clientHeight: 500 };
  const view = createWorldView(canvas as HTMLCanvasElement);
  const frame = render.mock.calls.at(-1);
  if (!frame) throw new Error("Missing initial frame");
  const [scene, eye] = frame;
  const meshes = scene.children.filter(
    (obj): obj is InstancedMesh => obj instanceof InstancedMesh,
  );
  function layer(type: string) {
    const mesh = meshes.find((obj) => obj.geometry.type === type);
    if (!mesh) throw new Error(type);
    return mesh;
  }
  return {
    view,
    canvas,
    eye,
    boxes: layer("BoxGeometry"),
    rods: layer("CylinderGeometry"),
    dots: layer("SphereGeometry"),
    cells: layer("PlaneGeometry"),
  };
}

function matrix(mesh: InstancedMesh, index: number) {
  const transform = new Matrix4();
  mesh.getMatrixAt(index, transform);
  return transform;
}

function tint(mesh: InstancedMesh, index: number) {
  const color = new Color();
  mesh.getColorAt(index, color);
  return color.getHex();
}

const world = {
  camera: nominal(),
  keys: board(new Map([[36, 1]])),
  visibleKeys: [37, 38],
  visibleKeyRange: [37, 38],
  hands: [],
  contacts: [],
} as const;

it("frames the keyboard and lens from the player side on a narrow canvas", () => {
  const { view, canvas, eye } = mount();
  canvas.clientWidth = 320;
  resize();
  view.draw(world);
  eye.updateMatrixWorld();
  const corners = world.keys.flatMap((key) => key.top);
  for (const point of [world.camera.center, ...corners]) {
    const projected = new Vector3().copy(point).project(eye);
    expect(Math.abs(projected.x)).toBeLessThan(1);
    expect(Math.abs(projected.y)).toBeLessThan(1);
  }
  expect(eye.position.z).toBeGreaterThan(0);
  view.dispose();
});

it("keeps all 61 key surfaces, their shoulders, and the moving front edge", () => {
  const { view, boxes, rods } = mount();
  view.draw(world);
  let index = 0;
  for (const key of world.keys) {
    const front = new Vector3(-0.5, 0.5, 0.5).applyMatrix4(
      matrix(boxes, index),
    );
    const corner = key.top[0];
    if (!corner) throw new Error("Missing key corner");
    expect(front.distanceTo(corner)).toBeLessThan(0.001);
    index += key.top.length > 4 ? 2 : 1;
  }
  expect(boxes.count).toBe(index);
  expect(rods.count).toBe(19);
  view.draw({ ...world, visibleKeys: [], visibleKeyRange: null });
  expect(rods.count).toBe(16);
  const corner = new Vector3(0, 0.5, 0).applyMatrix4(matrix(rods, 2));
  const pixel = project(world.camera, corner);
  expect(pixel.x).toBeCloseTo(world.camera.width);
  expect(pixel.y).toBeCloseTo(world.camera.height);
  expect(boxes.count).toBe(index);
  view.dispose();
});

it("draws both tag codes with a black border and follows the tag corners", () => {
  const { view, cells } = mount();
  function checkCorners(size: number, offset?: Offset) {
    expect(cells.count).toBe(72);
    for (const id of [0, 1] as const) {
      const corners = [
        [0, -0.5, 0.5],
        [5, 0.5, 0.5],
        [35, 0.5, -0.5],
        [30, -0.5, -0.5],
      ] as const;
      const expected = tagCorners(id, size, offset);
      corners.forEach(([cell, x, y], i) => {
        const point = new Vector3(x, y, 0).applyMatrix4(
          matrix(cells, id * 36 + cell),
        );
        const corner = expected[i];
        if (!corner) throw new Error("Missing tag corner");
        expect(point.distanceTo(corner)).toBeLessThan(0.001);
      });
    }
  }
  view.draw(world);
  checkCorners(25);
  const rows = [
    "000000",
    "010110",
    "001010",
    "000110",
    "000100",
    "000000",
    "000000",
    "000000",
    "011110",
    "010010",
    "010100",
    "000000",
  ];
  Array.from(rows.join("")).forEach((bit, index) => {
    expect(tint(cells, index)).toBe(bit === "1" ? 0xffffff : 0);
  });
  const offset = { dx: 4, dy: 2, dz: -7, yaw: 0.3 };
  view.draw({ ...world, tagSize: 36, offset });
  checkCorners(36, offset);
  view.dispose();
});

it("places the lens, both hand estimates, fingertip rays and known contacts", () => {
  const { view, dots, rods } = mount();
  const raw = Array.from({ length: 21 }, (_, x) => ({ x, y: 18, z: -40 }));
  const fused = raw.map((p) => ({ ...p, y: 12 }));
  const tips = fused.filter((_, i) => i > 0 && i % 4 === 0);
  const hand = { raw, fused, tips };
  const target = { x: 12, y: 0, z: -40 };
  view.draw({
    ...world,
    hands: [hand, hand],
    contacts: [
      { midi: 60, target },
      { midi: 61, target: null },
    ],
  });
  expect(dots.count).toBe(86);
  expect(new Vector3().setFromMatrixPosition(matrix(dots, 0))).toMatchObject(
    world.camera.center,
  );
  expect(tint(dots, 1)).toBe(0x929ba6);
  expect(tint(dots, 22)).toBe(0x2385ff);
  expect(tint(dots, 85)).toBe(0x31f596);
  expect(new Vector3().setFromMatrixPosition(matrix(dots, 85))).toMatchObject(
    target,
  );
  expect(rods.count).toBe(19 + 2 * (46 + 5));
  const ray = matrix(rods, rods.count - 1);
  expect(
    new Vector3(0, -0.5, 0).applyMatrix4(ray).distanceTo(world.camera.center),
  ).toBeLessThan(0.001);
  expect(
    new Vector3(0, 0.5, 0)
      .applyMatrix4(ray)
      .distanceTo({ x: 20, y: 12, z: -40 }),
  ).toBeLessThan(0.001);
  view.draw(world);
  expect(dots.count).toBe(1);
  expect(rods.count).toBe(19);
  view.dispose();
});

it("redraws on orbit and resize until disposal", () => {
  const { view, canvas, eye, boxes } = mount();
  const release = vi.spyOn(boxes.geometry, "dispose");
  orbit();
  expect(render).toHaveBeenCalledTimes(2);
  canvas.clientWidth = 300;
  resize();
  expect(setSize).toHaveBeenLastCalledWith(300, 500, false);
  expect(eye.aspect).toBe(0.6);
  expect(render).toHaveBeenCalledTimes(3);
  view.dispose();
  orbit();
  expect(render).toHaveBeenCalledTimes(3);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledOnce();
});
