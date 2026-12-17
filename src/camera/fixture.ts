import type { HandFrame, Side } from "./types";

function hand(side: Side, center: number) {
  const sign = side === "R" ? 1 : -1;
  const world = Array.from({ length: 21 }, (_, i) => {
    const finger = Math.floor((i - 1) / 4);
    const joint = (i - 1) % 4;
    if (!i) return { x: 0, y: 0, z: 0 };
    return {
      x: finger === 2 ? 0 : sign * (finger - 2) * (0.019 + 0.002 * joint),
      y: ([0.03, 0.075, 0.083, 0.075, 0.048][finger] ?? 0.075) + joint * 0.023,
      z: 0.005 * joint ** 2,
    };
  });
  const image = world.map(({ x, y, z }) => ({
    x: center + x / (0.025 * 15),
    y: 0.55 + 2 * y,
    z,
  }));
  return {
    side,
    score: 0.95,
    world,
    image,
    tips: image.filter((_, i) => i > 0 && i % 4 === 0),
  };
}

export function fixtureFrame(atMs: number, elapsed: number): HandFrame {
  const t = elapsed % 6000;
  return {
    atMs,
    hands:
      t >= 4000
        ? []
        : [
            hand("L", 3.5 / 15),
            hand("R", (8 + 4.5 * Math.min(1, t / 3000)) / 15),
          ],
  };
}
