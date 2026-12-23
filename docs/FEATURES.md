# Atelier Learn — Feature Reference

This document is the complete capability catalog for Atelier Learn, organized by learner and author workflow.

---

## 01 · Course Intake & Time-Budgeted Curriculum Compilation

- **Structured Course Intake Studio (`/new`):**
  - Define **topic**, auto-generated **slug**, **outcome goal** (`conceptual-fluency`, `on-call-readiness`, `build-from-scratch`, `exam-mastery`), and **prior knowledge** (`novice`, `intermediate`, `senior-adjacent`).
  - Configure exact **time budgets** (`days` × `minutesPerDay`) with live total study time readouts.
  - Mix 6 pedagogical weights with automatic 100% normalization and 4 one-click presets (*On-Call Incident Ready*, *First-Principles Visual Deep Dive*, *Fast Senior Onboarding*, *Math & Stats Intuition*).
  - Side-by-side **Live Studio Preview** (`PreviewFramePage`) synced via `postMessage` so authors can compare Editorial, Instrument, and Spatial before locking `preferredStudio` and `allowDynamicStudioSwitch`.
- **Time-Budgeted Prerequisite DAG Planning:**
  - Decomposes topics into 4–9 atomic `ConceptNode` entries with explicit `prerequisites`, `dayIndex`, and spatial `(x, y)` coordinates.
  - Transparently marks nice-to-have deep dives with `prunedByTimeBudget: true` and an explicit `pruneReason` rather than silently dropping them; learners can toggle **Optional pruned (N)** anytime.
- **Multi-Provider AI Compiler & Background Builds (Desktop Studio):**
  - Supports **GitHub Copilot** (SDK stdio + OAuth), local CLI agents (**Claude Code**, **OpenCode**, **Codex**), and **BYOK** HTTP providers (**Anthropic**, **OpenAI**, **Gemini / OpenAI-compatible**, **Local Ollama**).
  - Live dynamic model catalog fetching, OS Keychain credential storage (`com.atelier.learn`), structured 6-phase compile telemetry (`DiscoveringSources → ReconcilingStaleness → PlanningDAG → SynthesizingWidgets → ValidatingArtifacts → Completed`), up to 3 automatic self-healing repair turns on schema/Oxc diagnostics, cancellation, and a floating background compile pill across routes.

### Interactive Books

For topics that take 1–12 weeks, choose **Interactive Book** in `/new`:

1. **Syllabus first.** The compiler drafts `book.json`, an outline of chapters, lessons, and milestone projects. You can also start from a blank outline. Edit anything before lessons are written.
2. **One chapter at a time.** Chapter 1 compiles when you save. Compile each later chapter when you reach it, or accept the offer to compile it in the background once you reach 70% mastery. Each one adapts to your results so far.
3. **Book navigation in every studio.** Editorial shows one lesson per page beside a contents sidebar, Instrument adds a chapter tree with an **Unsolved / Weak Spots** filter, and Spatial starts from a map of chapters.

In Desktop Studio compilation runs in the app. On the Vite dev server, the app saves the inputs and gives you a command for your coding agent, then opens the chapter when the files appear. Projects are read-only briefs for now, and books cannot yet be exported as static sites or `.atelier` archives.

---

## 02 · Multi-Source MCP Ingestion, Provenance & Staleness Resolution

- **Live `.mcp.json` Server Manager (`/settings`):**
  - Reads, adds, and removes MCP server definitions directly from `.mcp.json` (or `$APPDATA/mcp.json` in packaged Desktop builds).
  - One-click **Test** and **Test all** connectivity probes verifying executable availability on `PATH`, required `${ENV_VAR}` tokens, local source paths, and remote SSE endpoint reachability (`ready`, `auth-required`, `missing-env`, `missing-path`, `missing-binary`, `unreachable`).
- **Local File Drop-In & GitHub URL Paste (`/new`):**
  - Drag-and-drop or browse Markdown RFCs, notes, and code files (`.md`, `.txt`, `.json`, `.yaml`, `.ts`, `.py`, `.rs`, `.go`, `.sql`, etc.) directly into `./local-sources/` with automatic addition to the course's `localPaths`.
  - Paste full GitHub URLs (`https://github.com/owner/repo/pull/42`) into **GitHub repos** — automatically normalized to `owner/repo`.
- **Inline Provenance & Conflict Resolution (`ProvenancePopover`):**
  - Tracks citations across `confluence`, `jira`, `slack`, `github`, `google-doc`, `web`, and `paper` sources with ISO timestamps and authority statuses:
    - `authoritative` — verified primary source
    - `superseded-by-newer` (`[STALE]`) — outdated spec kept for historical context
    - `tribal-override` (`[OVR]`) — newer incident postmortem, PR, or ticket overriding an older doc, complete with `conflictNote` and side-by-side supersession diff.
  - Renders as right-margin sidenotes in Editorial Lab and interactive inline chips/popovers in Instrument and Spatial studios.

---

## 03 · Composable Book-Grounded Pedagogy

Courses combine 6 evidence-based frameworks according to `request.modeWeights`:

| Mode | Grounding | Concrete Player Mechanic |
|---|---|---|
| **Make It Stick** | Brown, Roediger & McDaniel | `retrieval-gate` pre-tests before prose explanations + Day 2+ `interleaved-check` synthesis gates with per-option diagnostic feedback. |
| **Explorable** | Sweller Dual-Coding & Bret Victor | Short prose paragraphs containing inline `{{scrub:param}}` controls synchronized in real time with `interactive-widget` simulations. |
| **Ultralearning** | Scott Young | Directness — authentic production schemas, Redis keys, API payloads, equations, and CLI flags extracted from connected sources. |
| **Deliberate Practice** | Anders Ericsson (*Peak*) | `fault-sandbox` exercises seeded with realistic bugs, executable assertions, a 3-rung hint ladder, and gated reference diffs. |
| **Teach-Back** | Feynman & Barbara Oakley | `feynman-challenger` synthesis drills where a skeptical domain persona probes edge cases against an explicit rubric. |
| **Bloom 2-Sigma** | Benjamin Bloom | Root `calibrationQuestions` mapped via `unlocksNodeId` so experienced learners pre-master foundational nodes and see exact minutes saved from their budget. |

Each course concludes with a **Capstone Rubric** view (`CapstoneView`) featuring an interactive evaluation checklist and persisted architecture notes.

---

## 04 · Interactive Simulations & Real In-Browser Fault Sandboxes

- **Synchronized Inline Scrubs (`paramSpecs`):**
  - `interactive-widget` blocks declare optional `paramSpecs` (`min`, `max`, `step`, `unit`, `label`, `precision`) so inline `{{scrub:param}}` controls inside prose and code expressions share exact widget domain bounds and clamping.
- **Bespoke TSX Visualizers (`@atelier/ui-primitives`):**
  - Composed from `SimulationFrame`, `ParameterBar`, `ScrubbableNumber`, `CodeSnippet`, and token-driven SVG/Canvas graphics (`var(--ink-primary)`, `var(--accent-interactive)`, `tabular-nums`) that restyle instantaneously across all 3 studios and light/dark modes.
  - Compiled on the fly in Rust via **Oxc** (`oxc_parser` + `oxc_transformer`) in Desktop Studio and Static Exports, with a strict ESM import allowlist (`react`, `react/jsx-runtime`, `@atelier/ui-primitives`).
- **Real In-Browser `FaultSandbox` Execution Engine:**
  - Supports `typescript`, `json-payload`, `sql`, and `python-pyodide` declarations with zero external runtime bundle bloat:
    - **`json-field`**: Dot-path assertions (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `includes`, `matches`, `exists`) against parsed JSON payloads.
    - **`code-pattern`**: Comment-stripped structural regex assertions (including `negate: true` to confirm fault patterns like `Date.now()` are removed).
    - **`ts-eval`**: Zero-dependency TypeScript type-stripping + async behavioral tests executed with shadowed browser globals (`window`, `document`, `fetch`, `localStorage`, `sessionStorage`, `indexedDB`, `globalThis`) and a 2-second timeout.
  - Includes syntax-highlighted line-numbered editor (`Tab` indent, `Cmd/Ctrl+Enter` run), **Wrap / Unwrap** toggle, **Copy** / **Reset**, 3-rung **Hint Ladder** (`01 SYMPTOM`, `02 INVARIANT`, `03 FIX`), and a gated **Compare Reference Fix** line diff (unlocked after passing or revealing all hints) with one-click **Apply Reference Fix**.

---

## 05 · Three Live-Switchable Design Systems

Switch studios or light/dark theme at any time from the unified 44px sticky top bar without losing live simulation parameters, quiz answers, sandbox code drafts, or Feynman transcripts.

| Studio | Layout & Ergonomics | Best For |
|---|---|---|
| **Editorial Lab** (`editorial`) | 680px serif reading column, 1100px frameless simulation breakouts, right-margin provenance sidenotes, inline module table of contents. | First-principles theory, math/stats intuition, RFCs & papers. |
| **Precision Instrument** (`instrument`) | Collapsible 240px command rail, 1px hairline split workbench (Specification & Prose beside Live Instrument Stage), `Cmd+K` jump palette, `J`/`K` stepping. | On-call readiness, fault-injection debugging, config drills. |
| **Spatial Studio** (`spatial`) | Infinite pan-and-zoom dot-grid DAG canvas, mastery-accented prerequisite cards (status dot + readiness count + `[OVR]` badges), text search & filter chips (`All`, `D1..DN`, `Pending`, `Mastered`, `OVR`), persisted node dragging with `Reset layout`, and a 1:1-scale docked right-hand architectural sheet. | Distributed systems, multi-repo onboarding, prerequisite mapping. |

- **Contextual Auto-Adapt:** Optional studio guide setting (`Pros/Cons` popover) offers non-intrusive one-click jumps to Precision Instrument when focusing a Fault Sandbox or Spatial Studio when opening the Prerequisite Map.

### Keyboard Shortcuts

| Key | Action | Scope |
|---|---|---|
| `1` / `2` / `3` | Switch to Editorial / Instrument / Spatial studio | Global (disabled while typing in inputs/editors) |
| `D` | Toggle Light / Dark mode | Global |
| `J` / `K` | Next / Previous concept node (or intake section) | Precision Instrument |
| `[` | Collapse / Expand left command rail | Precision Instrument |
| `Cmd+K` / `Ctrl+K` | Open Node Command Palette | Precision Instrument |
| `Esc` | Close active modal, palette, popover, or Spatial sheet | Global |
| `Cmd+Enter` / `Ctrl+Enter` | Run Fault Sandbox assertions | Inside `FaultSandbox` editor |

---

## 06 · Daily Study Loop, Active-Recall Spaced Review & Node Tutor

- **Daily Session Focus Mode & Study Timer:**
  - Filter any multi-day course by `All | D1 | D2 | D3` in the course toolbar (showing total planned minutes for the focused day).
  - Unobtrusive tabular session clock (`▶ 00:00 / 45m`, Pause, `↺` Reset) paced against `request.timeBudget.minutesPerDay`.
- **Home "Up Next" Study Continuation Card:**
  - Automatically surfaces the next unmastered daily session across your library with node count, remaining minutes vs. daily budget, and a `?day=<n>&node=<id>` deep-link.
- **3 / 7 / 21-Day Active-Recall Spaced Review:**
  - Mastering or pre-mastering a node automatically enqueues a 3-day → 7-day → 21-day → Graduated review cycle.
  - **Inline Recall Checks:** Clicking **Recall Check** (or jumping from Home via `?review=<nodeId>`) runs a real active-recall prompt derived from the node's interleaved check, retrieval gate, calibration question, or teach-back/sandbox checkpoints before advancing or resetting the interval.
  - **Global Home Inbox:** Cross-course **"3 / 7 / 21-Day Active Recall Inbox"** surfaces due and upcoming reviews directly on `/`.
- **Citation-Grounded "Ask Tutor" Drawer:**
  - Displays active source count (`OVR ACTIVE`) and live simulation parameter values, with quick prompts (*Check source overrides*, *Explain live sim state*) and freeform Q&A.
  - On Desktop Studio, calls `ask_node_tutor` with strict authority ordering (`tribal-override > authoritative > superseded-by-newer`). On Web / Static Player (or offline fallback), runs a deterministic citation-grounded local index so answers never hallucinate past an override.
- **Feynman Teach-Back Challenger:**
  - Live multi-turn Socratic dialogue on Desktop Studio (`send_feynman_turn`) with automatic rubric coverage tracking.
  - Enhanced Static Socratic Self-Check on Web / Static Player with stemmed concept detection (`DETECTED` / `PARTIAL` / `MISSING`), targeted follow-up hints linked to edge-case probes, and one-click **Check detected**.

---

## 07 · Living Courses: Source Freshness & Library Management

- **Source Freshness & Drift Detection (`Freshness` drawer):**
  - Audits citation ages, highlights `SUPERSEDED`, `OVR ACTIVE`, and `AGING` (`> 180d`) citations, and scans configured `localPaths` for files modified after `manifest.compiledAt`.
  - Lists affected nodes per source and generates an incremental `@curriculum-compiler Re-sync sources and recompile nodes [...]` command with one-click copy or full recompile.
- **Home Library Management:**
  - Search and filter courses (`All`, `Ready`, `Drafts`), view per-course mastery progress bars, and manage courses directly via **Edit request**, **Duplicate**, and two-click confirmed **Delete**.

---

## 08 · Sharing, Archives & Team Academy Distribution

- **Editable `.atelier` Course Archives (Desktop Studio):**
  - Zip-slip-safe export and import of complete courses (`request.json`, `manifest.json`, `widgets/*.tsx`) with overwrite conflict handling.
- **Zero-Node Rust Static Website Exporter (Desktop Studio):**
  - Compiles one course into a standalone tutorial or multiple courses into a searchable **Static Academy Portal** with visitor IndexedDB progress tracking and zero authoring/settings routes.
  - Optional **Sanitize Private URIs** toggle strips internal Confluence/Jira/Slack/private URLs before publishing.
  - **One-Click Deployment Presets:**
    - **GitHub Pages:** `.nojekyll` + `DEPLOY.md`
    - **Netlify:** `_redirects` + `_headers` (`no-store` for manifests) + `DEPLOY.md`
    - **Internal Wiki / S3 / Nginx:** Subpath-safe relative ESM bundle + `DEPLOY.md`
  - Built-in pure-Rust localhost static preview server (`start_static_preview_server`) for instant verification before publishing.
- **Portable Progress JSON Backup / Restore:**
  - Export and restore cross-course mastery, spaced-review schedules, sandbox drafts, Feynman rubrics, and capstone notes as a versioned JSON file on both Authoring Studio (`/`) and exported Static Academies.

---

## 09 · Security & Local-First Trust Model

- **Enforced Read-Only MCP Guardrails (`src-tauri/src/compiler.rs`):**
  - Compiler sessions reject mutating or unrecognized MCP tools (`create_*`, `update_*`, `delete_*`, `post_*`, `push_*`, `merge_*`, etc.) at the permission handler layer, block mutating external shell pushes (`git push`, `gh pr create`, mutating `curl`), and confine file writes strictly to the target course directory.
- **Strict Widget Import Allowlist (`src-tauri/src/widget_compiler.rs`):**
  - Oxc AST inspection blocks Node builtins, remote URLs, and path-traversal imports; widgets may only import `react`, `react/jsx-runtime`, and `@atelier/ui-primitives`.
- **Origin & Path Confinement (`src-tauri/src/lib.rs`):**
  - Custom `atelier://localhost` protocol validates exact WebView `Origin` headers and `fs::canonicalize`-confines all widget/archive paths against symlink escapes and zip-slip.
- **OS Keychain Secret Vault (`src-tauri/src/vault.rs`):**
  - Provider API keys and OAuth tokens are stored exclusively in the OS Keychain (`com.atelier.learn`) and never written to plain-text settings files.
- **Validation & Anti-Slop Quality Gate (`pnpm check`):**
  - Enforces TypeScript strict mode, Zod manifest schemas, DAG integrity, and zero non-tokenized Tailwind hex colors across UI primitives, player app, and generated course widgets.
