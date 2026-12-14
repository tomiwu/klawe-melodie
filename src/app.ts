// App controller: joins Web MIDI, the probe, the settings and the views.
// It knows no DOM. The browser entry gives `render` and calls `tick`.
import { midiToNoteEvent, type NoteBus } from "./input/bus";
import { MIDDLE_C } from "./notes/colours";
import { noteOff, noteOn } from "./midi/output";
import { createInputBinder } from "./midi/input";
import { watchPorts, type PortSelection } from "./midi/ports";
import { createProbeRunner, type Clock } from "./midi/probe-runner";
import type { ProbeEffect } from "./midi/probe";
import type { MidiAccessLike } from "./midi/types";
import {
  isKeyboardVisible,
  loadShowKeyboard,
  saveOutChannel,
  saveShowKeyboard,
  type StorageLike,
} from "./settings";
import { buildView, type Action, type View } from "./ui/views";

export interface AppDeps {
  // Null when the browser has no Web MIDI.
  requestMidi: (() => Promise<MidiAccessLike>) | null;
  storage: StorageLike;
  clock: Clock;
  // MIDI input notes go to this bus.
  bus: NoteBus;
  render: (view: View) => void;
  // Called with the running count of MIDI messages from the input.
  onMidiIn: (count: number) => void;
}

export interface App {
  start: () => Promise<void>;
  dispatch: (action: Action) => void;
  tick: () => void;
}

const NO_PORTS: PortSelection = { input: null, output: null };

export function createApp(deps: AppDeps): App {
  let selection: PortSelection = NO_PORTS;
  let screen: "home" | "probe" = "home";
  let lastKey = "";
  let received = 0;
  // The choice of the user for the on-screen keyboard. Null: no choice yet.
  let keyboardChoice = loadShowKeyboard(deps.storage);
  const bindInput = createInputBinder((data) => {
    received += 1;
    deps.onMidiIn(received);
    const event = midiToNoteEvent(data);
    if (event) deps.bus.emit(event);
  });

  const keyboardVisible = (): boolean =>
    isKeyboardVisible(keyboardChoice, selection.input !== null);

  const draw = (): void => {
    const view = buildView({
      screen,
      supported: deps.requestMidi !== null,
      inputName: selection.input ? (selection.input.name ?? "") : null,
      outputName: selection.output ? (selection.output.name ?? "") : null,
      keyboardVisible: keyboardVisible(),
      probe: runner.state(),
    });
    const key = JSON.stringify(view);
    if (key === lastKey) return;
    lastKey = key;
    deps.render(view);
  };

  const send = (effect: ProbeEffect): void => {
    const output = selection.output;
    if (output === null) return;
    const play = effect.type === "noteOn" ? noteOn : noteOff;
    play(output, effect.channel, MIDDLE_C);
  };

  const runner = createProbeRunner({
    clock: deps.clock,
    send,
    onChange: draw,
    onSaved: (channel) => {
      saveOutChannel(deps.storage, channel);
    },
  });

  const openProbe = (): void => {
    if (selection.output === null) return;
    screen = "probe";
    runner.start();
  };

  const back = (): void => {
    screen = "home";
    runner.stop();
  };

  const toggleKeyboard = (): void => {
    keyboardChoice = !keyboardVisible();
    saveShowKeyboard(deps.storage, keyboardChoice);
    draw();
  };

  const handlers: Record<Action, () => void> = {
    openProbe,
    heard: () => {
      runner.hear();
    },
    yes: () => {
      runner.answer(true);
    },
    no: () => {
      runner.answer(false);
    },
    back,
    toggleKeyboard,
  };

  const connect = async (request: () => Promise<MidiAccessLike>) => {
    try {
      const access = await request();
      watchPorts(access, (next) => {
        selection = next;
        bindInput(next.input);
        draw();
      });
    } catch {
      // No access: the home screen keeps showing "no keyboard".
    }
  };

  return {
    start: async () => {
      draw();
      if (deps.requestMidi) await connect(deps.requestMidi);
    },
    dispatch: (action) => {
      handlers[action]();
    },
    tick: () => {
      if (screen === "probe") runner.tick();
    },
  };
}
