import {
  isFingering,
  isProgram,
  normaliseSpeed,
  type Mode,
  type Options,
} from "../settings";
import { parseAddress } from "../tree/address";

export type Screen = "home" | "play" | "done";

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

export function transition(state: UiState, nav: Nav): UiState {
  const screen = NEXT[state.screen][nav];
  return screen === undefined ? state : { ...state, screen };
}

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

export function setProgram(state: UiState, program: number): UiState {
  return isProgram(program) ? withOptions(state, { program }) : state;
}

export function setHandView(state: UiState, handView: boolean): UiState {
  return withOptions(state, { handView });
}

export function setCameraCheck(state: UiState, cameraCheck: boolean): UiState {
  return withOptions(state, { cameraCheck });
}

export function setFingering(state: UiState, fingering: string): UiState {
  return isFingering(fingering) ? withOptions(state, { fingering }) : state;
}

export function setTree(state: UiState, tree: boolean): UiState {
  return withOptions(state, { tree });
}

export function setMidiControls(
  state: UiState,
  midiControls: boolean,
): UiState {
  return withOptions(state, { midiControls });
}

export function setTreeAddress(state: UiState, text: string): UiState {
  const result = parseAddress(text);
  return result.ok
    ? withOptions(state, { treeAddress: result.address })
    : state;
}
