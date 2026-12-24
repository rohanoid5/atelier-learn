# Atelier Learn — Interactive Book & Multi-Week Track Plan

**Purpose:** Self-contained engineering blueprint and live progress tracker for expanding Atelier Learn from short Study Sprints (4–9 nodes, 1–5 days) to **Interactive Books / Multi-Week Tracks** (System Design, Data Structures & Algorithms, LLMs, Production RAG, etc.) with worked examples, graduated exercise banks, multi-milestone local/in-browser capstones, and a persistent AI Book Mentor.

---

## How to Use This Document in a New Session

1. **Read These Context Files First:**
   - [`AGENTS.md`](../AGENTS.md) — Agent constitution, commands, and operational boundaries.
   - [`STYLE_GUIDE.md`](../STYLE_GUIDE.md) — Mandatory **Warm Archival Atelier** palette/typography rules, Drafting `A` monogram, and unified non-studio App Shell vs. Workshop-only mode switching.
   - [`docs/FEATURES.md`](./FEATURES.md) — Complete catalog of everything already built (Phases 1–4).
2. **Check the Master Progress Tracker below** to find the next `[ ]` (Not Started) or `[~]` (In Progress) task and read the latest entry in **Session Handoff Log**.
3. **Respect Operational Boundaries:**
   - **ASK FIRST** before modifying `packages/schema/` contracts or adding external runtime dependencies (e.g., lazy Pyodide WASM).
   - **NEVER** invoke mutating/write tools on connected MCP servers or linked local learner workspaces.
   - **ALWAYS** validate with `pnpm check`, `pnpm test:run`, `cargo test --manifest-path src-tauri/Cargo.toml`, and browser visual verification across Light/Dark + App Shell + Editorial/Instrument/Spatial workshop modes.
4. **Update Progress Before Ending Your Session:**
   - Mark completed tasks `[x]` (or `[~]` if partial), update the **Master Progress Tracker** table, and append a dated entry to the **Session Handoff Log** with files changed, verification results, and the exact next task ID.

---

## Locked-In Product Decisions

All decisions below were confirmed before planning and should be treated as firm requirements unless explicitly changed by the user:

- **Unified Core Domain:** Serves **DSA / Coding Drills** and **System Design / LLMs / RAG** equally—no separate product silos.
- **Backwards Compatibility:** Existing single-manifest Sprint courses (`courses/<slug>/manifest.json`) remain 100% supported alongside multi-chapter Interactive Books (`courses/<slug>/book.json`).
- **2-Step Syllabus-First JIT Compilation:**
  1. Generate an **editable Book Blueprint (`book.json`)** first (~20–30s) so the learner can prune, reorder, add chapters/lessons, or attach local sources per chapter.
  2. Approve & compile **Chapter 1** immediately; compile **Chapters 2..N** Just-In-Time (on demand or in the background at ~70% completion of Chapter $N-1$), injecting the learner’s `learnerProfile` telemetry to adapt future chapters.
- **Dual Code Execution Model:**
  - **In-browser:** Zero-dep TypeScript/JSON/pattern assertions (existing) + **lazy-loaded Python Pyodide WASM** worker (loaded only when a Python exercise runs) for DSA, NumPy/vector math, and RAG chunking/BM25 drills.
  - **Local Workspace Projects:** Desktop Studio & Vite Dev can bind a milestone capstone to a real local folder / git repo, run allowlisted test suites (`pytest`, `vitest`, `cargo test`, `go test`, `npm test`) confined to that folder, and run read-only AI `git diff` reviews against the milestone rubric.
- **Persistent Collapsible AI Book Mentor:**
  - Lives as a persistent collapsible right-hand sidebar (`M` hotkey) across all lessons and capstones across Editorial, Instrument, and Spatial.
  - Sees live prose, citations (`[OVR]`/`[STALE]`), live simulation parameters, current code buffer, failing assertions, and cross-chapter `learnerProfile`.
  - Supports 4 explicit stances (**Socratic Guide**, **Explain / Analogize**, **Review My Work**, **Generate Bonus Exercise**) and can **save generated bonus exercises directly into the lesson** (persisted, removable, included in Progress Backup JSON & Spaced Review).
- **Unified Design Language:** Follow [`STYLE_GUIDE.md`](../STYLE_GUIDE.md) strictly—one Warm Archival Atelier palette & typography across all screens; layout mode switching (`1`/`2`/`3`) only inside Workshops, never on `/`, `/new`, or `/settings`.

---

## Target Architecture & Storage Layout

### On-Disk Book Structure
```text
courses/<slug>/
├── request.json                     # CourseRequest (format: "sprint" | "book")
├── book.json                        # BookBlueprint: syllabus, chapter DAG, inline milestone projects
└── chapters/
    ├── ch-01-foundations/
    │   ├── manifest.json            # Standard ChapterManifest (nodes, citations, calibration)
    │   ├── learner-context.json     # Git-ignored compile input written by the dev bridge
    │   └── widgets/*.tsx            # Chapter-scoped interactive TSX simulations
    └── ch-02-hybrid-retrieval/      # status: "planned" -> compiled JIT
```

### Planned Schema Additions *(Ask User Before Editing `packages/schema/`)*
1. **`CourseRequestSchema`:** Add `format: z.enum(["sprint", "book"]).default("sprint")`; raise `timeBudget.days` max from `60` to `84` (12 weeks).
2. **`BookBlueprintSchema` (`book.json`):**
   - `version: "1.0"`, `compiledAt`, `request`, `chapters[]` (`id`, `order`, `title`, `summary`, `estimatedMinutes`, `prerequisites`, `status: "planned" | "compiling" | "ready"`, `lessonOutlines[]`, `plannedVisualizers[]`, `chapterSources?`), `projects[]` (`id`, `title`, `unlocksAfterChapterId`, `estimatedMinutes`, `brief`, `supportsLocalWorkspace`, `milestones[]`).
3. **New `LessonBlockSchema` Variants:**
   - `worked-example`: `title`, `language?`, `code?`, `steps[]` (`title`, `explanation`, `highlightLines[]`, `stateRows: Record<string, string>[]`, `callout?`).
   - `exercise-set`: `title`, `exercises[]` (`id`, `difficulty: "warmup" | "core" | "edge-case" | "interview-twist"`, `runtime`, `prompt`, `starterCode`, `visibleTests`, `hiddenTests`, `complexityHint?`, `hintLadder`, `referenceSolution`).
   - `design-drill`: `title`, `scenario`, `estimator?` (`inputs[]` with `min`/`max`/`step`/`unit`, `formulas[]` with expected sanity bounds), `decisionCards[]` (`id`, `prompt`, `options[]` with `tradeOffs`, `failureModes`, `latencyImpact`, `costImpact`, `recommended`).
4. **Persisted Learner Extensions (`persistence.ts` & SQLite migration `0002_books.sql`):**
   - `learnerProfile`: per-book mastered concepts, recurring misconceptions, preferred explanation depth (editable by learner).
   - `savedBonusBlocks`: `Record<string, LessonBlock[]>` keyed by `chapterId::nodeId` for AI-generated exercises saved into a lesson.
   - `projectWorkspaces`: `Record<string, { localPath?: string; milestoneResults: Record<string, ...>; notes: string }>`.

---

## Master Progress Tracker

**Legend:** `[ ]` Not Started · `[~]` In Progress · `[x]` Done · `[!]` Blocked

| Phase | Title | Status | Tasks Done | Last Updated | Notes |
|---|---|---:|---:|---|---|
| **Phase A** | Book Data Model, 2-Step Syllabus Intake & Multi-Chapter Shell | `[x]` | 6 / 6 | 2026-12-23 | Schema approved by user; projects live inline in `book.json`. |
| **Phase B** | Unified Book Primitives (Worked Example, Exercise Bank, Design Drill, Lazy Pyodide) | `[x]` | 5 / 5 | 2026-12-23 | Schema & zero-dep CDN lazy Pyodide worker approved by user. |
| **Phase C** | Multi-Milestone Capstone Projects & Local Workspace Integration | `[x]` | 4 / 4 | 2026-12-23 | No schema changes required; SQLite migration `0003` added for `projectWorkspaces`. |
| **Phase D** | Persistent Collapsible AI Book Mentor + Saved Bonus Exercises | `[x]` | 5 / 5 | 2026-12-24 | No schema/DB changes needed (`learnerProfile` & `savedBonusBlocks` already persisted in `0002_books.sql`). |
| **Phase E** | Flagship Reference Interactive Books, Skills & Static Book Export | `[x]` | 4 / 4 | 2026-12-24 | Skills upgraded; `dsa-visual-mastery` & `production-llm-rag` flagship books + Static/Archive book export shipped. |

---

## Detailed Phase Checklists

### Phase A — Book Data Model, 2-Step Syllabus Intake & Multi-Chapter Player Shell
*Prerequisites: User approval on `packages/schema/` + `src-tauri/src/manifest_schema.rs` additions.*

- [x] **A1 · Extend Zod & Rust Schemas for Books**
  - **Files:** `packages/schema/src/index.ts`, `src-tauri/src/manifest_schema.rs`, `scripts/validate-courses.ts`
  - **Scope:** Add `format: "sprint" | "book"` (default `"sprint"`), `BookBlueprintSchema`, `ChapterManifestSchema`, `MilestoneProjectSchema`, and extend `validate-courses.ts` to validate both `manifest.json` sprints and `book.json` + `chapters/*/manifest.json` books.
  - **Acceptance:** `pnpm check` and `cargo test` validate existing sprints with zero regressions plus a valid book fixture.
  - **Notes:** Projects are inline in `book.json` (user decision), so there is no `projects/` folder. The 84-day limit applies to books only; sprints stay at 60. Cross-field rules live in `validateBookBlueprintSemantics` (TS) and `validate_blueprint_semantics` (Rust); change both together. Shared fixture: `packages/schema/fixtures/retrieval-foundations/`.

- [x] **A2 · Book Registry & Multi-Chapter Persistence**
  - **Files:** `packages/player-app/src/runtime/courseRegistry.ts`, `packages/player-app/src/runtime/persistence.ts`, `src-tauri/migrations/0002_books.sql`, `src-tauri/src/lib.rs`
  - **Scope:** Discover `courses/*/book.json` alongside `manifest.json` in Vite glob + Desktop `$APPDATA` + Static catalog; track `activeChapterId`, per-chapter mastery, `learnerProfile`, and `savedBonusBlocks`.
  - **Acceptance:** Loading a book resolves its blueprint and lazily loads compiled chapter manifests & widgets (`chapters/<chId>/widgets/*.tsx`).
  - **Notes:** One `PersistedCourseState` per book, with lesson ids namespaced `chapterId::lessonId`. Chapter status is always derived from disk. `projectWorkspaces` is not in `0002_books.sql`; add it in a `0003` migration in Phase C.

- [x] **A3 · 2-Step Syllabus Builder in `/new`**
  - **Files:** `packages/player-app/src/pages/new/NewCoursePage.tsx`, `packages/player-app/src/pages/new/SyllabusEditor.tsx` (new), `packages/player-app/src/intake/request.ts`
  - **Scope:** Add **Study Sprint vs. Interactive Book** selector on `/new` (unified App Shell styling per `STYLE_GUIDE.md`). Step 1 generates/loads an editable `book.json` outline (reorder, rename, delete, add chapters/lessons, attach per-chapter local sources, edit milestone projects). Step 2 saves `book.json` and triggers Chapter 1 compilation.
  - **Acceptance:** Learner can configure a 4-week book, edit the generated syllabus, save `book.json`, and launch Chapter 1 compile.
  - **Notes:** `SyllabusStep.tsx` owns the flow and `intake/syllabus.ts` holds the pure edit operations. Unsaved edits persist in localStorage. A blank outline works without any AI provider.

- [x] **A4 · Two-Phase JIT Adaptive Compiler (Tauri + Vite Bridge)**
  - **Files:** `src-tauri/src/compiler.rs`, `src-tauri/src/lib.rs`, `packages/player-app/src/server/courseBridge.ts`, `packages/player-app/src/platform/compiler.ts`
  - **Scope:** Add `compile_book_blueprint` and `compile_book_chapter` (enforcing `ReadOnlyMcpPermissionHandler` and confining writes to `courses/<slug>/`). Inject `learnerProfile` + prior chapter mastery/weak spots into Chapter $N$ prompts. Offer background pre-compile of Chapter $N+1$ when Chapter $N$ hits ≥70% mastery.
  - **Acceptance:** Rust unit tests verify blueprint compile, chapter compile with learner-profile injection, and self-healing validation.
  - **Notes:** All pipelines share `run_compile_job`. A chapter session can only write inside its own `chapters/<id>/`. The Vite bridge has no model access, so it stages inputs and returns a harness command.

- [x] **A5 · Book-Scale Navigation Across All 3 Workshop Layouts**
  - **Files:** `packages/player-app/src/layouts/EditorialLayout.tsx`, `packages/player-app/src/layouts/InstrumentLayout.tsx`, `packages/player-app/src/layouts/SpatialLayout.tsx`, `packages/player-app/src/pages/course/CoursePlayerPage.tsx`
  - **Scope:**
    - **Editorial:** Collapsible Book TOC sidebar (Chapters → Lessons → Projects) + single-lesson/chapter pagination (`← Prev` / `Next →`) instead of rendering 40 lessons in one DOM.
    - **Instrument:** Collapsible `Chapter → Lesson` tree in the 240px left rail + `"Unsolved / Weak Spots"` filter.
    - **Spatial:** 2-level semantic zoom — Macro **Book DAG** (Chapters + Projects with mastery bars) → click/zoom into Chapter **Lesson DAG** with `Book Overview / Ch XX` breadcrumb.
  - **Acceptance:** All 3 modes stay on Warm Archival Atelier tokens, switch cleanly mid-book without losing state, and handle `"planned"` chapters with an inline **"Compile Chapter"** CTA.
  - **Notes:** Each chapter is presented to the existing runtime as a `CourseManifest` (`toChapterCourseManifest`). Projects are read-only briefs until C1.

- [x] **A6 · Phase A Verification & Browser Audit**
  - **Scope:** Unit/integration tests for book schema, syllabus editing, JIT chapter unlock, and 3-layout book navigation; run `pnpm check`, `pnpm test:run`, `cargo test`, and browser visual check in Light & Dark modes.
  - **Notes:** Browser-checked in light and dark across all three studios, plus 390px and 1300px widths. The Tauri desktop app itself was not launched; its commands are covered by Rust tests and mocked IPC only.

---

### Phase B — Unified Interactive Book Primitives (DSA + System Design / LLM / RAG)
*Prerequisites: User approval on new `LessonBlockSchema` variants and lazy Pyodide loading approach.*

- [x] **B1 · Schema & Runtime Registration for New Book Blocks**
  - **Files:** `packages/schema/src/index.ts`, `src-tauri/src/manifest_schema.rs`, `scripts/validate-courses.ts`, `packages/player-app/src/pages/course/lessonShellNodes.tsx`, `packages/player-app/src/runtime/persistence.ts`, `packages/player-app/src/runtime/CourseRuntimeContext.tsx`
  - **Scope:** Add `worked-example`, `exercise-set`, and `design-drill` to `LessonBlockSchema` (TS + Rust) plus `py-eval` to `FaultAssertionSpecSchema`, hoist state across studio switches, integrate with `computeAutoMastery`, and route into stage slots cleanly across Editorial, Instrument, and Spatial.
  - **Notes:** All 3 new block variants have optional `modeOrigin`; `exercise-set` tests reuse `FaultAssertionSpecSchema` (`json-field`, `code-pattern`, `ts-eval`, `py-eval`).

- [x] **B2 · `WorkedExampleStepper` Primitive**
  - **Files:** `packages/ui-primitives/src/components/WorkedExampleStepper.tsx` (new), `packages/ui-primitives/src/styles/primitives.css`, `packages/ui-primitives/src/index.ts`, `packages/player-app/src/pages/course/WorkedExampleBlock.tsx` (new)
  - **Scope:** Interactive `Step 1 / N` stepper synchronizing prose explanation, syntax-highlighted `CodeSnippet` (`highlightLines` + `annotations`), and a tabular state/trace table (pointers, heap, DP matrix, attention weights, or system hop trace) with keyboard `←`/`→`/`Home`/`End` stepping and mutated-cell diff highlights.
  - **Notes:** Two-column side-by-side in Editorial breakout stage; stacks vertically in Instrument and Spatial docked sheets to prevent horizontal clipping.

- [x] **B3 · `ExerciseSet` Graduated Practice Bank**
  - **Files:** `packages/ui-primitives/src/components/ExerciseSet.tsx` (new), `packages/ui-primitives/src/diff.ts` (new), `packages/player-app/src/pages/course/ExerciseSetBlock.tsx` (new)
  - **Scope:** Tabbed multi-problem drill bank (`Warmup`, `Core`, `Edge Case`, `Interview Twist`) backed by `sandboxRunner.ts`, supporting visible + hidden test cases, complexity/invariant callouts, gated reference diffs, per-problem completion pills, and a **"Generate 1 more variation"** hook into the AI Tutor/Mentor.
  - **Notes:** Extracted shared `computeLineDiff` helper into `packages/ui-primitives/src/diff.ts` used by both `FaultSandbox` and `ExerciseSet`.

- [x] **B4 · Lazy In-Browser Python (`python-pyodide`) Worker Runner**
  - **Files:** `packages/player-app/src/pages/course/sandboxRunner.ts`, `packages/player-app/src/pages/course/pyodideWorker.ts` (new), `packages/player-app/src/pages/course/pyodideClient.ts` (new)
  - **Scope:** Lazy-load Pyodide inside an isolated Web Worker *only* when a `python-pyodide` sandbox/exercise runs (zero npm dep, 3.26 kB worker chunk, `VITE_PYODIDE_INDEX_URL` override, zero bundle impact for non-Python courses), with timeout guard, hung-worker termination/respawn, and batched structured pass/fail assertion reporting.
  - **Notes:** Comment-stripped delimiter checks prevent Python `# don't` comments from failing quote balancing. Includes `setPyodideExecutorForTests` for deterministic Vitest coverage.

- [x] **B5 · `DesignDrill` Capacity Estimator & Architecture Decision Matrix**
  - **Files:** `packages/ui-primitives/src/estimatorMath.ts` (new), `packages/ui-primitives/src/components/DesignDrill.tsx` (new), `packages/player-app/src/pages/course/DesignDrillBlock.tsx` (new), `packages/player-app/src/pages/KitchenSinkPage.tsx`
  - **Scope:** Combine scrubbable back-of-the-envelope capacity math (zero-dep recursive-descent safe arithmetic parser supporting chained formulas and live tabular RAM/bandwidth/cost sanity checks) with architecture trade-off cards (revealing failure modes, latency/cost impact, rubric feedback, and side-by-side matrix). Added focused unit/integration tests + browser visual audit.
  - **Notes:** Node `N-05` in `/kitchen-sink` showcases all 3 Phase B primitives live.

---

### Phase C — Multi-Milestone Capstone Projects & Local Workspace Integration
*Prerequisites: Phase A (`book.json` projects list).*

- [x] **C1 · Multi-Project Book Hub & Milestone Workspace UI**
  - **Files:** `packages/player-app/src/pages/course/CapstoneView.tsx`, `packages/player-app/src/pages/course/ProjectWorkspaceView.tsx` (new), `packages/player-app/src/pages/course/BookProjectView.tsx`, `packages/player-app/src/pages/course/BookPlayer.tsx`, `packages/player-app/src/pages/course/bookNav.ts`, `packages/player-app/src/pages/course/CourseToolbar.tsx`, `packages/player-app/src/styles/course.css`
  - **Scope:** Support 1..N milestone projects per book (unlocked per chapter, viewable anytime), each with 3–5 structured milestones (brief, starter files/templates, acceptance checks, architecture notes, rubric checklist).
  - **Notes:** `BookProjectsHub` (`?view=projects`) lists all book projects with unlock status, milestone progress, and linked repo/test badges; `ProjectBriefPane` (`narrative`) + `ProjectWorkspaceStage` (`stage`) adapt naturally across Editorial breakouts, Instrument split panes, and Spatial docked sheets.

- [x] **C2 · Confined Local Workspace Binding & Allowlisted Test Runner**
  - **Files:** `src-tauri/src/project_workspace.rs` (new), `src-tauri/src/lib.rs`, `src-tauri/migrations/0003_project_workspaces.sql` (new), `packages/player-app/src/server/projectWorkspaceBridge.ts` (new), `packages/player-app/src/server/courseBridge.ts`, `packages/player-app/src/platform/projectWorkspace.ts` (new), `packages/player-app/src/runtime/persistence.ts`, `packages/player-app/src/platform/storage.ts`
  - **Scope:** Allow linking a local folder/git repo (or scaffolding starter files into a chosen folder) and running strictly allowlisted test commands (`pytest`, `vitest`, `cargo test`, `go test`, `npm test`) confined to that directory with live output streaming into the milestone pass/fail status.
  - **Notes:** Zero shell interpolation (`shell: false` in Node, direct argv in Rust); blocks `..`, system roots, symlink escapes, non-allowlisted runners, and flag/metacharacter injection in `testFilter`.

- [x] **C3 · Read-Only `git diff` AI Milestone Audit**
  - **Files:** `src-tauri/src/project_workspace.rs`, `src-tauri/src/compiler.rs`, `packages/player-app/src/server/projectWorkspaceBridge.ts`, `packages/player-app/src/platform/projectWorkspace.ts`, `packages/player-app/src/pages/course/ProjectWorkspaceView.tsx`
  - **Scope:** Collect confined `git diff` / changed source files from the linked workspace (read-only, capped size) and send to the AI Mentor for structured rubric + complexity + edge-case feedback.
  - **Notes:** Strictly read-only diff/source snapshot capped at 24 KB; Desktop calls `run_project_milestone_audit` via active AI backend with deterministic `auditMilestoneLocally` fallback for Vite Dev / offline mode.

- [x] **C4 · Phase C Tests & Security Audit**
  - **Scope:** Rust + Vitest tests verifying path confinement, command allowlist enforcement (rejecting arbitrary shell injection), milestone persistence, and browser audit.
  - **Notes:** Added Rust unit tests in `project_workspace.rs` + `compiler.rs` and Vitest tests in `courseBridge.test.ts` + `book-player.test.tsx`; browser-audited across Light/Dark, Editorial/Instrument/Spatial, and 390px mobile with live scaffold + `npm test` + read-only diff audit.

---

### Phase D — Persistent Collapsible AI Book Mentor + Saved Bonus Exercises
*Prerequisites: Can be built right after Phase A (or after Phase B so generated bonus exercises can also emit `worked-example` / `exercise-set` / `design-drill`).*

- [x] **D1 · Persistent Collapsible Right-Hand Mentor Sidebar**
  - **Files:** `packages/player-app/src/pages/course/MentorSidebar.tsx` (new), `packages/player-app/src/pages/course/CoursePlayerPage.tsx`, `packages/player-app/src/pages/course/BookPlayer.tsx`, `packages/player-app/src/pages/course/CourseToolbar.tsx`, `packages/player-app/src/styles/course.css`
  - **Scope:** Replace/promote the toolbar `Ask Tutor` drawer into a persistent collapsible right-hand Mentor panel (`M` hotkey + top/toolbar toggle) adapting cleanly across Editorial, Instrument, and Spatial (never overlapping canvases or clipping mobile viewports).
  - **Notes:** Docks sticky at `380px` on desktop (`>= 1080px`) inside `.al-course-workspace` across lessons, capstones, and milestone projects (shrinking `.al-spatial` and resetting Editorial's `-110px` column offset so nothing collides), and switches to a full-height `100dvh` overlay drawer below `1080px`.

- [x] **D2 · Live Context Bridge (Code Buffer, Test Failures & Sim State)**
  - **Files:** `packages/player-app/src/runtime/CourseRuntimeContext.tsx`, `packages/player-app/src/pages/course/nodeTutor.ts`, `packages/player-app/src/platform/provider.ts`, `src-tauri/src/compiler.rs`
  - **Scope:** Automatically attach active lesson prose, `[OVR]`/`[STALE]` citations, live simulation params, current sandbox/exercise code draft, latest failing assertion output, and active project milestone to every Mentor turn (both Desktop live AI and offline grounded fallback).
  - **Notes:** `NodeTutorRequest` adds backward-compatible optional `stance`, `codeBuffers`, `projectMilestone`, and `learnerProfile` fields in TS and Rust (`#[serde(default)]`); collects code drafts and failing assertions from both authored blocks and saved bonus blocks.

- [x] **D3 · 4 Pedagogical Stances & Cross-Chapter `learnerProfile`**
  - **Files:** `packages/player-app/src/pages/course/MentorSidebar.tsx`, `packages/player-app/src/pages/course/nodeTutor.ts`, `packages/player-app/src/runtime/CourseRuntimeContext.tsx`, `src-tauri/src/compiler.rs`
  - **Scope:** Add stance selector (`Socratic Guide`, `Explain / Analogize`, `Review My Work`, `Generate Exercise`) and a transparent, learner-editable **"Mentor Memory (`learnerProfile`)"** panel tracking mastered concepts and recurring misconceptions across chapters.
  - **Notes:** `updateLearnerProfile` persists explanation depth (`concise` / `balanced` / `in-depth`), mastered concepts, and recurring misconceptions immediately via `StorageAdapter` (SQLite `0002_books.sql` on Desktop, localStorage/IndexedDB on Web).

- [x] **D4 · Save Generated Bonus Exercises Into Lessons**
  - **Files:** `packages/player-app/src/pages/course/MentorSidebar.tsx`, `packages/player-app/src/pages/course/lessonShellNodes.tsx`, `packages/player-app/src/runtime/CourseRuntimeContext.tsx`, `packages/player-app/src/runtime/spacedReview.ts`, `packages/player-app/src/pages/course/CourseToolbar.tsx`, `packages/player-app/src/pages/course/ExerciseSetBlock.tsx`
  - **Scope:** Validate AI-generated exercises against `LessonBlockSchema`, preview them interactively inside the Mentor panel, and provide a **"Save to Lesson"** button that persists them into `savedBonusBlocks[nodeId]`, renders them inline with a subtle `AI PRACTICE` badge + remove button, and includes them in Progress Backup JSON and Spaced Review.
  - **Notes:** Validated in both Rust (`validate_generated_bonus_block` against `manifest_schema::LessonBlock`) and TS (`validateBonusExerciseBlock` against `LessonBlockSchema`), disallowing `prose` and `interactive-widget`. Removing a saved block cleanly reindexes `${nodeId}::bonus::${idx}` runtime state; `extractRecallChallenge` prioritizes saved AI Practice blocks in Spaced Review.

- [x] **D5 · Phase D Verification & Browser Audit**
  - **Scope:** Vitest + Rust unit tests covering stance prompts, schema validation of generated exercises, saving/removing bonus blocks, and Progress Backup round-trip; visual audit across all 3 workshop modes.
  - **Notes:** Added Rust tests in `compiler.rs` and Vitest tests in `course-player.test.tsx` + `book-player.test.tsx`; audited in Playwright across Light/Dark, Editorial/Instrument/Spatial, and 390px mobile with 0 console errors and 0 horizontal overflow.

---

### Phase E — Flagship Reference Interactive Books, Compiler Skills & Static Book Export
*Prerequisites: Phases A–D complete.*

- [x] **E1 · Upgrade `.agents/skills/` for Interactive Books**
  - **Files:** `.agents/skills/compile-course/SKILL.md`, `.agents/skills/learning-modes/SKILL.md`, `.agents/skills/interactive-visuals/SKILL.md`, `.agents/skills/verify-course/SKILL.md`, `.github/agents/curriculum-compiler.agent.md`
  - **Scope:** Document 2-step Book Blueprint + JIT Chapter compilation, `worked-example`, `exercise-set`, `design-drill`, and multi-milestone project authoring rules.
  - **Notes:** Documented inline `projects[]` invariant in `book.json`, `ts-eval` stripper hygiene (`export function` + inner `function` declarations), `py-eval` lazy Pyodide worker rules, and static-export-safe chapter widget constraints.

- [x] **E2 · Flagship Book 1 — Algorithms & Data Structures (Visual Intuition to Mastery)**
  - **Files:** `courses/dsa-visual-mastery/` (`request.json`, `book.json`, compiled `ch-01-linear-invariants` & `ch-02-trees-tries-graphs` manifests + `SlidingWindowInvariantSim.tsx` & `DijkstraFrontierSim.tsx` + Trie/Graph local-workspace projects)
  - **Scope:** Prove Worked Example Steppers, graduated TypeScript/Python multi-test coding drills, and local workspace project templates.
  - **Notes:** 4-week blueprint (Ch 1–2 `"ready"`, Ch 3–4 `"planned"` for JIT compilation), 2 inline 4-milestone local-workspace projects (`proj-01-autocomplete-trie`, `proj-02-routing-graph-engine`), verified via real `ts-eval` Vitest execution and `python3` `py-eval` checks.

- [x] **E3 · Flagship Book 2 — Production LLMs & RAG Systems**
  - **Files:** `courses/production-llm-rag/` (`request.json`, `book.json`, compiled `ch-01-chunking-and-lexical` & `ch-02-hybrid-retrieval-and-eval` manifests + `ChunkBoundaryOverlapSim.tsx` & `HybridRrfFusionSim.tsx` + Eval Harness & Cited RAG milestone projects)
  - **Scope:** Prove interactive capacity/cost `design-drill` blocks, failure-mode fault sandboxes, and real RAG evaluation projects.
  - **Notes:** 4-week blueprint (Ch 1–2 `"ready"`, Ch 3–4 `"planned"`), 3 interactive `design-drill` capacity/latency/cost blocks, provenance `[STALE]`/`[OVR]` citations, and 2 inline 4-milestone local-workspace projects (`proj-01-rag-eval-harness`, `proj-02-cited-hybrid-rag`).

- [x] **E4 · Static Exporter & `.atelier` Archive Support for Multi-Chapter Books**
  - **Files:** `src-tauri/src/manifest_schema.rs`, `src-tauri/src/static_exporter.rs`, `src-tauri/src/atelier_archive.rs`, `packages/player-app/src/runtime/staticCatalog.ts`, `packages/player-app/src/platform/exporter.ts`, `packages/player-app/src/pages/StaticAcademyHome.tsx`, `packages/player-app/src/pages/HomePage.tsx`, `packages/player-app/src/pages/export/ExportStaticSiteModal.tsx`
  - **Scope:** Bundle `book.json` (with inline `projects[]`), compiled `chapters/*/manifest.json` (with private URI sanitization), and transpiled `chapters/*/widgets/*.js` cleanly in Static Team Academy exports and `.atelier` archives; run full `pnpm check`, `pnpm test:run`, `cargo test`, and browser QA.
  - **Notes:** Extracted shared `validate_chapter_semantics` helper in `manifest_schema.rs`; added `format`, `chapterCount`, `compiledChapterCount`, and `projectCount` to `catalog.json` / `StaticAcademyHome.tsx`; enabled Desktop `.atelier` and Static Site export for Books in `HomePage.tsx`.

---

## Session Handoff Log

*Append a new dated entry at the bottom whenever an agent completes work or hands off a session.*

### 2026-12-22 — Initial Plan Created (Baseline Ready)
- **Completed Prior Foundation:**
  - Phases 1–4 of the core Atelier Learn improvements shipped (real `FaultSandbox` execution + reference diff, active-recall Spaced Review + Home inbox, live `.mcp.json` manager + enforced read-only MCP guardrails, Spatial docked architectural sheet + DAG filters + node dragging, schema `paramSpecs`, Daily Session mode + timer + Home Up Next, Citation-Grounded Node Tutor, Source Freshness & Drift Detection, local file drop-in, course management actions, Team Academy export presets, Progress JSON backup/restore).
  - Brand & UX unification completed: single **Warm Archival Atelier** theme (`tokens.css`), unified non-studio App Shell (`/`, `/new`, `/settings`), workshop-only mode switching, optically centered Drafting `A` logo mark, and authoritative [`STYLE_GUIDE.md`](../STYLE_GUIDE.md), [`README.md`](../README.md), [`docs/FEATURES.md`](./FEATURES.md), and [`CHANGELOG.md`](../CHANGELOG.md).
- **Baseline Health:** `pnpm check` clean · `pnpm test:run` 64/64 passing · `cargo test` 32/32 passing.
- **Recommended Next Step:** Start **Phase A (Task A1)** — ask the user to confirm the `packages/schema/` + `src-tauri/src/manifest_schema.rs` additions for `format: "sprint" | "book"` and `BookBlueprintSchema`, then implement A1–A6.

### 2026-12-23 — Phase A Complete (A1–A6)
- **Shipped:** book schemas (TS + Rust), registry and persistence, syllabus editor in `/new`, blueprint and chapter compilers with learner context, and book navigation in all three studios. See the notes on each task above for decisions that affect later phases.
- **New files:** `src-tauri/src/books.rs`, `src-tauri/migrations/0002_books.sql`, `runtime/bookRuntime.ts`, `intake/syllabus.ts`, `layouts/BookTree.tsx`, `pages/course/{BookPlayer,BookProjectView,ChapterCompileControl}.tsx`, `pages/course/{bookNav,useBook}.ts`, `pages/course/lessonShellNodes.tsx`, `pages/new/{SyllabusStep,SyllabusEditor,CompileJobPanel}.tsx`.
- **Also fixed:** Vite now watches `courses/`, so newly compiled files appear without a restart, and the write guardrail now rejects `..` paths.
- **Not verified:** a live AI compile, and the packaged desktop app.
- **Known limits:** books are left out of static export and `.atelier` archives until E4. `compile-course/SKILL.md` has a short books section so harness commands work; E1 still owns the full skill update.
- **Verification:** `pnpm check` clean · `pnpm test:run` 82/82 · `cargo test` 40/40 · browser QA as noted in A6.
- **Next:** Phase B (task B1). Ask the user to approve the new `LessonBlockSchema` variants first, and the lazy Pyodide approach before B4. Phase D can also start now.

### 2026-12-23 — Phase B Complete (B1–B5)
- **Shipped:** `py-eval` assertion spec + `worked-example`, `exercise-set`, and `design-drill` schemas in TS (`packages/schema`) and Rust (`src-tauri/src/manifest_schema.rs`), `WorkedExampleStepper`, `ExerciseSet` (visible/hidden suites, complexity callout, gated reference diff, Tutor variation hook), zero-dep lazy CDN Pyodide Web Worker (`pyodideWorker.ts` + `pyodideClient.ts`, 3.26 kB chunk, `VITE_PYODIDE_INDEX_URL` override, timeout & hung-worker respawn), and `DesignDrill` (zero-dep recursive-descent `estimatorMath.ts`, scrubbable inputs, chained formulas with sanity bounds, architecture decision matrix).
- **New files:** `packages/ui-primitives/src/{diff.ts,estimatorMath.ts}`, `packages/ui-primitives/src/components/{WorkedExampleStepper,ExerciseSet,DesignDrill}.tsx`, `packages/player-app/src/pages/course/{WorkedExampleBlock,ExerciseSetBlock,DesignDrillBlock,pyodideWorker,pyodideClient}.ts(x)`.
- **Browser QA:** Audited `/kitchen-sink` Node `N-05` in Playwright across Light & Dark, Editorial Lab, Precision Instrument, Spatial Studio, and 390px mobile with 0 console errors; fixed Instrument formula wrapping, Spatial code+trace vertical stacking, and narrow callout wrapping.
- **Not verified:** live CDN Pyodide WASM download inside an offline test runner (covered via worker bundle check + deterministic `setPyodideExecutorForTests` Vitest tests).
- **Verification:** `pnpm check` clean · `pnpm test:run` 89/89 · `cargo test` 41/41 · `pnpm --filter @atelier/player-app build` clean.
- **Next:** Phase C (**C1** — Multi-Project Book Hub & Milestone Workspace UI) or Phase D (**D1** — Persistent Collapsible AI Book Mentor).

### 2026-12-23 — Phase C Complete (C1–C4)
- **Shipped:** Multi-Project Book Hub (`BookProjectsHub` in `CapstoneView.tsx`, `?view=projects` + toolbar `Projects (X/Y)` trigger), interactive Milestone Workspace (`ProjectWorkspaceView.tsx` split into `ProjectBriefPane` + `ProjectWorkspaceStage` across Editorial, Instrument, and Spatial), `projectWorkspaces` persistence + SQLite migration `0003_project_workspaces.sql` + Progress Backup round-trip, confined local workspace binding & non-destructive starter scaffolding (`src-tauri/src/project_workspace.rs` + `packages/player-app/src/server/projectWorkspaceBridge.ts`), strictly allowlisted streaming test runner (`pytest`, `vitest`, `cargo-test`, `go-test`, `npm-test` with zero shell interpolation and flag/metacharacter rejection), and strictly read-only 24 KB-capped `git diff` AI Milestone Audit (`run_project_milestone_audit` in `compiler.rs` + `auditMilestoneLocally` fallback in `platform/projectWorkspace.ts`).
- **New files:** `src-tauri/migrations/0003_project_workspaces.sql`, `src-tauri/src/project_workspace.rs`, `packages/player-app/src/server/projectWorkspaceBridge.ts`, `packages/player-app/src/platform/projectWorkspace.ts`, `packages/player-app/src/pages/course/ProjectWorkspaceView.tsx`.
- **Browser QA:** Audited Multi-Project Book Hub and Milestone Workspace live in Playwright against a real temporary workspace (scaffolded `npm-test` starter, streamed `npm test` output, ran read-only diff audit) across Light & Dark, Editorial Lab, Precision Instrument, Spatial Studio, and 390px mobile with 0 console errors and 0 horizontal overflow.
- **Not verified:** Packaged Tauri native folder picker dialog (`tauri-plugin-dialog`) and live Desktop AI provider audit call (covered via Rust unit tests with scripted backend and mocked IPC).
- **Verification:** `pnpm check` clean · `pnpm test:run` 92/92 · `cargo test` 49/49 · `pnpm --filter @atelier/player-app build` clean.
- **Next:** Phase D (**D1** — Persistent Collapsible AI Book Mentor + Saved Bonus Exercises).

### 2026-12-24 — Phase D Complete (D1–D5)
- **Shipped:** Persistent collapsible right-hand AI Book Mentor sidebar (`MentorSidebar.tsx`, `M` hotkey + toolbar `Mentor M` trigger across Sprint courses, Interactive Book lessons, capstones, and milestone projects), live context bridge attaching prose, `[OVR]`/`[STALE]` provenance, live simulation params, live code buffers + failing assertions, active milestone project test/audit state, and `learnerProfile` to both Desktop live AI (`compiler.rs` `run_node_tutor_turn`) and grounded offline fallback (`nodeTutor.ts`), 4 explicit pedagogical stances (`Socratic Guide`, `Explain / Analogize`, `Review My Work`, `Generate Bonus Exercise`), transparent learner-editable **Mentor Memory (`learnerProfile`)** panel, dual Rust + TS `LessonBlockSchema` validation (`validate_generated_bonus_block` / `validateBonusExerciseBlock`), interactive inline Mentor preview + **"Save to Lesson"** persisting into `savedBonusBlocks[nodeId]` (`chapterId::lessonId` for books), inline `AI PRACTICE` badge + clean remove/state reindexing in `lessonShellNodes.tsx`, Spaced Review integration (`extractRecallChallenge`), and Progress Backup JSON round-trip.
- **New files:** `packages/player-app/src/pages/course/MentorSidebar.tsx`.
- **Browser QA:** Audited in Playwright across Light & Dark, Editorial Lab, Precision Instrument, Spatial Studio, and 390px mobile with 0 console errors and 0 horizontal overflow; fixed `.al-mentor__memory` flex-shrink compression, full-height `100dvh` mobile overlay positioning, and Spatial HUD/sheet widths when Mentor is docked.
- **Not verified:** Live Desktop AI provider turn for `generate-exercise` (covered via Rust `ScriptedBackend` unit tests validating stance prompt injection and `LessonBlock` JSON validation/rejection).
- **Verification:** `pnpm check` clean · `pnpm test:run` 94/94 · `cargo test` 51/51 · `pnpm --filter @atelier/player-app build` clean.
- **Next:** Phase E (**E1** — Upgrade `.agents/skills/` for Interactive Books, flagship reference books, and Static/Archive book export).

### 2026-12-24 — Phase E Complete (E1–E4) — Interactive Book Track Finished
- **Shipped:**
  - **E1 (Skills):** Upgraded `.agents/skills/{compile-course,learning-modes,interactive-visuals,verify-course}/SKILL.md` and `.github/agents/curriculum-compiler.agent.md` with full 2-step Book Blueprint + JIT Chapter compilation rules, `worked-example` / `exercise-set` / `design-drill` authoring guidelines, inline `projects[]` specs, and static-export-safe chapter widget rules.
  - **E2 (`courses/dsa-visual-mastery/`):** 4-week flagship Algorithms & Data Structures book (compiled Ch 1 `ch-01-linear-invariants` & Ch 2 `ch-02-trees-tries-graphs`; planned Ch 3–4 for JIT), custom tokenized SVG visualizers (`SlidingWindowInvariantSim.tsx`, `DijkstraFrontierSim.tsx`), worked-example steppers, graduated TS + Python (`py-eval`) exercise sets, Trie memory `design-drill`, and 2 local-workspace 4-milestone projects (`proj-01-autocomplete-trie`, `proj-02-routing-graph-engine`).
  - **E3 (`courses/production-llm-rag/`):** 4-week flagship Production LLMs & RAG Systems book (compiled Ch 1 `ch-01-chunking-and-lexical` & Ch 2 `ch-02-hybrid-retrieval-and-eval`; planned Ch 3–4 for JIT), custom visualizers (`ChunkBoundaryOverlapSim.tsx`, `HybridRrfFusionSim.tsx`), 3 interactive capacity/cost/latency `design-drill` blocks, failure-mode fault sandboxes, TS + Python retrieval/eval drills, and 2 local-workspace 4-milestone projects (`proj-01-rag-eval-harness`, `proj-02-cited-hybrid-rag`).
  - **E4 (Static Export & `.atelier` Archives):** Extended `src-tauri/src/static_exporter.rs` and `src-tauri/src/atelier_archive.rs` (sharing `validate_chapter_semantics` from `manifest_schema.rs`) to validate, sanitize private chapter citation URIs, transpile `chapters/*/widgets/*.tsx` to `.js`, and package/import multi-chapter books cleanly. Updated `staticCatalog.ts`, `StaticAcademyHome.tsx`, `HomePage.tsx`, `ExportStaticSiteModal.tsx`, and `platform/exporter.ts` so Books appear with chapter/project metadata in Static Team Academy exports and Desktop export flows.
- **Browser QA:** Audited `/` Library and both flagship books in Playwright across Light & Dark, Editorial Lab, Precision Instrument, Spatial Studio, docked Mentor sidebar (`M`), Projects Hub (`?view=projects`), and `390px` mobile width with 0 console errors and 0 horizontal overflow.
- **Verification:** `pnpm check` clean (6 courses checked, tokenized color lint clean) · `pnpm test:run` 96/96 passing (including real execution of all TS/JSON flagship book sandboxes, exercises, and design-drill formulas; note local git GPG signing requires `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=commit.gpgsign GIT_CONFIG_VALUE_0=false` for temp-repo commit test in `courseBridge.test.ts`) · `python3` verified all 5 Python `py-eval` flagship exercises · `cargo test --manifest-path src-tauri/Cargo.toml` 53/53 passing · `pnpm --filter @atelier/player-app build` clean.
- **Status:** All phases **A–E** of the Interactive Book & Multi-Week Track plan are complete.
