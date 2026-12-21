import type { HandCue } from "./hand/guide";
import { expectedOf } from "./camera/expected";
import type { Range } from "./camera/types";
import type { FingerCheck } from "./camera/finger-check";
import type { MatchRule } from "./game/match";
import { createListenSession } from "./game/listen-session";
import { createWaitSession, type Game } from "./game/session";
import { createSynthSink, type Synth } from "./audio/synth";
import { midiToNoteEvent, type NoteBus, type NoteEvent } from "./input/bus";
import type { GameScene } from "./render/blocks";
import { MIDDLE_C } from "./notes/colours";
import { noteOff, noteOn } from "./midi/output";
import { createInputBinder } from "./midi/input";
import { createMidiControls, type ControlCommand } from "./midi/controls";
import { pl } from "./i18n/pl";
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
  type FingeringMethod,
  type Mode,
  type StorageLike,
} from "./settings";
import type { Song } from "./songs/types";
import {
  initialState,
  setCameraCheck,
  setFingering,
  setHandView,
  setHints,
  setMidiControls,
  setMode,
  setProgram,
  setSong,
  setSpeed,
  setTree,
  setTreeAddress,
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
import { buildView, type Action, type TreeStatus, type View } from "./ui/views";
import { parseAddress } from "./tree/address";
import { createTree, type FetchLike } from "./tree/client";
import { createFireworks, isGoodPlay } from "./tree/fireworks";
import type { Schedule } from "./tree/sender";

function songRange(song: Song): Range {
  const pitches = song.notes.map((note) => note.pitch);
  return { low: Math.min(...pitches), high: Math.max(...pitches) };
}

const RECORDING_NAME = "monitor-recording";

interface AppDeps {
  requestMidi: (() => Promise<MidiAccessLike>) | null;
  storage: StorageLike;
  songs: readonly Song[];
  synth: Synth;
  clock: Clock;
  bus: NoteBus;
  render: (view: View) => void;
  onMidiIn: (count: number) => void;
  onRawNote?: (
    data: Uint8Array,
    stamp: number,
    rawStamp: number | undefined,
    dispatch: number,
    keyUpdated?: number,
  ) => void;
  onSound?: (
    source: "midi" | "synth",
    data: readonly number[],
    stamp: number,
  ) => void;
  onTarget: (pitches: readonly number[]) => void;
  onNoteIndex: (index: number) => void;
  onHand: (cue: HandCue | null) => void;
  check: FingerCheck;
  trackHands?: () => boolean;
  browserOnly?: boolean;
  debug: boolean;
  renderMonitor: (view: MonitorView | null) => void;
  download: (filename: string, text: string) => void;
  fetch: FetchLike;
  schedule: Schedule;
  onToast?: (text: string) => void;
  onControl?: (command: "togglePositioning" | "toggleRecording") => void;
}

export type AppAction = Action | MonitorAction | "toggleMonitor" | "finish";

export interface App {
  start: (song3d?: string) => Promise<void>;
  dispatch: (action: AppAction) => void;
  tick: () => void;
  frame: (nowMs: number) => GameScene | null;
  selectSong: (songId: string) => void;
  setMode: (mode: Mode) => void;
  setSpeed: (percent: number) => void;
  setHints: (on: boolean) => void;
  setHandView: (on: boolean) => void;
  setFingering: (method: FingeringMethod) => void;
  setCameraCheck: (on: boolean) => void;
  setCameraAvailable: (available: boolean) => void;
  setProgram: (program: number) => void;
  setTree: (on: boolean) => void;
  setMidiControls: (on: boolean) => void;
  setTreeAddress: (text: string) => void;
  checkTree: (text: string) => void;
}

const RULES: Partial<Record<Mode, MatchRule>> = {
  waitForMe: "exact",
  findColour: "colour",
};

const STOP_NAV: Partial<Record<Screen, Nav>> = {
  play: "back",
  done: "otherSong",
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
  let cameraAvailable = false;
  let treeStatus: TreeStatus | null = null;
  let treeWarned = false;
  const monitor = createMonitor();
  let keyboardChoice = loadShowKeyboard(deps.storage);
  const controls = createMidiControls({
    screen: () => ui.screen,
    enabled: () => ui.options.midiControls,
    onCommand: (command) => {
      runControl(command);
    },
  });
  let midi:
    | {
        stamp: number;
        updated?: number;
        check?: () => void;
        after?: () => void;
      }
    | undefined;
  deps.bus.subscribe(() => {
    if (midi) midi.updated = deps.clock.now();
  });
  const bindInput = createInputBinder((data, stamp) => {
    const dispatch = deps.clock.now();
    const event = midiToNoteEvent(data);
    const input: NonNullable<typeof midi> = { stamp: stamp ?? dispatch };
    if (event && !controls.handle(event, dispatch)) {
      midi = input;
      try {
        deps.bus.emit(event);
      } finally {
        midi = undefined;
      }
    }
    deps.onRawNote?.(data, input.stamp, stamp, dispatch, input.updated);
    input.check?.();
    input.after?.();
    monitor.add("in", deps.clock.now(), data);
    drawMonitor();
    received += 1;
    deps.onMidiIn(received);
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
      cameraAvailable,
      treeStatus,
      treeWarning: treeWarned,
      probe: runner.state(),
    });
    const key = JSON.stringify(view);
    if (key === lastKey) return;
    lastKey = key;
    deps.render(view);
  };

  const tree = createTree({
    fetch: deps.fetch,
    schedule: deps.schedule,
    clock: deps.clock,
    address: () => ui.options.treeAddress,
    onFailure: () => {
      if (treeWarned) return;
      treeWarned = true;
      draw();
    },
  });
  const fireworks = createFireworks({ tree, schedule: deps.schedule });

  const loggedSink = (
    output: MidiSink,
    source: "midi" | "synth" = "midi",
  ): MidiSink => ({
    send: (data, timestamp) => {
      deps.onSound?.(source, data, timestamp ?? deps.clock.now());
      if (source === "midi") monitor.add("out", deps.clock.now(), data);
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

  const synthSink = loggedSink(
    createSynthSink(deps.synth, deps.clock),
    "synth",
  );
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

  let published = 0;

  const publishGame = (): void => {
    published = game?.index() ?? 0;
    deps.onTarget(ui.options.hints ? (game?.targets() ?? []) : []);
    deps.onNoteIndex(game?.index() ?? 0);
    deps.onHand(game?.hand() ?? null);
  };

  const songPlayed = (): Song | undefined =>
    deps.songs.find((item) => item.id === ui.songId);

  const wasGoodPlay = (): boolean => {
    const song = songPlayed();
    if (!ui.options.tree || game === null || song === undefined) return false;
    return isGoodPlay(game.wrong(), song.notes.length);
  };

  const finishGame = (): void => {
    const good = ui.screen === "play" && wasGoodPlay();
    go("finish");
    if (good) fireworks.start();
  };

  const cameraWanted = (): boolean =>
    cameraAvailable && ui.options.cameraCheck && ui.options.mode !== "listen";

  const planWanted = (): boolean => ui.options.handView || cameraWanted();

  const tracking = () => ui.options.handView && deps.trackHands?.();
  const checkWanted = (): boolean =>
    ui.screen === "play" && (cameraWanted() || !!tracking());

  const syncCheck = (): void => {
    if (midi) {
      midi.after = syncCheck;
      return;
    }
    deps.check.stop();
    const song = deps.songs.find((item) => item.id === ui.songId);
    if (checkWanted() && song) deps.check.start(songRange(song));
  };

  const newListenGame = (song: Song): Game =>
    createListenSession(
      song,
      {
        speed: ui.options.speed,
        hints: ui.options.hints,
        handView: planWanted(),
        fingering: ui.options.fingering,
        channel: loadOutChannel(deps.storage),
        program: ui.options.program,
      },
      listenSink,
      finishGame,
    );

  const newGame = (): Game | null => {
    const song = songPlayed();
    if (!song) return null;
    const rule = RULES[ui.options.mode];
    if (rule === undefined) return newListenGame(song);
    return createWaitSession(
      song,
      { ...ui.options, handView: planWanted(), rule },
      finishGame,
    );
  };

  const syncGame = (before: Screen): void => {
    if (ui.screen === before) return;
    if (before === "done") fireworks.leave();
    game?.stop();
    game = ui.screen === "play" ? newGame() : null;
    publishGame();
    syncCheck();
  };

  const go = (nav: Nav): void => {
    const before = ui.screen;
    ui = transition(ui, nav);
    syncGame(before);
    draw();
  };

  const lightTree = (event: NoteEvent): void => {
    const song = songPlayed();
    if (event.type !== "noteOn" || !ui.options.tree || song === undefined) {
      return;
    }
    tree.note(event.note, event.velocity, songRange(song));
  };

  const checkFinger = (
    note: number,
    expected: ReturnType<typeof expectedOf>,
    now: number,
  ) => {
    const at = midi?.stamp ?? now;
    const check = () => {
      deps.check.press(note, expected, at);
    };
    if (midi) midi.check = check;
    else check();
  };
  if (!deps.browserOnly) deps.bus.subscribe(lightTree);
  deps.bus.subscribe((event) => {
    if (game === null) return;
    const expected = cameraWanted() ? expectedOf(game.hand()) : null;
    const now = deps.clock.now();
    game.onNote(event, now);
    publishGame();
    if (event.type === "noteOn") checkFinger(event.note, expected, now);
  });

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

  const change = (next: UiState, redraw = true): void => {
    const optionsChanged = next.options !== ui.options;
    ui = next;
    if (optionsChanged) saveOptions(deps.storage, ui.options);
    if (redraw) draw();
  };

  const saveTreeAddress = (text: string): boolean => {
    if (!parseAddress(text).ok) {
      treeStatus = "badAddress";
      draw();
      return false;
    }
    change(setTreeAddress(ui, text), false);
    return true;
  };

  const changeTreeAddress = (text: string): void => {
    saveTreeAddress(text);
  };

  const checkTree = (text: string): void => {
    if (!saveTreeAddress(text)) return;
    treeStatus = "checking";
    draw();
    void tree.check().then((answer) => {
      treeStatus = answer;
      if (answer === "ok") treeWarned = false;
      draw();
    });
  };

  const toast = (text: string): void => {
    deps.onToast?.(text);
  };

  const stepSong = (step: number): void => {
    if (ui.screen !== "home" || probeOpen) return;
    const count = deps.songs.length;
    const index = deps.songs.findIndex((song) => song.id === ui.songId);
    const next = deps.songs[(index + step + count) % count];
    if (next === undefined) return;
    change(setSong(ui, next.id));
    toast(pl.midiToast.song(next.title));
  };

  const startPlay = (): void => {
    if (ui.screen !== "home" || probeOpen) return;
    go("play");
    toast(pl.midiToast.startPlay);
  };

  const stopPlay = (): void => {
    const nav = STOP_NAV[ui.screen];
    if (nav === undefined) return;
    go(nav);
    toast(pl.midiToast.stopPlay);
  };

  const togglePositioning = (): void => {
    if (ui.screen === "play") go("back");
    deps.onControl?.("togglePositioning");
  };

  const toggleRecording = (): void => {
    deps.onControl?.("toggleRecording");
  };

  const controlHandlers: Record<ControlCommand, () => void> = {
    prevSong: () => {
      stepSong(-1);
    },
    nextSong: () => {
      stepSong(1);
    },
    startPlay,
    stopPlay,
    togglePositioning,
    toggleRecording,
  };

  const runControl = (command: ControlCommand): void => {
    controlHandlers[command]();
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
    finish: finishGame,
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
      return;
    }
  };

  return {
    start: async (song3d) => {
      const song = deps.songs.find((item) => item.id === song3d);
      if (song) {
        ui = setHandView(setSong(ui, song.id), true);
        go("play");
      } else draw();
      drawMonitor();
      if (deps.requestMidi) await connect(deps.requestMidi);
    },
    dispatch: (action) => {
      handlers[action]();
    },
    tick: () => {
      if (probeOpen) runner.tick();
      controls.tick(deps.clock.now());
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
    setFingering: (method) => {
      change(setFingering(ui, method));
    },
    setCameraCheck: (on) => {
      change(setCameraCheck(ui, on));
    },
    setCameraAvailable: (available) => {
      cameraAvailable = available;
      draw();
    },
    setProgram: (program) => {
      change(setProgram(ui, program));
    },
    setTree: (on) => {
      change(setTree(ui, on));
    },
    setMidiControls: (on) => {
      change(setMidiControls(ui, on));
    },
    setTreeAddress: changeTreeAddress,
    checkTree,
  };
}
