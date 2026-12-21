export const depthTimeoutMs = 2200;

export function liveDepth(atMs: number, now: number) {
  const age = now - atMs;
  return age >= 0 && age <= depthTimeoutMs;
}
