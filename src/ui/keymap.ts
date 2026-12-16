const KEY_NOTES: ReadonlyMap<string, number> = new Map([
  ["KeyA", 60],
  ["KeyS", 62],
  ["KeyD", 64],
  ["KeyF", 65],
  ["KeyG", 67],
  ["KeyH", 69],
  ["KeyJ", 71],
  ["KeyK", 72],
  ["KeyW", 61],
  ["KeyE", 63],
  ["KeyT", 66],
  ["KeyY", 68],
  ["KeyU", 70],
]);

export function noteForCode(code: string): number | undefined {
  return KEY_NOTES.get(code);
}
