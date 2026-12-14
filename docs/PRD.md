# Klawe Melodie: Product Requirements Document

Status: accepted by Tomasz Wujec in the grill of 14 December 2026. Owner bot: Kolędy Pianino.
Language: English, ASD-STE100 Simplified Technical English. The app UI is in Polish.

## 1. Problem

Two young children (4 and 7 years old) want to learn songs on a Roland GO-61K keyboard.
They cannot read music. The keyboard has coloured stickers on the white keys.
A screen that shows falling coloured blocks (as in Synthesia) can teach the songs with the same colours.

## 2. Goal

A browser app that:

1. Connects to the Roland GO-61K with Web MIDI (USB cable first).
2. Shows each note of a song as a falling block with the sticker colour of its key.
3. Waits for the child, or plays the song on the Roland, as the mode tells.
4. Works with no account and no install. It runs from GitHub Pages.

The app is a universal song app. The first song set is Polish Christmas carols, before 24 December 2026.

## 3. Users

| User | Age | Needs |
| --- | --- | --- |
| Younger child | 4 | Colours only. Any key of the correct colour is correct. Large blocks. No text to read. |
| Older child | 7 | Exact keys. Solfege names (do, re, mi). Music waits until she plays the correct key. |
| Parent (Tomasz) | adult | Connects the keyboard, selects the MIDI channel, selects the song and the mode. Uses the hidden MIDI monitor. |

## 4. Scope of the proof of concept (PoC)

### 4.1 Hardware and platform

- Keyboard: Roland GO-61K (original GO:KEYS, 2017, 61 keys, C2 to C7). USB MIDI in both directions. BLE MIDI comes later.
- Computer: Mac, Google Chrome (Microsoft Edge also works). USB cable first.
- iPad and Bluetooth MIDI come later. Safari has no Web MIDI.
- Lowest target device and resource budget: MacBook Air M1, Chrome, 60 frames per second on a 1440x900 window. JavaScript bundle below 100 KB gzip.

### 4.2 Note colours (fixed, from the sticker print)

| Note | Solfege | Colour | Text colour |
| --- | --- | --- | --- |
| C | do | #E53935 | white |
| D | re | #FB8C00 | white |
| E | mi | #FDD835 | black |
| F | fa | #43A047 | white |
| G | sol | #29B6F6 | black |
| A | la | #3949AB | white |
| H (B in English) | si | #8E24AA | white |

- A white dot marks middle C (MIDI note 60).
- Black keys have no sticker. See decision D9.

### 4.3 Game modes in the PoC

| # | UI name | Rule |
| --- | --- | --- |
| 1 | Posłuchaj | The Roland plays the melody (MIDI out). The blocks fall in sync. The child watches and listens. |
| 2 | Znajdź kolor | The blocks stop at the hit line. Any key of the correct colour, in any octave, is correct. For the 4-year-old. |
| 3 | Poczekaj na mnie | The blocks stop at the hit line. Only the exact key is correct. The target key is highlighted. The music waits. DEFAULT mode. |

Options inside the modes (not separate modes): speed slider, hints (solfege labels and target key highlight).

### 4.4 Songs in the PoC

Melody only, right hand, public domain (traditional Polish carols, or old enough to be free):

1. Wśród nocnej ciszy
2. Cicha noc
3. Lulajże Jezuniu
4. Dzisiaj w Betlejem
5. Przybieżeli do Betlejem
6. Gdy śliczna Panna (optional)

The note data in this repo is our own transcription of the traditional melody. No copied sheet music.

### 4.5 Other PoC features

- MIDI channel probe screen (the GO-61K receive channel is not documented).
- Two-way MIDI: the app sends Note On, Note Off and Program Change to the Roland.
- The Roland makes the sound. Web Audio plays a sound only for preview, or when no MIDI output is connected.
- On-screen keyboard and computer-keyboard input, for tests. The user can hide them fully.
- MIDI monitor behind a hidden toggle.
- Recorded-MIDI replay harness for smoke tests.

### 4.6 Out of scope for the PoC

- Progress tracking, accounts, stars, scores. Stars come later.
- Left hand, chords, two hands.
- Bluetooth MIDI, iPad.
- Modes after the PoC (backlog, label `later`): "Powtórz za mną" (echo), "Wolne tempo" (slow tempo with stars), "Koncert" (full tempo with scoring).

## 5. Timeline

| Date | Result |
| --- | --- |
| 20 December 2026 | Playable: mode "Poczekaj na mnie", "Znajdź kolor" and "Posłuchaj" with 3 carols on the real Roland. |
| 24 December 2026 | All 5 carols (plus the optional one), hidden MIDI monitor. |

## 6. Definition of done

A feature is done only after a real smoke run: real MIDI input from the Roland, or a recorded MIDI sequence replayed through the app (Playwright, fake Web MIDI). CI green is necessary but it is not sufficient.

## 7. Decisions (veto allowed)

Each item is a default. Tomasz can veto it. Then the owner bot changes the PRD and the issues.

### Project setup (PS1-PS6)

- PS1 Repository: `tomiwu/klawe-melodie`. App name "Klawe Melodie". (Replaces the names GoKolędy and koledy-piano.)
- PS2 Visibility: PUBLIC, licence MIT (Tomasz Wujec 2026). No personal data in the repo. GATE=github.
- PS3 Token: fine-grained PAT for this repo only (Contents, Issues, Pull requests, Workflows, Administration, Actions: read and write). Admin permission checked on 14 December 2026. The token lives only in `.sandcastle/.env` on the box (gitignored). The box GH_TOKEN is not used.
- PS4 Other secrets: the loop reuses CLAUDE_CODE_OAUTH_TOKEN and CURSOR_API_KEY from the box. The loop webhook URL and key live outside `.sandcastle/.env`. The app has no secrets.
- PS5 Stack: TypeScript, Vite, Canvas 2D, plain DOM (no UI framework). See ADR 0001.
- PS6 Required CI jobs: `format`, `lint`, `typecheck`, `test`, `e2e`, `build`, `crap` (every unit CRAP below 6). No "skip if missing" steps. Branch protection on `main` requires all 7 jobs.

### Gate and merge

- D1 GATE=github: GitHub Actions plus branch protection on `main` (every CI job required, no force push, no direct push, no admin bypass). The loop squash-merges a PR when all required checks are "success" on the exact head SHA (`--match-head-commit`). No yes from Tomasz is needed for a green PR.
- D2 Branch protection is set by the owner bot through the API after the first CI run on `main` is green.
- D3 GitHub Pages deploys from the workflow `pages.yml` on each push to `main`. URL: https://tomiwu.github.io/klawe-melodie/ . Vite `base` is `/klawe-melodie/`. The deploy job is not a required check (it does not run on pull requests).

### Tool versions (newest stable on 14 December 2026)

| Tool | Version | Note |
| --- | --- | --- |
| Node.js | 26 (LTS) | CI and the loop image (`node:26-bookworm-slim`). |
| TypeScript | 7.0.2 | Type check (`typescript-7` alias: `npm:typescript@7.0.2`). |
| TypeScript (JS API) | 6.0.3 | Package `typescript`, only for typescript-eslint (peer range below 6.1). See D4. |
| Vite | 8.4.3 | |
| Vitest, @vitest/coverage-v8 | 5.1.2 | |
| @playwright/test | 1.66.0 | Chromium only. |
| ESLint | 10.17.0 | With @eslint/js 10.0.1, typescript-eslint 8.75.0 (strictTypeChecked), eslint-config-prettier 10.2.0. |
| Prettier | 3.10.3 | |
| @sebassdc/crap4ts | 0.1.1 | CRAP gate, limit 6. |
| @types/node | 26.6.12 | |

- D4 TypeScript 7.0.2 is the native compiler and has no JavaScript API. typescript-eslint 8.75.0 needs `typescript` below 6.1. Thus `package.json` has `typescript` 6.0.3 (for lint) and `typescript-7` (`npm:typescript@7.0.2`) for `npm run typecheck` (`node node_modules/typescript-7/bin/tsc --noEmit -p .`). The owner bot tested this set on the box on 14 December 2026: typecheck, lint, vitest coverage and crap4ts all pass. Remove the second package when typescript-eslint supports TypeScript 7.
- D5 Rejected stacks: Rust and WebAssembly (a possible later experiment), Scala.js (crap4s cannot measure Scala.js tests; bundle 62-71 KB gzip for a demo). Scala Native cannot run in a browser. See ADR 0001.

### Product

- D6 Default mode: "Poczekaj na mnie".
- D7 Song data: TypeScript modules in `src/songs/`, one per song, typed `Song`. See ADR 0003.
- D8 All songs are transposed to C major, melody range C4 (60) to C6 (84), so the melody uses white keys only where the tune allows it.
- D9 Black keys: a black-key note is a dark slate block (#37474F) with a thin white outline and no label. In "Znajdź kolor", any black key is correct for a black-key note. The on-screen keyboard shows black keys in black, with no colour.
- D10 Block text: the solfege name (do, re, mi, fa, sol, la, si) when hints are on. Text colour as in section 4.2. The middle C block has a white dot.
- D11 Speed slider: 25 % to 100 % of the song tempo, step 5 %. Default 60 %. It changes the fall speed in all modes.
- D12 Hints option: default ON. ON shows solfege labels and the target key highlight. OFF shows colours only.
- D13 A wrong key in a waiting mode: the block shakes for 200 ms. No error sound, no penalty. The Roland always sounds its own keys.
- D14 MIDI input: the app listens to Note On and Note Off on all channels of the selected input. Note On with velocity 0 is Note Off.
- D15 MIDI output channel: default channel 1 until the probe finds the channel. The probe result is saved in `localStorage` (key `klawe-melodie.midi.outChannel`). Settings in `localStorage` are not progress tracking.
- D16 Channel probe: the app plays middle C on channel 1, then 2, up to 16, one per second. The parent clicks "Słyszę!" when the Roland sounds. A second pass confirms the channel. See ADR 0002.
- D17 Program Change: "Posłuchaj" sends Program Change 0 (Acoustic Grand Piano) on the output channel before the song. A setting allows 0 (fortepian), 8 (czelesta), 10 (pozytywka), 73 (flet). If the Roland ignores Program Change, the app still works.
- D18 Posłuchaj sends Note On at the time the block reaches the hit line, and Note Off at the end of the note. On stop, the app sends Note Off for every note it started, then CC 123 (All Notes Off).
- D19 No MIDI output: Web Audio plays the melody with a simple triangle-wave synth (preview). No samples.
- D20 Computer keyboard map (one octave from middle C): A S D F G H J K = C D E F G A H C; W E T Y U = C# D# F# G# A#.
- D21 Hidden MIDI monitor: open it with the URL parameter `?debug=1` or with Ctrl+Shift+M. It shows the last 50 MIDI messages in and out. It can record the input and export a recording JSON (the same format as the test fixtures).
- D22 On-screen keyboard: hidden by default when a MIDI input is connected, shown when no MIDI input is connected. A switch in the settings hides or shows it. When hidden, it takes no space.
- D23 Web MIDI is requested with `sysex: false`.
- D24 UI strings: Polish only, in `src/i18n/pl.ts`. No user-facing text in logic modules.
- D25 No analytics, no trackers, no cookies, no network calls after the page loads.

### Loop and models

- D26 The Sandcastle loop runs on the box with Podman and Claude Code (primary, `claude-sonnet-5-5`). One worker (`LOOP_WORKERS=1`).
- D27 Fallback order when Claude reaches a usage limit (blueprint v0.4, Cursor Model Selection), local Cursor CLI only, never Cursor cloud agents: `gemini-4-hydrogen-medium`, then `gpt-6-luna-medium`, `claude-haiku-5-5-medium`, then only when needed `gemini-4-neon-medium`, `gpt-6.1-sol-medium`, `claude-sonnet-5-5-high`, `claude-opus-5-5-medium`. The reviewer uses a different allowed model (`gpt-6-luna-medium`, or Hydrogen when the author is Luna). Never Composer 2.5. Grok 4.7 is not recommended and is not in the chain. No `-fast` model. The loop goes back to Claude after the reset. If all fallback models refuse, the loop pauses until the Claude reset. Model ids checked with `agent --list-models` on 14 December 2026.
- D28 No purchases. If a limit needs money, the loop pauses.

## 8. Test decisions

- Unit tests (Vitest, Node environment): all pure logic. Note to colour, MIDI message parse, song timeline, mode rules (match, wait, advance), speed scaling, channel probe state machine, keyboard map, recording format.
- Coverage: `@vitest/coverage-v8`. CRAP gate: `crap4ts --fail-on-crap 6`, every unit below 6, 0 units is a failure. Excluded: `*.test.ts`, `src/main.ts` (thin entry).
- Browser glue (Canvas, Web MIDI, Web Audio, DOM) stays thin. It uses small interfaces (`MidiPort`, `Clock`, `Renderer`, `Synth`). Tests use fakes.
- E2E (Playwright, Chromium, on the built `dist/` served by `vite preview`): a fake `navigator.requestMIDIAccess` is injected with `page.addInitScript`. It replays recorded MIDI sequences from `test/fixtures/midi/*.json` and records the MIDI output of the app.
- Recorded sequence format: `{ "name": string, "events": [ { "t": ms, "data": [status, data1, data2] } ] }`. `t` is milliseconds from the start.
- Smoke test per mode: replay the correct notes of a song and assert that the song ends with the "Brawo!" screen. Replay wrong notes and assert that the song does not advance.
- Real-device smoke run: Tomasz plays on the Roland GO-61K (issue with label `hardware`). He can export a recording from the MIDI monitor. Recordings become new fixtures.
- Tests never use the network or a real MIDI device. No personal data in fixtures.
- A deterministic test (`.sandcastle/redact-test.mts`) proves that the loop log redaction removes a fake PAT.

## 9. Limits

| Platform | Limit | Effect |
| --- | --- | --- |
| Web MIDI | Chrome and Edge only. Needs HTTPS (or localhost). Safari and iPad: no support. | GitHub Pages gives HTTPS. iPad needs a later solution. |
| Chromium on macOS 27 | September 2026 report: Chromium did not see MIDI devices; Chrome Beta fixed it. | If the Roland does not show, update Chrome first. |
| Roland GO-61K | Receive channel, Program Change and Local Control are not documented. GO:KEYS 3/5 receive on channel 4 only. | Channel probe screen. The app does not need Local Control off. |
| Bluetooth MIDI | More latency than USB. Not in the PoC. | USB cable first. |
| GitHub Actions | Public repo: free minutes. | No limit expected. |
| GitHub Pages | Public site, static files only, 1 GB, 100 GB per month. | Enough. |
| Claude Code | 5-hour and weekly usage limits on Tomasz's subscription. | Fallback chain D27, then pause. |
| Cursor CLI | Usage limits on the Cursor key. Currently the fallback models can refuse. | The loop pauses until the Claude reset. No credit purchase. |
| Box disk | /workspace about 18 GB free (86 % used) on 14 December 2026. | The Podman store is on the root disk (/var/tmp/klawe-melodie-podman). |

## 10. Risks

1. The GO-61K may receive on one fixed channel only (as GO:KEYS 3/5 on channel 4). The probe finds it.
2. Chrome on macOS 27 MIDI bug. Mitigation: Chrome update or Chrome Beta.
3. Melody transcriptions can have wrong notes. Mitigation: Tomasz checks each song by ear in "Posłuchaj" (label `needs-validation`).
4. Time: 6 days to the first playable version. Mitigation: small issues, one loop, PoC modes only.

## 11. Open items

- Real receive channel of the GO-61K (from the probe on the real device).
- Does the GO-61K accept Program Change from USB? (Test in the real-device smoke run.)
