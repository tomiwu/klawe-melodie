import { backProject, nominal, project } from "../src/world/camera";
import { keyAt } from "../src/world/keys";

export function tagFrame(size = 25, shift = 0) {
  const camera = nominal(1280, 720, false);
  const { width, height } = camera;
  const pixels: number[] = [];
  for (const [midi, word] of [
    [48, 0xb532],
    [84, 0x0f9a],
  ] as const) {
    const center = { x: keyAt(midi).x + shift, y: 12, z: -156.8 };
    const p = project(camera, center);
    for (let y = Math.floor(p.y) - 40; y < p.y + 40; y++) {
      for (let x = Math.floor(p.x) - 45; x < p.x + 45; x++) {
        const w = backProject(camera, { x: x + 0.5, y: y + 0.5 }, 12);
        const col = Math.floor(3 + (6 * (w.x - center.x)) / size);
        const row = Math.floor(3 + (6 * (w.z - center.z)) / size);
        if (col < 0 || row < 0 || col >= 6 || row >= 6) continue;
        const border = !col || !row || col === 5 || row === 5;
        if (border || !(word & (1 << (20 - row * 4 - col))))
          pixels.push(y * width + x);
      }
    }
  }
  return { width, height, pixels };
}
