# Recorded MIDI sequences

Each `*.json` file here is one recording. The unit tests and the Playwright
tests replay these files through a fake Web MIDI input. No real device and no
network are used.

| File | Content |
| --- | --- |
| `c-major-scale.json` | Mixed messages on several channels. Used by the parse test. |
| `scale-c-major.json` | C4 to C5 up, one note each 300 ms: 8 Note On and 8 Note Off. |
| `wrong-notes.json` | Five black keys (C#4, D#4, F#4, G#4, A#4). No PoC song uses them. |
| `cicha-noc-correct.json` | Every note of "Cicha noc" at the song tempo. Made with `songRecording` (`test/support/song-recording.ts`). A test checks that it matches the song data. |
| `lulajze-jezuniu-octave-lower.json` | Every note of "Lulajże Jezuniu" one octave lower than written. Made with `songRecording(name, song, -12)`. A test checks that it matches the song data. Used for the mode "Znajdź kolor". |
| `przybiezeli-do-betlejem-correct.json` | Every note of "Przybieżeli do Betlejem" at the song tempo. Made with `songRecording`. A test checks that it matches the song data. Used for the smoke test of the mode "Poczekaj na mnie". |

## Format

```json
{
  "name": "scale-c-major",
  "events": [
    { "t": 0, "data": [144, 60, 90] },
    { "t": 280, "data": [128, 60, 0] }
  ]
}
```

- `name`: a non-empty string. Use the file name without `.json`.
- `t`: milliseconds from the start. Not negative. Never smaller than the time of the event before it.
- `data`: one raw MIDI message of 1 to 3 integers. The first is a status byte (128 to 255). The others are 0 to 127.

`validateRecording` in `src/midi/recording.ts` checks these rules. A unit test
checks every fixture of this folder.

## How to add a recording

1. Get the events. Choose one way:
   - Build them in a test with `recordingFromNotes(name, notes)` from `src/midi/recording.ts`. Print the result with `JSON.stringify`.
   - Export a recording from the MIDI monitor: open the app with `?debug=1` (or press Ctrl+Shift+M), click "Nagrywaj", play, click "Stop", then "Pobierz JSON". Rename the `name` field to the file name. Remove any personal data.
2. Save the JSON as `test/fixtures/midi/<name>.json`. The `name` field must equal the file name.
3. Run `npx prettier --write test/fixtures/midi/<name>.json`.
4. Add the file name to the list in the `fixtures` test in `src/midi/recording.test.ts`. The test fails when the file is not valid.
5. Use it in a Playwright test:

   ```ts
   import { installFakeMidi, replay } from "./replay";

   test("my feature", async ({ page }) => {
     await installFakeMidi(page); // before page.goto
     await page.goto("./");
     await replay(page, "<name>", 0.2); // 0.2 = five times faster
   });
   ```

6. Add a row to the table above.

The app counts the MIDI messages that it receives in the hidden attribute
`data-midi-in` of the `#app` element. Tests can read it. `sentMessages(page)`
returns what the app sent to the fake output.
