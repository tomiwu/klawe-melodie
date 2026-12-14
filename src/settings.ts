// Settings in localStorage (PRD D15). These are settings, not progress.

export const OUT_CHANNEL_KEY = "klawe-melodie.midi.outChannel";
export const DEFAULT_OUT_CHANNEL = 1;

// The part of `Storage` that the app uses. Tests give a fake.
export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function isChannel(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 16;
}

export function loadOutChannel(storage: StorageLike): number {
  const text = storage.getItem(OUT_CHANNEL_KEY) ?? "";
  const value = /^\d{1,2}$/.test(text) ? Number(text) : Number.NaN;
  return isChannel(value) ? value : DEFAULT_OUT_CHANNEL;
}

export function saveOutChannel(storage: StorageLike, channel: number): void {
  if (isChannel(channel)) storage.setItem(OUT_CHANNEL_KEY, String(channel));
}

// On-screen keyboard (PRD D22). No stored value means "no choice yet".
export const SHOW_KEYBOARD_KEY = "klawe-melodie.ui.showKeyboard";

export function loadShowKeyboard(storage: StorageLike): boolean | null {
  const text = storage.getItem(SHOW_KEYBOARD_KEY);
  if (text === "true") return true;
  return text === "false" ? false : null;
}

export function saveShowKeyboard(storage: StorageLike, show: boolean): void {
  storage.setItem(SHOW_KEYBOARD_KEY, String(show));
}

// Without a choice: shown when no MIDI input is connected, else hidden.
export function isKeyboardVisible(
  choice: boolean | null,
  inputConnected: boolean,
): boolean {
  return choice ?? !inputConnected;
}
