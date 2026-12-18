import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Joint } from "../camera/types";
import { ray, type Camera } from "./camera";
import type { Key } from "./keys";
import type { World } from "./snapshot";
import { tagCorners, type Offset } from "./tags";

type Frame = World & { readonly tagSize?: number; readonly offset?: Offset };

const up = new Vector3(0, 1, 0);
const bed = new Vector3(0, 0, -68.4);

function vector(p: Joint) {
  return new Vector3(p.x, p.y, p.z);
}

function cellColor(bits: number, row: number, col: number) {
  if ([0, 5].includes(row) || [0, 5].includes(col)) return 0;
  const bit = 15 - (row - 1) * 4 - (col - 1);
  return (bits & (1 << bit)) !== 0 ? 0xffffff : 0;
}

function layers(scene: Scene) {
  const boxes = new InstancedMesh(
    new BoxGeometry(),
    new MeshStandardMaterial(),
    36 * 2 + 25,
  );
  const dots = new InstancedMesh(
    new SphereGeometry(1, 16, 12),
    new MeshBasicMaterial(),
    2 * 2 * 21 + 61 + 1,
  );
  const rods = new InstancedMesh(
    new CylinderGeometry(1, 1, 1, 10),
    new MeshBasicMaterial(),
    128,
  );
  const cells = new InstancedMesh(
    new PlaneGeometry(),
    new MeshBasicMaterial(),
    2 * 6 * 6,
  );
  const meshes = [boxes, dots, rods, cells];
  for (const mesh of meshes) {
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
  }
  const transform = new Object3D();
  const tint = new Color();

  function append(mesh: InstancedMesh, color: number, matrix?: Matrix4) {
    if (!matrix) transform.updateMatrix();
    mesh.setMatrixAt(mesh.count, matrix ?? transform.matrix);
    mesh.setColorAt(mesh.count, tint.setHex(color));
    mesh.count++;
  }

  function tag(id: 0 | 1, { tagSize = 25, offset }: Frame) {
    const [origin, right, , bottom] = tagCorners(id, tagSize, offset).map(
      vector,
    );
    if (!origin || !right || !bottom) return;
    const across = right.sub(origin).divideScalar(6);
    const north = bottom.sub(origin).divideScalar(-6);
    const basis = new Matrix4().makeBasis(across, north, up);
    const mark = (x: number, y: number) =>
      origin.clone().addScaledVector(across, x).addScaledVector(north, y);
    const stroke = (a: Vector3, b: Vector3) => {
      segment(a, b, 1, 0xffca28);
    };
    if (id === 0) {
      stroke(mark(2, 1), mark(2, 4));
      stroke(mark(4, 1), mark(4, 4));
      stroke(mark(2, 1), mark(4, 1));
      stroke(mark(2, 4), mark(4, 4));
    } else {
      stroke(mark(3, 1), mark(3, 4));
      stroke(mark(2, 3), mark(3, 4));
    }
    const bits = id === 0 ? 0xb532 : 0x0f9a;
    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) {
        const center = transform.position
          .copy(origin)
          .addScaledVector(across, col + 0.5)
          .addScaledVector(north, -row - 0.5);
        append(cells, cellColor(bits, row, col), basis.setPosition(center));
      }
    }
  }

  function segment(a: Joint, b: Joint, radius: number, color: number) {
    const delta = vector(b).sub(a);
    transform.position.copy(a).addScaledVector(delta, 0.5);
    transform.scale.set(radius, delta.length(), radius);
    transform.quaternion.setFromUnitVectors(up, delta.normalize());
    append(rods, color);
  }

  function dot(p: Joint, radius: number, color: number) {
    transform.position.copy(p);
    transform.scale.setScalar(radius);
    transform.quaternion.identity();
    append(dots, color);
  }

  function slab(
    key: Key,
    color: number,
    edge: Box3,
    offset: number,
    depth: number,
  ) {
    const thickness = key.black ? 14 : 18;
    edge.getCenter(transform.position);
    transform.rotation.set(key.angle, 0, 0);
    transform.translateZ(offset);
    transform.translateY(-thickness / 2);
    transform.scale.set(edge.max.x - edge.min.x, thickness, depth);
    append(boxes, color);
  }

  function keycap(key: Key, visible: boolean) {
    const color = keyColor(key, visible);
    const top = key.top.map(vector);
    const bounds = new Box3().setFromPoints(top);
    const shoulder = top.find((p) => p.z > bounds.min.z && p.z < bounds.max.z);
    if (!shoulder) {
      slab(key, color, bounds, 0, key.depth);
      return;
    }
    const edge = (z: number) =>
      new Box3().setFromPoints(top.filter((p) => p.z === z));
    const front = (bounds.max.z - shoulder.z) / Math.cos(key.angle);
    const rear = key.depth - front;
    slab(key, color, edge(bounds.max.z), -front / 2, front);
    slab(key, color, edge(bounds.min.z), rear / 2, rear);
  }

  function lens(camera: Camera) {
    const { width, height, center } = camera;
    const axis = vector(ray(camera, { x: width / 2, y: height / 2 }));
    const depth = bed.clone().sub(center).dot(axis);
    function corner(x: number, y: number) {
      const dir = vector(ray(camera, { x, y }));
      return vector(center).addScaledVector(dir, depth / dir.dot(axis));
    }
    const a = corner(0, 0),
      b = corner(width, 0),
      c = corner(width, height),
      d = corner(0, height);
    for (const p of [a, b, c, d]) segment(center, p, 0.65, 0x476481);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ] as const)
      segment(p, q, 0.6, 0x344c64);
    segment(vector(center).addScaledVector(axis, -31), center, 21, 0x445264);
    segment(center, vector(center).addScaledVector(axis, 2), 16, 0x131e30);
    dot(center, 10, 0x78dcff);
  }

  function skeleton(points: readonly Joint[], radius: number, color: number) {
    points.forEach((point, i) => {
      dot(point, radius * 2, color);
      const parent = points[i % 4 === 1 ? 0 : i - 1];
      if (parent) segment(parent, point, radius, color);
    });
    for (const index of [5, 9, 13]) {
      const a = points[index],
        b = points[index + 4];
      if (a && b) segment(a, b, radius, color);
    }
  }

  function keyboard(world: World) {
    const bounds = new Box3();
    for (const key of world.keys) {
      const visible = world.visibleKeys.includes(key.midi);
      keycap(key, visible);
      if (visible) key.top.forEach((p) => bounds.expandByPoint(vector(p)));
    }
    if (bounds.isEmpty()) return;
    const left = new Vector3(bounds.min.x, 1, 7);
    const right = new Vector3(bounds.max.x, 1, 7);
    segment(left, right, 1.4, 0x65d3f8);
    for (const end of [left, right])
      segment(end, new Vector3(end.x, 1, -144), 0.8, 0x65d3f8);
  }

  function handPose(hand: World["hands"][number], center: Joint) {
    skeleton(hand.raw, 1.8, 0x929ba6);
    skeleton(hand.fused, 2.5, 0x2385ff);
    for (const tip of hand.tips) segment(center, tip, 0.75, 0x5197d7);
  }

  return {
    update(world: Frame) {
      meshes.forEach((mesh) => {
        mesh.count = 0;
      });
      keyboard(world);
      lens(world.camera);
      tag(0, world);
      tag(1, world);
      for (const hand of world.hands) handPose(hand, world.camera.center);
      for (const { target } of world.contacts) {
        if (target) dot(target, 7, 0x31f596);
      }
      meshes.forEach((mesh) => {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      });
      return cells.count;
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}

function keyColor(key: Key, visible: boolean) {
  if (key.down > 0) return 0x489aff;
  if (key.black) return visible ? 0x202935 : 0x161b23;
  return visible ? 0xdce5ee : 0x8995a4;
}

export function createWorldView(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  const scene = new Scene();
  scene.background = new Color(0x0a1019);
  const light = new DirectionalLight(0xffffff, 2.1);
  light.position.set(-2, 5, 3);
  scene.add(light, new HemisphereLight(0xeaf4ff, 0x657389, 1.45));
  const model = layers(scene);
  const eye = new PerspectiveCamera(38, 1, 2, 6000);
  eye.position.set(260, 567, 760);
  const controls = new OrbitControls(eye, canvas);
  controls.target.set(0, 152, -155);
  controls.minDistance = 60;
  controls.maxDistance = 4000;
  controls.update();
  function render() {
    renderer.render(scene, eye);
  }
  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    eye.aspect = width / height;
    eye.zoom = Math.min(1, eye.aspect / 1.35);
    eye.updateProjectionMatrix();
    render();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  controls.addEventListener("change", render);
  resize();
  return {
    draw(world: Frame) {
      const count = model.update(world);
      render();
      return count;
    },
    dispose() {
      observer.disconnect();
      controls.removeEventListener("change", render);
      controls.dispose();
      model.dispose();
      renderer.dispose();
    },
  };
}
