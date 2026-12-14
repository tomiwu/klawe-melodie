# Klawe Melodie

Learn songs on a piano with falling coloured blocks. The app reads and sends Web MIDI.
The first song set is Polish Christmas carols. The app UI is in Polish.

- Keyboard: Roland GO-61K (USB MIDI). Other MIDI keyboards can also work.
- Browser: Google Chrome or Microsoft Edge (Web MIDI). Safari has no Web MIDI.
- Site: https://tomiwu.github.io/klawe-melodie/ (after the first deploy).

## Modes

| Mode | Rule |
| --- | --- |
| Posłuchaj | The keyboard plays the song. The blocks fall in sync. |
| Znajdź kolor | Play any key of the correct colour. The song waits. |
| Poczekaj na mnie | Play the exact key. The song waits. Default. |

## Development

```sh
npm ci
npm run dev        # local server (http://localhost:5173)
npm run precommit  # format, lint, typecheck, test, crap, build, e2e
```

Documents: [PRD](docs/PRD.md), [Glossary](GLOSSARY.md), [ADRs](docs/adr/), [Overview](docs/overview.md).
Work is planned in GitHub issues. A Sandcastle loop implements the issues. CI must be green to merge.

## Licence and visibility

Public repository, MIT licence (see [LICENSE](LICENSE)). Merge gate: GATE=github (GitHub Actions plus branch protection on `main`).
The carol melodies are traditional and in the public domain. The note data is our own transcription.
