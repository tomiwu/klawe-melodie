# Task

Review branch `{{BRANCH}}` for issue #{{ISSUE}}. First check that the change does what the issue asks. Then make the code simpler without a change in behaviour.

## Issue

Read `.sandcastle/context/issue.json` (written by the host; body and all comments). Follow the newest comment when it changes the body.

## Branch diff

The host wrote the full diff to `.sandcastle/context/review-diff.patch` (git-ignored). Use `git diff --stat origin/main...{{BRANCH}}` for a summary and `git log origin/main..{{BRANCH}} --oneline` for the commits.
Do not create `.sandcastle/context`. Do not run `gh issue edit` or any label command.

# Review steps

1. **Acceptance criteria first.** List each acceptance criterion of the issue. For each one, write `met` or `not met` with the file and the test that shows it. Fix each `not met` item.
2. **Bugs.** List each bug that you find (wrong logic, missed edge case, missing test, unchecked input, a secret or personal data). Fix each bug and add a test for it.
3. **Verification section.** A commit message must have `## Verification` with the command and the pasted tail of its real output (and before/after numbers for a performance issue). If it is missing or invented, run the command and add the real output in your commit.
4. **Simplify.** Remove needless complexity, duplication and comments that say what the code says. Keep behaviour the same. Follow `CLAUDE.md`.
5. Run the commands in `.sandcastle/checks.json`. Commit with a message in English (ASD-STE100) that starts with `RALPH: #{{ISSUE}} review` and contains the criteria list and the bug list.

If all criteria are met, there is no bug and the code is clean, do not commit.

The host pushes and opens the PR. The host squash-merges when all required checks are green. Do not merge from the sandbox. Do not edit `docs/PRD.md`, `.sandcastle/` or `.claude/`. Edit `.github/` only when the issue tells you to.

Once complete, output <promise>COMPLETE</promise>.
