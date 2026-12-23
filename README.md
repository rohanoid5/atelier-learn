# Atelier Learn

**Local-first interactive learning studio that compiles your real codebases, RFCs, tickets, and docs into time-budgeted technical courses with bespoke simulations, executable debugging sandboxes, and evidence-based retrieval practice.**

Atelier Learn splits course creation from playback: your coding agent / harness acts as the **Curriculum Compiler** (via strictly read-only MCP servers and skills), while the web and native Tauri v2 desktop app acts as a high-craft **Interactive Runtime Player**.

> **Full Feature Catalog:** See [docs/FEATURES.md](./docs/FEATURES.md) for the complete reference across ingestion, pedagogy, simulations, design systems, spaced review, freshness, and team export.  
> **Release History:** See [CHANGELOG.md](./CHANGELOG.md).  
> **Agent Constitution:** See [AGENTS.md](./AGENTS.md).

---

## Why Atelier Learn Exists

Most technical learning tools break down for working engineers:

- **Static walls of text:** Wikis, PDFs, and AI chat answers are passive and hard to retain.
- **Stale specs vs. tribal knowledge:** A 2024 Confluence doc often contradicts a 2026 postmortem or PR. Atelier reconciles timestamps and authority, surfacing `[STALE]` vs. `[OVR]` (tribal override) provenance inline.
- **Unbounded scope:** Docs ignore how much time you actually have. Atelier budgets every node in minutes (`days × minutesPerDay`) and transparently marks out-of-budget deep dives as optional (`prunedByTimeBudget`).
- **One-size-fits-all UI & pedagogy:** Learners differ by prior experience and task (theory vs. on-call incident drills vs. multi-repo architecture). Atelier adapts both pedagogy and workspace layout live without losing state.

---

## Core Capabilities

- **Time-Budgeted Concept DAGs:** Compiles 4–9 prerequisite-linked concept nodes sized to your exact schedule (`days × minutesPerDay`) with expandable optional deep dives.
- **Strictly Read-Only Multi-Source Ingestion:** Connects to Context7, GitHub, Atlassian (Confluence/Jira), Slack, and local files via `.mcp.json` with live connectivity probes and runtime-enforced read-only permission guardrails.
- **6 Composable Book-Grounded Learning Modes:** Mix *Make It Stick*, *Explorable Explanations*, *Ultralearning*, *Deliberate Practice (Peak)*, *Feynman Teach-Back*, and *Bloom 2-Sigma Calibration* to sum to 100%.
- **Bespoke Interactive TSX Simulations:** Domain-specific React/SVG visualizers synchronized with inline `{{scrub:param}}` prose tokens via exact schema-backed `paramSpecs` (`min`, `max`, `step`, `precision`, `label`).
- **Real In-Browser Fault Sandboxes:** Zero-dependency TypeScript (`ts-eval`), JSON (`json-field`), and structural (`code-pattern`) assertion runner with a 3-rung hint ladder (`Symptom → Invariant → Fix`), line wrap toggle, and gated **Compare Reference Fix** diff view.
- **3 Live-Switchable Design Systems (Light & Dark):**
  - **Editorial Lab (`1`):** Serif reading column with wide frameless simulation breakouts and margin provenance sidenotes.
  - **Precision Instrument (`2`):** Split workbench with collapsible command rail, `J`/`K` navigation, and `Cmd+K` palette.
  - **Spatial Studio (`3`):** Pan-and-zoom dot-grid DAG canvas with mastery/prerequisite status cards, search/filter chips, persisted node dragging, and a 1:1-scale docked architectural sheet.
- **Daily Study Loop & Active-Recall Spaced Review:** Daily focus filter (`All | D1 | D2 | ...`), tabular study timer, Home **"Up Next"** continuation card, inline 3/7/21-day active-recall checks, and a cross-course **"Due Today"** inbox.
- **Citation-Grounded Node Tutor & Smarter Feynman:** Ask questions about the active node or live simulation state grounded in authoritative / `[OVR]` citations (live AI in Desktop Studio, deterministic grounded index offline).
- **Living Courses & Team Distribution:** Source freshness & drift audit with incremental node recompile commands, local file drag-and-drop into `./local-sources/`, `.atelier` archive import/export, one-click Static Website export (**GitHub Pages**, **Netlify**, **Internal Wiki / S3 / Nginx**), and portable Progress JSON backup/restore.

---

## Runtime Mode Matrix

| Capability | Desktop Studio (`tauri:dev` / `tauri:build`) | Browser Dev (`pnpm dev`) | Static Read-Only Export |
|---|:---:|:---:|:---:|
| Interactive Course Player & 3 Studios | ✓ | ✓ | ✓ |
| Real In-Browser Fault Sandboxes (`ts-eval`, JSON, patterns) | ✓ | ✓ | ✓ |
| Daily Focus Mode, Study Timer & Active-Recall Spaced Review | ✓ | ✓ | ✓ |
| Persistence | SQLite (`sqlite:atelier.db`) | IndexedDB + `localStorage` | IndexedDB + `localStorage` |
| Portable Progress JSON Backup / Restore | ✓ | ✓ | ✓ |
| Course Intake (`/new`), Local File Drop-In & Course Management | ✓ | ✓ | — |
| Live `.mcp.json` Server Manager & Connectivity Probes | ✓ | ✓ | — |
| Source Freshness & Drift Audit | ✓ | ✓ | — |
| In-App Multi-Provider AI Compiler (Copilot, Claude, OpenCode, Codex, BYOK) | ✓ (OS Keychain) | CLI Handoff / SSE | — |
| Live AI Feynman Challenger & Citation-Grounded Node Tutor | ✓ (Live AI + Offline Fallback) | Grounded Offline Mode | Grounded Offline Mode |
| `.atelier` Archive & Static Team Academy Export | ✓ (Zero-Node Rust Oxc) | — | — |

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

---

## Included Reference Courses

| Course | Goal | Default Studio | Highlights |
|---|---|---|---|
| [`courses/distributed-rate-limiting`](./courses/distributed-rate-limiting) | On-Call Readiness (`3d × 45m`) | Precision Instrument | `TokenBucketVsSlidingLogSim`, Slack `#inc-402` tribal override over 2024 Confluence spec, real TypeScript `evalsha` + JSON cluster failover sandboxes |
| [`courses/bayesian-ab-testing`](./courses/bayesian-ab-testing) | Conceptual Fluency (`4d × 30m`) | Editorial Lab | `BetaPosteriorExplorer` with exact regularized incomplete beta CDF/quantile math, Expected Loss decision rules, experiment config sandbox |

---

## Repository Structure

```text
atelier-learn/
├── .agents/skills/        # Curriculum compiler skills (compile-course, learning-modes, interactive-visuals, verify-course)
├── .mcp.json              # Read-only MCP server definitions
├── courses/<slug>/        # Course requests, compiled manifest.json, and custom TSX widgets/
├── docs/                  # Detailed feature catalog and reference documentation
├── packages/
│   ├── schema/            # @atelier/schema — Shared Zod schemas & TypeScript contracts
│   ├── ui-primitives/     # @atelier/ui-primitives — Tokenized SimulationFrame, ScrubbableNumber, FaultSandbox, RetrievalGate, ProvenancePopover, CodeSnippet
│   └── player-app/        # @atelier/player-app — React 19 + Vite 6 runtime player, 3 studios, intake, settings & Vite bridge
├── scripts/               # Schema, DAG & anti-slop tokenized color validator
└── src-tauri/             # Tauri v2 Rust backend — AI compiler drivers, read-only MCP guardrails, Oxc TSX compiler, SQLite, static site & .atelier exporters
```

---

## Documentation

- [Complete Feature Reference (`docs/FEATURES.md`)](./docs/FEATURES.md)
- [Interactive Book & Multi-Week Track Plan (`docs/INTERACTIVE_BOOK_PLAN.md`)](./docs/INTERACTIVE_BOOK_PLAN.md)
- [Brand & Design Style Guide (`STYLE_GUIDE.md`)](./STYLE_GUIDE.md)
- [Changelog (`CHANGELOG.md`)](./CHANGELOG.md)
- [Agent Constitution & Anti-Slop UI Rules (`AGENTS.md`)](./AGENTS.md)
