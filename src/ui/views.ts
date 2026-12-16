// View model of the screens. Pure code: state in, plain data out.
// The browser entry draws the data. All texts come from `pl`.
import { pl } from "../i18n/pl";
import type { ProbeState } from "../midi/probe";
import {
  MODES,
  PROGRAMS,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  type Options,
} from "../settings";

export type ButtonAction =
  | "openProbe"
  | "heard"
  | "yes"
  | "no"
  | "back"
  | "play"
  | "again"
  | "otherSong";
export type Action = ButtonAction | "toggleKeyboard";

export interface ViewButton {
  action: ButtonAction;
  label: string;
}

export interface KeyboardSwitch {
  label: string;
  checked: boolean;
}

// One button of a group of choices, for example one song or one mode.
export interface Choice {
  id: string;
  label: string;
  selected: boolean;
}

export interface SpeedSlider {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  // The value as text, for example "60 %".
  text: string;
}

export interface HomeForm {
  songs: Choice[];
  modes: Choice[];
  speed: SpeedSlider;
  hints: KeyboardSwitch;
  // The option "Pokaż ułożenie rąk" (issue 34).
  handView: KeyboardSwitch;
  // The setting "Brzmienie": the sound of the Roland in "Posłuchaj".
  soundLabel: string;
  sounds: Choice[];
  play: ViewButton;
}

export interface SongRef {
  id: string;
  title: string;
}

export type ScreenName = "home" | "probe" | "play" | "done";

export interface View {
  screen: ScreenName;
  chip: string | null;
  message: string | null;
  // Big channel number on the probe screen.
  big: string | null;
  question: string | null;
  buttons: ViewButton[];
  // Whether the on-screen keyboard is shown (PRD D22).
  keyboardVisible: boolean;
  // The settings switch. Null on screens that have none.
  keyboardSwitch: KeyboardSwitch | null;
  // The song and option form of the home screen. Null on other screens.
  home: HomeForm | null;
  // The song title on the play screen. Null on other screens.
  title: string | null;
  // Whether the 3D view of the hand is shown: the play screen, option on.
  handView: boolean;
}

export interface AppModel {
  screen: ScreenName;
  songs: readonly SongRef[];
  songId: string;
  options: Options;
  supported: boolean;
  inputName: string | null;
  outputName: string | null;
  keyboardVisible: boolean;
  probe: ProbeState;
}

function button(action: ButtonAction): ViewButton {
  return { action, label: pl.actions[action] };
}

function buttons(actions: ButtonAction[]): ViewButton[] {
  return actions.map(button);
}

function chipText(model: AppModel): string {
  const name = model.inputName ?? model.outputName;
  if (name === null) return pl.noKeyboard;
  return pl.keyboardConnected(name === "" ? pl.unnamedPort : name);
}

function homeForm(model: AppModel): HomeForm {
  const { options } = model;
  return {
    songs: model.songs.map((song) => ({
      id: song.id,
      label: song.title,
      selected: song.id === model.songId,
    })),
    modes: MODES.map((mode) => ({
      id: mode,
      label: pl.home.modeNames[mode],
      selected: mode === options.mode,
    })),
    speed: {
      label: pl.home.tempo,
      value: options.speed,
      min: SPEED_MIN,
      max: SPEED_MAX,
      step: SPEED_STEP,
      text: pl.home.tempoValue(options.speed),
    },
    hints: { label: pl.home.hints, checked: options.hints },
    handView: { label: pl.home.handView, checked: options.handView },
    soundLabel: pl.home.sound,
    sounds: PROGRAMS.map((program) => ({
      id: String(program),
      label: pl.home.soundNames[program],
      selected: program === options.program,
    })),
    play: button("play"),
  };
}

// A screen with no probe, no chip and no settings switch.
function plainView(model: AppModel, extra: Partial<View>): View {
  return {
    screen: model.screen,
    chip: null,
    message: null,
    big: null,
    question: null,
    buttons: [],
    keyboardVisible: model.keyboardVisible,
    keyboardSwitch: null,
    home: null,
    title: null,
    handView: false,
    ...extra,
  };
}

function homeView(model: AppModel): View {
  const view = plainView(model, {
    home: homeForm(model),
    keyboardSwitch: {
      label: pl.showKeyboard,
      checked: model.keyboardVisible,
    },
  });
  if (!model.supported) return { ...view, message: pl.noMidiSupport };
  const canProbe = model.outputName !== null;
  return {
    ...view,
    chip: chipText(model),
    buttons: canProbe ? buttons(["openProbe"]) : [],
  };
}

interface ProbeDetails {
  message: string | null;
  question: string | null;
  actions: ButtonAction[];
}

function probeDetails(state: ProbeState): ProbeDetails {
  switch (state.kind) {
    case "playing":
      return {
        message: pl.probeListen,
        question: null,
        actions: ["heard", "back"],
      };
    case "heard":
      return { message: pl.probeChecking, question: null, actions: ["back"] };
    case "confirming":
      return {
        message: null,
        question: pl.probeQuestion,
        actions: ["yes", "no"],
      };
    case "saved":
      return {
        message: pl.probeSaved(state.channel),
        question: null,
        actions: ["back"],
      };
    default:
      return { message: null, question: null, actions: ["back"] };
  }
}

function probeView(model: AppModel): View {
  const state = model.probe;
  const details = probeDetails(state);
  return plainView(model, {
    message: details.message,
    big: "channel" in state ? String(state.channel) : null,
    question: details.question,
    buttons: buttons(details.actions),
  });
}

function playView(model: AppModel): View {
  const song = model.songs.find((item) => item.id === model.songId);
  return plainView(model, {
    title: song?.title ?? null,
    handView: model.options.handView,
    buttons: buttons(["back"]),
  });
}

function doneView(model: AppModel): View {
  return plainView(model, {
    message: pl.done,
    buttons: buttons(["again", "otherSong"]),
  });
}

const BUILDERS: Record<ScreenName, (model: AppModel) => View> = {
  home: homeView,
  probe: probeView,
  play: playView,
  done: doneView,
};

export function buildView(model: AppModel): View {
  return BUILDERS[model.screen](model);
}
