// The shake of a block after a wrong key (PRD D13). Pure code.

// How long the shake lasts.
export const SHAKE_MS = 200;
// The first swing, in CSS pixels. It gets smaller until the end.
const AMPLITUDE_PX = 10;
const SWINGS = 3;
const FULL_TURN = Math.PI * 2;

// Horizontal offset of the block, `elapsedMs` after the wrong key.
export function shakeOffset(elapsedMs: number): number {
  if (elapsedMs < 0 || elapsedMs >= SHAKE_MS) return 0;
  const progress = elapsedMs / SHAKE_MS;
  return (
    AMPLITUDE_PX * (1 - progress) * Math.sin(FULL_TURN * SWINGS * progress)
  );
}
