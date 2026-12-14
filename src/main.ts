import { createApp } from "./app";
import { pl } from "./i18n/pl";
import type { MidiAccessLike } from "./midi/types";
import {
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  solfegeOf,
  textColourOf,
} from "./notes/colours";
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

function drawView(
  root: HTMLElement,
  view: View,
  onAction: (action: Action) => void,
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

function start(root: HTMLElement): void {
  const app = createApp({
    requestMidi: midiRequester(),
    storage: localStorage,
    clock: { now: () => performance.now() },
    render: (view) => {
      drawView(root, view, (action) => {
        app.dispatch(action);
      });
    },
  });
  setInterval(() => {
    app.tick();
  }, TICK_MS);
  void app.start();
}

const root = document.getElementById("app");
if (root) start(root);
