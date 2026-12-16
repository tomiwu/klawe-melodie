# Glossary

| Term | Meaning |
| --- | --- |
| Block | A coloured rectangle that falls on the screen. One block is one note of the melody. Its length is the note duration. |
| Hit line | The bright horizontal line on top of the target row, at the bottom of the canvas. A note must be played when the bottom edge of its block reaches the hit line. |
| Target row | The row of target pads at the bottom of the canvas, below the hit line. One pad per lane. It touches the top of the on-screen keyboard (or the bottom of the window). |
| Target pad | The pad of one lane in the target row. A white-key pad has the sticker colour. A black-key pad is dark. It flashes or pulses as feedback. |
| Lane | The vertical column above one piano key. Blocks of that key fall in this lane. |
| Mode | A set of rules for one game. PoC modes: Posłuchaj, Znajdź kolor, Poczekaj na mnie. |
| Posłuchaj | "Listen". The Roland plays the melody. The blocks fall in sync. No input is needed. |
| Znajdź kolor | "Find the colour". A waiting mode. Any key of the correct colour, in any octave, is correct. |
| Poczekaj na mnie | "Wait for me". A waiting mode. Only the exact key is correct. Default mode. |
| Waiting mode | A mode in which the song stops at the hit line until the correct key is played. |
| Hint | Solfege label on the block and a highlight of the target key. Option in the modes. |
| Solfege | The note names do, re, mi, fa, sol, la, si (C, D, E, F, G, A, H). |
| H | The Polish (German) name of the note B. The app uses H. |
| Middle C | MIDI note 60 (C4). The sticker has a white dot. |
| Sticker colour | The fixed colour of a white key, from the sticker print (PRD section 4.2). |
| Song | Data for one melody: title, tempo, notes. One JSON file in `public/songs/`. See ADR 0003 and ADR 0004. |
| Note (data) | One melody note: MIDI pitch, start beat, length in beats. |
| Speed | Percent of the song tempo (25 % to 100 %). Set with the speed slider. |
| Hand position | One of P1 to P4: the five white keys under the five fingers of the right hand (issue 34). The hand stays in a position while it holds the next note. |
| Finger number | 1 is the thumb, 5 is the pinky. The app shows the finger that should play. MIDI tells only the key, so the app does not check the finger. |
| Hand view | The optional 3D view "Pokaż ułożenie rąk": a keyboard seen from behind the player, with the right hand. |
| MIDI input | The Web MIDI input port (the Roland keys). |
| MIDI output | The Web MIDI output port (the Roland sound generator). |
| Output channel | The MIDI channel (1-16) on which the app sends notes to the Roland. |
| Channel probe | The screen that finds the output channel: it plays middle C on each channel until the parent hears it. |
| Program Change | A MIDI message that selects the instrument sound of the Roland. |
| MIDI monitor | A hidden panel that lists the last MIDI messages in and out and can record the input. |
| Recording | A JSON file with timed MIDI input messages. The test fixtures use the same format. |
| Replay harness | Test code that sends a recording into the app through a fake Web MIDI access. |
| On-screen keyboard | A piano keyboard drawn by the app. For tests and for use with no MIDI device. It can be hidden. |
| Computer keys | The computer keyboard map that plays notes (A S D F G H J K and W E T Y U). |
| GATE | The merge gate. GATE=github: GitHub Actions checks plus branch protection on main. |
| CRAP | Change Risk Anti-Patterns score from complexity and coverage. Every unit must be below 6. |
| Loop | The Sandcastle loop on the box. It implements issues, opens PRs and merges green PRs. |
