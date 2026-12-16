/// <reference types="vite/client" />
import { createApp, type AppAction } from "./app";
import { createBus, type NoteBus, type NoteEvent } from "./input/bus";
import { pl } from "./i18n/pl";
import {
  createLazySynth,
  createWebAudioSynth,
  type AudioContextLike,
  type Synth,
} from "./audio/synth";
import type { HandCue } from "./hand/guide";
import type { HandView } from "./hand/view";
import { DEMO_NOTES, DEMO_SPEED } from "./demo";
import type { MidiAccessLike } from "./midi/types";
import {
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  solfegeOf,
  textColourOf,
} from "./notes/colours";
import {
  drawFrame,
  drawGame,
  type CanvasLike,
  type GameScene,
} from "./render/blocks";
import { createLoop, type Loop, type Surface } from "./render/loop";
import { createComputerKeys } from "./ui/computer-keys";
import {
  connectKeyboard,
  createKeyboardInput,
  keyModels,
  keyboardShown,
  type KeyboardInput,
  type KeyboardView,
  type KeyModel,
  type Mark,
} from "./ui/keyboard";
import { isMonitorShortcut, type MonitorView } from "./ui/monitor-panel";
import { loadSongs } from "./songs/load";
import type { Song } from "./songs/types";
import type { Mode } from "./settings";
import type {
  Choice,
  HomeForm,
  KeyboardSwitch,
  SpeedSlider,
  View,
} from "./ui/views";

// Thin browser entry: build the DOM from the pure modules.
const TICK_MS = 50;

function makeSquare(midi: number): HTMLElement {
  const square = document.createElement("div");
  square.className = "square";
  square.dataset["midi"] = String(midi);
  square.style.cssText = `width:64px;height:64px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:20px;background:${colourOf(midi)};color:${textColourOf(midi)}`;
  square.setAttribute("aria-label", pl.colourSquareLabel);
  square.textContent = solfegeOf(midi);
  return square;
}

function makeText(tag: string, id: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  element.dataset["id"] = id;
  element.textContent = text;
  return element;
}

function makeSquares(): HTMLElement {
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:12px";
  row.replaceChildren(...WHITE_KEYS_FROM_MIDDLE_C.map(makeSquare));
  return row;
}

function canvasSurface(canvas: HTMLCanvasElement): Surface {
  return {
    cssSize: () => ({
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    }),
    pixelRatio: () => window.devicePixelRatio,
    resize: (pixels) => {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
    },
  };
}

// Temporary demo: the C major scale falls on the full-page canvas.
// A click on the canvas ends the demo.
function startDemo(canvas: HTMLCanvasElement, root: HTMLElement): void {
  const real = canvas.getContext("2d");
  if (real === null) return;
  // The real context fits the small interface. Its style properties also
  // accept gradients, which the renderer never sets. One cast keeps
  // the renderer free of DOM types.
  const context = real as unknown as CanvasLike;
  const startMs = performance.now();
  const scene = { notes: DEMO_NOTES, startMs, speed: DEMO_SPEED, hints: true };
  const loop: Loop = createLoop({
    surface: canvasSurface(canvas),
    clock: { now: () => performance.now() },
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => {
      cancelAnimationFrame(id);
    },
    draw: (frame) => {
      drawFrame(context, frame, scene);
    },
  });
  canvas.addEventListener(
    "click",
    () => {
      loop.stop();
      canvas.hidden = true;
      root.hidden = false;
    },
    { once: true },
  );
  root.hidden = true;
  canvas.hidden = false;
  loop.start();
}

// The canvas of the game. The loop runs while the play screen is open.
interface GameStage {
  show: (on: boolean) => void;
}

function buildGameStage(
  canvas: HTMLCanvasElement,
  sceneAt: (nowMs: number) => GameScene | null,
): GameStage {
  const real = canvas.getContext("2d");
  if (real === null) return { show: () => undefined };
  // One cast, as in the demo: the real context fits `CanvasLike`.
  const context = real as unknown as CanvasLike;
  const loop: Loop = createLoop({
    surface: canvasSurface(canvas),
    clock: { now: () => performance.now() },
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => {
      cancelAnimationFrame(id);
    },
    draw: (frame) => {
      const scene = sceneAt(frame.nowMs);
      if (scene !== null) drawGame(context, frame, scene);
    },
  });
  let shown = false;
  return {
    show: (on) => {
      if (on === shown) return;
      shown = on;
      canvas.hidden = !on;
      if (on) loop.start();
      else loop.stop();
    },
  };
}

// The 3D hand view (issue 34). Three.js loads at the first use, so the start
// bundle stays small. Without WebGL the view stays hidden and the app works.
interface HandStage {
  show: (on: boolean) => void;
  setCue: (cue: HandCue | null) => void;
}

// A white round badge with the finger number, drawn on a canvas.
function badgeCanvas(finger: number): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context === null) return canvas;
  context.fillStyle = "#ffffff";
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
  context.fill();
  context.lineWidth = 6;
  context.strokeStyle = "#212121";
  context.stroke();
  context.fillStyle = "#212121";
  context.font = `bold ${String(size * 0.62)}px sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(finger), size / 2, size / 2 + 4);
  return canvas;
}

async function loadHandView(container: HTMLElement): Promise<HandView | null> {
  try {
    const three = await import("three");
    const { createHandScene } = await import("./hand/scene");
    const { createHandView } = await import("./hand/view");
    const renderer = new three.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.domElement.setAttribute("aria-label", pl.hand.label);
    container.replaceChildren(renderer.domElement);
    const scene = createHandScene(
      (finger) => new three.CanvasTexture(badgeCanvas(finger)),
    );
    return createHandView({
      scene,
      renderer,
      surface: {
        cssSize: () => ({
          width: container.clientWidth,
          height: container.clientHeight,
        }),
        pixelRatio: () => window.devicePixelRatio,
        resize: () => {
          renderer.setSize(
            container.clientWidth,
            container.clientHeight,
            false,
          );
        },
      },
      clock: { now: () => performance.now() },
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (id) => {
        cancelAnimationFrame(id);
      },
    });
  } catch (error) {
    console.error("Hand view off. WebGL is not available.", error);
    return null;
  }
}

function buildHandStage(
  container: HTMLElement,
  onVisible: (visible: boolean) => void,
): HandStage {
  let wanted = false;
  let running = false;
  let cue: HandCue | null = null;
  let view: HandView | null = null;
  let loading = false;
  const update = (): void => {
    const visible = wanted && view !== null;
    container.hidden = !visible;
    document.body.classList.toggle("hand-on", visible);
    onVisible(visible);
    if (visible === running) return;
    running = visible;
    if (visible) view?.start();
    else view?.stop();
  };
  return {
    show: (on) => {
      wanted = on;
      if (on && view === null && !loading) {
        loading = true;
        void loadHandView(container).then((loaded) => {
          view = loaded;
          // Test hook (hidden attribute): the state of the hand view.
          container.dataset["state"] = loaded ? "ready" : "unavailable";
          view?.setCue(cue);
          update();
        });
      }
      update();
    },
    setCue: (next) => {
      cue = next;
      view?.setCue(next);
      // Test hooks (hidden attributes): the finger, the position and the key.
      container.dataset["finger"] = String(next?.finger ?? "");
      container.dataset["position"] = String(next?.position ?? "");
      container.dataset["pitch"] = String(next?.pitch ?? "");
    },
  };
}

function makeDemoButton(onClick: () => void): HTMLElement {
  const button = makeText("button", "demo", pl.demo);
  button.addEventListener("click", onClick);
  return button;
}

function makeSwitch(
  id: string,
  item: KeyboardSwitch,
  onChange: (checked: boolean) => void,
): HTMLElement {
  const label = document.createElement("label");
  label.className = "switch";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.dataset["id"] = id;
  input.checked = item.checked;
  input.addEventListener("change", () => {
    onChange(input.checked);
  });
  label.append(input, ` ${item.label}`);
  return label;
}

// The choices of the home screen. `data-id` names the group.
interface HomeHandlers {
  onSong: (id: string) => void;
  onMode: (mode: Mode) => void;
  onSpeed: (percent: number) => void;
  onHints: (on: boolean) => void;
  onHandView: (on: boolean) => void;
  onSound: (program: number) => void;
  onAction: (action: AppAction) => void;
}

function makeChoices(
  group: string,
  items: Choice[],
  onPick: (id: string) => void,
): HTMLElement {
  const box = document.createElement("div");
  box.className = "choices";
  box.dataset["id"] = group;
  for (const item of items) {
    const button = makeText("button", `${group}-${item.id}`, item.label);
    button.setAttribute("aria-pressed", String(item.selected));
    button.addEventListener("click", () => {
      onPick(item.id);
    });
    box.append(button);
  }
  return box;
}

// The value text follows the thumb while it moves. The app is told when the
// user lets go, so a redraw never cuts the drag.
function makeSlider(
  item: SpeedSlider,
  onChange: (percent: number) => void,
): HTMLElement {
  const label = document.createElement("label");
  label.className = "slider";
  const input = document.createElement("input");
  input.type = "range";
  input.dataset["id"] = "speed";
  input.setAttribute("aria-label", item.label);
  input.min = String(item.min);
  input.max = String(item.max);
  input.step = String(item.step);
  input.value = String(item.value);
  const text = document.createElement("span");
  text.textContent = item.text;
  input.addEventListener("input", () => {
    text.textContent = pl.home.tempoValue(Number(input.value));
  });
  input.addEventListener("change", () => {
    onChange(Number(input.value));
  });
  label.append(`${item.label} `, input, " ", text);
  return label;
}

function makeHomeForm(form: HomeForm, on: HomeHandlers): HTMLElement[] {
  const play = makeText("button", "play", form.play.label);
  play.addEventListener("click", () => {
    on.onAction(form.play.action);
  });
  return [
    makeChoices("song", form.songs, on.onSong),
    makeChoices("mode", form.modes, (id) => {
      on.onMode(id as Mode);
    }),
    makeSlider(form.speed, on.onSpeed),
    makeSwitch("hints", form.hints, on.onHints),
    makeSwitch("hand-view", form.handView, on.onHandView),
    makeText("span", "sound-label", form.soundLabel),
    makeChoices("sound", form.sounds, (id) => {
      on.onSound(Number(id));
    }),
    play,
  ];
}

function drawView(
  root: HTMLElement,
  view: View,
  onAction: (action: AppAction) => void,
  onDemo: () => void,
  home: HomeHandlers,
): void {
  const heading = document.createElement("h1");
  heading.textContent = pl.appTitle;
  const parts: HTMLElement[] = [heading];
  if (view.screen === "home") parts.push(makeSquares());
  if (view.title) parts.push(makeText("h2", "title", view.title));
  if (view.home) parts.push(...makeHomeForm(view.home, home));
  if (view.chip) parts.push(makeText("p", "chip", view.chip));
  if (view.big) parts.push(makeText("div", "channel", view.big));
  if (view.message) parts.push(makeText("p", "message", view.message));
  if (view.question) parts.push(makeText("p", "question", view.question));
  for (const item of view.buttons) {
    const button = makeText("button", item.action, item.label);
    button.addEventListener("click", () => {
      onAction(item.action);
    });
    parts.push(button);
  }
  if (view.screen === "home") parts.push(makeDemoButton(onDemo));
  if (view.keyboardSwitch) {
    parts.push(
      makeSwitch("keyboard-switch", view.keyboardSwitch, () => {
        onAction("toggleKeyboard");
      }),
    );
  }
  root.replaceChildren(...parts);
}

function makeKey(model: KeyModel, input: KeyboardInput): HTMLElement {
  const key = document.createElement("div");
  key.className = model.black ? "key black" : "key white";
  key.dataset["midi"] = String(model.pitch);
  key.setAttribute("aria-label", pl.pianoKey(model.label));
  key.style.left = `${String(model.left)}%`;
  key.style.width = `${String(model.width)}%`;
  if (model.strip !== null) {
    const strip = document.createElement("div");
    strip.className = "strip";
    strip.style.background = model.strip;
    key.append(strip);
  }
  key.addEventListener("pointerdown", () => {
    input.down(model.pitch);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    key.addEventListener(type, () => {
      input.up(model.pitch);
    });
  }
  return key;
}

// The on-screen keyboard: the keys are children of `#keyboard`.
function buildKeyboard(
  container: HTMLElement,
  input: KeyboardInput,
): KeyboardView {
  container.setAttribute("aria-label", pl.keyboardLabel);
  const keys = new Map<number, HTMLElement>();
  for (const model of keyModels()) {
    keys.set(model.pitch, makeKey(model, input));
  }
  container.replaceChildren(...keys.values());
  return {
    mark: (pitch, mark: Mark, on) => {
      const key = keys.get(pitch);
      if (key) key.toggleAttribute(`data-${mark}`, on);
    },
  };
}

// Test hook: the notes that the bus carried, newest last.
const MAX_LOGGED_NOTES = 200;
function logNotes(bus: NoteBus): void {
  const log: NoteEvent[] = [];
  Object.defineProperty(window, "__noteEvents", { value: log });
  bus.subscribe((event) => {
    log.push(event);
    if (log.length > MAX_LOGGED_NOTES) log.shift();
  });
}

function wireComputerKeys(bus: NoteBus): void {
  const keys = createComputerKeys(bus.emit);
  window.addEventListener("keydown", (event) => {
    keys.down(event);
  });
  window.addEventListener("keyup", (event) => {
    keys.up(event);
  });
  window.addEventListener("blur", keys.releaseAll);
}

// The synth for "Posłuchaj" without a MIDI output. The audio context starts
// at the first note, after the click on "Graj". The real context fits the
// small interface; one cast keeps the app free of DOM types.
function browserSynth(): Synth {
  return createLazySynth(() =>
    createWebAudioSynth(new AudioContext() as unknown as AudioContextLike),
  );
}

// Null when the browser has no Web MIDI. The real MIDIAccess fits the small
// interface; one cast keeps the app free of DOM types.
function midiRequester(): (() => Promise<MidiAccessLike>) | null {
  const probe: { requestMIDIAccess?: unknown } = navigator;
  if (typeof probe.requestMIDIAccess !== "function") return null;
  return async () =>
    (await navigator.requestMIDIAccess({
      sysex: false,
    })) as unknown as MidiAccessLike;
}

// The MIDI monitor panel. The structure is built once; each update changes
// only the texts and the buttons, so a click is never lost to a redraw.
interface Panel {
  show: (view: MonitorView | null) => void;
}

function buildPanel(
  container: HTMLElement,
  onAction: (action: AppAction) => void,
): Panel {
  const title = document.createElement("h2");
  const ports = document.createElement("p");
  const channel = document.createElement("p");
  const status = document.createElement("p");
  const list = document.createElement("pre");
  const buttons = new Map<string, HTMLButtonElement>();
  for (const action of ["record", "stop", "download"] as const) {
    const button = document.createElement("button");
    button.dataset["id"] = action;
    button.addEventListener("click", () => {
      onAction(action);
    });
    buttons.set(action, button);
  }
  container.replaceChildren(
    title,
    ports,
    channel,
    status,
    ...buttons.values(),
    list,
  );
  return {
    show: (view) => {
      container.hidden = view === null;
      if (view === null) return;
      title.textContent = view.title;
      ports.textContent = view.ports;
      channel.textContent = view.channel;
      status.textContent = view.status ?? "";
      list.textContent = view.lines.join("\n");
      for (const item of view.buttons) {
        const button = buttons.get(item.action);
        if (!button) continue;
        button.textContent = item.label;
        button.disabled = !item.enabled;
      }
    },
  };
}

// Save a text file with a temporary link.
function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function wireMonitorShortcut(app: { dispatch: (a: AppAction) => void }): void {
  window.addEventListener("keydown", (event) => {
    if (!isMonitorShortcut(event)) return;
    event.preventDefault();
    app.dispatch("toggleMonitor");
  });
}

function start(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  keyboard: HTMLElement,
  monitorBox: HTMLElement,
  handBox: HTMLElement,
  songs: readonly Song[],
): void {
  const bus = createBus();
  logNotes(bus);
  const input = createKeyboardInput(bus.emit);
  const link = connectKeyboard(bus, buildKeyboard(keyboard, input));
  const stage = buildGameStage(canvas, (nowMs) => app.frame(nowMs));
  // The on-screen keyboard follows the saved choice, but not while the 3D
  // hand view is visible. The hand view can get ready after the render.
  let keyboardWanted = false;
  let handVisible = false;
  const applyKeyboard = (): void => {
    keyboard.hidden = !keyboardShown(keyboardWanted, handVisible);
  };
  const handStage = buildHandStage(handBox, (visible) => {
    handVisible = visible;
    applyKeyboard();
  });
  wireComputerKeys(bus);
  window.addEventListener("blur", input.releaseAll);
  const panel = buildPanel(monitorBox, (action) => {
    app.dispatch(action);
  });
  const app = createApp({
    debug: new URLSearchParams(location.search).get("debug") === "1",
    renderMonitor: panel.show,
    download: downloadText,
    requestMidi: midiRequester(),
    storage: localStorage,
    songs,
    synth: browserSynth(),
    clock: { now: () => performance.now() },
    bus,
    // Test hook (hidden attribute): the count of MIDI messages received.
    onMidiIn: (count) => {
      root.dataset["midiIn"] = String(count);
    },
    onTarget: link.setTargets,
    onHand: handStage.setCue,
    // Test hook (hidden attribute): the index of the current note.
    onNoteIndex: (index) => {
      root.dataset["noteIndex"] = String(index);
    },
    render: (view) => {
      stage.show(view.screen === "play");
      handStage.show(view.handView);
      keyboardWanted = view.keyboardVisible;
      applyKeyboard();
      drawView(
        root,
        view,
        (action) => {
          app.dispatch(action);
        },
        () => {
          startDemo(canvas, root);
        },
        {
          onSong: (id) => {
            app.selectSong(id);
          },
          onMode: (mode) => {
            app.setMode(mode);
          },
          onSpeed: (percent) => {
            app.setSpeed(percent);
          },
          onHints: (on) => {
            app.setHints(on);
          },
          onHandView: (on) => {
            app.setHandView(on);
          },
          onSound: (program) => {
            app.setProgram(program);
          },
          onAction: (action) => {
            app.dispatch(action);
          },
        },
      );
    },
  });
  wireMonitorShortcut(app);
  setInterval(() => {
    app.tick();
  }, TICK_MS);
  void app.start();
}

const root = document.getElementById("app");
const stage = document.getElementById("stage");
const keyboard = document.getElementById("keyboard");
const monitorBox = document.getElementById("monitor");
const handBox = document.getElementById("hand");

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  return response.text();
}

// A screen with a message and a retry button, when no song can be loaded.
function showNoSongs(root: HTMLElement): void {
  const retry = document.createElement("button");
  retry.textContent = pl.noSongs.retry;
  retry.style.cssText = "min-height:64px;min-width:64px;font-size:20px";
  retry.addEventListener("click", () => {
    location.reload();
  });
  root.replaceChildren(makeText("p", "no-songs", pl.noSongs.message), retry);
}

async function boot(
  root: HTMLElement,
  canvas: HTMLCanvasElement,
  keyboard: HTMLElement,
  monitorBox: HTMLElement,
  handBox: HTMLElement,
): Promise<void> {
  const { songs, errors } = await loadSongs(
    fetchText,
    import.meta.env.BASE_URL,
  );
  for (const error of errors) console.error(`Song skipped. ${error}`);
  if (songs.length === 0) showNoSongs(root);
  else start(root, canvas, keyboard, monitorBox, handBox, songs);
}

if (
  root &&
  keyboard &&
  monitorBox &&
  handBox &&
  stage instanceof HTMLCanvasElement
) {
  void boot(root, stage, keyboard, monitorBox, handBox);
}
