// View model of the screens. Pure code: state in, plain data out.
// The browser entry draws the data. All texts come from `pl`.
import { pl } from "../i18n/pl";
import type { ProbeState } from "../midi/probe";

export type Action = "openProbe" | "heard" | "yes" | "no" | "back";

export interface ViewButton {
  action: Action;
  label: string;
}

export interface View {
  screen: "home" | "probe";
  chip: string | null;
  message: string | null;
  // Big channel number on the probe screen.
  big: string | null;
  question: string | null;
  buttons: ViewButton[];
}

export interface AppModel {
  screen: "home" | "probe";
  supported: boolean;
  inputName: string | null;
  outputName: string | null;
  probe: ProbeState;
}

function button(action: Action): ViewButton {
  return { action, label: pl.actions[action] };
}

function buttons(actions: Action[]): ViewButton[] {
  return actions.map(button);
}

function chipText(model: AppModel): string {
  const name = model.inputName ?? model.outputName;
  if (name === null) return pl.noKeyboard;
  return pl.keyboardConnected(name === "" ? pl.unnamedPort : name);
}

function homeView(model: AppModel): View {
  const view: View = {
    screen: "home",
    chip: null,
    message: null,
    big: null,
    question: null,
    buttons: [],
  };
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
  actions: Action[];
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

function probeView(state: ProbeState): View {
  const details = probeDetails(state);
  return {
    screen: "probe",
    chip: null,
    message: details.message,
    big: "channel" in state ? String(state.channel) : null,
    question: details.question,
    buttons: buttons(details.actions),
  };
}

export function buildView(model: AppModel): View {
  return model.screen === "probe" ? probeView(model.probe) : homeView(model);
}
