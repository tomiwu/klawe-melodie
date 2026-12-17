import { padLook } from "../render/target-row";
import type { PadEffect } from "../render/pads";

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export type Frame = "white" | "red" | null;

export interface PadPaint {
  rgb: Rgb;
  frame: Frame;
}

const WHITE: Rgb = { r: 1, g: 1, b: 1 };
const RED: Rgb = { r: 1, g: 0, b: 0 };
const PULSE_ALPHA = 0.5;
const FLASH_ALPHA = 0.85;
const WRONG_ALPHA = 0.9;
const HEX_RADIX = 16;
const BYTE = 255;

const parsed = new Map<string, Rgb>();

export function parseHex(hex: string): Rgb {
  const known = parsed.get(hex);
  if (known) return known;
  const value = Number.parseInt(hex.slice(1), HEX_RADIX);
  const made = {
    r: ((value >> 16) & BYTE) / BYTE,
    g: ((value >> 8) & BYTE) / BYTE,
    b: (value & BYTE) / BYTE,
  };
  parsed.set(hex, made);
  return made;
}

export function mix(base: Rgb, over: Rgb, alpha: number): Rgb {
  return {
    r: base.r + (over.r - base.r) * alpha,
    g: base.g + (over.g - base.g) * alpha,
    b: base.b + (over.b - base.b) * alpha,
  };
}

function frameOf(border: string | null): Frame {
  if (border === null) return null;
  return parseHex(border).g === 0 ? "red" : "white";
}

export function paintPad(
  pitch: number,
  black: boolean,
  effect: PadEffect,
): PadPaint {
  const look = padLook(pitch, black, effect);
  const pulsed = mix(parseHex(look.fill), WHITE, PULSE_ALPHA * effect.pulse);
  const flashed = mix(pulsed, WHITE, FLASH_ALPHA * effect.flash);
  return {
    rgb: mix(flashed, RED, WRONG_ALPHA * effect.wrong),
    frame: frameOf(look.border),
  };
}
