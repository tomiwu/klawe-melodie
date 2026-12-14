// App controller: joins Web MIDI, the probe, the settings and the views.
// It knows no DOM. The browser entry gives `render` and calls `tick`.
import { midiToNoteEvent, type NoteBus } from "./input/bus";
import { MIDDLE_C } from "./notes/colours";
import { noteOff, noteOn } from "./midi/output";
import { createInputBinder } from "./midi/input";
import { createMonitor } from "./midi/monitor";
import { watchPorts, type PortSelection } from "./midi/ports";
import { createProbeRunner, type Clock } from "./midi/probe-runner";
import type { ProbeEffect } from "./midi/probe";
import type { MidiAccessLike, MidiSink } from "./midi/types";
import {
  isKeyboardVisible,
  loadOutChannel,
  loadShowKeyboard,
  saveOutChannel,
  saveShowKeyboard,
  type StorageLike,
} from "./settings";
import {
  buildMonitorView,
  type MonitorAction,
  type MonitorView,
} from "./ui/monitor-panel";
import { buildView, type Action, type View } from "./ui/views";

// The name of the downloaded recording. It is also the name inside the file.
export const RECORDING_NAME = "monitor-recording";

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
  // True when the URL has `?debug=1`: the MIDI monitor starts open.
  debug: boolean;
  // Null hides the MIDI monitor panel.
  renderMonitor: (view: MonitorView | null) => void;
  // Saves a text file for the user.
  download: (filename: string, text: string) => void;
}

export type AppAction = Action | MonitorAction | "toggleMonitor";

export interface App {
  start: () => Promise<void>;
  dispatch: (action: AppAction) => void;
  tick: () => void;
}

const NO_PORTS: PortSelection = { input: null, output: null };

export function createApp(deps: AppDeps): App {
  let selection: PortSelection = NO_PORTS;
  let screen: "home" | "probe" = "home";
  let lastKey = "";
  let received = 0;
  let lastPanel = "";
  let monitorOpen = deps.debug;
  const monitor = createMonitor();
  // The choice of the user for the on-screen keyboard. Null: no choice yet.
  let keyboardChoice = loadShowKeyboard(deps.storage);
  const bindInput = createInputBinder((data) => {
    monitor.add("in", deps.clock.now(), data);
    drawMonitor();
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

  // The output that also tells the monitor about each message.
  const loggedSink = (output: MidiSink): MidiSink => ({
    send: (data) => {
      monitor.add("out", deps.clock.now(), data);
      output.send(data);
      drawMonitor();
    },
  });

  const drawMonitor = (): void => {
    const view = monitorOpen
      ? buildMonitorView({
          entries: monitor.entries(),
          inputName: selection.input ? (selection.input.name ?? "") : null,
          outputName: selection.output ? (selection.output.name ?? "") : null,
          outChannel: loadOutChannel(deps.storage),
          recording: monitor.isRecording(),
          hasRecording: monitor.exportRecording("") !== null,
        })
      : null;
    const key = JSON.stringify(view);
    if (key === lastPanel) return;
    lastPanel = key;
    deps.renderMonitor(view);
  };

  const send = (effect: ProbeEffect): void => {
    const output = selection.output;
    if (output === null) return;
    const play = effect.type === "noteOn" ? noteOn : noteOff;
    play(loggedSink(output), effect.channel, MIDDLE_C);
  };

  const runner = createProbeRunner({
    clock: deps.clock,
    send,
    onChange: draw,
    onSaved: (channel) => {
      saveOutChannel(deps.storage, channel);
      drawMonitor();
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

  const toggleMonitor = (): void => {
    monitorOpen = !monitorOpen;
    drawMonitor();
  };

  const download = (): void => {
    const recording = monitor.exportRecording(RECORDING_NAME);
    if (recording === null) return;
    deps.download(`${RECORDING_NAME}.json`, JSON.stringify(recording, null, 2));
  };

  const handlers: Record<AppAction, () => void> = {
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
    toggleMonitor,
    record: () => {
      monitor.startRecording(deps.clock.now());
      drawMonitor();
    },
    stop: () => {
      monitor.stopRecording();
      drawMonitor();
    },
    download,
  };

  const connect = async (request: () => Promise<MidiAccessLike>) => {
    try {
      const access = await request();
      watchPorts(access, (next) => {
        selection = next;
        bindInput(next.input);
        draw();
        drawMonitor();
      });
    } catch {
      // No access: the home screen keeps showing "no keyboard".
    }
  };

  return {
    start: async () => {
      draw();
      drawMonitor();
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
