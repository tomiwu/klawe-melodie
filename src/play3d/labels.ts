import { CanvasTexture, MeshBasicMaterial, SRGBColorSpace } from "three";
import { WHITE_PITCHES } from "../hand/layout";
import { solfegeOf, textColourOf } from "../notes/colours";
import type { CanvasSource, PaintTarget } from "./canvas-source";

const LABEL_SIZE = 128;
export const NORMAL_FONT = 56;
export const LARGE_FONT = 84;

export interface LabelSet {
  material: (pitch: number, large: boolean) => MeshBasicMaterial | null;
}

function paint(
  canvas: PaintTarget,
  text: string,
  colour: string,
  fontSize: number,
): boolean {
  canvas.width = LABEL_SIZE;
  canvas.height = LABEL_SIZE;
  const context = canvas.getContext("2d");
  if (context === null) return false;
  context.fillStyle = colour;
  context.font = `${String(fontSize)}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, LABEL_SIZE / 2, LABEL_SIZE / 2);
  return true;
}

function made(
  makeCanvas: () => CanvasSource,
  pitch: number,
  text: string,
  fontSize: number,
): MeshBasicMaterial | null {
  const source = makeCanvas();
  if (!paint(source.target, text, textColourOf(pitch), fontSize)) return null;
  const map = new CanvasTexture(source.image);
  map.colorSpace = SRGBColorSpace;
  return new MeshBasicMaterial({ map, transparent: true });
}

function fill(
  target: Map<string, MeshBasicMaterial>,
  makeCanvas: () => CanvasSource,
  fontSize: number,
): void {
  for (const pitch of WHITE_PITCHES) {
    const text = solfegeOf(pitch);
    if (text === null || target.has(text)) continue;
    const material = made(makeCanvas, pitch, text, fontSize);
    if (material !== null) target.set(text, material);
  }
}

export function createLabels(makeCanvas: () => CanvasSource): LabelSet {
  const normal = new Map<string, MeshBasicMaterial>();
  const large = new Map<string, MeshBasicMaterial>();
  fill(normal, makeCanvas, NORMAL_FONT);
  fill(large, makeCanvas, LARGE_FONT);
  return {
    material: (pitch, big) => {
      const text = solfegeOf(pitch);
      if (text === null) return null;
      return (big ? large : normal).get(text) ?? null;
    },
  };
}

export const NO_LABELS: LabelSet = { material: () => null };
