import { DEFAULT_VELOCITY } from "../midi/output";
import type { NoteListener } from "../input/bus";
import { noteForCode } from "./keymap";

export interface KeyInput {
  code: string;
  repeat: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

interface ComputerKeys {
  down: (key: KeyInput) => void;
  up: (key: Pick<KeyInput, "code">) => void;
  releaseAll: () => void;
}

function hasModifier(key: KeyInput): boolean {
  return key.ctrlKey || key.metaKey || key.altKey;
}

export function createComputerKeys(emit: NoteListener): ComputerKeys {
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
