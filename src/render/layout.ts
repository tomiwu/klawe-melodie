import { isBlackKey } from "../notes/colours";

export const HIT_LINE_RATIO = 0.85;

export const BLACK_PAD_HEIGHT_RATIO = 0.6;
const PAD_GAP = 4;

export const VISIBLE_SECONDS = 4;

export const DEFAULT_LOW = 60;
export const DEFAULT_HIGH = 84;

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
  lanes: Lane[];
}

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

export interface PadRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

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

export function clipAtHitLine(layout: Layout, rect: Rect): Rect | null {
  const bottom = Math.min(rect.y + rect.height, layout.hitY);
  if (bottom <= rect.y) return null;
  return { y: rect.y, height: bottom - rect.y };
}

export function isVisible(layout: Layout, rect: Rect): boolean {
  return rect.y + rect.height > 0 && rect.y < layout.height;
}

export function songTime(elapsedMs: number, speedPercent: number): number {
  return ((elapsedMs / 1000) * speedPercent) / 100;
}
