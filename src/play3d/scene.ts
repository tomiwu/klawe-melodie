import {
  AmbientLight,
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  Scene,
  Vector2,
  type Intersection,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { KEY_COLOURS, colourOf, isMiddleC } from "../notes/colours";
import { BLACK_PITCHES, WHITE_PITCHES, keyX } from "../hand/layout";
import type { KeyboardView, Mark } from "../ui/keyboard";
import type { GameScene } from "../render/blocks";
import { padEffects, type PadEffects } from "../render/pads";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import { NO_BADGES, createBadges, type BadgeSet } from "./badges";
import { createBarPool, type BarInfo } from "./bars";
import { FOV, KEYBOARD_BACK_Z, fitCamera } from "./camera";
import { barFrameOf } from "./frame";
import { createHand, type HandState } from "./hand";
import { NO_LABELS, createLabels, type LabelSet } from "./labels";
import { createTrack, type PadState, type Track } from "./track";

export const KEY_LENGTH = 6;
export const KEY_HEIGHT = 0.5;
export const KEY_GAP = 0.06;
export const BLACK_LENGTH = 3.6;
export const BLACK_HEIGHT = 0.6;
export const BLACK_WIDTH = 0.6;
export const BLACK_RISE = 0.25;
export const KEY_TRAVEL = 0.14;
export const LANE_LENGTH = 70;
export const SHADOW_MAP_SIZE = 1024;

const LANE_CENTRE_Z = KEYBOARD_BACK_Z - 0.1 - LANE_LENGTH / 2;
const BEVEL = 0.05;
const STRIP_WIDTH = (1 - KEY_GAP) * 0.7;
const STRIP_DEPTH = KEY_LENGTH * 0.1;
const STRIP_Z = KEY_LENGTH / 2 - 0.4 - STRIP_DEPTH / 2;
const DOT_RADIUS = 0.1;
const LIFT = 0.01;
const BODY_WOOD = "#3e2723";
const CHEEK_WOOD = "#4e342e";
const LANE_BASE = "#0b0b10";
const LANE_WHITE = "#1b1b26";
const LANE_BLACK = "#101018";
const BACKGROUND = "#0b0b10";

export interface PlayScene {
  scene: Scene;
  camera: PerspectiveCamera;
  keys: ReadonlyMap<number, Mesh>;
  lanes: ReadonlyMap<number, Mesh>;
  mark: KeyboardView["mark"];
  update: (game: GameScene | null, nowMs: number) => void;
  setHand: (pose: HandPose, cue: HandCue | null) => void;
  bars: () => BarInfo[];
  hand: () => HandState;
  pads: () => PadState[];
  fit: (aspect: number) => void;
  pick: (x: number, y: number) => number | null;
}

interface Shared {
  white: MeshPhysicalMaterial;
  black: MeshStandardMaterial;
  whiteGeometry: RoundedBoxGeometry;
  blackGeometry: RoundedBoxGeometry;
  stripGeometry: PlaneGeometry;
  dotGeometry: CircleGeometry;
  dot: MeshBasicMaterial;
  strips: Map<string, MeshBasicMaterial>;
  track: Track;
}

function createShared(): Shared {
  return {
    track: createTrack(-KEY_LENGTH / 2),
    white: new MeshPhysicalMaterial({
      color: KEY_COLOURS.white,
      roughness: 0.28,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    }),
    black: new MeshStandardMaterial({
      color: KEY_COLOURS.black,
      roughness: 0.42,
      metalness: 0.1,
    }),
    whiteGeometry: new RoundedBoxGeometry(
      1 - KEY_GAP,
      KEY_HEIGHT,
      KEY_LENGTH,
      3,
      BEVEL,
    ),
    blackGeometry: new RoundedBoxGeometry(
      BLACK_WIDTH,
      BLACK_HEIGHT,
      BLACK_LENGTH,
      3,
      BEVEL,
    ),
    stripGeometry: new PlaneGeometry(STRIP_WIDTH, STRIP_DEPTH),
    dotGeometry: new CircleGeometry(DOT_RADIUS, 16),
    dot: new MeshBasicMaterial({ color: "#ffffff" }),
    strips: new Map(),
  };
}

function stripMaterial(shared: Shared, colour: string): MeshBasicMaterial {
  const known = shared.strips.get(colour);
  if (known) return known;
  const made = new MeshBasicMaterial({ color: colour });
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
  group.position.set(0, KEY_HEIGHT / 2 + LIFT, STRIP_Z);
  return group;
}

export function homeY(pitch: number): number {
  return BLACK_PITCHES.includes(pitch)
    ? BLACK_RISE - BLACK_HEIGHT / 2
    : -KEY_HEIGHT / 2;
}

function shadowed(mesh: Mesh): Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function whiteKey(shared: Shared, pitch: number): Mesh {
  const key = shadowed(new Mesh(shared.whiteGeometry, shared.white));
  key.position.set(keyX(pitch) ?? 0, homeY(pitch), 0);
  key.add(
    sticker(shared, pitch),
    shared.track.pad(pitch, { centreZ: 0, topY: KEY_HEIGHT / 2 }),
  );
  return key;
}

function blackKey(shared: Shared, pitch: number): Mesh {
  const key = shadowed(new Mesh(shared.blackGeometry, shared.black));
  const centreZ = -(KEY_LENGTH - BLACK_LENGTH) / 2;
  key.position.set(keyX(pitch) ?? 0, homeY(pitch), centreZ);
  key.add(shared.track.pad(pitch, { centreZ, topY: BLACK_HEIGHT / 2 }));
  return key;
}

function plank(
  size: readonly [number, number, number],
  colour: string,
  at: readonly [number, number, number],
  roughness: number,
): Mesh {
  const mesh = shadowed(
    new Mesh(
      new BoxGeometry(...size),
      new MeshStandardMaterial({ color: colour, roughness }),
    ),
  );
  mesh.position.set(...at);
  return mesh;
}

function buildBody(): Group {
  const width = WHITE_PITCHES.length;
  const depth = KEY_LENGTH + 0.8;
  const body = new Group();
  const bed = plank(
    [width + 1.4, 0.8, depth],
    BODY_WOOD,
    [width / 2, -0.9, 0],
    0.55,
  );
  const cheek = (x: number): Mesh =>
    plank([0.6, 1.6, depth], CHEEK_WOOD, [x, -0.5, 0], 0.45);
  const rail = plank(
    [width + 1.4, 1.1, 0.5],
    BODY_WOOD,
    [width / 2, -0.45, KEYBOARD_BACK_Z + 0.15],
    0.5,
  );
  body.add(bed, cheek(-0.5), cheek(width + 0.5), rail);
  return body;
}

function buildKeys(shared: Shared): { group: Group; keys: Map<number, Mesh> } {
  const keys = new Map<number, Mesh>();
  for (const pitch of WHITE_PITCHES) keys.set(pitch, whiteKey(shared, pitch));
  for (const pitch of BLACK_PITCHES) keys.set(pitch, blackKey(shared, pitch));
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
      geometry: new PlaneGeometry(1 - KEY_GAP, LANE_LENGTH),
      material: material(LANE_WHITE),
      lift: LIFT,
    },
    black: {
      geometry: new PlaneGeometry(BLACK_WIDTH, LANE_LENGTH),
      material: material(LANE_BLACK),
      lift: LIFT * 2,
    },
  };
}

function laneBase(): Mesh {
  const base = new Mesh(
    new PlaneGeometry(WHITE_PITCHES.length + 1.4, LANE_LENGTH),
    new MeshStandardMaterial({ color: LANE_BASE, roughness: 0.9 }),
  );
  base.rotation.x = -Math.PI / 2;
  base.position.set(WHITE_PITCHES.length / 2, 0, LANE_CENTRE_Z);
  base.receiveShadow = true;
  return base;
}

function lane(pitch: number, kind: LaneKind): Mesh {
  const mesh = new Mesh(kind.geometry, kind.material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(keyX(pitch) ?? 0, kind.lift, LANE_CENTRE_Z);
  mesh.receiveShadow = true;
  return mesh;
}

function buildLanes(): { group: Group; lanes: Map<number, Mesh> } {
  const kinds = laneKinds();
  const lanes = new Map<number, Mesh>();
  for (const pitch of WHITE_PITCHES) lanes.set(pitch, lane(pitch, kinds.white));
  for (const pitch of BLACK_PITCHES) lanes.set(pitch, lane(pitch, kinds.black));
  const group = new Group();
  group.add(laneBase(), ...lanes.values());
  return { group, lanes };
}

function buildLights(): Object3D[] {
  const sun = new DirectionalLight("#fff4e8", 1.65);
  sun.position.set(WHITE_PITCHES.length / 2 + 4, 14, 9);
  sun.target.position.set(WHITE_PITCHES.length / 2, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.camera.left = -11;
  sun.shadow.camera.right = 11;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 40;
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 3;
  return [
    new HemisphereLight("#e4eeff", "#3a3a4a", 0.5),
    new AmbientLight("#ffffff", 0.17),
    sun,
    sun.target,
  ];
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

function markKey(key: Mesh | undefined, pitch: number, on: boolean): void {
  if (key) key.position.y = homeY(pitch) - (on ? KEY_TRAVEL : 0);
}

export interface PlayOptions {
  makeCanvas?: () => HTMLCanvasElement;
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
  const pool = createBarPool(labels, badges);
  const hand = createHand(badges);
  scene.add(
    keyboard.group,
    buildBody(),
    lanes.group,
    shared.track.hitLine,
    pool.group,
    hand.group,
    ...buildLights(),
  );
  const camera = new PerspectiveCamera(FOV, 1, 1, 600);
  const raycaster = new Raycaster();

  const fit = (aspect: number): void => {
    const { target, position } = fitCamera(aspect);
    camera.aspect = aspect;
    camera.position.set(position.x, position.y, position.z);
    camera.lookAt(target.x, target.y, target.z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  };
  fit(1);

  const target = new MeshBasicMaterial({ color: "#ffcb19" });
  const mark = (pitch: number, kind: Mark, on: boolean): void => {
    const key = keyboard.keys.get(pitch);
    if (kind === "pressed") markKey(key, pitch, on);
    else if (key)
      key.material = on
        ? target
        : BLACK_PITCHES.includes(pitch)
          ? shared.black
          : shared.white;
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
    scene.updateMatrixWorld(true);
    raycaster.setFromCamera(new Vector2(x, y), camera);
    return keyOfHits(
      keyboard.keys,
      raycaster.intersectObjects(keyboard.group.children, true),
    );
  };

  return {
    scene,
    camera,
    keys: keyboard.keys,
    lanes: lanes.lanes,
    mark,
    update,
    setHand: hand.apply,
    bars: pool.snapshot,
    hand: hand.state,
    pads: shared.track.states,
    fit,
    pick,
  };
}
