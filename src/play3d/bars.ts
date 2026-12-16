import {
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BLACK_PITCHES, WHITE_PITCHES, keyX } from "../hand/layout";
import { colourOf, isBlackKey, isMiddleC } from "../notes/colours";
import type { GameScene } from "../render/blocks";
import type { FallingNote } from "../render/layout";
import type { LabelSet } from "./labels";
import { backZ, frontZ, isOnTrack } from "./timing";

export const BAR_HEIGHT = 0.3;
export const BAR_LIFT = 0.3;
export const BLACK_BAR_RISE = 0.25;
export const MAX_BARS = 64;
export const NORMAL_WIDTH = { white: 0.8, black: 0.5 } as const;
export const LARGE_WIDTH = { white: 0.9, black: 0.56 } as const;
export const DOT_RADIUS = 0.12;
export const DOT_MARGIN = 0.3;

const BEVEL = 0.12;
const TOP_LIFT = 0.01;

export type BarFrame = Pick<GameScene, "notes" | "songSec" | "hints" | "large">;

export interface BarInfo {
  pitch: number;
  frontZ: number;
  backZ: number;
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

function materialsByColour(): Map<string, MeshBasicMaterial> {
  const map = new Map<string, MeshBasicMaterial>();
  for (const pitch of [...WHITE_PITCHES, ...BLACK_PITCHES]) {
    const colour = colourOf(pitch);
    if (!map.has(colour)) {
      map.set(colour, new MeshBasicMaterial({ color: colour }));
    }
  }
  return map;
}

interface Parts {
  body: RoundedBoxGeometry;
  label: PlaneGeometry;
  dot: CircleGeometry;
  white: MeshBasicMaterial;
}

function createSlot(parts: Parts, fallback: MeshBasicMaterial): Slot {
  const body = new Mesh(parts.body, fallback);
  body.castShadow = true;
  body.position.y = BAR_HEIGHT / 2;
  const label = new Mesh(parts.label, fallback);
  label.rotation.x = -Math.PI / 2;
  label.position.y = BAR_HEIGHT + TOP_LIFT;
  const dot = new Mesh(parts.dot, parts.white);
  dot.rotation.x = -Math.PI / 2;
  dot.position.y = BAR_HEIGHT + 2 * TOP_LIFT;
  const group = new Group();
  group.add(body, label, dot);
  group.visible = false;
  return { group, body, label, dot, info: { pitch: 0, frontZ: 0, backZ: 0 } };
}

export function createBarPool(labels: LabelSet): BarPool {
  const materials = materialsByColour();
  const fallback = materials.get(colourOf(60)) ?? new MeshBasicMaterial();
  const parts: Parts = {
    body: new RoundedBoxGeometry(1, 1, 1, 3, BEVEL),
    label: new PlaneGeometry(1, 1),
    dot: new CircleGeometry(DOT_RADIUS, 16),
    white: new MeshBasicMaterial({ color: "#ffffff" }),
  };
  const slots = Array.from({ length: MAX_BARS }, () =>
    createSlot(parts, fallback),
  );
  const group = new Group();
  group.add(...slots.map((slot) => slot.group));
  let shown = 0;

  const place = (slot: Slot, note: FallingNote, x: number, frame: BarFrame) => {
    const { pitch } = note;
    const front = frontZ(note, frame.songSec);
    const back = backZ(note, frame.songSec);
    const length = front - back;
    const width = barWidth(pitch, frame.large);
    const text = frame.hints ? labels.material(pitch, frame.large) : null;
    slot.group.position.set(x, barLift(pitch), (front + back) / 2);
    slot.group.visible = true;
    slot.body.material = materials.get(colourOf(pitch)) ?? fallback;
    slot.body.scale.set(width, BAR_HEIGHT, length);
    slot.label.visible = text !== null && length >= width;
    if (text !== null) slot.label.material = text;
    slot.label.scale.set(width, width, 1);
    slot.dot.visible = isMiddleC(pitch);
    slot.dot.position.z = -length / 2 + dotOffset(length);
    slot.info.pitch = pitch;
    slot.info.frontZ = front;
    slot.info.backZ = back;
  };

  const placeAll = (frame: BarFrame): number => {
    let used = 0;
    for (let at = 0; at < frame.notes.length; at += 1) {
      const note = frame.notes[at];
      const slot = slots[used];
      if (slot === undefined) break;
      const x = note === undefined ? null : keyX(note.pitch);
      if (note === undefined || x === null) continue;
      if (!isOnTrack(note, frame.songSec)) continue;
      place(slot, note, x, frame);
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
    slots.slice(0, shown).map((slot) => ({ ...slot.info }));

  return { group, update, snapshot };
}
