// App state of the game screens. Pure code: state in, state out.
// Flow: home -> play -> done -> home (PRD 4.3).
import {
  isProgram,
  normaliseSpeed,
  type Mode,
  type Options,
} from "../settings";

export type Screen = "home" | "play" | "done";

// Moves between the screens.
export type Nav = "play" | "finish" | "back" | "again" | "otherSong";

export interface UiState {
  screen: Screen;
  songId: string;
  options: Options;
}

const NEXT: Record<Screen, Partial<Record<Nav, Screen>>> = {
  home: { play: "play" },
  play: { finish: "done", back: "home" },
  done: { again: "play", otherSong: "home" },
};

export function initialState(options: Options, songId: string): UiState {
  return { screen: "home", songId, options };
}

// A move that the screen does not allow keeps the same state object.
export function transition(state: UiState, nav: Nav): UiState {
  const screen = NEXT[state.screen][nav];
  return screen === undefined ? state : { ...state, screen };
}

// Options change on the home screen only.
function onHome(state: UiState, change: Partial<UiState>): UiState {
  return state.screen === "home" ? { ...state, ...change } : state;
}

function withOptions(state: UiState, change: Partial<Options>): UiState {
  return onHome(state, { options: { ...state.options, ...change } });
}

export function setSong(state: UiState, songId: string): UiState {
  return onHome(state, { songId });
}

export function setMode(state: UiState, mode: Mode): UiState {
  return withOptions(state, { mode });
}

export function setSpeed(state: UiState, speed: number): UiState {
  return withOptions(state, { speed: normaliseSpeed(speed) });
}

export function setHints(state: UiState, hints: boolean): UiState {
  return withOptions(state, { hints });
}

// A number that is not one of the four sounds changes nothing.
export function setProgram(state: UiState, program: number): UiState {
  return isProgram(program) ? withOptions(state, { program }) : state;
}

export function setHandView(state: UiState, handView: boolean): UiState {
  return withOptions(state, { handView });
}
