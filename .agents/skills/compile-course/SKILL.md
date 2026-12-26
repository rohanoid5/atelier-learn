---
name: compile-course
description: Compile an interactive, time-budgeted technical course from a CourseRequest JSON using connected read-only MCP sources, staleness resolution, and custom TSX visualizers. Use when the user asks to generate, compile, or update a study topic or course.
---

# Compile Course Workflow

Follow these 5 deterministic steps whenever compiling a course into `courses/<slug>/`:

1. **Read Intake Request:** Load `courses/<slug>/request.json` (or elicit topic, time budget, prior knowledge, and mode weights if missing) and validate against `CourseRequestSchema`.
2. **Read-Only MCP Discovery & Staleness Resolution:**
   - Query configured read-only MCP tools matching `request.sources` (Context7 for library docs, Atlassian for Confluence/Jira, GitHub for code/PRs, Slack/local files).
   - Compare timestamps and authority: if a recent ticket, PR, or chat post contradicts an older specification document, mark the older citation `superseded-by-newer` and add a `tribal-override` citation with a clear `conflictNote`.
3. **Time-Budgeted DAG Planning:**
   - Decompose the topic into 4–9 atomic `ConceptNode` entries with explicit `prerequisites` and non-overlapping `(x, y)` spatial coordinates.
   - Sum `estimatedMinutes` across unpruned nodes + capstone so the total fits within `days * minutesPerDay`. Mark nice-to-have deep dives `prunedByTimeBudget: true` with a clear `pruneReason` rather than silently deleting them, so learners can optionally expand them later.
4. **Pedagogical Block & Widget Synthesis:**
   - Apply the `learning-modes` skill to match block types strictly to `request.modeWeights`.
   - Format all code cleanly across the manifest: wrap inline identifiers/expressions in backticks (`` `...` ``) and multi-line snippets in language-tagged fenced blocks (```` ```rust ... ``` ````, ```` ```java ... ``` ````, ```` ```ts ... ``` ````) across prose, `calibrationQuestions`, `retrieval-gate` prompts/options/feedback, `fault-sandbox` hints/assertions, and `teach-back-challenge` probes/rubrics.
   - Apply the `interactive-visuals` skill to author real, domain-specific interactive TSX simulations inside `courses/<slug>/widgets/` (using `<CodeSnippet>` or `tokenizeCodeLines` + `SYNTAX_TOKEN_VAR` whenever displaying code) and register them in `courses/<slug>/widgets/index.ts`. In multi-day courses, author distinct simulations for distinct mental models (avoid mounting a single widget across every node) and declare exact `paramSpecs` (`min`, `max`, `step`, `precision`, `label`) on every `interactive-widget` block so inline `{{scrub:param}}` prose tokens stay 100% synchronized with the widget's valid domain.
5. **Validation & Multi-Theme Visual QA:**
   - Run `pnpm check` until zero TypeScript or Zod schema errors remain.
   - Invoke the `verify-course` skill to inspect the rendered course in all three design languages (`editorial`, `instrument`, `spatial`).

## Interactive Books (`request.format: "book"`)

Interactive Books (`courses/<slug>/book.json` + `chapters/<chapterId>/manifest.json`) scale up to 12 weeks (`timeBudget.days <= 84`, vs. `60` for Sprints) and compile in **two separate steps**. Never compile a whole book at once, and never write `manifest.json` at the course root of a book. Authoritative schemas live in `packages/schema/src/index.ts` and `src-tauri/src/manifest_schema.rs`; see `courses/dsa-visual-mastery/`, `courses/production-llm-rag/`, and `packages/schema/fixtures/retrieval-foundations/` for valid reference examples.

### Step 1 — Draft the Book Blueprint (`courses/<slug>/book.json`)

1. Read `courses/<slug>/request.json` (`format: "book"`, `modeWeights` summing to 100) and write **only** `courses/<slug>/book.json` (`BookBlueprintSchema`), copying `request` unchanged and setting every chapter's `status` to `"planned"`.
2. **Chapter DAG Planning:**
   - Plan ~1 chapter per study week (`order: 1..N`, lowercase kebab-case `id` such as `ch-01-sliding-window`), with 3–7 `lessonOutlines` per chapter (kebab-case `id`, concise `objective`, `estimatedMinutes >= 5`).
   - Chapter `prerequisites` MUST reference only earlier chapters (`order` strictly smaller).
   - Within each chapter, the sum of `lessonOutlines[*].estimatedMinutes` MUST be `<= chapter.estimatedMinutes`.
   - Plan 1–2 high-leverage `plannedVisualizers` per chapter (distinct mental models, not one widget per lesson) and attach optional chapter-scoped read-only `chapterSources` (`confluenceSpaces`, `jiraProjects`, `slackChannels`, `githubRepos`, `localPaths`).
3. **Inline Multi-Milestone Projects (`projects[]` inside `book.json`):**
   - Projects live inline in `book.json` (never create a separate `projects/` directory).
   - Author 1–3 realistic capstone projects that unlock progressively via `unlocksAfterChapterId` (must reference an existing chapter id).
   - Set `supportsLocalWorkspace: true` when learners should bind a real folder/git repo and run allowlisted test suites (`pytest`, `vitest`, `cargo test`, `go test`, `npm test`) plus read-only `git diff` AI rubric audits.
   - Structure each project with 3–5 sequential `milestones[]`, each having a concrete `brief`, testable `acceptanceChecks[]`, and an engineering `rubric[]` covering correctness, edge cases, and complexity/observability.
4. **Time Budget Invariant:** Total `chapters[*].estimatedMinutes + projects[*].estimatedMinutes` MUST fit within `request.timeBudget.days * request.timeBudget.minutesPerDay`.
5. Stop after writing `book.json`. The learner inspects and edits the syllabus in `/new` before any chapter is compiled.

### Step 2 — Just-In-Time (JIT) Chapter Compilation (`chapters/<chapterId>/`)

1. Read the target chapter entry in `courses/<slug>/book.json` and, if present, `courses/<slug>/chapters/<chapterId>/learner-context.json`:
   - Open with a `retrieval-gate` probing its `weakSpots`.
   - Confront its `misconceptions` directly in worked examples, fault sandboxes, or design drills.
   - Respect `masteredConcepts` (accelerate basics via `calibrationQuestions`) and match `explanationDepth` (`concise`, `balanced`, or `in-depth`).
2. Run read-only MCP discovery combining `book.request.sources` + `chapter.chapterSources`, resolving staleness (`superseded-by-newer` + `tribal-override` citations with `conflictNote`).
3. Write **only** `courses/<slug>/chapters/<chapterId>/manifest.json` (`ChapterManifestSchema`, with `bookSlug` matching folder slug and `chapterId` matching folder id) and `courses/<slug>/chapters/<chapterId>/widgets/<WidgetName>.tsx` (no `widgets/index.ts` required, though allowed; every referenced `widgetComponent` MUST exist as `chapters/<chapterId>/widgets/<widgetComponent>.tsx`).
4. **Node & Block Invariants:**
   - Emit one unpruned `ConceptNode` for every planned `lessonOutlines` entry, reusing its exact `id` (never containing `::`).
   - Keep `prerequisites` intra-chapter and acyclic; restart `dayIndex` at `1` per chapter; keep active node `estimatedMinutes` sum `<= chapter.estimatedMinutes`.
   - Use the full Interactive Book block vocabulary where pedagogically appropriate:
     - `worked-example`: step-by-step synchronized code + tabular state trace (`steps[]` with `highlightLines`, optional `annotations`, `stateRows`, `callout`).
     - `exercise-set`: graduated multi-problem bank (`warmup`, `core`, `edge-case`, `interview-twist`) with `visibleTests`, `hiddenTests`, `complexityHint`, `hintLadder` (1–3 rungs), and `referenceSolution`. Use `ts-eval` (with `export function ...` and plain JS constructors inside bodies so the zero-dep TS stripper compiles cleanly) or `py-eval` (lazy in-browser Pyodide WASM worker) alongside `json-field` and `code-pattern`.
     - `design-drill`: back-of-the-envelope capacity/cost `estimator` (scrubbable `inputs[]` + chained safe arithmetic `formulas[]` with optional `minExpected`/`maxExpected` sanity bounds) and/or architecture `decisionCards[]` (`tradeOffs`, `failureModes`, `latencyImpact`, `costImpact`, `recommended`, optional `rationale`). Every `design-drill` MUST include an `estimator` or at least one `decisionCard`.
   - All blocks are automatically context-visible to the persistent AI Book Mentor (`M` hotkey), which can inspect live simulation params, code buffers, failing assertions, and generate schema-valid bonus practice blocks.
5. **Validation & Status Update:**
   - When compiling from a CLI coding harness in this repo: run `pnpm check`, update that chapter's `status` to `"ready"` in `book.json`, and verify with `verify-course` across Editorial, Instrument, and Spatial in Light & Dark modes.
   - When compiling inside the Desktop Atelier compiler (`chapters/<chapterId>/` write-confined session): skip `pnpm check`, `verify-course`, and `book.json` edits — the Desktop host validates via `serde` + `oxc` and transitions `book.json` to `"ready"` automatically.
