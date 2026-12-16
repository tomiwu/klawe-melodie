# ADR 0004: Songs are JSON files

Date: 16 December 2026. Status: accepted. Changes ADR 0003 for song loading.

## Decision

- One JSON file per song in `public/songs/<id>.json`.
- `public/songs/index.json` lists the song ids in menu order.
- The app loads the files at start with `fetch` and the URL `${import.meta.env.BASE_URL}songs/...`. This works with the GitHub Pages base `/klawe-melodie/`.
- A song file has `id`, `title`, `bpm`, `beatsPerBar` and `steps`. A step is `[pitch, length]`. The pitch `-1` is a rest. The loader converts `steps` to `SongNote[]` with the same rule as `buildNotes`. The `Song` type does not change.
- The loader checks each song with `validateSong`. A song is skipped, and the error goes to the console, when:
  - the file is missing or is not JSON,
  - a field is missing or has the wrong type,
  - `validateSong` reports an error,
  - the id in the file differs from the id in `index.json`,
  - the id is a duplicate (the first song stays).
- If `index.json` cannot load, or no song is valid, the app shows a Polish message and a retry button.
- The TypeScript song modules and `src/songs/index.ts` are removed. Tests read the same files with `test/support/songs.ts`.

## Consequences

- A parent adds a carol with a JSON file and one line in `index.json`. No code change.
- This replaces the rule "No parser and no file loading. Types catch data errors at build time." of ADR 0003. Data errors now show at run time, and the loader and the tests catch them. All other rules of ADR 0003 stay (range 60 to 84, one melody line, id in kebab-case).
- The test `test/support/songs.test.ts` keeps the notes of the six songs equal to the notes from before this change (`test/fixtures/songs-before-33.json`).
- Proposed text for PRD D7 (the PR owner records it): Song data is JSON files in `public/songs/`, one file per song, with a steps list of `[pitch, length]`. `public/songs/index.json` gives the menu order. The app loads the files at start with `${import.meta.env.BASE_URL}songs/...`. An invalid song file is skipped, and the app stays usable. This replaces the TypeScript song modules and the "no parser and no file loading" rule of ADR 0003. See ADR 0004.
