# ADR 0002: MIDI design

Date: 14 December 2026. Status: accepted.

## Context

- The Roland GO-61K sends key presses over USB MIDI and plays received MIDI with its GM2 sound generator.
- Its receive channel, Program Change support and Local Control are not documented. GO:KEYS 3 and 5 receive on channel 4 only and ignore Local Control.
- Web MIDI works in Chrome and Edge with HTTPS. Safari has no Web MIDI.
- Tests must not need a real device.

## Decision

1. One module `src/midi/` wraps Web MIDI behind small interfaces: `MidiAccessLike`, `MidiInputLike`, `MidiOutputLike`. The app gets the access from `navigator.requestMIDIAccess({ sysex: false })`. Tests and the replay harness give a fake.
2. Input: the app parses Note On and Note Off on all channels. Note On with velocity 0 is Note Off. Other messages go only to the MIDI monitor.
3. Port choice: the app selects the first input and the first output whose name contains "GO:KEYS" or "GO-61K" (case-insensitive). Else it selects the first port. The user can change the port in the settings. The app reacts to `statechange` (connect and disconnect).
4. Output: the app sends Note On (velocity 90), Note Off, Program Change and CC 123 on the output channel. Default channel 1. The channel probe finds the real channel. The result is saved in `localStorage`.
5. Channel probe: a state machine (pure code) plays middle C for 400 ms on channel n, waits 600 ms, then goes to n + 1. The parent clicks "Słyszę!". The probe then plays 3 notes on that channel to confirm. "Tak" saves the channel. "Nie" starts again.
6. The Roland always sounds its own keys (Local Control on). The app does not echo input notes to the output. Thus no double notes.
7. Sound fallback: when no output is connected, a Web Audio triangle-wave synth plays the notes (Posłuchaj and preview).
8. MIDI monitor: hidden (`?debug=1` or Ctrl+Shift+M). Ring buffer of the last 50 messages in and out. Record and export the input as a recording JSON.
9. Recording format (also the test fixture format): `{ "name": string, "events": [ { "t": number, "data": number[] } ] }`, `t` in milliseconds from the start.

## Consequences

- All MIDI logic is testable with fakes. The replay harness uses the same interfaces.
- If the GO-61K ignores Program Change, only the instrument choice fails. The rest works.
- Bluetooth MIDI needs no code change in the browser (the OS shows it as a port), but it is not tested in the PoC.
