# ADR 0001: Stack for the browser app

Date: 14 December 2026. Status: accepted.

## Context

The app runs in Chrome or Edge. It draws falling blocks, uses Web MIDI and plays sound with Web Audio. The owner built the same demo in four stacks. Gzip sizes: TypeScript + Vite 0.7 KB, Rust + wasm-bindgen 19.1 KB, Scala.js 62.2 KB (JS) and 71.1 KB (Wasm). crap4s cannot measure Scala.js tests.

## Decision

- TypeScript (strict), Vite, Canvas 2D, plain DOM. No UI framework.
- Vitest with coverage, Playwright (Chromium), ESLint (strictTypeChecked), Prettier.
- CRAP gate: `@sebassdc/crap4ts`, every unit below 6.
- Hosting: GitHub Pages.
- Versions: PRD section 7. TypeScript 7.0.2 checks types. TypeScript 6.0.3 serves typescript-eslint.

## Consequence

- Small bundle and a fast loop. Game logic stays in small pure modules, because of the CRAP gate.
- Rust and WebAssembly can be a later experiment. Scala.js is rejected.
