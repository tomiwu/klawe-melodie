# ADR 0001: Stack for the browser app

Date: 14 December 2026. Status: accepted.

## Context

The app runs in Chrome or Edge on a Mac. It draws falling blocks, reads and sends Web MIDI and can play a sound with Web Audio. Tomasz wants the fastest proof of concept. He asked about WebAssembly (Rust or Scala).

The owner bot built the same small demo in three stacks (14 December 2026):

| Build | Gzip size |
| --- | --- |
| TypeScript + Vite | 0.7 KB |
| Rust + wasm-bindgen + web-sys | 19.1 KB |
| Scala.js (JS backend) | 62.2 KB |
| Scala.js (Wasm backend) | 71.1 KB |

crap4s could not measure Scala.js tests: linking the instrumented code fails. Scala Native cannot target the browser.

## Decision

- TypeScript (strict), Vite, Canvas 2D, plain DOM. No UI framework.
- Vitest with `@vitest/coverage-v8`, Playwright (Chromium), ESLint with typescript-eslint (strictTypeChecked), Prettier.
- CRAP gate: `@sebassdc/crap4ts`, every unit below 6.
- Hosting: GitHub Pages (static files, HTTPS for Web MIDI).
- Exact versions: PRD section 7. TypeScript 7.0.2 checks types. TypeScript 6.0.3 serves typescript-eslint (PRD D4).

## Consequences

- Smallest bundle and the fastest loop for Claude Code. Native types for Web MIDI, Canvas and Web Audio.
- The game logic must stay in small pure modules, because the CRAP gate applies to every function.
- Rust and WebAssembly can be a later experiment (for example the game logic as a Wasm module). Scala.js is rejected.
