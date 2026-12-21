import {
  colourOf,
  isBlackKey,
  isMiddleC,
  solfegeOf,
  textColourOf,
} from "../notes/colours";
import {
  blockRect,
  clipAtHitLine,
  createLayout,
  isVisible,
  laneOf,
  songTime,
  type FallingNote,
  type Lane,
  type Layout,
  type Rect,
} from "./layout";
import { badgeLook } from "../hand/badge-look";
import type { Hand } from "../songs/types";
import type { Frame } from "./loop";
import { padEffects, type PadEffects, type PadFeedback } from "./pads";
import { shakeOffset } from "./shake";
import { drawTargetRow } from "./target-row";

export interface CanvasLike {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  setTransform: (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => void;
  fillRect: (x: number, y: number, width: number, height: number) => void;
  beginPath: () => void;
  roundRect: (
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ) => void;
  arc: (
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
  ) => void;
  fill: () => void;
  stroke: () => void;
  fillText: (text: string, x: number, y: number) => void;
}

const BACKGROUND = "#121212";
const BLACK_LANE_SHADE = "#0A0A0A";
const SEPARATOR = "#2A2A2A";
const OUTLINE = "white";
const OUTLINE_WIDTH = 1;
interface BlockStyle {
  inset: number;
  radius: number;
  fontSize: number;
}

const NORMAL_STYLE: BlockStyle = { inset: 4, radius: 8, fontSize: 20 };
const LARGE_STYLE: BlockStyle = { inset: 1, radius: 12, fontSize: 30 };

function styleOf(large: boolean): BlockStyle {
  return large ? LARGE_STYLE : NORMAL_STYLE;
}

const DOT_RADIUS = 6;
const BADGE_RADIUS = 13;
const BADGE_MARGIN = 3;
const BADGE_INK = "#212121";
const BADGE_SPACE = 2 * BADGE_RADIUS + 2 * BADGE_MARGIN;
const FULL_CIRCLE = Math.PI * 2;

function pathBlock(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  style: BlockStyle,
): void {
  canvas.beginPath();
  canvas.roundRect(
    lane.x + style.inset,
    rect.y,
    lane.width - 2 * style.inset,
    rect.height,
    style.radius,
  );
}

function drawLabel(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
  fontSize: number,
): void {
  const label = solfegeOf(pitch);
  if (label === null || rect.height < fontSize * 1.2) return;
  canvas.fillStyle = textColourOf(pitch);
  canvas.font = `${String(fontSize)}px sans-serif`;
  canvas.textAlign = "center";
  canvas.textBaseline = "middle";
  canvas.fillText(label, lane.x + lane.width / 2, rect.y + rect.height / 2);
}

function drawDot(canvas: CanvasLike, lane: Lane, rect: Rect): void {
  canvas.fillStyle = "white";
  canvas.beginPath();
  canvas.arc(
    lane.x + lane.width / 2,
    rect.y + DOT_RADIUS * 2.5,
    DOT_RADIUS,
    0,
    FULL_CIRCLE,
  );
  canvas.fill();
}

function drawBadge(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  finger: FingerMark,
): void {
  const look = badgeLook(finger.number, finger.hand ?? null);
  const x = lane.x + lane.width / 2;
  const y = rect.y + rect.height - BADGE_MARGIN - BADGE_RADIUS;
  canvas.fillStyle = look.fill;
  canvas.beginPath();
  canvas.arc(x, y, BADGE_RADIUS, 0, FULL_CIRCLE);
  canvas.fill();
  canvas.fillStyle = BADGE_INK;
  canvas.font = `bold ${String(BADGE_RADIUS * look.fontShare)}px sans-serif`;
  canvas.textAlign = "center";
  canvas.textBaseline = "middle";
  canvas.fillText(look.text, x, y);
}

function labelRect(rect: Rect, badge: boolean): Rect {
  return badge ? { y: rect.y, height: rect.height - BADGE_SPACE } : rect;
}

function drawMarks(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
  hints: boolean,
  fontSize: number,
  finger: FingerMark | null,
): void {
  const badge = finger !== null && rect.height >= BADGE_SPACE;
  if (hints) drawLabel(canvas, lane, labelRect(rect, badge), pitch, fontSize);
  if (isMiddleC(pitch)) drawDot(canvas, lane, rect);
  if (badge) drawBadge(canvas, lane, rect, finger);
}

export function drawBlock(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
  hints: boolean,
  large = false,
  finger: number | null = null,
  hand: Hand | null = null,
): void {
  const style = styleOf(large);
  canvas.fillStyle = colourOf(pitch);
  pathBlock(canvas, lane, rect, style);
  canvas.fill();
  if (isBlackKey(pitch)) {
    canvas.strokeStyle = OUTLINE;
    canvas.lineWidth = OUTLINE_WIDTH;
    canvas.stroke();
  }
  const mark = finger === null ? null : { number: finger, hand };
  drawMarks(canvas, lane, rect, pitch, hints, style.fontSize, mark);
}

function drawBackground(canvas: CanvasLike, layout: Layout): void {
  canvas.fillStyle = BACKGROUND;
  canvas.fillRect(0, 0, layout.width, layout.height);
  for (const lane of layout.lanes) {
    canvas.fillStyle = lane.black ? BLACK_LANE_SHADE : SEPARATOR;
    const width = lane.black ? lane.width : 1;
    canvas.fillRect(lane.x, 0, width, layout.hitY);
  }
}

interface Sway {
  index: number;
  offset: number;
}

function fingerParts(finger: BlockFinger | null): [number | null, Hand | null] {
  return [finger?.number ?? null, finger?.hand ?? null];
}

function drawNote(
  canvas: CanvasLike,
  layout: Layout,
  note: FallingNote,
  songSec: number,
  hints: boolean,
  offset: number,
  large: boolean,
  finger: BlockFinger | null,
): void {
  const lane = laneOf(layout, note.pitch);
  if (lane === undefined) return;
  const full = blockRect(layout, note, songSec);
  if (!isVisible(layout, full)) return;
  const rect = clipAtHitLine(layout, full);
  if (rect === null) return;
  const moved = { ...lane, x: lane.x + offset };
  const [number, hand] = fingerParts(finger);
  drawBlock(canvas, moved, rect, note.pitch, hints, large, number, hand);
}

export function drawScene(
  canvas: CanvasLike,
  layout: Layout,
  notes: readonly FallingNote[],
  songSec: number,
  hints: boolean,
  sway: Sway | null = null,
  large = false,
  effects: PadEffects = new Map(),
  finger: BlockFinger | null = null,
): void {
  drawBackground(canvas, layout);
  drawTargetRow(canvas, layout, effects);
  for (const [index, note] of notes.entries()) {
    const offset = sway?.index === index ? sway.offset : 0;
    const mark = finger?.index === index ? finger : null;
    drawNote(canvas, layout, note, songSec, hints, offset, large, mark);
  }
}

export interface Scene {
  notes: readonly FallingNote[];
  startMs: number;
  speed: number;
  hints: boolean;
}

export function drawFrame(
  canvas: CanvasLike,
  frame: Frame,
  scene: Scene,
): void {
  const ratio = frame.pixelRatio;
  canvas.setTransform(ratio, 0, 0, ratio, 0, 0);
  const layout = createLayout(frame.size.width, frame.size.height);
  const songSec = songTime(frame.nowMs - scene.startMs, scene.speed);
  drawScene(canvas, layout, scene.notes, songSec, scene.hints);
}

export interface Shake {
  index: number;
  startMs: number;
}

interface FingerMark {
  number: number;
  hand: Hand | null;
}

export interface BlockFinger {
  index: number;
  number: number;
  hand?: Hand | null;
}

export interface GameScene {
  notes: readonly FallingNote[];
  songSec: number;
  hints: boolean;
  large: boolean;
  shake: Shake | null;
  pads: PadFeedback;
  finger?: BlockFinger | null;
}

export function drawGame(
  canvas: CanvasLike,
  frame: Frame,
  scene: GameScene,
): void {
  const ratio = frame.pixelRatio;
  canvas.setTransform(ratio, 0, 0, ratio, 0, 0);
  const layout = createLayout(frame.size.width, frame.size.height);
  const { shake } = scene;
  const sway = shake && {
    index: shake.index,
    offset: shakeOffset(frame.nowMs - shake.startMs),
  };
  const { notes, songSec, hints, large, pads } = scene;
  const effects = padEffects(notes, songSec, pads, frame.nowMs);
  const finger = scene.finger ?? null;
  drawScene(
    canvas,
    layout,
    notes,
    songSec,
    hints,
    sway,
    large,
    effects,
    finger,
  );
}
