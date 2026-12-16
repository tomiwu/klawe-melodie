// The 3D scene of the hand view (issue 34): a keyboard of 15 white keys, the
// right hand and the finger badges. It only builds and moves Three.js
// objects. It needs no WebGL, so tests run it in Node. The renderer and the
// canvas live in `view.ts` and in the browser entry.
import {
  AmbientLight,
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PerspectiveCamera,
  Scene,
  Sprite,
  SpriteMaterial,
  type Texture,
} from "three";
import { KEY_COLOURS, colourOf, isMiddleC } from "../notes/colours";
import type { HandCue } from "./guide";
import { BLACK_PITCHES, WHITE_PITCHES, fingerX, keyX } from "./layout";
import type { HandPose } from "./motion";

// Sizes in white-key units (1 unit is about 2.3 cm).
const KEY_LENGTH = 6;
const KEY_HEIGHT = 0.5;
const KEY_GAP = 0.06;
const BLACK_LENGTH = 3.6;
const BLACK_HEIGHT = 0.6;
const BLACK_WIDTH = 0.6;
// A key goes down this far when a finger presses it.
const KEY_TRAVEL = 0.18;

// The colour strip of a white key is near the front, like the strip of the
// on-screen key: 70 % of the key width and 10 % of its length.
const STRIP_WIDTH = (1 - KEY_GAP) * 0.7;
const STRIP_DEPTH = KEY_LENGTH * 0.1;
const STRIP_Z = KEY_LENGTH / 2 - 0.4 - STRIP_DEPTH / 2;
const DOT_RADIUS = 0.1;

const WOOD = "#3e2723";
const SKIN = "#f1c7a0";
const SLEEVE = "#1e5bb8";

// Finger lengths from the thumb to the pinky.
const FINGER_LENGTHS = [1.7, 2.2, 2.4, 2.2, 1.8] as const;
const FINGER_RADIUS = 0.2;
// Angle of a finger at rest and when it presses, in radians below level.
const REST_ANGLE = 0.3;
const PRESS_ANGLE = 0.75;
// Where the knuckles are: the hand floats above the keys.
const KNUCKLE_Z = 1.4;

const BADGE_Y = 2.8;
const BADGE_SIZE = 0.9;
const BADGE_CURRENT = 1.35;
const BADGE_OTHER = 0.8;
const BADGE_OTHER_OPACITY = 0.55;

export interface HandScene {
  scene: Scene;
  camera: PerspectiveCamera;
  // The white keys and the black keys by pitch.
  keys: ReadonlyMap<number, Mesh>;
  // The hand group. Its x is the x of the thumb.
  hand: Group;
  // One group per finger, from the thumb. It turns at the knuckle.
  fingers: readonly Group[];
  badges: readonly Sprite[];
  // Put the hand and the keys in the pose. `cue` names the current key.
  apply: (pose: HandPose, cue: HandCue | null) => void;
  // Fit the camera to a window with this width / height.
  fit: (aspect: number) => void;
}

// Makes the texture of a finger badge. The browser draws a number on a
// canvas. Tests give a plain texture.
export type BadgeTexture = (finger: number) => Texture;

function material(colour: string): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: colour, roughness: 0.6 });
}

function box(
  size: readonly [number, number, number],
  colour: string,
  at: readonly [number, number, number],
): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material(colour));
  mesh.position.set(...at);
  return mesh;
}

// Note colours use an unlit material: the light must not change them.
function flat(colour: string): MeshBasicMaterial {
  return new MeshBasicMaterial({ color: colour });
}

function sticker(pitch: number): Group {
  const group = new Group();
  const strip = new Mesh(
    new PlaneGeometry(STRIP_WIDTH, STRIP_DEPTH),
    flat(colourOf(pitch)),
  );
  group.add(strip);
  if (isMiddleC(pitch)) {
    const dot = new Mesh(new CircleGeometry(DOT_RADIUS, 16), flat("#ffffff"));
    dot.position.z = 0.01;
    group.add(dot);
  }
  group.rotation.x = -Math.PI / 2;
  group.position.set(0, KEY_HEIGHT / 2 + 0.01, STRIP_Z);
  return group;
}

function whiteKey(pitch: number): Mesh {
  const key = box([1 - KEY_GAP, KEY_HEIGHT, KEY_LENGTH], KEY_COLOURS.white, [
    keyX(pitch) ?? 0,
    homeY(pitch),
    0,
  ]);
  key.add(sticker(pitch));
  return key;
}

function blackKey(pitch: number): Mesh {
  return box([BLACK_WIDTH, BLACK_HEIGHT, BLACK_LENGTH], KEY_COLOURS.black, [
    keyX(pitch) ?? 0,
    homeY(pitch),
    -(KEY_LENGTH - BLACK_LENGTH) / 2,
  ]);
}

function buildKeyboard(): { group: Group; keys: Map<number, Mesh> } {
  const group = new Group();
  const keys = new Map<number, Mesh>();
  const width = WHITE_PITCHES.length;
  group.add(
    box([width + 1, 1.2, KEY_LENGTH + 2], WOOD, [width / 2, -1.1, 0.3]),
  );
  for (const pitch of WHITE_PITCHES) keys.set(pitch, whiteKey(pitch));
  for (const pitch of BLACK_PITCHES) keys.set(pitch, blackKey(pitch));
  group.add(...keys.values());
  return { group, keys };
}

// The knuckle height that lets the tip of a finger touch a key at full press.
function knuckleY(finger: number): number {
  const length = FINGER_LENGTHS[finger - 1] ?? 2;
  return length * Math.sin(PRESS_ANGLE) + FINGER_RADIUS;
}

function buildFinger(finger: number): Group {
  const length = FINGER_LENGTHS[finger - 1] ?? 2;
  const group = new Group();
  const bone = new Mesh(
    new CapsuleGeometry(FINGER_RADIUS, length - 2 * FINGER_RADIUS, 6, 12),
    material(SKIN),
  );
  // The capsule is along y. Lay it along -z, from the knuckle to the tip.
  bone.rotation.x = Math.PI / 2;
  bone.position.z = -length / 2;
  group.add(bone);
  group.position.set(fingerX(finger), knuckleY(finger), KNUCKLE_Z);
  group.rotation.x = -REST_ANGLE;
  return group;
}

function badge(finger: number, texture: BadgeTexture): Sprite {
  const sprite = new Sprite(
    new SpriteMaterial({ map: texture(finger), transparent: true }),
  );
  sprite.position.set(fingerX(finger), BADGE_Y, KNUCKLE_Z - 0.6);
  sprite.scale.set(BADGE_SIZE, BADGE_SIZE, 1);
  return sprite;
}

function buildHand(texture: BadgeTexture) {
  const hand = new Group();
  const numbers = [1, 2, 3, 4, 5];
  const fingers = numbers.map(buildFinger);
  const badges = numbers.map((finger) => badge(finger, texture));
  const palm = box([4.8, 0.5, 1.3], SKIN, [2, 1.45, KNUCKLE_Z + 0.55]);
  const sleeve = box([4.2, 0.9, 3], SLEEVE, [2, 1.25, KNUCKLE_Z + 2.9]);
  hand.add(palm, sleeve, ...fingers, ...badges);
  return { hand, fingers, badges };
}

function lights(): [AmbientLight, DirectionalLight] {
  const sun = new DirectionalLight("#ffffff", 2.2);
  sun.position.set(6, 12, 8);
  return [new AmbientLight("#ffffff", 1.4), sun];
}

// How far the camera is, so that the whole keyboard is in view.
const FOV = 16;
const MIN_DISTANCE = 12;
const KEYBOARD_HALF_WIDTH = 10.5;
// Half of the height of the part that must stay in view: from the badges to
// the colour strips at the front of the keys. A wide, low window would
// otherwise cut the strips off.
const VIEW_HALF_HEIGHT = 3.4;

export function cameraDistance(aspect: number): number {
  const halfHeight = Math.tan((FOV / 2) * (Math.PI / 180));
  const byWidth = KEYBOARD_HALF_WIDTH / (halfHeight * aspect);
  const byHeight = VIEW_HALF_HEIGHT / halfHeight;
  return Math.max(MIN_DISTANCE, byWidth, byHeight);
}

// The camera is behind the player, above the keys, and looks down at them.
const LOOK_AT_X = WHITE_PITCHES.length / 2;
const LOOK_AT_Z = -0.3;
const DIRECTION = [0, 0.64, 0.77] as const;

function placeCamera(camera: PerspectiveCamera, aspect: number): void {
  const distance = cameraDistance(aspect);
  camera.aspect = aspect;
  camera.position.set(
    LOOK_AT_X + DIRECTION[0] * distance,
    DIRECTION[1] * distance,
    DIRECTION[2] * distance,
  );
  camera.lookAt(LOOK_AT_X, 0.8, LOOK_AT_Z);
  camera.updateProjectionMatrix();
}

// The y of a key that no finger presses. The top of a white key is at y 0.
// A black key is a little higher.
const BLACK_RISE = 0.25;

function homeY(pitch: number): number {
  return BLACK_PITCHES.includes(pitch)
    ? BLACK_RISE - BLACK_HEIGHT / 2
    : -KEY_HEIGHT / 2;
}

function lightKey(key: Mesh, on: boolean): void {
  const target = key.material as MeshStandardMaterial;
  target.emissive = new Color(on ? KEY_COLOURS.target : "#000000");
  target.emissiveIntensity = on ? 0.55 : 0;
}

function poseFingers(fingers: readonly Group[], pose: HandPose): void {
  for (const [at, finger] of fingers.entries()) {
    const down = pose.down[at] ?? 0;
    finger.rotation.x = -(REST_ANGLE + (PRESS_ANGLE - REST_ANGLE) * down);
  }
}

// The badge of the finger that should play is large. The others are small.
function poseBadges(badges: readonly Sprite[], current: number | null): void {
  for (const [at, sprite] of badges.entries()) {
    const isCurrent = current === at + 1;
    const size = BADGE_SIZE * (isCurrent ? BADGE_CURRENT : BADGE_OTHER);
    sprite.scale.set(size, size, 1);
    sprite.material.opacity = isCurrent ? 1 : BADGE_OTHER_OPACITY;
  }
}

// The key of the cue is lit. It goes down with the finger that presses it.
function poseKeys(
  keys: ReadonlyMap<number, Mesh>,
  pose: HandPose,
  cue: HandCue | null,
): void {
  const down = pose.down[(cue?.finger ?? 0) - 1] ?? 0;
  for (const [pitch, key] of keys) {
    const target = cue?.pitch === pitch;
    lightKey(key, target);
    key.position.y = homeY(pitch) - (target ? KEY_TRAVEL * down : 0);
  }
}

export function createHandScene(texture: BadgeTexture): HandScene {
  const scene = new Scene();
  scene.background = new Color("#121212");
  const keyboard = buildKeyboard();
  const { hand, fingers, badges } = buildHand(texture);
  scene.add(keyboard.group, hand, ...lights());
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);
  placeCamera(camera, 1);

  const apply = (pose: HandPose, cue: HandCue | null): void => {
    hand.position.x = pose.x;
    poseFingers(fingers, pose);
    poseBadges(badges, cue?.finger ?? null);
    poseKeys(keyboard.keys, pose, cue);
  };

  return {
    scene,
    camera,
    keys: keyboard.keys,
    hand,
    fingers,
    badges,
    apply,
    fit: (aspect) => {
      placeCamera(camera, aspect);
    },
  };
}
