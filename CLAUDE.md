# Rules for agents in this repo

- Read `docs/PRD.md` (sections that the issue names), `GLOSSARY.md` and `docs/overview.md`.
- Language: code, comments, commits, docs in English (ASD-STE100). UI strings in Polish, only in `src/i18n/pl.ts`.
- Run `npm run precommit` (`scripts/precommit.sh`) before each commit: format, lint, typecheck, test with coverage, crap, build, e2e.
- Every function must have CRAP below 6. Write small pure functions with tests. Keep browser glue thin.
- Red-Green-Refactor: a failing test first.
- Tests never use the network or a real MIDI device. Use fakes and recordings in `test/fixtures/midi/`.
- No personal data. No secrets. No analytics.
- Do not change tool versions unless the issue says so.
- Do not edit `docs/PRD.md`, `.sandcastle/`, `.claude/`, `.cursor/`.
- Commit message: starts with `RALPH: #<issue>` and ends with `## Verification` (command plus the pasted tail of its real output).
