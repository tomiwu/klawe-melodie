import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { centreX, width } from "./keyboard";
import { colourOf, isBlackKey } from "../notes/colours";
import { BLACK_PAD_HEIGHT_RATIO } from "../render/layout";
import type { PadEffect, PadEffects } from "../render/pads";
import { paintPad } from "./feedback";
import { HIT_Z } from "./timing";

export const HIT_LINE_DEPTH = 0.1;
const HIT_LINE_HEIGHT = 0.06;
export const HIT_LINE_LIFT = 0.3;
export const PAD_MARGIN = 0.06;
const WHITE_PAD_WIDTH = 0.82;
const BLACK_PAD_WIDTH = 0.48;
const PAD_LIFT = 0.01;
const FRAME_WIDTH = 0.06;

const DARK_PAD = "#212121";
const HIT_LINE_COLOUR = "#dce6ff";
const HIT_LINE_OPACITY = 0.55;
const PAD_OPACITY = 0.92;
const IDLE: PadEffect = { glow: false, flash: 0, pulse: 0, wrong: 0 };

export interface PadSpan {
  near: number;
  far: number;
}

export function padSpan(row: number, black: boolean): PadSpan {
  const full = row - 2 * PAD_MARGIN;
  const depth = black ? full * BLACK_PAD_HEIGHT_RATIO : full;
  return { near: PAD_MARGIN, far: PAD_MARGIN + depth };
}

export function padColour(pitch: number): string {
  return isBlackKey(pitch) ? DARK_PAD : colourOf(pitch);
}

interface KeyTop {
  centreZ: number;
  topY: number;
}

export interface PadState extends PadEffect {
  pitch: number;
}

export interface Track {
  hitLine: Mesh;
  pad: (pitch: number, key: KeyTop) => Mesh;
  apply: (effects: PadEffects) => void;
  states: () => PadState[];
}

interface PadParts {
  frame: Mesh;
  paint: MeshBasicMaterial;
}

function planes(row: number, grow: number): (black: boolean) => PlaneGeometry {
  const cache = new Map<boolean, PlaneGeometry>();
  return (black) => {
    const known = cache.get(black);
    if (known) return known;
    const span = padSpan(row, black);
    const created = new PlaneGeometry(
      (black ? BLACK_PAD_WIDTH : WHITE_PAD_WIDTH) + 2 * grow,
      span.far - span.near + 2 * grow,
    );
    cache.set(black, created);
    return created;
  };
}

function isActive(effect: PadEffect): boolean {
  return (
    effect.glow || effect.flash > 0 || effect.pulse > 0 || effect.wrong > 0
  );
}

export function createTrack(keyBackZ: number): Track {
  const row = HIT_Z - keyBackZ;
  const frames = {
    white: new MeshBasicMaterial({ color: "#ffffff" }),
    red: new MeshBasicMaterial({ color: "#ff0000" }),
  };
  const padGeometry = planes(row, 0);
  const frameGeometry = planes(row, FRAME_WIDTH);
  const hitLine = new Mesh(
    new BoxGeometry(width, HIT_LINE_HEIGHT, HIT_LINE_DEPTH),
    new MeshBasicMaterial({
      color: HIT_LINE_COLOUR,
      transparent: true,
      opacity: HIT_LINE_OPACITY,
    }),
  );
  hitLine.position.set(
    centreX,
    HIT_LINE_LIFT + HIT_LINE_HEIGHT / 2,
    HIT_Z + HIT_LINE_DEPTH / 2,
  );

  const parts = new Map<number, PadParts>();
  let latest: PadEffects = new Map();

  const pad = (pitch: number, key: KeyTop): Mesh => {
    const black = isBlackKey(pitch);
    const span = padSpan(row, black);
    const paint = new MeshBasicMaterial({
      color: padColour(pitch),
      transparent: true,
      opacity: 0,
    });
    const mesh = new Mesh(padGeometry(black), paint);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(
      0,
      key.topY + PAD_LIFT,
      HIT_Z + HIT_LINE_DEPTH + (span.near + span.far) / 2 - key.centreZ,
    );
    const frame = new Mesh(frameGeometry(black), frames.white);
    frame.position.z = -PAD_LIFT / 2;
    frame.visible = false;
    mesh.add(frame);
    parts.set(pitch, { frame, paint });
    return mesh;
  };

  const apply = (effects: PadEffects): void => {
    latest = effects;
    for (const [pitch, part] of parts) {
      const effect = effects.get(pitch) ?? IDLE;
      const look = paintPad(pitch, isBlackKey(pitch), effect);
      part.paint.opacity = isActive(effect) ? PAD_OPACITY : 0;
      const { r, g, b } = look.rgb;
      part.paint.color.setRGB(r, g, b, SRGBColorSpace);
      part.frame.visible = look.frame !== null;
      if (look.frame !== null) part.frame.material = frames[look.frame];
    }
  };

  const states = (): PadState[] =>
    [...latest].map(([pitch, effect]) => ({ pitch, ...effect }));

  return { hitLine, pad, apply, states };
}
