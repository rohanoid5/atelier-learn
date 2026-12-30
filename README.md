# Atelier Learn

**Local-first interactive learning studio that compiles your real codebases, RFCs, tickets, and docs into time-budgeted Study Sprints and multi-week Interactive Books with bespoke simulations, executable TypeScript/Python drills, local-workspace milestone projects, and a persistent AI Book Mentor.**

Atelier Learn splits course creation from playback: your coding agent / harness acts as the **Curriculum Compiler** (via strictly read-only MCP servers and skills), while the web and native Tauri v2 desktop app acts as a high-craft **Interactive Runtime Player**.

> **User Guide:** See [docs/guide](./docs/guide/README.md) for a plain-language walkthrough with annotated screenshots, a tutorial, and a glossary.  
> **Full Feature Catalog:** See [docs/FEATURES.md](./docs/FEATURES.md) for the complete reference across sprints, interactive books, book primitives, local workspace projects, AI Book Mentor, design systems, spaced review, freshness, and team export.  
> **Release History:** See [CHANGELOG.md](./CHANGELOG.md).  
> **Agent Constitution:** See [AGENTS.md](./AGENTS.md).  
> **Brand & Design Style Guide:** See [STYLE_GUIDE.md](./STYLE_GUIDE.md).

---

## Why Atelier Learn Exists

Most technical learning tools break down for working engineers:

- **Static walls of text:** Wikis, PDFs, and AI chat answers are passive and hard to retain.
- **Stale specs vs. tribal knowledge:** A 2024 Confluence doc often contradicts a 2026 postmortem or PR. Atelier reconciles timestamps and authority, surfacing `[STALE]` vs. `[OVR]` (tribal override) provenance inline.
- **Unbounded scope:** Docs ignore how much time you actually have. Atelier budgets every node in minutes (`days × minutesPerDay`) and transparently marks out-of-budget deep dives as optional (`prunedByTimeBudget`).
- **One-size-fits-all UI & pedagogy:** Learners differ by prior experience and task (theory vs. on-call incident drills vs. multi-repo architecture). Atelier adapts both pedagogy and workspace layout live without losing state.

---

## Core Capabilities

- **Study Sprints & Multi-Week Interactive Books:**
  - **Study Sprints (`format: "sprint"`, up to 60 days):** Single-manifest Concept DAGs (4–9 nodes) sized to your exact schedule (`days × minutesPerDay`) with expandable optional deep dives (`prunedByTimeBudget`).
  - **Interactive Books (`format: "book"`, up to 84 days / 12 weeks):** 2-step **Syllabus-First JIT Compilation** — draft and edit a `book.json` outline (chapters, lesson outlines, per-chapter local sources, inline milestone projects), compile Chapter 1 immediately, and compile Chapters 2..N Just-In-Time (on demand or in the background at ≥70% mastery) conditioned on your cross-chapter `learnerProfile`.
- **Strictly Read-Only Multi-Source Ingestion:** Connects to Context7, GitHub, Atlassian (Confluence/Jira), Slack, and local files via `.mcp.json` with live connectivity probes and runtime-enforced read-only permission guardrails.
- **6 Composable Learning Modes:** Mix *Active Recall*, *Explorable*, *Real-World Practice*, *Deliberate Practice*, *Teach-Back*, and *Skip What You Know* to sum to 100%. See [CREDITS.md](./CREDITS.md) for the research behind them.
- **Interactive Book Primitives & Bespoke TSX Visualizers:**
  - **Bespoke TSX Simulations:** Domain-specific React/SVG visualizers synchronized with inline `{{scrub:param}}` prose tokens via exact schema-backed `paramSpecs` (`min`, `max`, `step`, `precision`, `label`).
  - **`WorkedExampleStepper`:** Keyboard-stepped (`←`/`→`) synchronized syntax-highlighted code + tabular state/trace tables with mutated-cell highlights.
  - **`ExerciseSet` Graduated Practice Bank:** Multi-problem drills (`Warmup`, `Core`, `Edge Case`, `Interview Twist`) with visible + hidden test suites, complexity hints, gated reference diffs, and Mentor variation hooks.
  - **`DesignDrill` Capacity Estimator & Architecture Matrix:** Zero-dependency safe arithmetic estimator (scrubbable inputs + chained formulas with sanity bounds) paired with trade-off/failure-mode decision cards.
- **Dual Code Execution (In-Browser TS/Python + Confined Local Workspaces):**
  - **In-Browser:** Zero-dependency TypeScript (`ts-eval`), JSON (`json-field`), and structural (`code-pattern`) assertions plus a **lazy-loaded Python Pyodide WASM Web Worker** (`py-eval`) with 3-rung hint ladders and gated reference fix diffs. When `offline-python` is enabled, download the runtime from Settings before going offline.
  - **Multi-Milestone Local Workspace Projects:** Book Projects Hub (`?view=projects`) with 3–5 structured milestones per project, confined local folder/git repo binding, non-destructive starter scaffolding, strictly allowlisted streaming test runners (`pytest`, `vitest`, `cargo test`, `go test`, `npm test` — zero shell interpolation), and read-only 24 KB-capped `git diff` AI rubric audits.
- **Persistent Collapsible AI Book Mentor (`M` hotkey):**
  - Docked right-hand sidebar across Editorial, Instrument, Spatial, capstones, and milestone projects (responsive full-height drawer below `1080px`).
  - Automatically sees active prose, `[OVR]`/`[STALE]` citations, live simulation parameters, current code drafts, failing assertion output, active milestone state, and cross-chapter `learnerProfile`.
  - Supports 4 stances (**Socratic Guide**, **Explain / Analogize**, **Review My Work**, **Generate Bonus Exercise**), learner-editable **Mentor Memory**, and **Save to Lesson** for schema-validated bonus practice blocks (`AI PRACTICE`, persisted, removable, and integrated into Spaced Review & Progress Backup JSON).
- **One Unified Brand ("Warm Archival Atelier") & 3 Workshop Layout Modes (Light & Dark):**
  - Non-studio routes (`/`, `/new`, `/settings`) use one calm unified Atelier App Shell.
  - Inside Workshops (`/course/:slug`), switch spatial ergonomics live without losing state:
    - **Editorial Lab (`1`):** Serif reading column (`680px`), wide (`1080px`) frameless simulation breakouts, margin provenance sidenotes, and for Books, a collapsible TOC + single-lesson pagination.
    - **Precision Instrument (`2`):** Split workbench with collapsible `240px` command rail (or Chapter → Lesson tree + **Unsolved / Weak Spots** filter), `J`/`K` navigation, and `Cmd+K` palette.
    - **Spatial Studio (`3`):** Pan-and-zoom dot-grid DAG canvas (with 2-level semantic zoom from Macro Book DAG → Chapter Lesson DAG), mastery/prerequisite cards, search/filter chips, persisted node dragging, and a 1:1-scale docked architectural sheet.
- **Daily Study Loop & Active-Recall Spaced Review:** Daily focus filter (`All | D1 | D2 | ...`), tabular study timer, Home **"Up Next"** continuation card, inline 3/7/21-day active-recall checks, and a cross-course **"Due Today"** inbox.
- **Living Courses & Team Distribution:** Source freshness & drift audit with incremental node recompile commands, local file drag-and-drop into `./local-sources/`, `.atelier` archive import/export (Sprints & Multi-Chapter Books), one-click Static Website export (**GitHub Pages**, **Netlify**, **Internal Wiki / S3 / Nginx**) supporting both Sprints and Books, and portable Progress JSON backup/restore.

---

## Runtime Mode Matrix

| Capability | Desktop Studio (`tauri:dev` / `tauri:build`) | Browser Dev (`pnpm dev`) | Static Read-Only Export |
|---|:---:|:---:|:---:|
| Study Sprints & Multi-Chapter Interactive Books (3 Workshop Layouts) | ✓ | ✓ | ✓ |
| Book Primitives (`WorkedExampleStepper`, `ExerciseSet`, `DesignDrill`) | ✓ | ✓ | ✓ |
| In-Browser Execution (`ts-eval`, JSON, patterns, lazy `python-pyodide` WASM) | ✓ | ✓ | ✓ |
| Multi-Milestone Local Workspace Binding, Allowlisted Test Runner & `git diff` Audit | ✓ (Native + Live AI Audit) | ✓ (Vite Bridge + Local Audit) | Brief & Checklist Only |
| Persistent AI Book Mentor (`M`), 4 Stances, Editable `learnerProfile` & Saved `AI PRACTICE` | ✓ (Live AI + Offline Fallback) | Grounded Offline Mode | Grounded Offline Mode |
| Daily Focus Mode, Study Timer & Active-Recall Spaced Review | ✓ | ✓ | ✓ |
| Persistence | SQLite (`sqlite:atelier.db`) | IndexedDB + `localStorage` | IndexedDB + `localStorage` |
| Portable Progress JSON Backup / Restore (incl. `learnerProfile`, `savedBonusBlocks`, `projectWorkspaces`) | ✓ | ✓ | ✓ |
| Course & 2-Step Book Syllabus Intake (`/new`), Local File Drop-In & Library Management | ✓ | ✓ | — |
| Live `.mcp.json` Server Manager, Connectivity Probes & Source Freshness Audit | ✓ | ✓ | — |
| In-App Multi-Provider AI Compiler (Sprints, Blueprints & JIT Chapters) | ✓ (OS Keychain) | CLI Handoff / SSE | — |
| `.atelier` Archive & Static Team Academy Export (Sprints + Multi-Chapter Books) | ✓ (Zero-Node Rust Oxc) | — | — |

---

## Quickstart

### Prerequisites
- **Node.js 22+** and **pnpm 9+**
- **Rust / Cargo** (only required for the Tauri v2 Desktop Studio)

### Install & Run Web Authoring Studio

```bash
pnpm install
pnpm dev
```

Open **http://localhost:5173** to browse the included reference courses, switch studios (`1`, `2`, `3`, `D`), or open `/new` to configure a course request.

### Run Desktop Studio (Tauri v2)

```bash
pnpm tauri:dev
```

### Validate Schemas, Types, Tokenized Colors & Tests

```bash
# TypeScript strict check + Zod course manifest validation + tokenized color lint
pnpm check

# Run Vitest unit & integration test suite
pnpm test:run

# Run Rust Tauri compiler, Oxc widget sandbox, MCP guardrail & exporter tests
cargo test --manifest-path src-tauri/Cargo.toml
```

### Prepare a desktop release

Select [release-manager](.github/agents/release-manager.agent.md) in the VS Code Copilot agent picker. Start with **“Check readiness for the next beta. Do not make changes.”** The agent checks versions, [feature flags](docs/FEATURE_FLAGS.md), and release blockers. Ask it to prepare local changes separately.

After review and merge, the agent requires explicit approval of the exact tag and commit before triggering the [desktop release workflow](.github/workflows/release-desktop.yml). It checks the draft and platform installers; **publication is manual**.

---

## Included Reference Courses & Interactive Books

| Course / Book | Format & Budget | Default Studio | Highlights |
|---|---|---|---|
| [`courses/dsa-visual-mastery`](./courses/dsa-visual-mastery) | **Interactive Book** (`28d × 45m`, 4 ch · 2 compiled + 2 JIT) | Editorial Lab | `SlidingWindowInvariantSim`, `DijkstraFrontierSim`, `WorkedExampleStepper` traces, graduated TypeScript + Python (`py-eval`) `ExerciseSet` drills, Trie memory `DesignDrill`, 2 local-workspace 4-milestone projects (Autocomplete Trie & Routing Graph Engine) |
| [`courses/production-llm-rag`](./courses/production-llm-rag) | **Interactive Book** (`28d × 45m`, 4 ch · 2 compiled + 2 JIT) | Editorial Lab | `ChunkBoundaryOverlapSim`, `HybridRrfFusionSim`, 3 capacity/cost/latency `DesignDrill` blocks, `#inc-609` & PR `#1108` `[OVR]` citations, failure-mode `FaultSandbox` drills, 2 local-workspace 4-milestone projects (RAG Eval Harness & Cited Hybrid RAG Pipeline) |
| [`courses/distributed-rate-limiting`](./courses/distributed-rate-limiting) | Study Sprint (`3d × 45m`) | Precision Instrument | `TokenBucketVsSlidingLogSim`, Slack `#inc-402` tribal override over 2024 Confluence spec, real TypeScript `evalsha` + JSON cluster failover sandboxes |
| [`courses/bayesian-ab-testing`](./courses/bayesian-ab-testing) | Study Sprint (`4d × 30m`) | Editorial Lab | `BetaPosteriorExplorer` with exact regularized incomplete beta CDF/quantile math, Expected Loss decision rules, experiment config sandbox |

---

## Repository Structure

```text
atelier-learn/
├── .agents/skills/        # Curriculum compiler skills (compile-course, learning-modes, interactive-visuals, verify-course)
├── .mcp.json              # Read-only MCP server definitions
├── courses/<slug>/        # Sprints (manifest.json, widgets/*.tsx) & Books (book.json, chapters/<chId>/manifest.json, chapters/<chId>/widgets/*.tsx)
├── docs/                  # Detailed feature catalog and Interactive Book engineering plan
├── packages/
│   ├── schema/            # @atelier/schema — Shared Zod schemas & TypeScript contracts (sprints, books, chapters, milestone projects, lesson blocks)
│   ├── ui-primitives/     # @atelier/ui-primitives — Tokenized SimulationFrame, ScrubbableNumber, FaultSandbox, RetrievalGate, ProvenancePopover, CodeSnippet, WorkedExampleStepper, ExerciseSet, DesignDrill
│   └── player-app/        # @atelier/player-app — React 19 + Vite 6 runtime player, 3 workshop layouts, Book Player, Mentor sidebar, Pyodide worker, local project bridge, intake & settings
├── scripts/               # Schema, DAG, book-blueprint & anti-slop tokenized color validator
└── src-tauri/             # Tauri v2 Rust backend — AI compiler & Mentor drivers, read-only MCP guardrails, confined project workspace runner, Oxc TSX compiler, SQLite, static site & .atelier exporters
```

---

## Documentation

- [User Guide with Tutorial & Glossary (`docs/guide/`)](./docs/guide/README.md)
- [Complete Feature Reference (`docs/FEATURES.md`)](./docs/FEATURES.md)
- [Interactive Book & Multi-Week Track Plan (`docs/INTERACTIVE_BOOK_PLAN.md`)](./docs/INTERACTIVE_BOOK_PLAN.md)
- [Brand & Design Style Guide (`STYLE_GUIDE.md`)](./STYLE_GUIDE.md)
- [Credits: the books and research behind the learning modes (`CREDITS.md`)](./CREDITS.md)
- [Changelog (`CHANGELOG.md`)](./CHANGELOG.md)
- [Agent Constitution & Anti-Slop UI Rules (`AGENTS.md`)](./AGENTS.md)

---

## License

Copyright (C) 2026 Rohan Dey.

Atelier Learn is free software under the [GNU Affero General Public License, version 3](./LICENSE) (`AGPL-3.0-only`). If you change it and let people use your version over a network, you must offer them your source code. It comes with no warranty.
