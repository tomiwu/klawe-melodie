import {
  AmbientLight,
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  Material,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Shape,
  Vector2,
  type Intersection,
} from "three";
import { colourOf, isMiddleC } from "../notes/colours";
import type { Camera } from "../world/camera";
import { keyAt, pitchMm, type Key } from "../world/keys";
import {
  keys as profile,
  stageX,
  centreX,
  width,
  whiteWidth,
  blackWidth,
  blackRise,
  keyLength,
} from "./keyboard";
import type { KeyboardView, Mark } from "../ui/keyboard";
import type { GameScene } from "../render/blocks";
import { padEffects, type PadEffects } from "../render/pads";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import { NO_BADGES, createBadges, type BadgeSet } from "./badges";
import { createBarPool, type BarInfo, type BarPoolOptions } from "./bars";
import {
  FOV,
  FRONT_HIT_Y,
  FRONT_TIME_SCALE,
  KEYBOARD_BACK_Z,
  isCloudView,
  type Viewpoint,
} from "./camera";
import { createProjection, type Display } from "./projection";
import { HIT_Z } from "./timing";
import { buildRoom } from "./room";
import { cloudLayer } from "./cloud";
import { roomLayer, type RoomBuild } from "./room-layer";
import { skeletonOverlay } from "./skeleton";
import { contactShadows } from "./contact-shadows";
import { barFrameOf } from "./frame";
import type { CanvasSource } from "./canvas-source";
import { createHand, type HandState } from "./hand";
import { handOpacity } from "./opacity";
import { NO_LABELS, createLabels, type LabelSet } from "./labels";
import {
  chassisMaterial,
  ebonyMaterial,
  feltMaterial,
  ivoryMaterial,
  keybedMaterial,
  trimMaterial,
} from "./materials";
import { createTrack, type PadState, type Track } from "./track";

const KEY_LENGTH = keyLength;
const KEY_HEIGHT = 0.5;
const BLACK_HEIGHT = 0.6;
export const BLACK_RISE = blackRise;
const LANE_LENGTH = 70;
export const SHADOW_MAP_SIZE = 2048;
const FAST_SHADOW_MAP_SIZE = 1024;

const LANE_CENTRE_Z = KEYBOARD_BACK_Z - 0.1 - LANE_LENGTH / 2;
const BEVEL = 0.038;
const STRIP_WIDTH = whiteWidth * 0.7;
const STRIP_DEPTH = KEY_LENGTH * 0.1;
const STRIP_Z = KEY_LENGTH - 0.4 - STRIP_DEPTH / 2;
const DOT_RADIUS = 0.1;
const LIFT = 0.01;
const LANE_BASE = "#0a0c12";
const LANE_WHITE = "#11141e";
const LANE_BLACK = "#0b0d15";
const BACKGROUND = "#0a0c12";

export interface PlayScene {
  opacity: ReturnType<typeof handOpacity>;
  setContacts: ReturnType<typeof contactShadows>["update"];
  scene: Scene;
  models: Group;
  handModels: Group;
  cloud: ReturnType<typeof cloudLayer>;
  roomLayer: ReturnType<typeof roomLayer>;
  setRoomLayer: (build: RoomBuild | undefined) => void;
  skeleton: ReturnType<typeof skeletonOverlay>;
  camera: PerspectiveCamera;
  keys: ReadonlyMap<number, Mesh>;
  lanes: ReadonlyMap<number, Mesh>;
  mark: KeyboardView["mark"];
  setKeyTravel: (pitch: number, down: number) => void;
  update: (game: GameScene | null, nowMs: number) => void;
  setHand: (pose: HandPose, cue: HandCue | null) => void;
  bars: () => BarInfo[];
  hand: () => HandState;
  pads: () => PadState[];
  fit: (aspect: number, registered?: Camera) => Display;
  viewpoint: () => Viewpoint | "free";
  setViewpoint: (next: Viewpoint) => void;
  setFreeCamera: () => void;
  target: () => { x: number; y: number; z: number };
  pick: (x: number, y: number) => number | null;
}

interface Shared {
  white: MeshPhysicalMaterial;
  black: MeshPhysicalMaterial;
  shapes: Map<number, ExtrudeGeometry>;
  stripGeometry: PlaneGeometry;
  dotGeometry: CircleGeometry;
  dot: MeshBasicMaterial;
  strips: Map<string, MeshBasicMaterial>;
  track: Track;
}

function createShared(): Shared {
  return {
    track: createTrack(-KEY_LENGTH / 2),
    white: ivoryMaterial(),
    black: ebonyMaterial(),
    shapes: new Map(),
    stripGeometry: new PlaneGeometry(STRIP_WIDTH, STRIP_DEPTH),
    dotGeometry: new CircleGeometry(DOT_RADIUS, 16),
    dot: new MeshBasicMaterial({ color: "#ffffff", toneMapped: false }),
    strips: new Map(),
  };
}

function stripMaterial(shared: Shared, colour: string): MeshBasicMaterial {
  const known = shared.strips.get(colour);
  if (known) return known;
  const made = new MeshBasicMaterial({ color: colour, toneMapped: false });
  shared.strips.set(colour, made);
  return made;
}

function sticker(shared: Shared, pitch: number): Group {
  const group = new Group();
  const strip = new Mesh(
    shared.stripGeometry,
    stripMaterial(shared, colourOf(pitch)),
  );
  group.add(strip);
  if (isMiddleC(pitch)) {
    const dot = new Mesh(shared.dotGeometry, shared.dot);
    dot.position.z = LIFT;
    group.add(dot);
  }
  group.rotation.x = -Math.PI / 2;
  group.position.set(0, LIFT, STRIP_Z);
  return group;
}

function shadowed(mesh: Mesh): Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function shape(shared: Shared, key: Key): ExtrudeGeometry {
  const kind = key.black ? -1 : key.top.length === 4 ? 12 : key.midi % 12;
  const cached = shared.shapes.get(kind);
  if (cached) return cached;
  const contour = new Shape(
    key.top.map(
      (p) => new Vector2((p.x - key.x) / pitchMm, p.z / pitchMm + KEY_LENGTH),
    ),
  );
  const geometry = new ExtrudeGeometry(contour, {
    depth: (key.black ? BLACK_HEIGHT : KEY_HEIGHT) - 2 * BEVEL,
    bevelSize: BEVEL,
    bevelThickness: BEVEL,
    bevelOffset: -BEVEL,
    bevelSegments: 2,
  });
  geometry.rotateX(Math.PI / 2).translate(0, -BEVEL, 0);
  shared.shapes.set(kind, geometry);
  return geometry;
}

function makeKey(shared: Shared, key: Key): Mesh {
  const mesh = shadowed(
    new Mesh(shape(shared, key), key.black ? shared.black : shared.white),
  );
  const centreZ = -KEY_LENGTH / 2;
  mesh.position.set(stageX(key.midi), key.black ? BLACK_RISE : 0, centreZ);
  if (!key.black) mesh.add(sticker(shared, key.midi));
  const pad = shared.track.pad(key.midi, { centreZ, topY: 0 });
  const back = Math.min(...key.top.map((p) => p.z));
  const rear = key.top
    .filter((p) => p.z === back)
    .map((p) => (p.x - key.x) / pitchMm);
  const left = Math.min(...rear);
  const right = Math.max(...rear);
  pad.position.x = (left + right) / 2;
  pad.scale.x = ((right - left) * pitchMm) / key.width;
  mesh.add(pad);
  return mesh;
}

function block(
  size: readonly [number, number, number],
  material: Material,
  at: readonly [number, number, number],
): Mesh {
  const mesh = shadowed(new Mesh(new BoxGeometry(...size), material));
  mesh.position.set(...at);
  return mesh;
}

const FELT_DEPTH = 0.26;
const FELT_Z = KEYBOARD_BACK_Z + 0.4 + FELT_DEPTH / 2;

function keybed(): Mesh {
  return block([width + 0.3, 0.5, KEY_LENGTH + 0.2], keybedMaterial(), [
    centreX,
    -0.75,
    0,
  ]);
}

function felt(): Mesh {
  return block([width + 0.3, 0.1, FELT_DEPTH], feltMaterial(), [
    centreX,
    -0.02,
    FELT_Z,
  ]);
}

function buildBody(): Group {
  const depth = KEY_LENGTH + 0.8;
  const chassis = chassisMaterial();
  const body = new Group();
  const bed = block([width + 1.4, 0.8, depth], chassis, [centreX, -1.35, 0]);
  const cheek = (x: number): Mesh =>
    block([0.6, 1.6, depth], chassis, [x, -0.5, 0]);
  const rail = block([width + 1.4, 1.1, 0.5], trimMaterial(), [
    centreX,
    -0.45,
    KEYBOARD_BACK_Z + 0.15,
  ]);
  body.add(
    bed,
    keybed(),
    felt(),
    cheek(centreX - width / 2 - 0.5),
    cheek(centreX + width / 2 + 0.5),
    rail,
  );
  return body;
}

function buildKeys(shared: Shared): { group: Group; keys: Map<number, Mesh> } {
  const keys = new Map<number, Mesh>();
  for (const key of profile) keys.set(key.midi, makeKey(shared, key));
  const group = new Group();
  group.add(...keys.values());
  return { group, keys };
}

interface LaneKind {
  geometry: PlaneGeometry;
  material: MeshStandardMaterial;
  lift: number;
}

function laneKinds(): { white: LaneKind; black: LaneKind } {
  const material = (color: string): MeshStandardMaterial =>
    new MeshStandardMaterial({ color, roughness: 0.85 });
  return {
    white: {
      geometry: new PlaneGeometry(whiteWidth, LANE_LENGTH),
      material: material(LANE_WHITE),
      lift: LIFT,
    },
    black: {
      geometry: new PlaneGeometry(blackWidth, LANE_LENGTH),
      material: material(LANE_BLACK),
      lift: LIFT * 2,
    },
  };
}

function laneBase(): Mesh {
  const base = new Mesh(
    new PlaneGeometry(width + 1.4, LANE_LENGTH),
    new MeshStandardMaterial({ color: LANE_BASE, roughness: 0.9 }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(centreX, 0, LANE_CENTRE_Z);
  base.receiveShadow = true;
  return base;
}

function lane(pitch: number, kind: LaneKind): Mesh {
  const mesh = new Mesh(kind.geometry, kind.material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(stageX(pitch), kind.lift, LANE_CENTRE_Z);
  mesh.receiveShadow = true;
  return mesh;
}

function buildLanes(): { group: Group; lanes: Map<number, Mesh> } {
  const kinds = laneKinds();
  const lanes = new Map<number, Mesh>();
  for (const key of profile)
    lanes.set(key.midi, lane(key.midi, key.black ? kinds.black : kinds.white));
  const group = new Group();
  group.add(laneBase(), ...lanes.values());
  return { group, lanes };
}

function sunLight(): DirectionalLight {
  const sun = new DirectionalLight("#fff0df", 2.65);
  sun.position.set(centreX - 16, 15, -5);
  sun.target.position.set(centreX, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.camera.left = -(width / 2 + 2);
  sun.shadow.camera.right = width / 2 + 2;
  sun.shadow.camera.top = KEY_LENGTH / 2 + 6;
  sun.shadow.camera.bottom = -(KEY_LENGTH / 2 + 6);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  return sun;
}

function rimLight(): DirectionalLight {
  const rim = new DirectionalLight("#dce6ff", 0.38);
  rim.position.set(centreX, 7, 10);
  rim.target.position.set(centreX, 0, 0);
  rim.castShadow = false;
  return rim;
}

function buildLights(): Object3D[] {
  const sun = sunLight();
  const rim = rimLight();
  return [
    new HemisphereLight("#e8efff", "#a5735f", 0.58),
    new AmbientLight("#ffffff", 0.06),
    sun,
    sun.target,
    rim,
    rim.target,
  ];
}

export function limitShadows(scene: Scene) {
  for (const light of scene.children) {
    if (light instanceof DirectionalLight && light.castShadow)
      light.shadow.mapSize.clampScalar(1, FAST_SHADOW_MAP_SIZE);
  }
}

export function keyOfHits(
  keys: ReadonlyMap<number, Object3D>,
  hits: readonly Pick<Intersection, "object">[],
): number | null {
  const owners = new Map<Object3D, number>();
  for (const [pitch, key] of keys) owners.set(key, pitch);
  for (const hit of hits) {
    for (
      let node: Object3D | null = hit.object;
      node !== null;
      node = node.parent
    ) {
      const pitch = owners.get(node);
      if (pitch !== undefined) return pitch;
    }
  }
  return null;
}

export function clampTravel(down: number): number {
  return Math.min(1, Math.max(0, down));
}

function markKey(key: Mesh | undefined, pitch: number, on: boolean): void {
  if (key) key.rotation.x = keyAt(pitch, on ? 1 : 0).angle;
}

type KeyState = { pressed: boolean; target: boolean };

function pickMaterial(
  state: KeyState,
  black: boolean,
  materials: Record<
    "target" | "white" | "black" | "pressedWhite" | "pressedBlack",
    Material
  >,
): Material {
  if (state.target) return materials.target;
  if (state.pressed)
    return black ? materials.pressedBlack : materials.pressedWhite;
  return black ? materials.black : materials.white;
}

export interface PlayOptions {
  makeCanvas?: () => CanvasSource;
  barPool?: BarPoolOptions;
  fast?: boolean;
}

export function createPlayScene(options: PlayOptions = {}): PlayScene {
  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  const shared = createShared();
  const keyboard = buildKeys(shared);
  const lanes = buildLanes();
  const labels: LabelSet =
    options.makeCanvas === undefined
      ? NO_LABELS
      : createLabels(options.makeCanvas);
  const badges: BadgeSet =
    options.makeCanvas === undefined
      ? NO_BADGES
      : createBadges(options.makeCanvas);
  const pool = createBarPool(labels, badges, options.barPool);
  const hand = createHand(badges);
  const opacity = handOpacity();
  opacity.add(hand.group);
  const room = buildRoom();
  const skeleton = skeletonOverlay();
  skeleton.group.visible = false;
  const models = new Group();
  const handModels = new Group();
  handModels.add(hand.group);
  models.add(keyboard.group, buildBody(), handModels);
  const layer = cloudLayer();
  const completion = roomLayer();
  scene.add(room, completion.group, models, layer.points, skeleton.group);
  const notes = new Group();
  notes.add(shared.track.hitLine, pool.group);
  scene.add(lanes.group, notes, ...buildLights());
  if (options.fast) limitShadows(scene);
  const camera = new PerspectiveCamera(FOV, 1, 1, 600);
  const raycaster = new Raycaster();
  let current: Viewpoint | "free" = "top";
  const projection = createProjection(camera);

  const fit = (aspect: number, registered?: Camera) =>
    projection.fit(
      current,
      aspect,
      current === "matched" ? registered : undefined,
    );
  fit(1);

  function showSurfaces() {
    const overlay = isCloudView(current) && layer.points.visible;
    models.visible = !overlay || current !== "cloud";
    handModels.visible = models.visible;
    layer.points.material.depthTest = !overlay;
    layer.points.renderOrder = overlay ? 4 : 0;
  }

  const cloud: ReturnType<typeof cloudLayer> = {
    points: layer.points,
    update(samples, visible) {
      layer.update(samples, visible);
      showSurfaces();
    },
  };

  function showRoom() {
    const completed = completion.active() && current !== "top";
    completion.group.visible = completed;
    room.visible = current !== "top" && notes.visible && !completed;
  }

  function setRoomLayer(build: RoomBuild | undefined) {
    completion.update(build);
    showRoom();
  }

  function orientNotes(upright: boolean) {
    notes.rotation.x = upright ? Math.PI / 2 : 0;
    if (upright) notes.scale.set(1, -1, FRONT_TIME_SCALE);
    else notes.scale.set(1, 1, 1);
    notes.position.set(
      0,
      upright ? FRONT_HIT_Y + HIT_Z * FRONT_TIME_SCALE : 0,
      upright ? KEYBOARD_BACK_Z - 0.1 : 0,
    );
  }

  function standTrack(upright: boolean) {
    notes.visible = !isCloudView(current) && current !== "matched";
    lanes.group.visible = !upright && notes.visible;
    skeleton.group.visible = current === "realistic";
    showSurfaces();
    showRoom();
    orientNotes(upright);
    for (const slot of pool.group.children) slot.scale.x = upright ? -1 : 1;
  }

  const setViewpoint = (next: Viewpoint): void => {
    current = next;
    standTrack(next === "front");
    fit(camera.aspect);
  };
  const setFreeCamera = (): void => {
    current = "free";
    standTrack(false);
  };

  const target = new MeshBasicMaterial({ color: "#ffcb19", toneMapped: false });
  const materials = {
    target,
    white: shared.white,
    black: shared.black,
    pressedWhite: new MeshStandardMaterial({
      color: "#5ec8ff",
      roughness: 0.4,
    }),
    pressedBlack: new MeshStandardMaterial({
      color: "#3b8fd9",
      roughness: 0.4,
    }),
  };
  const shadows = contactShadows();
  for (const material of [
    ...Object.values(materials),
    ...shared.strips.values(),
    shared.dot,
  ])
    material.onBeforeCompile = shadows.compile;
  const states = new Map<number, KeyState>();
  const mark = (pitch: number, kind: Mark, on: boolean): void => {
    const key = keyboard.keys.get(pitch);
    if (!key) return;
    const state = states.get(pitch) ?? { pressed: false, target: false };
    state[kind] = on;
    states.set(pitch, state);
    if (kind === "pressed") markKey(key, pitch, on);
    key.material = pickMaterial(state, keyAt(pitch).black, materials);
  };

  const setKeyTravel = (pitch: number, down: number): void => {
    const key = keyboard.keys.get(pitch);
    if (key) key.rotation.x = keyAt(pitch, clampTravel(down)).angle;
  };

  const noEffects: PadEffects = new Map();
  const update = (game: GameScene | null, nowMs: number): void => {
    pool.update(barFrameOf(game, nowMs));
    shared.track.apply(
      game === null
        ? noEffects
        : padEffects(game.notes, game.songSec, game.pads, nowMs),
    );
  };

  const pick = (x: number, y: number): number | null => {
    if (!projection.contains(x, y)) return null;
    scene.updateMatrixWorld(true);
    raycaster.setFromCamera(new Vector2(x, y), camera);
    return keyOfHits(
      keyboard.keys,
      raycaster.intersectObjects(keyboard.group.children, true),
    );
  };

  return {
    opacity,
    setContacts: shadows.update,
    scene,
    models,
    handModels,
    cloud,
    roomLayer: completion,
    setRoomLayer,
    skeleton,
    camera,
    keys: keyboard.keys,
    lanes: lanes.lanes,
    mark,
    setKeyTravel,
    update,
    setHand: hand.apply,
    bars: pool.snapshot,
    hand: hand.state,
    pads: shared.track.states,
    fit,
    viewpoint: () => current,
    setViewpoint,
    setFreeCamera,
    target: projection.target,
    pick,
  };
}
