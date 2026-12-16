// Canvas 2D drawing of lanes, blocks and the hit line (PRD 4.2, D9, D10).
// It uses `CanvasLike`, a subset of CanvasRenderingContext2D, so tests can
// record the draw calls with a fake.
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
import type { Frame } from "./loop";
import { padEffects, type PadEffects, type PadFeedback } from "./pads";
import { shakeOffset } from "./shake";
import { drawTargetRow } from "./target-row";

export interface CanvasLike {
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  font: string;
  textAlign: "start" | "end" | "left" | "right" | "center";
  textBaseline: "top" | "middle" | "bottom" | "alphabetic";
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
// Gap between a block and the edges of its lane, and the text size.
// The large style is for "Znajdź kolor" (PRD 4.3): the 4-year-old sees more.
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
// The round badge with a finger number (issue 34), at the bottom of a block.
const BADGE_RADIUS = 13;
const BADGE_MARGIN = 3;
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

// White dot of middle C, near the top edge of the block.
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

// White badge with the finger number. It needs a block of enough height.
function drawBadge(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  finger: number,
): void {
  const x = lane.x + lane.width / 2;
  const y = rect.y + rect.height - BADGE_MARGIN - BADGE_RADIUS;
  canvas.fillStyle = "white";
  canvas.beginPath();
  canvas.arc(x, y, BADGE_RADIUS, 0, FULL_CIRCLE);
  canvas.fill();
  canvas.fillStyle = "#212121";
  canvas.font = `bold ${String(BADGE_RADIUS * 1.4)}px sans-serif`;
  canvas.textAlign = "center";
  canvas.textBaseline = "middle";
  canvas.fillText(String(finger), x, y);
}

// The block part for the label: the badge takes the bottom of a block.
function labelRect(rect: Rect, badge: boolean): Rect {
  return badge ? { y: rect.y, height: rect.height - BADGE_SPACE } : rect;
}

// The marks on a block: the label, the dot of middle C and the finger badge.
function drawMarks(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
  hints: boolean,
  fontSize: number,
  finger: number | null,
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
  drawMarks(canvas, lane, rect, pitch, hints, style.fontSize, finger);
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

// A block that moves sideways: its index in the note list and the offset.
interface Sway {
  index: number;
  offset: number;
}

function drawNote(
  canvas: CanvasLike,
  layout: Layout,
  note: FallingNote,
  songSec: number,
  hints: boolean,
  offset: number,
  large: boolean,
  finger: number | null,
): void {
  const lane = laneOf(layout, note.pitch);
  if (lane === undefined) return;
  const full = blockRect(layout, note, songSec);
  if (!isVisible(layout, full)) return;
  // The played part of the block goes into its pad: draw only the part above.
  const rect = clipAtHitLine(layout, full);
  if (rect === null) return;
  const moved = { ...lane, x: lane.x + offset };
  drawBlock(canvas, moved, rect, note.pitch, hints, large, finger);
}

// The target row is drawn first. A block stops at the hit line, so it never
// covers the line or the pads.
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
    const number = finger?.index === index ? finger.number : null;
    drawNote(canvas, layout, note, songSec, hints, offset, large, number);
  }
}

export interface Scene {
  notes: readonly FallingNote[];
  // Wall clock time of song time zero, in ms.
  startMs: number;
  // Percent of the song tempo.
  speed: number;
  hints: boolean;
}

// One loop frame: scale to the pixel ratio, then draw the scene for the time.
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

// A shake of one block after a wrong key (PRD D13).
export interface Shake {
  // Index of the block in the note list.
  index: number;
  // Wall clock time of the wrong key, in ms.
  startMs: number;
}

// The finger number on the block of the current note (issue 34).
export interface BlockFinger {
  // Index of the block in the note list.
  index: number;
  // 1 is the thumb, 5 is the pinky.
  number: number;
}

// A scene whose song time the game decides.
export interface GameScene {
  notes: readonly FallingNote[];
  // Song time in seconds at speed 100 %.
  songSec: number;
  hints: boolean;
  // Larger blocks (the mode "Znajdź kolor").
  large: boolean;
  shake: Shake | null;
  // Feedback of the target pads.
  pads: PadFeedback;
  // The finger of the current note. Absent or null: no badge.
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
