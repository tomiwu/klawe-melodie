import { pl } from "../i18n/pl";

// Sticker colours of the white keys (PRD 4.2), from C to H.
const WHITE_KEY_COLOURS = [
  "#E53935",
  "#FB8C00",
  "#FDD835",
  "#43A047",
  "#29B6F6",
  "#3949AB",
  "#8E24AA",
] as const;

// Text colours on the blocks (PRD 4.2), from C to H.
const WHITE_KEY_TEXT = [
  "white",
  "white",
  "black",
  "white",
  "black",
  "white",
  "white",
] as const;

// Black-key block colour (PRD D9).
export const BLACK_KEY_COLOUR = "#37474F";

// Colours of the keys. The on-screen keyboard (CSS in `index.html`) and the
// 3D hand view use these values, so both keyboards look the same.
export const KEY_COLOURS = {
  white: "#fafafa",
  black: "#000000",
  target: "#ffd600",
} as const;

export const MIDDLE_C = 60;

const PITCH_CLASS_COUNT = 12;

// For each pitch class: index of the white key, or -1 for a black key.
const WHITE_INDEX = [0, -1, 1, -1, 2, 3, -1, 4, -1, 5, -1, 6] as const;

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "H",
] as const;

function pitchClassOf(midi: number): number {
  return ((midi % PITCH_CLASS_COUNT) + PITCH_CLASS_COUNT) % PITCH_CLASS_COUNT;
}

function whiteIndexOf(midi: number): number {
  return WHITE_INDEX[pitchClassOf(midi)] ?? -1;
}

// Note name with H for B (PRD 4.2). Black keys use a sharp.
export function noteNameOf(midi: number): string {
  return NOTE_NAMES[pitchClassOf(midi)] ?? "";
}

// Solfege name, or null for a black key (no label, PRD D9).
export function solfegeOf(midi: number): string | null {
  return pl.solfege[whiteIndexOf(midi)] ?? null;
}

export function colourOf(midi: number): string {
  return WHITE_KEY_COLOURS[whiteIndexOf(midi)] ?? BLACK_KEY_COLOUR;
}

export function textColourOf(midi: number): string {
  return WHITE_KEY_TEXT[whiteIndexOf(midi)] ?? "white";
}

export function isBlackKey(midi: number): boolean {
  return whiteIndexOf(midi) === -1;
}

export function isMiddleC(midi: number): boolean {
  return midi === MIDDLE_C;
}

// The seven white keys from middle C to the next H (do re mi fa sol la si).
export const WHITE_KEYS_FROM_MIDDLE_C = [60, 62, 64, 65, 67, 69, 71] as const;
