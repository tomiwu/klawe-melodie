# Rules for agents in this repo

- Run `bash scripts/precommit.sh` before each commit.
- Code, docs and commits in English. UI text in Polish, only in `src/i18n/pl.ts`.
- No comments in code. `npm run lint:comments` fails on a new comment. Put decisions in `docs/adr/`.
- Do not edit `docs/PRD.md`.
