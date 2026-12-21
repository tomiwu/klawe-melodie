const KEY_NOTES: ReadonlyMap<string, number> = new Map([
  ["KeyZ", 60],
  ["KeyS", 61],
  ["KeyX", 62],
  ["KeyD", 63],
  ["KeyC", 64],
  ["KeyV", 65],
  ["KeyG", 66],
  ["KeyB", 67],
  ["KeyH", 68],
  ["KeyN", 69],
  ["KeyJ", 70],
  ["KeyM", 71],
  ["KeyQ", 72],
  ["Digit2", 73],
  ["KeyW", 74],
  ["Digit3", 75],
  ["KeyE", 76],
  ["KeyR", 77],
  ["Digit5", 78],
  ["KeyT", 79],
  ["Digit6", 80],
  ["KeyY", 81],
  ["Digit7", 82],
  ["KeyU", 83],
  ["KeyI", 84],
]);

const CODE_PREFIX = /^(?:Key|Digit)/;

const NOTE_LABELS: ReadonlyMap<number, string> = new Map(
  [...KEY_NOTES].map(([code, note]) => [note, code.replace(CODE_PREFIX, "")]),
);

export function noteForCode(code: string): number | undefined {
  return KEY_NOTES.get(code);
}

export function keyLabelForNote(note: number): string | undefined {
  return NOTE_LABELS.get(note);
}
