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

// Game options (PRD D6, D11, D12). One JSON object under one key.
export const OPTIONS_KEY = "klawe-melodie.options";

export const MODES = ["listen", "findColour", "waitForMe"] as const;
export type Mode = (typeof MODES)[number];

export const SPEED_MIN = 25;
export const SPEED_MAX = 100;
export const SPEED_STEP = 5;

// The sounds of the setting "Brzmienie" (PRD D17), as Program Change
// numbers: fortepian, czelesta, pozytywka, flet.
export const PROGRAMS = [0, 8, 10, 73] as const;
export type Program = (typeof PROGRAMS)[number];

export interface Options {
  mode: Mode;
  // Percent of the song tempo.
  speed: number;
  hints: boolean;
  // Program Change that "Posłuchaj" sends before the song.
  program: Program;
  // The 3D view of the right hand on the keyboard (issue 34).
  handView: boolean;
}

export const DEFAULT_OPTIONS: Options = {
  mode: "waitForMe",
  speed: 60,
  hints: true,
  program: 0,
  handView: false,
};

// Round to the step and keep in range. Not a number: the default speed.
export function normaliseSpeed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_OPTIONS.speed;
  }
  const stepped = Math.round(value / SPEED_STEP) * SPEED_STEP;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, stepped));
}

export function isProgram(value: unknown): value is Program {
  return PROGRAMS.some((program) => program === value);
}

function isMode(value: unknown): value is Mode {
  return MODES.some((mode) => mode === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseObject(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

export function loadOptions(storage: StorageLike): Options {
  const stored = parseObject(storage.getItem(OPTIONS_KEY));
  return {
    mode: isMode(stored["mode"]) ? stored["mode"] : DEFAULT_OPTIONS.mode,
    speed: normaliseSpeed(stored["speed"]),
    hints:
      typeof stored["hints"] === "boolean"
        ? stored["hints"]
        : DEFAULT_OPTIONS.hints,
    program: isProgram(stored["program"])
      ? stored["program"]
      : DEFAULT_OPTIONS.program,
    handView:
      typeof stored["handView"] === "boolean"
        ? stored["handView"]
        : DEFAULT_OPTIONS.handView,
  };
}

export function saveOptions(storage: StorageLike, options: Options): void {
  const clean: Options = { ...options, speed: normaliseSpeed(options.speed) };
  storage.setItem(OPTIONS_KEY, JSON.stringify(clean));
}
