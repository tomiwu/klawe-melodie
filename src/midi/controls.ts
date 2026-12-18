import type { NoteEvent } from "../input/bus";
import type { Screen } from "../ui/state";

export const PREV_SONG_NOTE = 36;
export const NEXT_SONG_NOTE = 38;
export const PLAY_STOP_NOTE = 40;
export const POSITIONING_NOTE = 93;
export const RECORDING_NOTE = 96;

export const HOLD_MS = 500;
export const COOLDOWN_MS = 250;

export type ControlCommand =
  | "prevSong"
  | "nextSong"
  | "startPlay"
  | "stopPlay"
  | "togglePositioning"
  | "toggleRecording";

interface Binding {
  command: ControlCommand;
  hold: boolean;
}

interface Press {
  at: number;
  fired: boolean;
}

export interface MidiControlsOptions {
  screen: () => Screen;
  enabled: () => boolean;
  onCommand: (command: ControlCommand) => void;
}

export interface MidiControls {
  handle: (event: NoteEvent, nowMs: number) => boolean;
  tick: (nowMs: number) => void;
}

export function isControlNote(note: number): boolean {
  return note in BINDINGS;
}

function tap(command: ControlCommand): Binding {
  return { command, hold: false };
}

function hold(command: ControlCommand): Binding {
  return { command, hold: true };
}

function playStopBinding(screen: Screen): Binding {
  if (screen === "play") return hold("stopPlay");
  return tap(screen === "home" ? "startPlay" : "stopPlay");
}

const BINDINGS: Record<number, (screen: Screen) => Binding> = {
  [PREV_SONG_NOTE]: () => tap("prevSong"),
  [NEXT_SONG_NOTE]: () => tap("nextSong"),
  [PLAY_STOP_NOTE]: playStopBinding,
  [POSITIONING_NOTE]: () => hold("togglePositioning"),
  [RECORDING_NOTE]: () => hold("toggleRecording"),
};

function bindingFor(note: number, screen: Screen): Binding | null {
  return BINDINGS[note]?.(screen) ?? null;
}

export function createMidiControls(options: MidiControlsOptions): MidiControls {
  const presses = new Map<number, Press>();
  const lastTap = new Map<number, number>();

  const coolingDown = (note: number, nowMs: number): boolean => {
    const last = lastTap.get(note);
    return last !== undefined && nowMs - last < COOLDOWN_MS;
  };

  const fireTap = (note: number, binding: Binding, nowMs: number): void => {
    if (coolingDown(note, nowMs)) return;
    lastTap.set(note, nowMs);
    options.onCommand(binding.command);
  };

  const press = (note: number, nowMs: number): void => {
    const binding = bindingFor(note, options.screen());
    if (binding === null) return;
    if (binding.hold) presses.set(note, { at: nowMs, fired: false });
    else fireTap(note, binding, nowMs);
  };

  const fireHold = (note: number, state: Press, nowMs: number): void => {
    if (state.fired || nowMs - state.at < HOLD_MS) return;
    const binding = bindingFor(note, options.screen());
    if (binding?.hold !== true) return;
    state.fired = true;
    options.onCommand(binding.command);
  };

  const release = (note: number, nowMs: number): void => {
    const state = presses.get(note);
    presses.delete(note);
    if (state) fireHold(note, state, nowMs);
  };

  return {
    handle: (event, nowMs) => {
      if (!options.enabled() || !isControlNote(event.note)) return false;
      if (event.type === "noteOn") press(event.note, nowMs);
      else release(event.note, nowMs);
      return true;
    },
    tick: (nowMs) => {
      if (!options.enabled()) {
        presses.clear();
        return;
      }
      for (const [note, state] of presses) fireHold(note, state, nowMs);
    },
  };
}
