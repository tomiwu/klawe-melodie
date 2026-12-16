// On-screen keyboard for the lane range 60 to 84 (PRD D22). Pure code:
// the key geometry, the pointer input and the highlight logic.
// The browser entry builds the DOM and gives a `KeyboardView`.
import type { NoteBus, NoteListener } from "../input/bus";
import { DEFAULT_VELOCITY } from "../midi/output";
import { colourOf, noteNameOf } from "../notes/colours";
import { createLayout } from "../render/layout";

export interface KeyModel {
  pitch: number;
  black: boolean;
  // Position and size in percent of the keyboard width. They are the lanes
  // of the renderer, so the keys line up with the falling blocks.
  left: number;
  width: number;
  // Sticker colour of a white key. Black keys have no colour (PRD D9).
  strip: string | null;
  label: string;
}

export type Mark = "target" | "pressed";

// What the browser entry draws.
export interface KeyboardView {
  mark: (pitch: number, mark: Mark, on: boolean) => void;
}

const OCTAVE = 12;
// MIDI note 60 is C4.
const OCTAVE_OFFSET = 1;
const PERCENT = 100;

// The 3D hand view shows a keyboard already (issue 39): the child must not see
// two keyboards. The saved choice of the user does not change.
export function keyboardShown(wanted: boolean, handVisible: boolean): boolean {
  return wanted && !handVisible;
}

// Note name with octave, for example "C4" or "C#4".
export function pitchLabel(pitch: number): string {
  const octave = Math.floor(pitch / OCTAVE) - OCTAVE_OFFSET;
  return `${noteNameOf(pitch)}${String(octave)}`;
}

export function keyModels(): KeyModel[] {
  const layout = createLayout(PERCENT, PERCENT);
  return layout.lanes.map((lane, index) => {
    const pitch = layout.low + index;
    return {
      pitch,
      black: lane.black,
      left: lane.x,
      width: lane.width,
      strip: lane.black ? null : colourOf(pitch),
      label: pitchLabel(pitch),
    };
  });
}

export interface KeyboardInput {
  down: (pitch: number) => void;
  up: (pitch: number) => void;
  releaseAll: () => void;
}

// Pointer input: Note On on press, Note Off on release, one Note On per key.
export function createKeyboardInput(emit: NoteListener): KeyboardInput {
  const held = new Set<number>();

  const up = (pitch: number): void => {
    if (!held.delete(pitch)) return;
    emit({ type: "noteOff", note: pitch, velocity: 0 });
  };

  return {
    down: (pitch) => {
      if (held.has(pitch)) return;
      held.add(pitch);
      emit({ type: "noteOn", note: pitch, velocity: DEFAULT_VELOCITY });
    },
    up,
    releaseAll: () => {
      for (const pitch of [...held]) up(pitch);
    },
  };
}

export interface KeyboardLink {
  // Highlight the keys that are right for the next note. Empty clears them.
  setTargets: (pitches: readonly number[]) => void;
  disconnect: () => void;
}

// Flash a key while its note is on, whatever the source of the note.
export function connectKeyboard(
  bus: NoteBus,
  view: KeyboardView,
): KeyboardLink {
  let targets: readonly number[] = [];
  const stop = bus.subscribe((event) => {
    view.mark(event.note, "pressed", event.type === "noteOn");
  });
  return {
    setTargets: (pitches) => {
      for (const pitch of targets) {
        if (!pitches.includes(pitch)) view.mark(pitch, "target", false);
      }
      for (const pitch of pitches) {
        if (!targets.includes(pitch)) view.mark(pitch, "target", true);
      }
      targets = pitches;
    },
    disconnect: stop,
  };
}
