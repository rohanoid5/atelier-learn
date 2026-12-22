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
