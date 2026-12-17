import type { HandFrame, Side } from "./types";

function hand(side: Side, center: number) {
  const sign = side === "R" ? 1 : -1;
  const world = Array.from({ length: 21 }, (_, i) => {
    const finger = Math.floor((i - 1) / 4);
    const joint = (i - 1) % 4;
    if (!i) return { x: 0, y: 0, z: 0 };
    return {
      x: sign * (finger - 2.4) * (0.019 + 0.002 * joint),
      y: (finger === 0 ? 0.03 : 0.075) + joint * 0.023,
      z: 0.005 * joint ** 2,
    };
  });
  const image = world.map(({ x, y, z }) => ({
    x: center + x * 1.6,
    y: 0.7 + y,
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
        : [hand("L", 0.22), hand("R", 0.52 + 0.3 * Math.min(1, t / 3000))],
  };
}
