// Computer keys as note input (PRD D20). Pure code: the browser entry passes
// the key events. Key repeat is ignored.
import { DEFAULT_VELOCITY } from "../midi/output";
import type { NoteListener } from "../input/bus";
import { noteForCode } from "./keymap";

// The part of `KeyboardEvent` that the handler reads.
export interface KeyInput {
  code: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

export interface ComputerKeys {
  down: (key: KeyInput) => void;
  up: (key: Pick<KeyInput, "code">) => void;
  // For example when the window loses focus: no note may stay on.
  releaseAll: () => void;
}

function hasModifier(key: KeyInput): boolean {
  return key.ctrlKey || key.metaKey || key.altKey;
}

export function createComputerKeys(emit: NoteListener): ComputerKeys {
  // Key code to the note that it started.
  const held = new Map<string, number>();

  const release = (code: string): void => {
    const note = held.get(code);
    if (note === undefined) return;
    held.delete(code);
    emit({ type: "noteOff", note, velocity: 0 });
  };

  return {
    down: (key) => {
      if (key.repeat || hasModifier(key) || held.has(key.code)) return;
      const note = noteForCode(key.code);
      if (note === undefined) return;
      held.set(key.code, note);
      emit({ type: "noteOn", note, velocity: DEFAULT_VELOCITY });
    },
    up: (key) => {
      release(key.code);
    },
    releaseAll: () => {
      for (const code of [...held.keys()]) release(code);
    },
  };
}
