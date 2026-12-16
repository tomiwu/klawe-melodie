# ADR 0004: Songs are JSON files

Date: 16 December 2026. Status: accepted. Supersedes ADR 0003 for song loading.

## Context

A parent must add a carol without a code change.

## Decision

- One file per song: `public/songs/<id>.json`. `public/songs/index.json` lists the ids in menu order.
- The app loads the files at start with `fetch` and `${import.meta.env.BASE_URL}songs/...`.
- A file has `id`, `title`, `bpm`, `beatsPerBar` and `steps`. A step is `[pitch, length]`. Pitch `-1` is a rest. The loader converts steps to `SongNote[]`.
- The loader skips a song, and logs the error, when the file is missing or not JSON, a field is wrong, `validateSong` reports an error, the id differs from `index.json`, or the id is a duplicate (the first stays).
- If `index.json` or every song fails, the app shows a Polish message and a retry button.
- Tests read the same files (`test/support/songs.ts`). `test/support/songs.test.ts` keeps the notes equal to `test/fixtures/songs-before-33.json`.
- `src/songs/melodies.test.ts` holds the note lists again, written from the scores on prostenuty.pl. A wrong edit of a song file fails this test.

## Consequence

- A new carol is one JSON file and one line in `index.json`. Data errors show at run time.
- PRD D7 is out of date: this ADR replaces it.
