// Computer keyboard map (PRD D20). One octave from middle C.
// The map uses `KeyboardEvent.code`, so it does not depend on the layout.

const KEY_NOTES: ReadonlyMap<string, number> = new Map([
  // White keys: C4 D4 E4 F4 G4 A4 H4 C5.
  ["KeyA", 60],
  ["KeyS", 62],
  ["KeyD", 64],
  ["KeyF", 65],
  ["KeyG", 67],
  ["KeyH", 69],
  ["KeyJ", 71],
  ["KeyK", 72],
  // Black keys: C#4 D#4 F#4 G#4 A#4.
  ["KeyW", 61],
  ["KeyE", 63],
  ["KeyT", 66],
  ["KeyY", 68],
  ["KeyU", 70],
]);

// The MIDI note of a computer key, or undefined when the key plays nothing.
export function noteForCode(code: string): number | undefined {
  return KEY_NOTES.get(code);
}
