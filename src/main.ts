import { createApp } from "./app";
import { pl } from "./i18n/pl";
import { DEMO_NOTES, DEMO_SPEED } from "./demo";
import type { MidiAccessLike } from "./midi/types";
import {
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  solfegeOf,
  textColourOf,
} from "./notes/colours";
import { drawFrame, type CanvasLike } from "./render/blocks";
import { createLoop, type Loop, type Surface } from "./render/loop";
import type { Action, View } from "./ui/views";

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

function makeDemoButton(onClick: () => void): HTMLElement {
  const button = makeText("button", "demo", pl.demo);
  button.addEventListener("click", onClick);
  return button;
}

function drawView(
  root: HTMLElement,
  view: View,
  onAction: (action: Action) => void,
  onDemo: () => void,
): void {
  const heading = document.createElement("h1");
  heading.textContent = pl.appTitle;
  const parts: HTMLElement[] = [heading];
  if (view.screen === "home") parts.push(makeSquares());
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
  root.replaceChildren(...parts);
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

function start(root: HTMLElement, canvas: HTMLCanvasElement): void {
  const app = createApp({
    requestMidi: midiRequester(),
    storage: localStorage,
    clock: { now: () => performance.now() },
    // Test hook (hidden attribute): the count of MIDI messages received.
    onMidiIn: (count) => {
      root.dataset["midiIn"] = String(count);
    },
    render: (view) => {
      drawView(
        root,
        view,
        (action) => {
          app.dispatch(action);
        },
        () => {
          startDemo(canvas, root);
        },
      );
    },
  });
  setInterval(() => {
    app.tick();
  }, TICK_MS);
  void app.start();
}

const root = document.getElementById("app");
const stage = document.getElementById("stage");
if (root && stage instanceof HTMLCanvasElement) start(root, stage);
