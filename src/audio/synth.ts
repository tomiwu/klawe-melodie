// Web Audio fallback synth (PRD D19): a triangle wave, no samples.
// It plays the melody when no MIDI output is connected.
import type { MidiSink } from "../midi/types";

// A voice at a time, in the units of the clock of the Web Audio context.
export interface Synth {
  // Start a note `delayMs` from now.
  noteOn: (pitch: number, delayMs: number) => void;
  // End a note `delayMs` from now.
  noteOff: (pitch: number, delayMs: number) => void;
  // Silence every voice at once, also the voices that have not started.
  stopAll: () => void;
}

const STATUS_MASK = 0xf0;
const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const ALL_NOTES_OFF_CC = 123;

const A4_PITCH = 69;
const A4_HZ = 440;
const SEMITONES_PER_OCTAVE = 12;

export function frequencyOf(pitch: number): number {
  return A4_HZ * 2 ** ((pitch - A4_PITCH) / SEMITONES_PER_OCTAVE);
}

function delayTo(timestamp: number | undefined, nowMs: number): number {
  return Math.max(0, (timestamp ?? nowMs) - nowMs);
}

// A MIDI sink that plays on the synth. It reads the messages that the
// listen mode sends, so the mode has one code path for both outputs.
export function createSynthSink(
  synth: Synth,
  clock: { now: () => number },
): MidiSink {
  return {
    send: (data, timestamp) => {
      const type = (data[0] ?? 0) & STATUS_MASK;
      const note = data[1] ?? 0;
      const delay = delayTo(timestamp, clock.now());
      if (type === NOTE_ON && (data[2] ?? 0) > 0) synth.noteOn(note, delay);
      else if (type === NOTE_ON || type === NOTE_OFF)
        synth.noteOff(note, delay);
      else if (type === CONTROL_CHANGE && note === ALL_NOTES_OFF_CC) {
        synth.stopAll();
      }
    },
  };
}

// The browser makes the audio context at the first note, after the click
// on "Graj". Before that the synth has nothing to stop.
export function createLazySynth(make: () => Synth): Synth {
  let synth: Synth | null = null;
  return {
    noteOn: (pitch, delayMs) => {
      synth ??= make();
      synth.noteOn(pitch, delayMs);
    },
    noteOff: (pitch, delayMs) => {
      synth?.noteOff(pitch, delayMs);
    },
    stopAll: () => {
      synth?.stopAll();
    },
  };
}

// The part of the Web Audio API that the synth uses.
export interface AudioParamLike {
  setValueAtTime: (value: number, time: number) => void;
  linearRampToValueAtTime: (value: number, time: number) => void;
}

export interface AudioNodeLike {
  connect: (destination: unknown) => void;
  disconnect: () => void;
}

export interface GainLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorLike extends AudioNodeLike {
  type: string;
  frequency: { value: number };
  start: (time: number) => void;
  stop: (time?: number) => void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly destination: unknown;
  resume: () => Promise<void>;
  createGain: () => GainLike;
  createOscillator: () => OscillatorLike;
}

const LEVEL = 0.2;
const ATTACK_SEC = 0.01;
const RELEASE_SEC = 0.03;
const MS_PER_SECOND = 1000;

interface Voice {
  oscillator: OscillatorLike;
  gain: GainLike;
}

function startVoice(
  context: AudioContextLike,
  pitch: number,
  at: number,
): Voice {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.value = frequencyOf(pitch);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(LEVEL, at + ATTACK_SEC);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(at);
  return { oscillator, gain };
}

function silence(voice: Voice): void {
  voice.oscillator.stop();
  voice.oscillator.disconnect();
  voice.gain.disconnect();
}

export function createWebAudioSynth(context: AudioContextLike): Synth {
  const voices = new Map<number, Voice>();
  void context.resume();
  const clockAt = (delayMs: number): number =>
    context.currentTime + delayMs / MS_PER_SECOND;

  return {
    noteOn: (pitch, delayMs) => {
      const old = voices.get(pitch);
      if (old) silence(old);
      voices.set(pitch, startVoice(context, pitch, clockAt(delayMs)));
    },
    noteOff: (pitch, delayMs) => {
      const voice = voices.get(pitch);
      if (!voice) return;
      voices.delete(pitch);
      const end = clockAt(delayMs) + RELEASE_SEC;
      voice.gain.gain.setValueAtTime(LEVEL, clockAt(delayMs));
      voice.gain.gain.linearRampToValueAtTime(0, end);
      voice.oscillator.stop(end);
    },
    stopAll: () => {
      voices.forEach(silence);
      voices.clear();
    },
  };
}
