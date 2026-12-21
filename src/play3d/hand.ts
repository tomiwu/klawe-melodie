import { Group, Sprite, SpriteMaterial, type Texture } from "three";
import { fingerX } from "../hand/layout";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import { teacherHand } from "../hands3d/teacher";
import type { Hand as Side } from "../songs/types";
import { FINGERS, type BadgeSet } from "./badges";
import { keyContact } from "../world/keys";
import { stageX } from "./keyboard";
import type { Output } from "../tracking/session";
import type { Fusion } from "../signal/midi-fusion";
export const BADGE_Y = 2.1;
export const BADGE_SIZE = 0.8;
export const BADGE_CURRENT = 1.35;
const BADGE_OTHER = 0.8;
export const BADGE_OTHER_OPACITY = 0.55;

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
  badges: readonly Sprite[];
  apply: (pose: HandPose, cue: HandCue | null) => void;
  state: () => HandState;
}

export const GUIDE_Z = 1.45;

export function teacherCommand(guide: HandState, pitch: number) {
  const side = guide.hand ?? "R";
  const sign = guide.mirrored ? -1 : 1;
  const tips = FINGERS.map((finger) => ({
    side,
    finger,
    under: null,
    measured: {
      x: guide.x + sign * fingerX(finger),
      y: 0.18,
      z: GUIDE_Z + 0.14 * Math.abs(finger - 3),
    },
  }));
  const output: Output = {
    hands: [
      teacherHand(
        { side, tips, joints: [], scale: 4, state: "tracked" },
        guide.down,
      ),
    ],
    held: [],
    changes: [],
    t: 0,
    drift: false,
    calibration: null,
  };
  const point = keyContact(pitch, { x: stageX(pitch), y: 0, z: GUIDE_Z }, 0);
  const fusion: Fusion = {
    contact: (id) => {
      if (id.side !== side || id.finger !== guide.finger) return;
      const x = tips[id.finger - 1]?.measured.x ?? point.x;
      const weight =
        (guide.down[id.finger - 1] ?? 0) *
        Math.max(0, 1 - Math.abs(x - point.x));
      return { point, weight };
    },
  };
  return { output, fusion };
}

function buildBadge(finger: number, badges: BadgeSet): Sprite {
  const map = badges.texture(finger);
  const sprite = new Sprite(
    new SpriteMaterial({ map, transparent: true, depthWrite: false }),
  );
  sprite.visible = map !== null;
  sprite.renderOrder = 3;
  sprite.position.set(fingerX(finger), BADGE_Y, GUIDE_Z);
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
  const group = new Group();
  const sprites = FINGERS.map((finger) => buildBadge(finger, badges));
  group.add(...sprites);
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

  return { group, badges: sprites, apply, state };
}
