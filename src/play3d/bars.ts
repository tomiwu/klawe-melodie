import {
  Box3,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BLACK_PITCHES, WHITE_PITCHES } from "../hand/layout";
import { blackRise, stageX } from "./keyboard";
import { colourOf, isBlackKey, isMiddleC } from "../notes/colours";
import type { BlockFinger, GameScene } from "../render/blocks";
import type { FallingNote } from "../render/layout";
import type { Hand } from "../songs/types";
import { FINGERS, HANDS, NO_BADGES, badgeKey, type BadgeSet } from "./badges";
import type { LabelSet } from "./labels";
import { layoutMarks } from "./marks";
import { backZ, frontZ, isOnTrack } from "./timing";

export const BAR_HEIGHT = 0.3;
export const BAR_LIFT = 0.3;
export const BLACK_BAR_RISE = blackRise;
export const MAX_BARS = 64;
export const NORMAL_WIDTH = { white: 0.8, black: 0.5 } as const;
export const LARGE_WIDTH = { white: 0.9, black: 0.56 } as const;
const DOT_RADIUS = 0.12;
export const DOT_MARGIN = 0.3;

const BEVEL = 0.12;
const TOP_LIFT = 0.01;
const LESSON_PITCHES: readonly number[] = [...WHITE_PITCHES, ...BLACK_PITCHES];

export type BarPoolOptions = {
  pitches?: readonly number[];
  capacity?: number;
  strict?: boolean;
};

function pitchMap(pitches: readonly number[]): Map<number, number> {
  return new Map(pitches.map((pitch) => [pitch, stageX(pitch)]));
}

interface Sway {
  index: number;
  offset: number;
}

export type BarFrame = Pick<
  GameScene,
  "notes" | "songSec" | "hints" | "large"
> & {
  finger?: BlockFinger | null;
  sway?: Sway | null;
};

export interface BarInfo {
  pitch: number;
  frontZ: number;
  backZ: number;
  x: number;
  finger: number | null;
  hand: Hand | null;
  sourceIndex: number;
}

export interface BarPool {
  group: Group;
  update: (frame: BarFrame | null) => void;
  snapshot: () => BarInfo[];
}

interface Slot {
  group: Group;
  body: Mesh;
  label: Mesh;
  dot: Mesh;
  badge: Mesh;
  info: BarInfo;
}

export function barWidth(pitch: number, large: boolean): number {
  const widths = large ? LARGE_WIDTH : NORMAL_WIDTH;
  return isBlackKey(pitch) ? widths.black : widths.white;
}

export function barLift(pitch: number): number {
  return BAR_LIFT + (isBlackKey(pitch) ? BLACK_BAR_RISE : 0);
}

export function dotOffset(length: number): number {
  return Math.min(DOT_MARGIN, length / 2);
}

function materialsByColour(
  pitches: readonly number[],
): Map<string, MeshPhysicalMaterial> {
  const map = new Map<string, MeshPhysicalMaterial>();
  for (const pitch of pitches) {
    const colour = colourOf(pitch);
    if (!map.has(colour)) {
      map.set(
        colour,
        new MeshPhysicalMaterial({
          color: colour,
          roughness: 0.36,
          clearcoat: 0.25,
          clearcoatRoughness: 0.28,
          metalness: 0.05,
          emissive: colour,
          emissiveIntensity: 0.22,
        }),
      );
    }
  }
  return map;
}

interface Parts {
  body: RoundedBoxGeometry;
  label: PlaneGeometry;
  dot: CircleGeometry;
  badge: PlaneGeometry;
  white: MeshBasicMaterial;
}

function createSlot(parts: Parts, fallback: MeshPhysicalMaterial): Slot {
  const body = new Mesh(parts.body, fallback);
  body.castShadow = true;
  body.position.y = BAR_HEIGHT / 2;
  const label = new Mesh(parts.label, fallback);
  label.rotation.x = -Math.PI / 2;
  label.position.y = BAR_HEIGHT + TOP_LIFT;
  const dot = new Mesh(parts.dot, parts.white);
  dot.rotation.x = -Math.PI / 2;
  dot.position.y = BAR_HEIGHT + 2 * TOP_LIFT;
  const badge = new Mesh(parts.badge, fallback);
  badge.rotation.x = -Math.PI / 2;
  badge.position.y = BAR_HEIGHT + 3 * TOP_LIFT;
  badge.visible = false;
  const group = new Group();
  group.add(body, label, dot, badge);
  group.visible = false;
  return {
    group,
    body,
    label,
    dot,
    badge,
    info: {
      pitch: 0,
      frontZ: 0,
      backZ: 0,
      x: 0,
      finger: null,
      hand: null,
      sourceIndex: -1,
    },
  };
}

function badgeMaterials(badges: BadgeSet): Map<string, MeshBasicMaterial> {
  const map = new Map<string, MeshBasicMaterial>();
  for (const hand of HANDS) {
    for (const finger of FINGERS) {
      const texture = badges.texture(finger, hand);
      if (texture === null) continue;
      const material = new MeshBasicMaterial({
        map: texture,
        transparent: true,
      });
      map.set(badgeKey(finger, hand), material);
    }
  }
  return map;
}

function fingerOf(frame: BarFrame, index: number): number | null {
  return frame.finger?.index === index ? frame.finger.number : null;
}

function handOf(frame: BarFrame, index: number): Hand | null {
  return frame.finger?.index === index ? (frame.finger.hand ?? null) : null;
}

function swayOf(frame: BarFrame, index: number): number {
  return frame.sway?.index === index ? frame.sway.offset : 0;
}

export function rejectPitch(pitch: number): never {
  throw new Error(`Unsupported bar pitch ${String(pitch)}`);
}

export function rejectOverflow(capacity: number): never {
  throw new Error(`More than ${String(capacity)} bars are active`);
}

export function createBarPool(
  labels: LabelSet,
  badges: BadgeSet = NO_BADGES,
  options: BarPoolOptions = {},
): BarPool {
  const pitches = options.pitches ?? LESSON_PITCHES;
  const capacity = options.capacity ?? MAX_BARS;
  const strict = options.strict === true;
  const xOf = pitchMap(pitches);
  const materials = materialsByColour(pitches);
  const badgeLooks = badgeMaterials(badges);
  const fallback = materials.get(colourOf(60)) ?? new MeshPhysicalMaterial();
  const parts: Parts = {
    body: new RoundedBoxGeometry(1, 1, 1, 3, BEVEL),
    label: new PlaneGeometry(1, 1),
    dot: new CircleGeometry(DOT_RADIUS, 16),
    badge: new PlaneGeometry(1, 1),
    white: new MeshBasicMaterial({ color: "#ffffff" }),
  };
  const slots = Array.from({ length: capacity }, () =>
    createSlot(parts, fallback),
  );
  const group = new Group();
  group.add(...slots.map((slot) => slot.group));
  let shown = 0;

  const place = (
    slot: Slot,
    note: FallingNote,
    index: number,
    x: number,
    frame: BarFrame,
  ) => {
    const { pitch } = note;
    const front = frontZ(note, frame.songSec);
    const back = backZ(note, frame.songSec);
    const length = front - back;
    const width = barWidth(pitch, frame.large);
    const text = frame.hints ? labels.material(pitch, frame.large) : null;
    const finger = fingerOf(frame, index);
    const hand = handOf(frame, index);
    const numberLook =
      finger === null ? undefined : badgeLooks.get(badgeKey(finger, hand));
    const marks = layoutMarks(length, width, numberLook !== undefined);
    const swayed = x + swayOf(frame, index);
    slot.group.position.set(swayed, barLift(pitch), (front + back) / 2);
    slot.group.visible = true;
    slot.body.material = materials.get(colourOf(pitch)) ?? fallback;
    slot.body.scale.set(width, BAR_HEIGHT, length);
    slot.label.visible = text !== null && marks.labelVisible;
    if (text !== null) slot.label.material = text;
    slot.label.scale.set(width, width, 1);
    slot.label.position.z = marks.labelZ;
    slot.badge.visible = marks.badgeVisible;
    if (numberLook !== undefined) slot.badge.material = numberLook;
    slot.badge.scale.set(marks.badgeSize, marks.badgeSize, 1);
    slot.badge.position.z = marks.badgeZ;
    slot.dot.visible = isMiddleC(pitch);
    slot.dot.position.z = -length / 2 + dotOffset(length);
    slot.info.pitch = pitch;
    slot.info.sourceIndex = index;
    slot.info.frontZ = front;
    slot.info.backZ = back;
    slot.info.x = swayed;
    slot.info.finger = marks.badgeVisible ? finger : null;
    slot.info.hand = marks.badgeVisible ? hand : null;
  };

  const placeAll = (frame: BarFrame): number => {
    let used = 0;
    for (const [index, note] of frame.notes.entries()) {
      if (!isOnTrack(note, frame.songSec)) continue;
      const x = xOf.get(note.pitch);
      if (x === undefined) {
        if (strict) rejectPitch(note.pitch);
        continue;
      }
      const slot = slots[used];
      if (slot === undefined) {
        if (strict) rejectOverflow(capacity);
        break;
      }
      place(slot, note, index, x, frame);
      used += 1;
    }
    return used;
  };

  const update = (frame: BarFrame | null): void => {
    const used = frame === null ? 0 : placeAll(frame);
    for (let index = used; index < shown; index += 1) {
      const slot = slots[index];
      if (slot) slot.group.visible = false;
    }
    shown = used;
  };

  const snapshot = (): BarInfo[] =>
    slots.slice(0, shown).map(({ info, body }) => {
      if (!group.parent?.rotation.x) return { ...info };
      body.updateWorldMatrix(true, false);
      const bounds = new Box3().setFromObject(body);
      return { ...info, frontZ: bounds.max.z, backZ: bounds.min.z };
    });

  return { group, update, snapshot };
}
