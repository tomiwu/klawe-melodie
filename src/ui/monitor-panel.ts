// View model of the hidden MIDI monitor panel (PRD D21). Pure code.
// The browser entry draws the data. All texts come from `pl`.
import { pl } from "../i18n/pl";
import type { MonitorEntry } from "../midi/monitor";

export type MonitorAction = "record" | "stop" | "download";

export interface MonitorButton {
  action: MonitorAction;
  label: string;
  enabled: boolean;
}

export interface MonitorView {
  title: string;
  ports: string;
  channel: string;
  // Newest first.
  lines: string[];
  status: string | null;
  buttons: MonitorButton[];
}

export interface MonitorModel {
  entries: readonly MonitorEntry[];
  inputName: string | null;
  outputName: string | null;
  outChannel: number;
  recording: boolean;
  hasRecording: boolean;
}

const MS_PER_SECOND = 1000;
const SECOND_DIGITS = 2;

function portText(name: string | null): string {
  if (name === null) return pl.monitor.noPort;
  return name === "" ? pl.unnamedPort : name;
}

function lineOf(entry: MonitorEntry): string {
  const seconds = (entry.t / MS_PER_SECOND).toFixed(SECOND_DIGITS);
  return `${seconds} ${entry.direction === "in" ? "IN" : "OUT"} ${entry.text}`;
}

function linesOf(entries: readonly MonitorEntry[]): string[] {
  if (entries.length === 0) return [pl.monitor.empty];
  return entries.map(lineOf).reverse();
}

function button(action: MonitorAction, enabled: boolean): MonitorButton {
  return { action, label: pl.monitor.actions[action], enabled };
}

export function buildMonitorView(model: MonitorModel): MonitorView {
  return {
    title: pl.monitor.title,
    ports: pl.monitor.ports(
      portText(model.inputName),
      portText(model.outputName),
    ),
    channel: pl.monitor.channel(model.outChannel),
    lines: linesOf(model.entries),
    status: model.recording ? pl.monitor.recording : null,
    buttons: [
      button("record", !model.recording),
      button("stop", model.recording),
      button("download", model.hasRecording),
    ],
  };
}

// The part of `KeyboardEvent` that the shortcut test reads.
export interface ShortcutKey {
  code: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

// Ctrl+Shift+M opens and closes the panel. `code` does not depend on the
// keyboard layout.
export function isMonitorShortcut(key: ShortcutKey): boolean {
  const modifiers = key.ctrlKey && key.shiftKey && !key.altKey && !key.metaKey;
  return modifiers && key.code === "KeyM";
}
