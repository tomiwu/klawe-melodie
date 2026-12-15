// Canvas 2D drawing of the target row: one pad per lane, below the hit line
// (issue 30). A white-key pad has the sticker colour of its note. A black-key
// pad is dark, as the key. The pads line up with the on-screen keyboard.
import { BLACK_KEY_COLOUR, colourOf } from "../notes/colours";
import type { CanvasLike } from "./blocks";
import { padRect, type Layout, type PadRect } from "./layout";
import type { PadEffect, PadEffects } from "./pads";

const ROW_BACKGROUND = "#0A0A0A";
const DARK_PAD = "#212121";
const HIT_LINE = "#FFFFFF";
const HIT_LINE_THICKNESS = 6;
const PAD_BORDER = 5;
const WHITE = "#FFFFFF";
const RED = "#FF0000";

export interface PadLook {
  fill: string;
  // Colour of the frame, or null for no frame.
  border: string | null;
  // Translucent layers over the fill, from the bottom one up.
  overlays: string[];
}

const IDLE: PadEffect = { glow: false, flash: 0, pulse: 0, wrong: 0 };

function alpha(colour: string, level: number): string {
  return `rgba(${colour},${level.toFixed(2)})`;
}

function borderOf(effect: PadEffect): string | null {
  if (effect.wrong > 0) return RED;
  const lit = effect.glow || effect.flash > 0 || effect.pulse > 0;
  return lit ? WHITE : null;
}

function overlaysOf(effect: PadEffect): string[] {
  const layers: string[] = [];
  if (effect.pulse > 0) layers.push(alpha("255,255,255", 0.5 * effect.pulse));
  if (effect.flash > 0) layers.push(alpha("255,255,255", 0.85 * effect.flash));
  if (effect.wrong > 0) layers.push(alpha("255,0,0", 0.9 * effect.wrong));
  return layers;
}

function fillOf(pitch: number, black: boolean, glow: boolean): string {
  if (!black) return colourOf(pitch);
  return glow ? BLACK_KEY_COLOUR : DARK_PAD;
}

// The colours of one pad. Pure code, so tests need no canvas.
export function padLook(
  pitch: number,
  black: boolean,
  effect: PadEffect = IDLE,
): PadLook {
  return {
    fill: fillOf(pitch, black, effect.glow),
    border: borderOf(effect),
    overlays: overlaysOf(effect),
  };
}

function fillPad(canvas: CanvasLike, pad: PadRect, colour: string): void {
  canvas.fillStyle = colour;
  canvas.fillRect(pad.x, pad.y, pad.width, pad.height);
}

function inset(pad: PadRect, border: number): PadRect {
  return {
    x: pad.x + border,
    y: pad.y + border,
    width: pad.width - 2 * border,
    height: pad.height - 2 * border,
  };
}

function drawPad(canvas: CanvasLike, pad: PadRect, look: PadLook): void {
  if (look.border !== null) fillPad(canvas, pad, look.border);
  const inner = look.border === null ? pad : inset(pad, PAD_BORDER);
  fillPad(canvas, inner, look.fill);
  for (const layer of look.overlays) fillPad(canvas, inner, layer);
}

function drawPads(
  canvas: CanvasLike,
  layout: Layout,
  effects: PadEffects,
  black: boolean,
): void {
  for (const [index, lane] of layout.lanes.entries()) {
    if (lane.black !== black) continue;
    const pitch = layout.low + index;
    drawPad(
      canvas,
      padRect(layout, lane),
      padLook(pitch, black, effects.get(pitch)),
    );
  }
}

// The hit line: the bright top edge of the target row. A block that starts
// now has its bottom edge on the line.
function drawHitLine(canvas: CanvasLike, layout: Layout): void {
  canvas.fillStyle = HIT_LINE;
  canvas.fillRect(0, layout.hitY, layout.width, HIT_LINE_THICKNESS);
}

// The row, the pads (white keys first, black keys over them), the hit line.
export function drawTargetRow(
  canvas: CanvasLike,
  layout: Layout,
  effects: PadEffects,
): void {
  canvas.fillStyle = ROW_BACKGROUND;
  canvas.fillRect(0, layout.hitY, layout.width, layout.height - layout.hitY);
  drawPads(canvas, layout, effects, false);
  drawPads(canvas, layout, effects, true);
  drawHitLine(canvas, layout);
}
