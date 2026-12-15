// Pure layout maths for the falling blocks. No canvas, no DOM.
// All lengths are CSS pixels. Times are song seconds at speed 100 %.
import { isBlackKey } from "../notes/colours";

// The hit line is the top of the target row. The target row (one pad per
// lane) fills the canvas below it, down to the bottom edge (issue 30).
// With the on-screen keyboard shown, the canvas ends on top of the keyboard.
export const HIT_LINE_RATIO = 0.85;

// A black pad is 60 % as high as a white pad, as a black key.
const BLACK_PAD_HEIGHT_RATIO = 0.6;
// Gap between the pads of two neighbour lanes, in pixels.
const PAD_GAP = 4;

// A block that starts this many seconds from now is at the top of the canvas.
export const VISIBLE_SECONDS = 4;

export const DEFAULT_LOW = 60;
export const DEFAULT_HIGH = 84;

// A black lane is 60 % as wide as a white lane, as on a piano.
const BLACK_WIDTH_RATIO = 0.6;

export interface Lane {
  x: number;
  width: number;
  black: boolean;
}

export interface Layout {
  width: number;
  height: number;
  hitY: number;
  low: number;
  high: number;
  // One lane per pitch, from `low`. Index is pitch minus `low`.
  lanes: Lane[];
}

// One block to draw. Times in song seconds at speed 100 %.
export interface FallingNote {
  pitch: number;
  startSec: number;
  durationSec: number;
}

export interface Rect {
  y: number;
  height: number;
}

function pitchRange(low: number, high: number): number[] {
  return Array.from({ length: high - low + 1 }, (_, index) => low + index);
}

function makeLane(
  pitch: number,
  whitesBefore: number,
  whiteWidth: number,
): Lane {
  if (!isBlackKey(pitch)) {
    return { x: whitesBefore * whiteWidth, width: whiteWidth, black: false };
  }
  const width = whiteWidth * BLACK_WIDTH_RATIO;
  return { x: whitesBefore * whiteWidth - width / 2, width, black: true };
}

export function createLayout(
  width: number,
  height: number,
  low: number = DEFAULT_LOW,
  high: number = DEFAULT_HIGH,
): Layout {
  const pitches = pitchRange(low, high);
  const whiteCount = pitches.filter((pitch) => !isBlackKey(pitch)).length;
  const whiteWidth = width / Math.max(whiteCount, 1);
  let whitesBefore = 0;
  const lanes = pitches.map((pitch) => {
    const lane = makeLane(pitch, whitesBefore, whiteWidth);
    whitesBefore += lane.black ? 0 : 1;
    return lane;
  });
  return { width, height, hitY: height * HIT_LINE_RATIO, low, high, lanes };
}

export function laneOf(layout: Layout, pitch: number): Lane | undefined {
  return layout.lanes[pitch - layout.low];
}

function pixelsPerSecond(layout: Layout): number {
  return layout.hitY / VISIBLE_SECONDS;
}

// y and height of a block. Its bottom edge is on the hit line at its start time.
export function blockRect(
  layout: Layout,
  note: Pick<FallingNote, "startSec" | "durationSec">,
  songSec: number,
): Rect {
  const scale = pixelsPerSecond(layout);
  const height = note.durationSec * scale;
  const bottom = layout.hitY - (note.startSec - songSec) * scale;
  return { y: bottom - height, height };
}

// A target pad: the rectangle of one lane in the target row.
export interface PadRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// The pad of a lane. Its top edge is the hit line, its bottom edge is the
// bottom of the canvas (a black pad is shorter, as a black key).
export function padRect(layout: Layout, lane: Lane): PadRect {
  const rowHeight = layout.height - layout.hitY;
  const ratio = lane.black ? BLACK_PAD_HEIGHT_RATIO : 1;
  return {
    x: lane.x + PAD_GAP / 2,
    y: layout.hitY,
    width: lane.width - PAD_GAP,
    height: rowHeight * ratio,
  };
}

// The part of a block above the hit line. The played part is in the pad.
export function clipAtHitLine(layout: Layout, rect: Rect): Rect | null {
  const bottom = Math.min(rect.y + rect.height, layout.hitY);
  if (bottom <= rect.y) return null;
  return { y: rect.y, height: bottom - rect.y };
}

export function isVisible(layout: Layout, rect: Rect): boolean {
  return rect.y + rect.height > 0 && rect.y < layout.height;
}

// Song time in seconds after `elapsedMs` of wall time. Speed is a percent.
export function songTime(elapsedMs: number, speedPercent: number): number {
  return ((elapsedMs / 1000) * speedPercent) / 100;
}
