// App controller: joins Web MIDI, the probe, the settings and the views.
// It knows no DOM. The browser entry gives `render` and calls `tick`.
import type { HandCue } from "./hand/guide";
import type { MatchRule } from "./game/match";
import { createListenSession } from "./game/listen-session";
import { createWaitSession, type Game } from "./game/session";
import { createSynthSink, type Synth } from "./audio/synth";
import { midiToNoteEvent, type NoteBus } from "./input/bus";
import type { GameScene } from "./render/blocks";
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
  loadOptions,
  loadOutChannel,
  loadShowKeyboard,
  saveOptions,
  saveOutChannel,
  saveShowKeyboard,
  type Mode,
  type StorageLike,
} from "./settings";
import type { Song } from "./songs/types";
import {
  initialState,
  setHandView,
  setHints,
  setMode,
  setProgram,
  setSong,
  setSpeed,
  transition,
  type Nav,
  type Screen,
  type UiState,
} from "./ui/state";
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
  // The songs of the home screen, in menu order. Not empty.
  songs: readonly Song[];
  // Plays the song when no MIDI output is connected (PRD D19).
  synth: Synth;
  clock: Clock;
  // MIDI input notes go to this bus.
  bus: NoteBus;
  render: (view: View) => void;
  // Called with the running count of MIDI messages from the input.
  onMidiIn: (count: number) => void;
  // The keys to highlight, or none (hints off, no game).
  onTarget: (pitches: readonly number[]) => void;
  // Index of the current note of the game (0 when there is no game).
  onNoteIndex: (index: number) => void;
  // The hand cue of the current note, or null (hand view off, no game).
  onHand: (cue: HandCue | null) => void;
  // True when the URL has `?debug=1`: the MIDI monitor starts open.
  debug: boolean;
  // Null hides the MIDI monitor panel.
  renderMonitor: (view: MonitorView | null) => void;
  // Saves a text file for the user.
  download: (filename: string, text: string) => void;
}

// "finish" ends the song. The game will send it; no button has it.
export type AppAction = Action | MonitorAction | "toggleMonitor" | "finish";

export interface App {
  start: () => Promise<void>;
  dispatch: (action: AppAction) => void;
  tick: () => void;
  // The scene to draw at the wall clock time `nowMs`. Null when no game runs.
  frame: (nowMs: number) => GameScene | null;
  // The choices of the home screen.
  selectSong: (songId: string) => void;
  setMode: (mode: Mode) => void;
  setSpeed: (percent: number) => void;
  setHints: (on: boolean) => void;
  // The 3D view of the right hand (issue 34).
  setHandView: (on: boolean) => void;
  // The sound of the Roland: a Program Change number.
  setProgram: (program: number) => void;
}

// The match rule of each waiting mode. "Posłuchaj" has no rule: no key counts.
const RULES: Partial<Record<Mode, MatchRule>> = {
  waitForMe: "exact",
  findColour: "colour",
};

const NO_PORTS: PortSelection = { input: null, output: null };

export function createApp(deps: AppDeps): App {
  let selection: PortSelection = NO_PORTS;
  let probeOpen = false;
  let ui: UiState = initialState(
    loadOptions(deps.storage),
    deps.songs[0]?.id ?? "",
  );
  let game: Game | null = null;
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
      screen: probeOpen ? "probe" : ui.screen,
      songs: deps.songs.map((song) => ({ id: song.id, title: song.title })),
      songId: ui.songId,
      options: ui.options,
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
    send: (data, timestamp) => {
      monitor.add("out", deps.clock.now(), data);
      output.send(data, timestamp);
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

  // "Posłuchaj" plays on the Roland, or on the synth when no output exists.
  const synthSink = createSynthSink(deps.synth, deps.clock);
  const listenSink = (): MidiSink =>
    selection.output ? loggedSink(selection.output) : synthSink;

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
    probeOpen = true;
    runner.start();
  };

  // The note index that the last publish told. The frames of the canvas also
  // move the game of "Posłuchaj", so the timer compares with this value.
  let published = 0;

  const publishGame = (): void => {
    published = game?.index() ?? 0;
    deps.onTarget(ui.options.hints ? (game?.targets() ?? []) : []);
    deps.onNoteIndex(game?.index() ?? 0);
    deps.onHand(game?.hand() ?? null);
  };

  const finishGame = (): void => {
    go("finish");
  };

  const newListenGame = (song: Song): Game =>
    createListenSession(
      song,
      {
        speed: ui.options.speed,
        hints: ui.options.hints,
        handView: ui.options.handView,
        channel: loadOutChannel(deps.storage),
        program: ui.options.program,
      },
      listenSink,
      finishGame,
    );

  // Every mode has a game: the waiting modes and "Posłuchaj".
  const newGame = (): Game | null => {
    const song = deps.songs.find((item) => item.id === ui.songId);
    if (!song) return null;
    const rule = RULES[ui.options.mode];
    if (rule === undefined) return newListenGame(song);
    return createWaitSession(song, { ...ui.options, rule }, finishGame);
  };

  // A game lives while the play screen is open. It ends its sound first.
  const syncGame = (before: Screen): void => {
    if (ui.screen === before) return;
    game?.stop();
    game = ui.screen === "play" ? newGame() : null;
    publishGame();
  };

  const go = (nav: Nav): void => {
    const before = ui.screen;
    ui = transition(ui, nav);
    syncGame(before);
    draw();
  };

  deps.bus.subscribe((event) => {
    if (game === null) return;
    game.onNote(event, deps.clock.now());
    publishGame();
  });

  // The game of "Posłuchaj" sends its messages from the timer as well.
  const tickGame = (): void => {
    const current = game;
    if (current === null) return;
    current.tick(deps.clock.now());
    if (current.index() !== published) publishGame();
  };

  const back = (): void => {
    if (probeOpen) {
      probeOpen = false;
      runner.stop();
      draw();
    } else {
      go("back");
    }
  };

  // Apply a change of the home screen. Save the options when they change.
  const change = (next: UiState): void => {
    const optionsChanged = next.options !== ui.options;
    ui = next;
    if (optionsChanged) saveOptions(deps.storage, ui.options);
    draw();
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
    play: () => {
      go("play");
    },
    finish: () => {
      go("finish");
    },
    again: () => {
      go("again");
    },
    otherSong: () => {
      go("otherSong");
    },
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
      if (probeOpen) runner.tick();
      tickGame();
    },
    frame: (nowMs) => game?.frame(nowMs) ?? null,
    selectSong: (songId) => {
      if (deps.songs.some((song) => song.id === songId)) {
        change(setSong(ui, songId));
      }
    },
    setMode: (mode) => {
      change(setMode(ui, mode));
    },
    setSpeed: (percent) => {
      change(setSpeed(ui, percent));
    },
    setHints: (on) => {
      change(setHints(ui, on));
    },
    setHandView: (on) => {
      change(setHandView(ui, on));
    },
    setProgram: (program) => {
      change(setProgram(ui, program));
    },
  };
}
