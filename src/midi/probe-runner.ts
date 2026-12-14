// Run the pure probe state machine against a clock and a note sender.
import { answer, hear, IDLE, startProbe, stopProbe, tick } from "./probe";
import type { ProbeEffect, ProbeState, ProbeStep } from "./probe";

export interface Clock {
  now: () => number;
}

export interface ProbeRunnerDeps {
  clock: Clock;
  send: (effect: ProbeEffect) => void;
  onChange: (state: ProbeState) => void;
  onSaved: (channel: number) => void;
}

export interface ProbeRunner {
  state: () => ProbeState;
  start: () => void;
  hear: () => void;
  answer: (yes: boolean) => void;
  tick: () => void;
  stop: () => void;
}

export function createProbeRunner(deps: ProbeRunnerDeps): ProbeRunner {
  let current: ProbeState = IDLE;

  const apply = (step: ProbeStep): void => {
    const wasSaved = current.kind === "saved";
    current = step.state;
    step.effects.forEach(deps.send);
    deps.onChange(current);
    if (current.kind === "saved" && !wasSaved) deps.onSaved(current.channel);
  };

  return {
    state: () => current,
    start: () => {
      apply(startProbe(deps.clock.now()));
    },
    hear: () => {
      apply(hear(current, deps.clock.now()));
    },
    answer: (yes) => {
      apply(answer(current, yes));
    },
    tick: () => {
      apply(tick(current, deps.clock.now()));
    },
    stop: () => {
      apply(stopProbe(current));
    },
  };
}
