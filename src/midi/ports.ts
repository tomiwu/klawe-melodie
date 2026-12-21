import type {
  MidiAccessLike,
  MidiInputLike,
  MidiOutputLike,
  MidiPortLike,
} from "./types";

const PREFERRED_NAMES = ["go:keys", "go-61k"];

export interface PortSelection {
  input: MidiInputLike | null;
  output: MidiOutputLike | null;
}

function isPreferred(port: MidiPortLike): boolean {
  const name = (port.name ?? "").toLowerCase();
  return PREFERRED_NAMES.some((preferred) => name.includes(preferred));
}

export function choosePort<T extends MidiPortLike>(
  ports: Iterable<T>,
): T | null {
  const connected = [...ports].filter((port) => port.state === "connected");
  return connected.find(isPreferred) ?? connected[0] ?? null;
}

export function selectPorts(access: MidiAccessLike): PortSelection {
  return {
    input: choosePort(access.inputs.values()),
    output: choosePort(access.outputs.values()),
  };
}

export function watchPorts(
  access: MidiAccessLike,
  onChange: (selection: PortSelection) => void,
): () => void {
  const report = (): void => {
    onChange(selectPorts(access));
  };
  access.onstatechange = report;
  report();
  return () => {
    access.onstatechange = null;
  };
}
