# Atelier Learn — Agent Constitution

## Overview
Atelier Learn is a local-first interactive learning platform where the coding harness (Antigravity, Claude Code, or Codex) acts as the **Curriculum Compiler** via MCP servers and `.agents/skills/`, and `packages/player-app` acts as a high-craft **Interactive Runtime Player**.

## Stack & Commands
- Runtime: Node 22+, pnpm 9+, Vite 6, React 19, TypeScript 5.7 (strict), Zod.
- Install: `pnpm install`
- Dev Server: `pnpm dev` (starts `player-app` at http://localhost:5173)
- Validate Schemas & Types: `pnpm check` (`tsc --noEmit && tsx scripts/validate-courses.ts`)
- Run Tests: `pnpm test:run`

## Multi-Design-System Architecture
The player supports live switching across three distinct design directions via `<html data-design="editorial | instrument | spatial" data-mode="light | dark">`:
1. `editorial` ("Editorial Lab"): Warm paper/obsidian, serif long-form column (`680px`) with wide (`1100px`) frameless simulation breakouts and margin provenance notes.
2. `instrument` ("Precision Instrument"): High-density graphite/crisp-white workbench, collapsible command rail, `1px` hairline grid, hardware-style scrub controls, keyboard-first (`J`/`K`, `Cmd+K`).
3. `spatial` ("Spatial Studio"): Pan-and-zoom dot-grid drafting canvas where the Concept DAG *is* the workspace; clicking/zooming a node expands its interactive simulation inline as an elevated architectural sheet.

All primitives in `packages/ui-primitives/` MUST consume semantic CSS custom properties from `tokens.css` and adapt cleanly across all three `data-design` modes.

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
