# Context

You work on `{{PROJECT}}`, issue #{{ISSUE}}, branch `{{BRANCH}}`. Do only this issue.

The host writes the full issue (body and comments) to `.sandcastle/context/issue.json` (git-ignored). If the text below is cut, read that file.

<!-- inline-start: .sandcastle/context/issue.json -->

!`mkdir -p .sandcastle/context && printf '*\n' > .sandcastle/context/.gitignore && gh issue view {{ISSUE}} --json number,title,body,comments --jq '{number, title, body, comments: [.comments[].body]}' > .sandcastle/context/issue.json && head -c 15000 .sandcastle/context/issue.json && echo && echo "[Full issue: .sandcastle/context/issue.json ($(wc -c < .sandcastle/context/issue.json) bytes).]"`

<!-- inline-end -->

## Recent commits

!`git log --oneline -10`

# Task

1. Read the issue and its acceptance criteria. Read only the `docs/PRD.md` sections that the issue names. Read `CLAUDE.md`.
2. Read the source files and the tests that the change touches.
3. Use Red-Green-Refactor: a failing test first, then the code.
4. Run all commands in `.sandcastle/checks.json`. Fix all failures.
5. Make one commit. Start the message with `RALPH: #{{ISSUE}}`. Write the task, the key decisions and the files changed.
6. End the commit message with `## Verification`: the exact command, and a fenced block with the last lines of its real output (copy them, do not write them). For a performance issue add a before/after table with the measured numbers.

# Facts that the code does not show

- Klawe Melodie: a browser app that teaches songs on a piano to two children (4 and 7 years). Falling coloured blocks, Web MIDI, Roland GO-61K keyboard. PUBLIC repo, MIT. Read `docs/PRD.md` and `GLOSSARY.md` for the terms.
- App UI text: Polish only, in `src/i18n/pl.ts`. Code, comments, commits and docs: English (ASD-STE100).
- Exact tool versions are in `docs/PRD.md` and in the issue. Do not search the web. Do not upgrade versions that the issue does not name.
- Every function must have CRAP below 6 (`npm run crap`). Keep logic in small pure `.ts` modules with tests. Keep browser glue (canvas, Web MIDI, Web Audio, DOM) thin, behind small interfaces with fakes in tests.
- Tests do not use the network or a real MIDI device. Use the fake MIDI access and the recorded MIDI sequences in `test/fixtures/midi/`. No secrets and no personal data anywhere.
- A feature is done only when a test replays a recorded MIDI sequence through it.
- The host pushes and opens the PR. The host squash-merges when all required checks are green. Do not merge from the sandbox. Do not edit `docs/PRD.md`, `.sandcastle/`, `.claude/` or `.cursor/`. Edit `.github/` only when the issue tells you to. If the CI must change, describe the change with `gh issue comment {{ISSUE}}`.
- If you cannot continue, write the reason with `gh issue comment {{ISSUE}}`.

When you are done, output:

<promise>COMPLETE</promise>
