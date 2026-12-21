# ADR 0002: MIDI design

Date: 14 December 2026. Status: accepted.

## Context

The Roland GO-61K sends keys over USB MIDI and plays received MIDI. Its receive channel, Program Change support and Local Control are not documented. Web MIDI works in Chrome and Edge with HTTPS. Tests must not need a real device.

## Decision

1. `src/midi/` wraps Web MIDI behind small interfaces (`MidiAccessLike`, `MidiInputLike`, `MidiOutputLike`). Tests and the replay harness give a fake.
2. Input: Note On and Note Off on all channels. Note On with velocity 0 is Note Off. Other messages go only to the monitor.
3. Port choice: the first port whose name contains "GO:KEYS" or "GO-61K", else the first port. The app reacts to `statechange`.
4. Output: Note On (velocity 90), Note Off, Program Change and CC 123 on the output channel (default 1, saved in `localStorage`). A send time stamp is in the `performance.now()` time base. A time in the past, or none, means "now".
5. Channel probe: a pure state machine plays middle C for 400 ms on channel n, waits 600 ms, then goes to n + 1. The parent clicks "Słyszę!", the probe plays three notes to confirm, and "Tak" saves the channel.
6. The Roland sounds its own keys. The app never echoes input notes to the output.
7. Without an output, a Web Audio triangle-wave synth plays the notes. The audio context starts at the first note, after the click on "Graj", because browsers block audio before a user action.
8. MIDI monitor: hidden (`?debug=1` or Ctrl+Shift+M). Ring buffer of 50 messages. It records the input as a recording JSON. The panel DOM is built once and each update changes only texts and buttons, so a click is never lost to a redraw.
9. Recording format (also the fixture format): `{ "name": string, "events": [ { "t": number, "data": number[] } ] }`, `t` in ms from the start.

## Consequence

- All MIDI logic is testable with fakes.
- If the GO-61K ignores Program Change, only the sound choice fails.
