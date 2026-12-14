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
import { shakeOffset } from "./shake";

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
const HIT_LINE = "#FFFFFF";
const HIT_LINE_THICKNESS = 3;
const OUTLINE = "white";
const OUTLINE_WIDTH = 1;
// Gap between a block and the edges of its lane.
const LANE_INSET = 4;
const CORNER_RADIUS = 8;
const FONT_SIZE = 20;
const DOT_RADIUS = 6;
const FULL_CIRCLE = Math.PI * 2;

function pathBlock(canvas: CanvasLike, lane: Lane, rect: Rect): void {
  canvas.beginPath();
  canvas.roundRect(
    lane.x + LANE_INSET,
    rect.y,
    lane.width - 2 * LANE_INSET,
    rect.height,
    CORNER_RADIUS,
  );
}

function drawLabel(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
): void {
  const label = solfegeOf(pitch);
  if (label === null || rect.height < FONT_SIZE * 1.2) return;
  canvas.fillStyle = textColourOf(pitch);
  canvas.font = `${String(FONT_SIZE)}px sans-serif`;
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

export function drawBlock(
  canvas: CanvasLike,
  lane: Lane,
  rect: Rect,
  pitch: number,
  hints: boolean,
): void {
  canvas.fillStyle = colourOf(pitch);
  pathBlock(canvas, lane, rect);
  canvas.fill();
  if (isBlackKey(pitch)) {
    canvas.strokeStyle = OUTLINE;
    canvas.lineWidth = OUTLINE_WIDTH;
    canvas.stroke();
  }
  if (hints) drawLabel(canvas, lane, rect, pitch);
  if (isMiddleC(pitch)) drawDot(canvas, lane, rect);
}

function drawBackground(canvas: CanvasLike, layout: Layout): void {
  canvas.fillStyle = BACKGROUND;
  canvas.fillRect(0, 0, layout.width, layout.height);
  for (const lane of layout.lanes) {
    canvas.fillStyle = lane.black ? BLACK_LANE_SHADE : SEPARATOR;
    const width = lane.black ? lane.width : 1;
    canvas.fillRect(lane.x, 0, width, layout.height);
  }
}

function drawHitLine(canvas: CanvasLike, layout: Layout): void {
  canvas.fillStyle = HIT_LINE;
  canvas.fillRect(
    0,
    layout.hitY - HIT_LINE_THICKNESS / 2,
    layout.width,
    HIT_LINE_THICKNESS,
  );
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
): void {
  const lane = laneOf(layout, note.pitch);
  if (lane === undefined) return;
  const rect = blockRect(layout, note, songSec);
  if (!isVisible(layout, rect)) return;
  drawBlock(canvas, { ...lane, x: lane.x + offset }, rect, note.pitch, hints);
}

// The hit line is drawn first, so a block that crosses it covers it.
export function drawScene(
  canvas: CanvasLike,
  layout: Layout,
  notes: readonly FallingNote[],
  songSec: number,
  hints: boolean,
  sway: Sway | null = null,
): void {
  drawBackground(canvas, layout);
  drawHitLine(canvas, layout);
  for (const [index, note] of notes.entries()) {
    const offset = sway?.index === index ? sway.offset : 0;
    drawNote(canvas, layout, note, songSec, hints, offset);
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

// A scene whose song time the game decides.
export interface GameScene {
  notes: readonly FallingNote[];
  // Song time in seconds at speed 100 %.
  songSec: number;
  hints: boolean;
  shake: Shake | null;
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
  drawScene(canvas, layout, scene.notes, scene.songSec, scene.hints, sway);
}
