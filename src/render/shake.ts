export const SHAKE_MS = 200;
const AMPLITUDE_PX = 10;
const SWINGS = 3;
const FULL_TURN = Math.PI * 2;

export function shakeOffset(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= SHAKE_MS) return 0;
  const progress = elapsedMs / SHAKE_MS;
  return (
    AMPLITUDE_PX * (1 - progress) * Math.sin(FULL_TURN * SWINGS * progress)
  );
}
