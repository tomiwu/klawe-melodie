import {
  BoxGeometry,
  CapsuleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Sprite,
  SpriteMaterial,
  type Texture,
} from "three";
import { fingerX } from "../hand/layout";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import type { Hand as Side } from "../songs/types";
import { FINGERS, type BadgeSet } from "./badges";
import { ELEVATION_DEG } from "./camera";
import { HIT_LINE_DEPTH, HIT_LINE_LIFT } from "./track";
import { HIT_Z } from "./timing";

export const FINGER_LENGTHS = [1.7, 2.2, 2.4, 2.2, 1.8] as const;
export const FINGER_RADIUS = 0.2;
export const REST_ANGLE = 0.3;
export const PRESS_ANGLE = 0.75;
export const KNUCKLE_Z = 2.2;
export const BADGE_Y = 2.1;
export const BADGE_SIZE = 0.8;
export const BADGE_CURRENT = 1.35;
export const BADGE_OTHER = 0.8;
export const BADGE_OTHER_OPACITY = 0.55;
export const HIT_LINE_CLEARANCE = 0.3;

const SKIN = "#369eff";
const SLEEVE = "#1e5bb8";
const PALM_Y = 1.45;

export interface HandState {
  visible: boolean;
  x: number;
  finger: number | null;
  hand: Side | null;
  mirrored: boolean;
  down: number[];
}

export interface Hand {
  group: Group;
  fingers: readonly Group[];
  badges: readonly Sprite[];
  apply: (pose: HandPose, cue: HandCue | null) => void;
  state: () => HandState;
}

export function fingerLength(finger: number): number {
  return FINGER_LENGTHS[finger - 1] ?? 2;
}

export function knuckleY(finger: number): number {
  return fingerLength(finger) * Math.sin(PRESS_ANGLE) + FINGER_RADIUS;
}

export function fingerAngle(down: number): number {
  return REST_ANGLE + (PRESS_ANGLE - REST_ANGLE) * down;
}

export function sightlineZ(z: number, y: number): number {
  const slope = Math.tan((ELEVATION_DEG * Math.PI) / 180);
  return z - (y - HIT_LINE_LIFT) / slope;
}

export function hitLineGuard(): number {
  return HIT_Z + HIT_LINE_DEPTH + HIT_LINE_CLEARANCE;
}

export const GHOST_Z = -0.82;
function ghost(color: string): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    emissive: 0x104578,
    roughness: 0.4,
    opacity: 0.46,
    transparent: true,
    depthWrite: false,
  });
}

function box(
  size: readonly [number, number, number],
  material: MeshStandardMaterial,
  at: readonly [number, number, number],
): Mesh {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...at);
  return mesh;
}

function buildFinger(finger: number, material: MeshStandardMaterial): Group {
  const length = fingerLength(finger);
  const group = new Group();
  const bone = new Mesh(
    new CapsuleGeometry(FINGER_RADIUS, length - 2 * FINGER_RADIUS, 6, 12),
    material,
  );
  bone.rotation.x = Math.PI / 2;
  bone.position.z = -length / 2;
  group.add(bone);
  group.position.set(fingerX(finger), knuckleY(finger), KNUCKLE_Z);
  group.rotation.x = -REST_ANGLE;
  return group;
}

function buildBadge(finger: number, badges: BadgeSet): Sprite {
  const map = badges.texture(finger);
  const sprite = new Sprite(
    new SpriteMaterial({ map, transparent: true, depthWrite: false }),
  );
  sprite.visible = map !== null;
  sprite.position.set(fingerX(finger), BADGE_Y, KNUCKLE_Z - 0.2);
  sprite.scale.set(BADGE_SIZE, BADGE_SIZE, 1);
  return sprite;
}

function showTexture(sprite: Sprite, map: Texture | null): void {
  if (map === null || sprite.material.map === map) return;
  sprite.material.map = map;
  sprite.material.needsUpdate = true;
}

function poseBadges(
  badges: readonly Sprite[],
  current: number | null,
  look: (finger: number) => Texture | null,
): void {
  for (const [at, sprite] of badges.entries()) {
    showTexture(sprite, look(at + 1));
    const isCurrent = current === at + 1;
    const size = BADGE_SIZE * (isCurrent ? BADGE_CURRENT : BADGE_OTHER);
    sprite.scale.set(size, size, 1);
    sprite.material.opacity = isCurrent ? 1 : BADGE_OTHER_OPACITY;
  }
}

export function createHand(badges: BadgeSet): Hand {
  const material = ghost(SKIN);
  const group = new Group();
  group.position.z = GHOST_Z;
  group.scale.set(1, 0.64, 0.58);
  const fingers = FINGERS.map((finger) => buildFinger(finger, material));
  const sprites = FINGERS.map((finger) => buildBadge(finger, badges));
  const palm = box([4.8, 0.5, 1.3], material, [2, PALM_Y, KNUCKLE_Z + 0.55]);
  const sleeve = box([4.2, 0.7, 0.65], ghost(SLEEVE), [
    2,
    1.25,
    KNUCKLE_Z + 1.5,
  ]);
  group.add(palm, sleeve, ...fingers, ...sprites);
  group.visible = false;
  let finger: number | null = null;
  let side: Side | null = null;
  let down: number[] = [];

  const apply = (pose: HandPose, cue: HandCue | null): void => {
    finger = cue?.finger ?? null;
    side = cue?.hand ?? null;
    group.scale.x = side === "L" ? -1 : 1;
    down = [...pose.down];
    group.visible = cue !== null;
    group.position.x = pose.x;
    for (const [at, bone] of fingers.entries()) {
      bone.rotation.x = -fingerAngle(pose.down[at] ?? 0);
    }
    poseBadges(sprites, finger, (at) => badges.texture(at, side));
  };

  const state = (): HandState => ({
    visible: group.visible,
    x: group.position.x,
    finger,
    hand: side,
    mirrored: group.scale.x < 0,
    down,
  });

  return { group, fingers, badges: sprites, apply, state };
}
