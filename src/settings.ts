import { DEFAULT_TREE_ADDRESS, parseAddress } from "./tree/address";

export const OUT_CHANNEL_KEY = "klawe-melodie.midi.outChannel";
export const DEFAULT_OUT_CHANNEL = 1;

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

export const SHOW_KEYBOARD_KEY = "klawe-melodie.ui.showKeyboard";

export function loadShowKeyboard(storage: StorageLike): boolean | null {
  const text = storage.getItem(SHOW_KEYBOARD_KEY);
  if (text === "true") return true;
  return text === "false" ? false : null;
}

export function saveShowKeyboard(storage: StorageLike, show: boolean): void {
  storage.setItem(SHOW_KEYBOARD_KEY, String(show));
}

export function isKeyboardVisible(
  choice: boolean | null,
  inputConnected: boolean,
): boolean {
  return choice ?? !inputConnected;
}

export const OPTIONS_KEY = "klawe-melodie.options";

export const MODES = ["listen", "findColour", "waitForMe"] as const;
export type Mode = (typeof MODES)[number];

export const FINGERINGS = ["oneHand", "twoHands", "none"] as const;
export type FingeringMethod = (typeof FINGERINGS)[number];

export const SPEED_MIN = 25;
export const SPEED_MAX = 100;
export const SPEED_STEP = 5;

export const PROGRAMS = [0, 8, 10, 73] as const;
export type Program = (typeof PROGRAMS)[number];

export interface Options {
  mode: Mode;
  speed: number;
  hints: boolean;
  program: Program;
  handView: boolean;
  fingering: FingeringMethod;
  cameraCheck: boolean;
  tree: boolean;
  treeAddress: string;
  midiControls: boolean;
}

export const DEFAULT_OPTIONS: Options = {
  mode: "waitForMe",
  speed: 60,
  hints: true,
  program: 0,
  handView: true,
  fingering: "oneHand",
  cameraCheck: false,
  tree: false,
  treeAddress: DEFAULT_TREE_ADDRESS,
  midiControls: true,
};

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

export function isFingering(value: unknown): value is FingeringMethod {
  return FINGERINGS.some((method) => method === value);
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

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function normaliseAddress(value: unknown): string {
  const result = typeof value === "string" ? parseAddress(value) : null;
  return result?.ok === true ? result.address : DEFAULT_TREE_ADDRESS;
}

function valid<T>(
  value: unknown,
  accepts: (value: unknown) => value is T,
  fallback: T,
): T {
  return accepts(value) ? value : fallback;
}

export function loadOptions(storage: StorageLike): Options {
  const stored = parseObject(storage.getItem(OPTIONS_KEY));
  const {
    mode,
    hints,
    program,
    handView,
    fingering,
    cameraCheck,
    tree,
    midiControls,
  } = DEFAULT_OPTIONS;
  return {
    mode: valid(stored["mode"], isMode, mode),
    speed: normaliseSpeed(stored["speed"]),
    hints: valid(stored["hints"], isBoolean, hints),
    program: valid(stored["program"], isProgram, program),
    handView: valid(stored["handView"], isBoolean, handView),
    fingering: valid(stored["fingering"], isFingering, fingering),
    cameraCheck: valid(stored["cameraCheck"], isBoolean, cameraCheck),
    tree: valid(stored["tree"], isBoolean, tree),
    treeAddress: normaliseAddress(stored["treeAddress"]),
    midiControls: valid(stored["midiControls"], isBoolean, midiControls),
  };
}

export function saveOptions(storage: StorageLike, options: Options): void {
  const clean: Options = {
    ...options,
    speed: normaliseSpeed(options.speed),
    treeAddress: normaliseAddress(options.treeAddress),
  };
  storage.setItem(OPTIONS_KEY, JSON.stringify(clean));
}
