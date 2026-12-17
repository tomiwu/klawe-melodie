# ADR 0012: Fingering methods

Date: 17 December 2026. Status: accepted. It changes the hand positions of ADR 0006 and ADR 0011.

## Context

Issue 56 lets the player choose how the app gives fingers: one hand, two hands in turn, or none.

## Decision

- The home screen has the setting "Palcowanie" with three methods: `oneHand` (default), `twoHands`, `none`. It is part of `Options` and is saved with them. All modes use it.
- The finger guide, the badges and the 3D hand stay behind the option "Pokaż ułożenie rąk". The method decides what they show.
- `src/hand/planner.ts` is a dynamic programme. It gets, for each note, the states that can play it, and it gives the sequence with the fewest state changes. A note that no state holds can take any state, so it never forces a move. On a tie the first note prefers a state with a finger other than 5 (`rank`). Later ties keep the current state.
- `oneHand` uses the planner with five positions. P5 (E4 to B4) is new. With P1 to P4 only, the fewest moves are 10 (Cicha noc), 9 (Lulajże Jezuniu) and 4 (Gdy śliczna Panna). The issue expects 7, 7 and 4. P5 gives these numbers. No carol has more moves than with the old rule.
- `twoHands` uses 10 white keys from C4 to C6 as a window. The lower five keys belong to the left hand (finger 5 on the lowest key, thumb on the fifth), the upper five to the right hand (thumb on the sixth key). The window is the one whose centre is nearest to the centre of the song range. If the song does not fit, the same planner moves the window. A black key has no hand and no finger.
- `none` gives no plan, so there is no cue, no badge and no hand.
- `HandStep` has `hand` (`L`, `R` or `null`) and `thumb` (the key under the thumb). `hand` is `null` for `oneHand`: the hand is always the right one, so the badge shows no letter. The 3D hand slides to `thumb`, and it is mirrored (`scale.x = -1`) for `L`.
- The badge shows `L3` or `P3` in `twoHands`. The letters are in `pl.hands`, the colours in `src/hand/badge-look.ts`. The 3D badge set has 15 textures: plain, `L` and `R`.
- A song file can have `fingering`: one `{ "hand", "finger" }` for each note, in the order of the notes. Rests are not notes, so they have no entry. `validateSong` checks the count, the hand and the finger (1 to 5). A bad override rejects the song with a message. A valid override replaces the plan for `oneHand` and `twoHands`.
- `window.__playBars` and `window.__playHand` give `hand`. `#hand` has `data-hand`.
