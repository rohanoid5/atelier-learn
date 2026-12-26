# Atelier Learn — Agent Constitution

## Overview
Atelier Learn is a local-first interactive learning platform supporting both short **Study Sprints** (`courses/<slug>/manifest.json`) and multi-week **Interactive Books** (`courses/<slug>/book.json` + JIT-compiled `chapters/<chapterId>/manifest.json` with inline milestone projects). The coding harness (Antigravity, Claude Code, or Codex) or Desktop AI backend acts as the **Curriculum Compiler** via read-only MCP servers and `.agents/skills/`, and `packages/player-app` acts as a high-craft **Interactive Runtime Player** with a persistent AI Book Mentor (`M`).

## Stack & Commands
- Runtime: Node 22+, pnpm 9+, Vite 6, React 19, TypeScript 5.7 (strict), Zod, Rust/Tauri v2 (`oxc`, SQLite).
- Install: `pnpm install`
- Dev Server: `pnpm dev` (starts `player-app` at http://localhost:5173)
- Validate Schemas & Types: `pnpm check` (`tsc --noEmit && tsx scripts/validate-courses.ts`)
- Run Frontend Tests: `pnpm test:run`
- Run Rust Backend Tests: `cargo test --manifest-path src-tauri/Cargo.toml`
- Production Web Build: `pnpm --filter @atelier/player-app build`

## Unified Brand & Multi-Layout Architecture
All screens and all three workshop layout modes share **one unified visual identity** ("Warm Archival Atelier": warm paper `#FAF8F5` / obsidian `#141413`, vermilion interactive ink `#D94E28` / `#EB6841`, `Newsreader` display/prose + `Instrument Sans`/`Inter` UI + `JetBrains Mono` code/telemetry). See [STYLE_GUIDE.md](./STYLE_GUIDE.md) for the authoritative brand, logo, color, typography, and component rules.

- **Non-Studio App Shell (`/`, `/new`, `/settings`, `/credits`):** Uses one calm, unified Atelier shell (brand monogram + `Library` / `New Course` / `Settings` + Light/Dark toggle). Layout mode switching is intentionally omitted outside workshops.
- **Workshop Layout Modes (`/course/:slug`, `/kitchen-sink`):** Supports live switching across three layout architectures via `<html data-design="editorial | instrument | spatial" data-mode="light | dark">` — changing spatial ergonomics and density only, never color or font identity, while keeping the persistent collapsible right-hand AI Book Mentor (`M`) cleanly docked across all layouts:
  1. `editorial` ("Editorial Lab"): Serif long-form reading column (`680px`) with wide (`1080px`) frameless simulation breakouts, right-margin provenance sidenotes, and for Books, a collapsible TOC + single-lesson pagination.
  2. `instrument` ("Precision Instrument"): High-density split workbench, collapsible `240px` command rail (or Chapter → Lesson tree + `Unsolved / Weak Spots` filter for Books), `1px` hairline grid, keyboard-first (`J`/`K`, `Cmd+K`, `[`).
  3. `spatial` ("Spatial Studio"): Pan-and-zoom dot-grid drafting canvas where the Concept DAG (or 2-level Macro Book DAG → Chapter Lesson DAG) *is* the workspace; clicking a node opens its full lesson or milestone project in a 1:1-scale docked architectural sheet.

All primitives in `packages/ui-primitives/` MUST consume semantic CSS custom properties from `tokens.css` and adapt cleanly across all three `data-design` modes in both light and dark themes.

## Hard Anti-Slop UI Rules
- Do NOT use decorative CSS gradients, neon glows, blurred purple/indigo backdrops, or generic Lucide icons next to every section heading.
- Do NOT wrap prose paragraphs inside nested bordered cards.
- Enforce `font-variant-numeric: tabular-nums` on every numeric readout, slider, timer, axis, and badge.
- Do NOT use arbitrary Tailwind hex classes (`bg-[#...]`, `text-[#...]`); lint against non-tokenized colors.
- Generated widgets in `courses/<slug>/widgets/*.tsx` (Sprints) and `courses/<slug>/chapters/<chapterId>/widgets/*.tsx` (Books) MUST compose `@atelier/ui-primitives` (`ScrubbableNumber`, `SimulationFrame`, `ParameterBar`, `ProvenancePopover`, `RetrievalGate`, `FaultSandbox`, `CodeSnippet`, `WorkedExampleStepper`, `ExerciseSet`, `DesignDrill`) and only import `react` + `@atelier/ui-primitives` so Oxc Desktop/Static bundling succeeds cleanly.

## Feature Flags
Put any big user-facing or compiler feature behind a flag in `packages/player-app/src/flags/flags.json`. See [docs/FEATURE_FLAGS.md](./docs/FEATURE_FLAGS.md).

## Operational Boundaries
- ALWAYS: Validate new/modified courses and books with `pnpm check`, run relevant `pnpm test:run` / `cargo test --manifest-path src-tauri/Cargo.toml` suites, and run browser visual verification across all 3 `data-design` modes (`editorial`, `instrument`, `spatial`), Light & Dark themes, and mobile (`390px`) widths.
- ASK FIRST: Modifying `packages/schema/` contracts (mirroring `src-tauri/src/manifest_schema.rs`) or adding heavy external runtime dependencies.
- NEVER: Invoke mutating/write tools on connected MCP servers (never post to Slack, edit Confluence/Jira, or push commits via MCP during ingestion), and never execute non-allowlisted shell commands or write outside confined directories in linked local learner project workspaces. All MCP retrieval and project `git diff` audits are strictly read-only.
