import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tagFrame } from "../test/tag-frame";

const FRAMES = 5;
const FPS = 15;
const BLACK = 16;
const WHITE = 235;
const NEUTRAL = 128;

export function lumaPlane(
  width: number,
  height: number,
  dark: number[],
): Uint8Array {
  const plane = new Uint8Array(width * height).fill(WHITE);
  for (const index of dark) plane[index] = BLACK;
  return plane;
}

export function y4mHeader(width: number, height: number, fps = FPS): string {
  return `YUV4MPEG2 W${String(width)} H${String(height)} F${String(fps)}:1 Ip A1:1 C420jpeg\n`;
}

export function y4mFrame(
  width: number,
  height: number,
  luma: Uint8Array,
): Buffer {
  const chroma = new Uint8Array((width >> 1) * (height >> 1)).fill(NEUTRAL);
  return Buffer.concat([Buffer.from("FRAME\n"), luma, chroma, chroma]);
}

export function encodeY4m(
  width: number,
  height: number,
  dark: number[],
  frames = FRAMES,
): Buffer {
  const frame = y4mFrame(width, height, lumaPlane(width, height, dark));
  return Buffer.concat([
    Buffer.from(y4mHeader(width, height)),
    ...Array.from({ length: frames }, () => frame),
  ]);
}

export function writeVirtualCamera(): string {
  const { width, height, pixels } = tagFrame();
  const dir = mkdtempSync(join(tmpdir(), "klawe-camera-"));
  const path = join(dir, "keyboard.y4m");
  writeFileSync(path, encodeY4m(width, height, pixels));
  return path;
}
