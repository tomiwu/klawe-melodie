# ADR 0010: Two-octave computer keyboard layout

Date: 17 December 2026. Status: accepted. It replaces decision D20 of the PRD.

## Context

The old map covered C4 to C5 only. Five of the six carols use notes up to C6.

## Decision

- `src/ui/keymap.ts` maps 25 physical codes (`KeyboardEvent.code`) to MIDI 60 to 84. The lower octave uses `Z X C V B N M` (white) and `S D G H J` (black). The upper octave uses `Q W E R T Y U I` (white) and `2 3 5 6 7` (black).
- Codes are physical, so the layout is the same on every keyboard language.
- `keyLabelForNote` derives the label from the code, so the map is the only source of truth.
- Each key of the 2D on-screen keyboard shows this label (`.shortcut`).
- A unit test checks that every note of every song in `public/songs` has a key.
