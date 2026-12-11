# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Initial Manifest V3 scaffold (`Bun`, `Vite`, `React`, `TypeScript`, `Tailwind CSS 4`, `Biome`, `Vitest`, `Playwright`).
- Platform adapter layer (`src/platform/`) with real `chrome.*` MV3 backend and deterministic mock backend for dev and automated visual checks.
- Versioned Zod config and Backup/Restore schema (`src/shared/config.ts`).
- Specification (`docs/SPEC.md`), visual design tokens (`docs/DESIGN_TOKENS.md`), and GitHub Actions workflows for CI validation and Chrome Web Store release packaging.
