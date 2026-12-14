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
