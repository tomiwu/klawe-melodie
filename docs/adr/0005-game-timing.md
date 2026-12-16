# ADR 0005: Game timing and play rules

Date: 16 December 2026. Status: accepted.

## Context

Two children play. The game must stay in time with the blocks and the Roland, and it must be kind to a child who is early or slow. These rules were code comments.

## Decision

- One frame moves the song time by at most 100 ms. A background tab can pause frames, and blocks must not jump afterwards. The hand view uses the same limit for its motion.
- "Poczekaj na mnie": song time runs until the current note reaches the hit line, then it stops. The app accepts a right key at any time, also before the block arrives, so an early child is not told "wrong".
- "Posłuchaj": a timer sends the MIDI messages that are due in the next 100 ms. The Web MIDI time stamp puts each message at its exact time. The timer also runs when no frame is drawn.
- Messages at the same time go in this order: Program Change, Note Off, Note On. A note that ends where the next one starts must not cut the next one.
- On stop the game sends Note Off for every started note, then CC 123. The sink is read again for each send, because the output can change.
- The song starts three beats before the first note, so the first block falls into view.
- Each screen change ends the sound that the game started.

## Consequence

- Blocks and sound use one song time. Tests replay recordings with a fake clock.
