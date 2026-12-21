import type { NoteBus, NoteListener } from "../input/bus";
import { DEFAULT_VELOCITY } from "../midi/output";
import { colourOf, noteNameOf } from "../notes/colours";
import { createLayout } from "../render/layout";
import { keyLabelForNote } from "./keymap";

export interface KeyModel {
  pitch: number;
  black: boolean;
  left: number;
  width: number;
  strip: string | null;
  label: string;
  shortcut: string | undefined;
}

export type Mark = "target" | "pressed";

export interface KeyboardView {
  mark: (pitch: number, mark: Mark, on: boolean) => void;
}

const OCTAVE = 12;
const OCTAVE_OFFSET = 1;
const PERCENT = 100;

export function keyboardShown(wanted: boolean, handVisible: boolean): boolean {
  return wanted && !handVisible;
}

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
      shortcut: keyLabelForNote(pitch),
    };
  });
}

export interface KeyboardInput {
  down: (pitch: number) => void;
  up: (pitch: number) => void;
  releaseAll: () => void;
}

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

interface KeyboardLink {
  setTargets: (pitches: readonly number[]) => void;
  disconnect: () => void;
}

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
