# Contributing to Tessera

Thanks for considering a contribution to Tessera!

## Local Setup

1. Install [Bun](https://bun.sh/).
2. Run `bun install`.
3. Use `bun run dev` for fast UI iteration with mock bookmarks, or `bun run build` and load `dist/` unpacked in a Chromium browser.

## Before Opening a Pull Request

- Run `bun run verify` (`typecheck`, `lint`, `dead-code`, `test`, `build`).
- For UI or manifest changes, also run `bun run test:e2e`.
- Keep all code and assets clean-room and MIT-compatible.
