# Atelier Learn — Feature Reference

This document is the complete capability catalog for Atelier Learn, organized by learner and author workflow.

---

## 01 · Course Intake & Time-Budgeted Curriculum Compilation

- **Structured Course Intake Studio (`/new`):**
  - With `first-five-minutes` enabled (development and desktop beta), the Library leads with the daily plan and due reviews. New Course opens a compact form with automatic goal-based learning weights and a suggested studio. **Advanced options** exposes the slug, prior knowledge, mode mixer, studio comparison, preview and Sprint request JSON. Normal navigation restores the local draft; **Reset form** starts over.
  - When onboarding is also enabled, **Try a lesson** starts a prediction and retry-budget simulation before provider setup. It works without samples or a provider. The existing tour is available under **Explore the interface and shortcuts**.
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

### Interactive Books (`format: "book"`)

For multi-week tracks up to **12 weeks (`84` days)** (System Design, Data Structures & Algorithms, Production LLMs & RAG, etc.), choose **Interactive Book** in `/new`:

1. **2-Step Syllabus-First Blueprint (`book.json`):** Step 1 drafts an editable `book.json` outline (or starts from a blank outline without an AI provider) containing chapters, lesson outlines, planned visualizers, per-chapter local sources, and inline multi-milestone projects. Reorder, rename, prune, or expand anything before compiling lessons; unsaved syllabus edits auto-persist locally.
2. **Just-In-Time (JIT) Adaptive Chapter Compilation:** Saving approves and compiles **Chapter 1** into `courses/<slug>/chapters/<chapterId>/manifest.json` + chapter-scoped `widgets/*.tsx`. Compile **Chapters 2..N** on demand—or accept the automatic background pre-compile offer when Chapter $N-1$ reaches ≥70% mastery—with your cross-chapter `learnerProfile` (mastered concepts, weak spots, recurring misconceptions, explanation depth) injected into each chapter's compiler prompt.
3. **Book-Scale Navigation Across All 3 Workshop Layouts:** Editorial renders a collapsible Book TOC (Chapters → Lessons → Projects) with single-lesson pagination; Instrument provides a collapsible Chapter → Lesson tree with an **Unsolved / Weak Spots** filter; Spatial provides 2-level semantic zoom from a Macro **Book DAG** (Chapters + Projects with mastery bars) into each Chapter's **Lesson DAG** with breadcrumb navigation.
4. **Full Project & Export Support:** Inline multi-milestone projects support confined local-workspace binding, allowlisted test execution, and read-only `git diff` AI rubric audits; books also export cleanly as Static Team Academy websites and `.atelier` portable archives.

In Desktop Studio compilation runs inside the app via `compile_book_blueprint` / `compile_book_chapter` with self-healing `serde` + `oxc` validation. On the Vite dev server, the bridge stages inputs and provides a ready-to-run coding-agent command, then live-reloads the chapter as soon as files appear on disk.

---

## 02 · Multi-Source MCP Ingestion, Provenance & Staleness Resolution

- **Read-only MCP proxy for desktop compiles (`src-tauri/src/mcp_proxy.rs`, flag `mcp-sources`):**
  - Agents connect to Atelier's proxy instead of the real server. It hides write tools and refuses calls to them, even for agents that run with their own permission checks bypassed. Tested live with GitHub Copilot and OpenCode.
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

## 03 · Composable Learning Modes

Courses combine 6 learning modes according to `request.modeWeights`. The books and research behind them are listed in [CREDITS.md](../CREDITS.md) and on the in-app `/credits` page.

| Mode | Saved id | Concrete Player Mechanic |
|---|---|---|
| **Active Recall** | `active-recall` | `retrieval-gate` pre-tests before prose explanations + Day 2+ `interleaved-check` synthesis gates with per-option diagnostic feedback. |
| **Explorable** | `explorable` | Short prose paragraphs containing inline `{{scrub:param}}` controls synchronized in real time with `interactive-widget` simulations. |
| **Real-World Practice** | `real-world-practice` | Authentic production schemas, Redis keys, API payloads, equations, and CLI flags extracted from connected sources. |
| **Deliberate Practice** | `deliberate-practice` | `fault-sandbox` exercises seeded with realistic bugs, executable assertions, a 3-rung hint ladder, and gated reference diffs. |
| **Teach-Back** | `teach-back` | `teach-back-challenge` synthesis drills where a skeptical domain persona probes edge cases against an explicit rubric. |
| **Skip What You Know** | `skip-what-you-know` | Root `calibrationQuestions` mapped via `unlocksNodeId` so experienced learners pre-master foundational nodes and see exact minutes saved from their budget. |

Courses saved with the older ids (`ultralearning`, `make-it-stick`, `bloom-2sigma`) and the older `feynman-challenger` block still load.

Each course concludes with a **Capstone Rubric** view (`CapstoneView`) featuring an interactive evaluation checklist and persisted architecture notes.

---

## 04 · Interactive Simulations, Book Primitives & In-Browser Execution

- **Synchronized Inline Scrubs (`paramSpecs`):**
  - `interactive-widget` blocks declare optional `paramSpecs` (`min`, `max`, `step`, `unit`, `label`, `precision`) so inline `{{scrub:param}}` controls inside prose and code expressions share exact widget domain bounds and clamping.
- **Bespoke TSX Visualizers (`@atelier/ui-primitives`):**
  - Composed from `SimulationFrame`, `ParameterBar`, `ScrubbableNumber`, `CodeSnippet`, and token-driven SVG/Canvas graphics (`var(--ink-primary)`, `var(--accent-interactive)`, `tabular-nums`) that restyle instantaneously across all 3 studios and light/dark modes.
  - Compiled on the fly in Rust via **Oxc** (`oxc_parser` + `oxc_transformer`) in Desktop Studio and Static Exports (for both sprint `widgets/*.tsx` and book `chapters/<chapterId>/widgets/*.tsx`), with a strict ESM import allowlist (`react`, `react/jsx-runtime`, `@atelier/ui-primitives`).
- **Interactive Book Lesson Primitives (`packages/ui-primitives`):**
  - **`WorkedExampleStepper` (`worked-example`):** Interactive `Step 1 / N` walkthrough synchronizing prose explanations, syntax-highlighted `CodeSnippet` (`highlightLines` + inline `annotations`), and a tabular state/trace table (pointers, heap, DP matrix, BM25/RRF scores, or hop traces) with mutated-cell diff highlights and keyboard `←`/`→`/`Home`/`End` stepping. Adapts side-by-side in Editorial breakouts and stacks cleanly in Instrument/Spatial sheets.
  - **`ExerciseSet` (`exercise-set`):** Tabbed graduated practice bank (`Warmup`, `Core`, `Edge Case`, `Interview Twist`) supporting visible + hidden test suites, time/space `complexityHint` callouts, 3-rung hint ladders, per-problem completion pills, gated reference diffs, and a **"Generate 1 more variation"** hook into the AI Book Mentor.
  - **`DesignDrill` (`design-drill`):** Combines scrubbable back-of-the-envelope capacity/cost estimation (powered by a zero-dependency recursive-descent safe arithmetic parser in `estimatorMath.ts` supporting chained formulas and live tabular `minExpected`/`maxExpected` sanity bounds) with architecture decision cards revealing trade-offs, failure modes, latency/cost impacts, and rubric rationales.
- **Real In-Browser Execution (`FaultSandbox` & `ExerciseSet`):**
  - Supports `typescript`, `python-pyodide`, `json-payload`, and `sql` runtimes with zero bundle bloat for non-Python courses:
    - **`json-field`**: Dot-path assertions (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `includes`, `matches`, `exists`) against parsed JSON payloads.
    - **`code-pattern`**: Comment-stripped structural regex assertions (including `negate: true` to confirm fault patterns like `Date.now()` are removed).
    - **`ts-eval`**: Zero-dependency TypeScript type-stripping + async behavioral tests executed with shadowed browser globals (`window`, `document`, `fetch`, `localStorage`, `sessionStorage`, `indexedDB`, `globalThis`) and a 2-second timeout.
    - **`py-eval` (Lazy Pyodide WASM Web Worker):** Loads Pyodide inside an isolated Web Worker on first execution (optional `VITE_PYODIDE_INDEX_URL` override), batching visible + hidden assertions in a single round-trip with timeout guards and hung-worker termination/respawn. Runtime failures are unscored; normal assertion and syntax failures still count. With `offline-python` enabled, download or remove the core runtime in Settings or beside a Python drill. Requires Cache Storage; extra Python packages are not included.
  - Includes syntax-highlighted line-numbered editor (`Tab` indent, `Cmd/Ctrl+Enter` run), **Wrap / Unwrap** toggle, **Copy** / **Reset**, 3-rung **Hint Ladder** (`01 SYMPTOM`, `02 INVARIANT`, `03 FIX`), and a gated **Compare Reference Fix** line diff (`diff.ts`, unlocked after passing or revealing all hints) with one-click **Apply Reference Fix**.

---

## 05 · Unified Brand & Three Workshop Layout Modes

Non-studio routes (`/`, `/new`, `/settings`, `/credits`) share one calm **Warm Archival Atelier** App Shell without layout-mode switching. Inside Workshops (`/course/:slug`, `/kitchen-sink`), switch spatial ergonomics or light/dark theme at any time from the 44px sticky top bar without losing live simulation parameters, quiz answers, sandbox/exercise code drafts, design-drill estimates, or Mentor transcripts.

| Studio | Layout & Ergonomics | Best For |
|---|---|---|
| **Editorial Lab** (`editorial`) | 680px serif reading column, 1080px frameless simulation breakouts, right-margin provenance sidenotes; for Books, collapsible TOC + single-lesson pagination (`← Prev` / `Next →`). | First-principles theory, math/stats intuition, worked examples, RFCs & papers. |
| **Precision Instrument** (`instrument`) | Collapsible 240px command rail (or Chapter → Lesson tree + **Unsolved / Weak Spots** filter for Books), 1px hairline split workbench (Prose beside Live Stage), `Cmd+K` jump palette, `J`/`K` stepping. | On-call readiness, fault-injection debugging, coding & config drills. |
| **Spatial Studio** (`spatial`) | Infinite pan-and-zoom dot-grid DAG canvas (with 2-level semantic zoom from Macro **Book DAG** → Chapter **Lesson DAG** + breadcrumb), mastery/prerequisite cards (`[OVR]` badges), text search & filter chips (`All`, `D1..DN`, `Pending`, `Mastered`, `OVR`), persisted node dragging with `Reset layout`, and a 1:1-scale docked right-hand architectural sheet. | Distributed systems, multi-week book roadmaps, prerequisite mapping. |

- **Contextual Auto-Adapt:** Optional studio guide setting (`Pros/Cons` popover) offers non-intrusive one-click jumps to Precision Instrument when focusing a Fault Sandbox or Spatial Studio when opening the Prerequisite Map.

### Keyboard Shortcuts

| Key | Action | Scope |
|---|---|---|
| `1` / `2` / `3` | Switch to Editorial / Instrument / Spatial layout | Workshop routes (disabled in editable fields) |
| `D` | Toggle Light / Dark mode | Global (disabled in editable fields) |
| `M` | Toggle persistent right-hand AI Book Mentor sidebar | Workshop routes (disabled in editable fields) |
| `J` / `K` | Next / Previous concept node (or intake section) | Precision Instrument |
| `[` | Collapse / Expand left command rail | Precision Instrument |
| `Cmd+K` / `Ctrl+K` | Open Node Command Palette | Precision Instrument |
| `←` / `→` / `Home` / `End` | Step through `WorkedExampleStepper` frames | Focused `WorkedExampleStepper` |
| `Esc` | Close active modal, palette, popover, Spatial sheet, or the Mentor (when it is an overlay or has focus) | Global |
| `Cmd+Enter` / `Ctrl+Enter` | Run `FaultSandbox` or `ExerciseSet` assertions | Inside code editors |

---

## 06 · Daily Study Loop, Active-Recall Spaced Review & Persistent AI Book Mentor

- **Guided workshops** (`guided-workshops`, on in development and desktop beta): **Guide me** follows the actual ordered blocks of a compiled lesson, then adds a personal reflection and a practice recall check. **Explore freely** turns off the guide without changing grades. **Lesson tools** groups secondary controls, and Spatial Studio offers a searchable list on phones.
- **Simulation experiments:** A widget with `ParameterBar` controls and readouts lets learners predict whether an output changes, compare the before/after values, and save and restore configurations with notes. The six reference widgets also provide a live `experiment` goal, success condition and explanation. Guide steps, notes, and comparisons are included in course progress, SQLite and progress backups.
- **Daily Session Focus Mode & Study Timer:**
  - Filter any multi-day course or chapter by `All | D1 | D2 | D3` in the toolbar (showing total planned minutes for the focused day).
  - Unobtrusive tabular session clock (`▶ 00:00 / 45m`, Pause, `↺` Reset) paced against `request.timeBudget.minutesPerDay`.
- **Home "Up Next" Study Continuation Card:**
  - Automatically surfaces the next unmastered daily session across your library with node count, remaining minutes vs. daily budget, and a `?day=<n>&node=<id>` deep-link.
  - With `daily-sessions` enabled (development and desktop beta), the Library prioritizes the most recently opened unfinished course and budgets the remaining lessons in its current day or chapter. Choose a shorter allowance for today or use the course default. A lesson that does not fit is split into timed portions; spending time alone never awards mastery.
  - Start the timer manually in the workshop. It pauses on exit or when the tab is hidden. At the limit it shows **Done for today** without blocking further study. Reset clears the daily clock, not the time already spent on individual lessons. At local midnight the course's normal allowance returns, and unfinished work carries forward.
  - The paused clock, lesson time and reading bookmark are local to this device and profile, separate from exported progress. Returning to the same layout restores the reading position; explicit lesson links take priority. Changing layouts preserves the lesson but not its scroll offset.
- **Evidence-based mastery** (`evidence-mastery`, enabled in development and desktop beta): **Mark complete** advances the plan without adding mastery, unlocking projects or scheduling a review. Only successful calibration or passing the required lesson assessments counts toward mastery. A first-try correct choice on a due review shows **Retained**. Desktop migration 0004 persists exercise, design drill and worked example state alongside the existing assessment records.
- **3 / 7 / 21-Day Active-Recall Spaced Review:**
  - Mastering or pre-mastering a node automatically enqueues a 3-day → 7-day → 21-day → Graduated review cycle.
  - **Inline Recall Checks:** Clicking **Recall Check** (or jumping from Home via `?review=<nodeId>`) runs a real active-recall prompt prioritizing saved `AI PRACTICE` bonus exercises and node retrieval gates, calibration questions, or teach-back/sandbox checkpoints before advancing or resetting the interval.
  - **Global Home Inbox:** Cross-course **"3 / 7 / 21-Day Active Recall Inbox"** surfaces due and upcoming reviews directly on `/`.
- **Persistent Collapsible AI Book Mentor (`M` hotkey):**
  - **Adaptive Mentor** (`adaptive-mentor`, on in development and desktop beta): dismissible local tips after two consecutive failing runs, passed drills, missed predictions or recall questions, conflicting sources, a return after three days away and chapter mastery. Suggestions never open chat, contact a provider, change exercises, or adjust review dates by themselves.
  - **Learning signals & suggestions** shows lesson-level evidence, confidence, hints, verified recall and self-reported milestone links. Learners can move a later scheduled review to tomorrow or explicitly request reinforcement or stretch practice in future Book chapters. Only selected practice preferences extend the existing compiler context; raw ratings, notes and project links are not sent.
  - Docks sticky at `380px` on desktop (`>= 1080px`) across Sprints, Book lessons, capstones, and milestone projects across Editorial, Instrument, and Spatial (never overlapping canvases or clipping mobile viewports; switches to a full-height `100dvh` overlay drawer below `1080px`).
  - **Live Context Bridge:** Automatically attaches active lesson prose, `[OVR]`/`[STALE]` provenance citations, live simulation parameters, current code buffers and latest failing assertions (across both authored blocks and saved bonus blocks), active project milestone test/audit state, and cross-chapter `learnerProfile`.
  - **4 Pedagogical Stances:** Switch explicitly between **Socratic Guide**, **Explain / Analogize**, **Review My Work**, and **Generate Bonus Exercise**.
  - **Transparent Mentor Memory (`learnerProfile`):** Learner-editable panel tracking preferred explanation depth (`concise`, `balanced`, `in-depth`), mastered concepts, and recurring misconceptions—persisted across chapters (SQLite `0002_books.sql` on Desktop, IndexedDB/`localStorage` on Web) and injected into future JIT chapter compiles.
  - **Save Generated Bonus Exercises (`AI PRACTICE`):** Generated exercises are validated against `LessonBlockSchema` in both Rust (`validate_generated_bonus_block`) and TypeScript (`validateBonusExerciseBlock`, rejecting `prose`/`interactive-widget`), previewed interactively inside the Mentor sidebar, and saved directly into the lesson (`savedBonusBlocks`) with an `AI PRACTICE` badge, clean removal/state reindexing, Spaced Review integration, and Progress Backup JSON inclusion.
  - On Desktop Studio, calls `ask_node_tutor` with citation authority ordering (`tribal-override > authoritative > superseded-by-newer`). The sidebar distinguishes a configured provider from a live reply and labels local fallback responses. Web and Static Player use a local, deterministic Mentor without a provider.
- **Teach-Back Challenge:**
  - Live multi-turn Socratic dialogue on Desktop Studio (`send_teach_back_turn`) with automatic rubric coverage tracking.
  - Enhanced Static Socratic Self-Check on Web / Static Player with stemmed concept detection (`DETECTED` / `PARTIAL` / `MISSING`), targeted follow-up hints linked to edge-case probes, and one-click **Check detected**.

---

## 07 · Multi-Milestone Capstone Projects & Local Workspace Integration

- **Multi-Project Book Hub (`?view=projects`):**
  - Books support 1..N inline capstone projects (`book.json` `projects[]`) with chapter-based unlock indicators (`unlocksAfterChapterId`), viewable anytime via the toolbar `Projects (X/Y)` trigger, Editorial Book TOC, Instrument tree, or Spatial Book DAG.
  - Each project contains 3–5 structured milestones with briefs, acceptance check lists, rubric checklists, and persisted architecture notes (`projectWorkspaces`, SQLite migration `0003_project_workspaces.sql`).
- **Interactive Milestone Workspace (`ProjectWorkspaceView`):**
  - Splits into `ProjectBriefPane` (narrative) and `ProjectWorkspaceStage` (interactive workspace controls, test output, diff audit) adapting cleanly across Editorial breakouts, Instrument split panes, and Spatial docked sheets.
- **Confined Local Workspace Binding & Starter Scaffolding:**
  - Bind a milestone project to a real local directory or git repository—or scaffold starter files non-destructively (never overwriting existing learner files unless explicitly requested) for `pytest`, `vitest`, `cargo-test`, `go-test`, or `npm-test`.
- **Strictly Allowlisted Streaming Test Runner:**
  - Runs only allowlisted test commands (`pytest`, `vitest`, `cargo test`, `go test`, `npm test`) confined to the bound directory with zero shell interpolation (`shell: false` in Node, direct argv in Rust), streaming live pass/fail output into milestone status.
- **Read-Only `git diff` AI Milestone Audit:**
  - Collects a strictly read-only, 24 KB-capped `git diff` / changed source snapshot from the bound workspace and returns structured rubric, complexity, and edge-case feedback (live AI via `run_project_milestone_audit` in Desktop Studio, deterministic local rubric audit in Vite Dev / offline mode).

---

## 08 · Living Courses: Source Freshness & Library Management

- **Source Freshness & Drift Detection (`Freshness` drawer):**
  - Audits citation ages, highlights `SUPERSEDED`, `OVR ACTIVE`, and `AGING` (`> 180d`) citations, and scans configured `localPaths` for files modified after `manifest.compiledAt`.
  - Lists affected nodes per source and generates an incremental `@curriculum-compiler Re-sync sources and recompile nodes [...]` command with one-click copy or full recompile.
- **Home Library Management:**
  - Search and filter courses (`All`, `Ready`, `Drafts`), view per-course mastery progress bars, and manage courses directly via **Edit request**, **Duplicate**, and two-click confirmed **Delete**.

---

## 09 · Sharing, Archives & Team Academy Distribution

- **Editable `.atelier` Course & Book Archives (Desktop Studio):**
  - Zip-slip-safe export and import of both Study Sprints (`request.json`, `manifest.json`, `widgets/*.tsx`) and Multi-Chapter Interactive Books (`request.json`, `book.json`, `chapters/*/manifest.json`, `chapters/*/widgets/*.tsx`) with full schema + `oxc` widget validation before extraction and overwrite conflict handling.
- **Zero-Node Rust Static Website Exporter (Desktop Studio):**
  - Compiles any combination of Study Sprints and Multi-Chapter Interactive Books into a standalone tutorial (1 item) or searchable **Static Academy Portal** (2+ items, displaying `Book` badges, compiled/total chapter counts, lesson counts, and project counts) with visitor IndexedDB progress tracking and zero authoring/settings routes.
  - Bundles `book.json` (with inline `projects[]`), compiled `chapters/*/manifest.json`, and `oxc`-transpiled `chapters/*/widgets/*.js` automatically.
  - Optional **Sanitize Private URIs** toggle strips internal Confluence/Jira/Slack/private URLs across both sprint and chapter manifests before publishing.
  - **One-Click Deployment Presets:**
    - **GitHub Pages:** `.nojekyll` + `DEPLOY.md`
    - **Netlify:** `_redirects` + `_headers` (`no-store` for root, course, and chapter manifests) + `DEPLOY.md`
    - **Internal Wiki / S3 / Nginx:** Subpath-safe relative ESM bundle + `DEPLOY.md`
  - Built-in pure-Rust localhost static preview server (`start_static_preview_server`) for instant verification before publishing.
- **Portable Progress JSON Backup / Restore:**
  - Export and restore cross-course mastery, spaced-review schedules, sandbox/exercise drafts, teach-back rubrics, capstone notes, `learnerProfile`, `savedBonusBlocks` (`AI PRACTICE`), and `projectWorkspaces` as a versioned JSON file on both Authoring Studio (`/`) and exported Static Academies.

---

## 10 · Security & Local-First Trust Model

- **Enforced Read-Only MCP Guardrails (`src-tauri/src/compiler.rs`):**
  - Compiler sessions reject mutating or unrecognized MCP tools (`create_*`, `update_*`, `delete_*`, `post_*`, `push_*`, `merge_*`, etc.) at the permission handler layer, block mutating external shell pushes (`git push`, `gh pr create`, mutating `curl`), and confine file writes strictly to the target course (or target chapter) directory.
- **Confined Local Project Workspaces & Allowlisted Test Execution (`src-tauri/src/project_workspace.rs`, `projectWorkspaceBridge.ts`):**
  - Canonicalizes workspace roots, rejects `..`, system roots, and symlink escapes, executes only allowlisted test runners (`pytest`, `vitest`, `cargo-test`, `go-test`, `npm-test`) with zero shell interpolation, rejects flag/metacharacter injection in `testFilter`, and caps read-only `git diff` audit snapshots at 24 KB.
- **Dual Schema Validation for AI-Generated Bonus Exercises:**
  - AI Mentor `Generate Bonus Exercise` outputs are validated in both Rust (`manifest_schema::LessonBlock`) and TypeScript (`LessonBlockSchema`), rejecting malformed payloads as well as `prose` and `interactive-widget` blocks before preview or persistence.
- **Strict Widget Import Allowlist (`src-tauri/src/widget_compiler.rs`):**
  - Oxc AST inspection blocks Node builtins, remote URLs, and path-traversal imports; widgets may only import `react`, `react/jsx-runtime`, and `@atelier/ui-primitives`.
- **Origin & Path Confinement (`src-tauri/src/lib.rs`):**
  - Custom `atelier://localhost` protocol validates exact WebView `Origin` headers and `fs::canonicalize`-confines all sprint/chapter widget and archive paths against symlink escapes and zip-slip.
- **OS Keychain Secret Vault (`src-tauri/src/vault.rs`):**
  - Provider API keys and OAuth tokens are stored exclusively in the OS Keychain (`com.atelier.learn`) and never written to plain-text settings files.
- **Validation & Anti-Slop Quality Gate (`pnpm check`):**
  - Enforces TypeScript strict mode, Zod sprint/book/chapter manifest schemas, DAG integrity, and zero non-tokenized Tailwind/CSS/inline hex colors across UI primitives, player app, and generated course widgets.
