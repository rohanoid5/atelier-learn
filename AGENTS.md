# Atelier Learn — Agent Constitution

## Overview
Atelier Learn is a local-first interactive learning platform where the coding harness (Antigravity, Claude Code, or Codex) acts as the **Curriculum Compiler** via MCP servers and `.agents/skills/`, and `packages/player-app` acts as a high-craft **Interactive Runtime Player**.

## Stack & Commands
- Runtime: Node 22+, pnpm 9+, Vite 6, React 19, TypeScript 5.7 (strict), Zod.
- Install: `pnpm install`
- Dev Server: `pnpm dev` (starts `player-app` at http://localhost:5173)
- Validate Schemas & Types: `pnpm check` (`tsc --noEmit && tsx scripts/validate-courses.ts`)
- Run Tests: `pnpm test:run`

## Unified Brand & Multi-Layout Architecture
All screens and all three workshop layout modes share **one unified visual identity** ("Warm Archival Atelier": warm paper `#FAF8F5` / obsidian `#141413`, vermilion interactive ink `#D94E28` / `#EB6841`, `Newsreader` display/prose + `Instrument Sans`/`Inter` UI + `JetBrains Mono` code/telemetry). See [STYLE_GUIDE.md](./STYLE_GUIDE.md) for the authoritative brand, logo, color, typography, and component rules.

- **Non-Studio App Shell (`/`, `/new`, `/settings`):** Uses one calm, unified Atelier shell (brand monogram + `Library` / `New Course` / `Settings` + Light/Dark toggle). Layout mode switching is intentionally omitted outside workshops.
- **Workshop Layout Modes (`/course/:slug`, `/kitchen-sink`):** Supports live switching across three layout architectures via `<html data-design="editorial | instrument | spatial" data-mode="light | dark">` — changing spatial ergonomics and density only, never color or font identity:
  1. `editorial` ("Editorial Lab"): Serif long-form reading column (`680px`) with wide (`1080px`) frameless simulation breakouts and right-margin provenance sidenotes.
  2. `instrument` ("Precision Instrument"): High-density split workbench, collapsible `240px` command rail, `1px` hairline grid, keyboard-first (`J`/`K`, `Cmd+K`, `[`).
  3. `spatial` ("Spatial Studio"): Pan-and-zoom dot-grid drafting canvas where the Concept DAG *is* the workspace; clicking a node opens its full lesson in a 1:1-scale docked architectural sheet.

All primitives in `packages/ui-primitives/` MUST consume semantic CSS custom properties from `tokens.css` and adapt cleanly across all three `data-design` modes in both light and dark themes.

## Hard Anti-Slop UI Rules
- Do NOT use decorative CSS gradients, neon glows, blurred purple/indigo backdrops, or generic Lucide icons next to every section heading.
- Do NOT wrap prose paragraphs inside nested bordered cards.
- Enforce `font-variant-numeric: tabular-nums` on every numeric readout, slider, timer, axis, and badge.
- Do NOT use arbitrary Tailwind hex classes (`bg-[#...]`, `text-[#...]`); lint against non-tokenized colors.
- Generated widgets in `courses/<slug>/widgets/*.tsx` MUST compose `@atelier/ui-primitives` (`ScrubbableNumber`, `SimulationFrame`, `ParameterBar`, `ProvenancePopover`, `RetrievalGate`, `FaultSandbox`, `CodeSnippet`).

## Operational Boundaries
- ALWAYS: Validate new/modified courses with `pnpm check` and run browser visual verification across all 3 `data-design` modes (`editorial`, `instrument`, `spatial`).
- ASK FIRST: Modifying `packages/schema/` contracts or adding heavy external runtime dependencies.
- NEVER: Invoke mutating/write tools on connected MCP servers (never post to Slack, edit Confluence/Jira, or push commits via MCP during ingestion). All MCP retrieval is strictly read-only.
