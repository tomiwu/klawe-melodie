# ADR 0014: Christmas tree with LEDs

Date: 17 December 2026. Status: accepted.

## Context

Issue 59. The tree in the living room shows each note. The game page sends the commands to the tree on the home network, with no bridge and no relay. The contract is `docs/note.md` in the repository xmas-tree-leds. The game does not know the score, so it uses the wrong presses of the play.

## Decision

- Options `tree` (off by default) and `treeAddress` (default `192.168.20.12`) are in `Options`, saved in `klawe-melodie.options`. Old saved options load with the defaults. `parseAddress` (`src/tree/address.ts`) accepts a host name or an IPv4 address with an optional port, and an optional `http://` prefix and trailing `/`. It rejects an empty value, another scheme, and any other form. The saved form has no scheme.
- `noteCommand` (`src/tree/note.ts`) writes `note <height> <rrggbb> 600 <strength>`. The height is linear in the range of the selected song, rounded to 3 decimals, `0.5` for one pitch. The colour is `colourOf`, lower case. The strength is velocity / 127 between 0.4 and 1, rounded to 2 decimals.
- `createSender` (`src/tree/sender.ts`) is the only way to the network. It keeps one request in flight, starts a request at most every 50 ms (20 each second), and keeps a queue of 64. The queue was 4 before. With the 3D view as the default, a slow device can take more than 200 ms for each request to the tree. Then a queue of 4 drops notes of a song. A queue of 64 keeps the notes of a song, and the limit of 20 requests each second stays. When the queue is full it drops the oldest command that is not essential (the effect commands, the state reads and the check are essential). The code does not wait on a request: the game calls `tree.note` and goes on.
- `createTree` (`src/tree/client.ts`) uses an injected `fetch`. Each request has a time limit of 2 s (`AbortController`), so a tree that does not answer cannot hold the one place in flight. The POST uses `Content-Type: text/plain`, so the browser sends no preflight request. No token is sent.
- The tree subscribes to the note bus before the game. It only puts a command in the queue. Nothing in it waits, and no result goes back to the game. The last note of a song is in the queue before the fireworks start.
- The first failure of a note or effect command (no answer or a status that is not OK) shows one Polish warning on every screen. Later failures are silent. A successful "Sprawdź połączenie" resets the warning. A failed check shows its own result and does not change the warning.
- The check cannot tell a blocked local network from a tree that is off: the browser gives the same `TypeError` for both. Every failed request without an answer therefore shows the hint to allow the local network in Chrome.
- A typed address is saved at the `change` event without a redraw. A redraw at that moment would replace the button before the click ends, and the click on "Sprawdź połączenie" would be lost.
- A play is good when it ends at "Brawo!" and the presses that the session marks `wrong` are at most one quarter of the song notes (`isGoodPlay`). `createWaitSession` counts them (`Game.wrong`), only before the song ends. "Posłuchaj" counts 0. `createFireworks` reads the state, sends `effect fireworks`, and 8 s later sends `effect <name>`. When the player leaves the done screen before that, it restores at once. When the effect cannot be read, it sends the fireworks and does not restore.
- The name of the current effect is the string field `effect` of the JSON state. The tree document was not available to the author of this change. If the real field has another name, change `effectOf` in `src/tree/client.ts`. A name that has other characters than letters, digits, `_` and `-` is not used, so a bad state cannot put text into a command.

## Tests

Unit tests use a fake clock (`test/support/fake-time.ts`) and a fake `fetch`. The tests of `createApp` replay the recorded file `cicha-noc-correct` through the fake MIDI input. The e2e test `e2e/tree.spec.ts` mocks `http://192.168.20.12` with `page.route`. No test uses the real network.
