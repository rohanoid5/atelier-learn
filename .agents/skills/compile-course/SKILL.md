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
   - Format all code cleanly across the manifest: wrap inline identifiers/expressions in backticks (`` `...` ``) and multi-line snippets in language-tagged fenced blocks (```` ```rust ... ``` ````, ```` ```java ... ``` ````, ```` ```ts ... ``` ````) across prose, `calibrationQuestions`, `retrieval-gate` prompts/options/feedback, `fault-sandbox` hints/assertions, and `feynman-challenger` probes/rubrics.
   - Apply the `interactive-visuals` skill to author real, domain-specific interactive TSX simulations inside `courses/<slug>/widgets/` (using `<CodeSnippet>` or `tokenizeCodeLines` + `SYNTAX_TOKEN_VAR` whenever displaying code) and register them in `courses/<slug>/widgets/index.ts`. In multi-day courses, author distinct simulations for distinct mental models (avoid mounting a single widget across every node) and declare exact `paramSpecs` (`min`, `max`, `step`, `precision`, `label`) on every `interactive-widget` block so inline `{{scrub:param}}` prose tokens stay 100% synchronized with the widget's valid domain.
5. **Validation & Multi-Theme Visual QA:**
   - Run `pnpm check` until zero TypeScript or Zod schema errors remain.
   - Invoke the `verify-course` skill to inspect the rendered course in all three design languages (`editorial`, `instrument`, `spatial`).

## Interactive Books (`request.format: "book"`)

Books compile in two separate steps. Never compile a whole book at once, and never write `manifest.json` at the course root of a book. Schemas live in `packages/schema/src/index.ts`; `packages/schema/fixtures/retrieval-foundations/` is a complete valid example.

**Draft the syllabus** (when asked to draft `courses/<slug>/book.json`):

1. Read `request.json` and write only `book.json` (`BookBlueprintSchema`), with every chapter `status: "planned"`. Copy the request unchanged.
2. Plan about one chapter per study week, 3–7 lessons per chapter, and 3–5 milestones per project. Chapters plus projects must fit within `days * minutesPerDay`.
3. Stop there. The learner edits the outline before any chapter is compiled.

**Compile one chapter** (when asked to compile chapter `<chapterId>` of `book.json`):

1. Read that chapter's outline and, if present, `chapters/<chapterId>/learner-context.json`. Open with retrieval on its `weakSpots`, confront its `misconceptions`, skip its `masteredConcepts`, and match its `explanationDepth`.
2. Follow steps 2 and 4 above, writing only `chapters/<chapterId>/manifest.json` (`ChapterManifestSchema`) and `chapters/<chapterId>/widgets/*.tsx` (scoped to `plannedVisualizers` rather than one widget per lesson). Add `chapterSources` to the book's sources.
3. Create one unpruned node per lesson outline, reusing its `id` exactly. Prerequisites stay within the chapter, `dayIndex` restarts at 1, and node ids never contain `::`.
4. When compiling from a CLI coding harness in this repo, run `pnpm check` and set the chapter's `status` to `"ready"` in `book.json`. When compiling inside the Desktop Atelier compiler (`chapters/<chapterId>/`), skip `pnpm check`, `verify-course`, and `book.json` edits—the Desktop host validates with `serde` + `oxc` and updates `book.json` automatically.
