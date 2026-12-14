// Channel probe state machine (ADR 0002 point 5). Pure code.
// idle -> playing(n) -> heard(n) -> confirming -> saved | restart.
// The caller passes the time in milliseconds. The module never reads a clock.

export const FIRST_CHANNEL = 1;
export const LAST_CHANNEL = 16;
export const PROBE_NOTE_MS = 400;
export const PROBE_PERIOD_MS = 1000;
export const CONFIRM_GAP_MS = 400;
export const CONFIRM_NOTE_MS = 300;
export const CONFIRM_PERIOD_MS = 600;
export const CONFIRM_COUNT = 3;

export type ProbeState =
  | { kind: "idle" }
  | { kind: "playing"; channel: number; sounding: boolean; since: number }
  | {
      kind: "heard";
      channel: number;
      sent: number;
      sounding: boolean;
      since: number;
    }
  | { kind: "confirming"; channel: number }
  | { kind: "saved"; channel: number }
  | { kind: "restart" };

// The caller turns an effect into a MIDI message for middle C.
export interface ProbeEffect {
  type: "noteOn" | "noteOff";
  channel: number;
}

export interface ProbeStep {
  state: ProbeState;
  effects: ProbeEffect[];
}

export const IDLE: ProbeState = { kind: "idle" };

export interface Pulse {
  started: number;
  sounding: boolean;
  done: boolean;
}

// A train of `count` notes. Each note starts at a multiple of `period` and
// sounds for `noteMs`. `started` counts the notes that began so far.
export function pulseAt(
  elapsed: number,
  period: number,
  noteMs: number,
  count: number,
): Pulse {
  if (elapsed < 0) return { started: 0, sounding: false, done: false };
  const index = Math.floor(elapsed / period);
  if (index >= count) return { started: count, sounding: false, done: true };
  return {
    started: index + 1,
    sounding: elapsed - index * period < noteMs,
    done: false,
  };
}

interface PulseMemory {
  started: number;
  sounding: boolean;
}

type ChannelOf = (pulseNumber: number) => number;

function closePrevious(
  prev: PulseMemory,
  next: Pulse,
  channelOf: ChannelOf,
): ProbeEffect[] {
  const isNew = next.started > prev.started;
  const mustClose = prev.sounding && (isNew || !next.sounding);
  return mustClose
    ? [{ type: "noteOff", channel: channelOf(prev.started) }]
    : [];
}

function openNew(
  prev: PulseMemory,
  next: Pulse,
  channelOf: ChannelOf,
): ProbeEffect[] {
  if (next.started <= prev.started) return [];
  const channel = channelOf(next.started);
  const start: ProbeEffect = { type: "noteOn", channel };
  return next.sounding ? [start] : [start, { type: "noteOff", channel }];
}

// Effects that turn the remembered pulse into the new one. When a late tick
// skips a note end, the effects close that note, so no note hangs.
export function pulseEffects(
  prev: PulseMemory,
  next: Pulse,
  channelOf: ChannelOf,
): ProbeEffect[] {
  return [
    ...closePrevious(prev, next, channelOf),
    ...openNew(prev, next, channelOf),
  ];
}

export function startProbe(now: number): ProbeStep {
  return {
    state: {
      kind: "playing",
      channel: FIRST_CHANNEL,
      sounding: true,
      since: now,
    },
    effects: [{ type: "noteOn", channel: FIRST_CHANNEL }],
  };
}

function unchanged(state: ProbeState): ProbeStep {
  return { state, effects: [] };
}

function silence(channel: number, sounding: boolean): ProbeEffect[] {
  return sounding ? [{ type: "noteOff", channel }] : [];
}

type Playing = Extract<ProbeState, { kind: "playing" }>;
type Heard = Extract<ProbeState, { kind: "heard" }>;

function tickPlaying(state: Playing, now: number): ProbeStep {
  const pulse = pulseAt(
    now - state.since,
    PROBE_PERIOD_MS,
    PROBE_NOTE_MS,
    LAST_CHANNEL,
  );
  if (pulse.done) {
    return {
      state: { kind: "restart" },
      effects: silence(state.channel, state.sounding),
    };
  }
  const prev = { started: state.channel, sounding: state.sounding };
  return {
    state: {
      ...state,
      channel: pulse.started,
      sounding: pulse.sounding,
    },
    effects: pulseEffects(prev, pulse, (n) => n),
  };
}

function tickHeard(state: Heard, now: number): ProbeStep {
  const pulse = pulseAt(
    now - state.since - CONFIRM_GAP_MS,
    CONFIRM_PERIOD_MS,
    CONFIRM_NOTE_MS,
    CONFIRM_COUNT,
  );
  const prev = { started: state.sent, sounding: state.sounding };
  const effects = pulseEffects(prev, pulse, () => state.channel);
  const next: ProbeState = pulse.done
    ? { kind: "confirming", channel: state.channel }
    : { ...state, sent: pulse.started, sounding: pulse.sounding };
  return { state: next, effects };
}

export function tick(state: ProbeState, now: number): ProbeStep {
  switch (state.kind) {
    case "playing":
      return tickPlaying(state, now);
    case "heard":
      return tickHeard(state, now);
    case "restart":
      return startProbe(now);
    default:
      return unchanged(state);
  }
}

// The parent clicked "Słyszę!" while channel n played.
export function hear(state: ProbeState, now: number): ProbeStep {
  if (state.kind !== "playing") return unchanged(state);
  return {
    state: {
      kind: "heard",
      channel: state.channel,
      sent: 0,
      sounding: false,
      since: now,
    },
    effects: silence(state.channel, state.sounding),
  };
}

// The parent answered "Tak" (yes) or "Nie" (no) after the three notes.
export function answer(state: ProbeState, yes: boolean): ProbeStep {
  if (state.kind !== "confirming") return unchanged(state);
  const next: ProbeState = yes
    ? { kind: "saved", channel: state.channel }
    : { kind: "restart" };
  return { state: next, effects: [] };
}

export function stopProbe(state: ProbeState): ProbeStep {
  const open = state.kind === "playing" || state.kind === "heard";
  const effects = open ? silence(state.channel, state.sounding) : [];
  return { state: IDLE, effects };
}
