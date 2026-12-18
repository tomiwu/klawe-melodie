import { pl } from "../i18n/pl";
import type { ProbeState } from "../midi/probe";
import {
  FINGERINGS,
  MODES,
  PROGRAMS,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_STEP,
  type Options,
} from "../settings";

type ButtonAction =
  | "openProbe"
  | "heard"
  | "yes"
  | "no"
  | "back"
  | "play"
  | "again"
  | "otherSong";
export type Action = ButtonAction | "toggleKeyboard";

interface ViewButton {
  action: ButtonAction;
  label: string;
}

export interface KeyboardSwitch {
  label: string;
  checked: boolean;
}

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
  text: string;
}

export type TreeStatus = "checking" | "ok" | "http" | "network" | "badAddress";

export interface TreeForm {
  heading: string;
  toggle: KeyboardSwitch;
  addressLabel: string;
  address: string;
  checkLabel: string;
  status: string | null;
}

export interface MidiLegendRow {
  key: string;
  label: string;
}

export interface MidiForm {
  toggle: KeyboardSwitch;
  legend: MidiLegendRow[];
}

export interface HomeForm {
  songs: Choice[];
  modes: Choice[];
  speed: SpeedSlider;
  hints: KeyboardSwitch;
  handView: KeyboardSwitch;
  cameraCheck: KeyboardSwitch | null;
  fingeringLabel: string;
  fingerings: Choice[];
  soundLabel: string;
  sounds: Choice[];
  tree: TreeForm;
  midi: MidiForm;
  play: ViewButton;
}

interface SongRef {
  id: string;
  title: string;
}

type ScreenName = "home" | "probe" | "play" | "done";

export interface View {
  screen: ScreenName;
  chip: string | null;
  message: string | null;
  big: string | null;
  question: string | null;
  buttons: ViewButton[];
  keyboardVisible: boolean;
  keyboardSwitch: KeyboardSwitch | null;
  home: HomeForm | null;
  title: string | null;
  handView: boolean;
  warning: string | null;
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
  cameraAvailable: boolean;
  treeStatus: TreeStatus | null;
  treeWarning: boolean;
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

function treeForm(model: AppModel): TreeForm {
  const { options, treeStatus } = model;
  return {
    heading: pl.tree.heading,
    toggle: { label: pl.tree.toggle, checked: options.tree },
    addressLabel: pl.tree.addressLabel,
    address: options.treeAddress,
    checkLabel: pl.tree.check,
    status: treeStatus === null ? null : pl.tree.status[treeStatus],
  };
}

function midiForm(options: Options): MidiForm {
  return {
    toggle: { label: pl.home.midiControls, checked: options.midiControls },
    legend: pl.home.midiLegend.map(([key, label]) => ({ key, label })),
  };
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
    cameraCheck: model.cameraAvailable
      ? { label: pl.home.cameraCheck, checked: options.cameraCheck }
      : null,
    fingeringLabel: pl.home.fingering,
    fingerings: FINGERINGS.map((method) => ({
      id: method,
      label: pl.home.fingeringNames[method],
      selected: method === options.fingering,
    })),
    soundLabel: pl.home.sound,
    sounds: PROGRAMS.map((program) => ({
      id: String(program),
      label: pl.home.soundNames[program],
      selected: program === options.program,
    })),
    tree: treeForm(model),
    midi: midiForm(options),
    play: button("play"),
  };
}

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
    warning: model.treeWarning ? pl.tree.warning : null,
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
