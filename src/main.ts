import { pl } from "./i18n/pl";
import {
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  solfegeOf,
  textColourOf,
} from "./notes/colours";

// Thin browser entry: build the DOM from the pure modules.
function makeSquare(midi: number): HTMLElement {
  const square = document.createElement("div");
  square.className = "square";
  square.dataset["midi"] = String(midi);
  square.style.cssText = `width:64px;height:64px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:20px;background:${colourOf(midi)};color:${textColourOf(midi)}`;
  square.setAttribute("aria-label", pl.colourSquareLabel);
  square.textContent = solfegeOf(midi);
  return square;
}

function start(root: HTMLElement): void {
  const heading = document.createElement("h1");
  heading.textContent = pl.appTitle;
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:12px";
  row.replaceChildren(...WHITE_KEYS_FROM_MIDDLE_C.map(makeSquare));
  root.replaceChildren(heading, row);
}

const root = document.getElementById("app");
if (root) start(root);
