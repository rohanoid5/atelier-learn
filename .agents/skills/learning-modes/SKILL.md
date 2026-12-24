---
name: learning-modes
description: Map book-grounded pedagogical frameworks (Ultralearning, Make It Stick, Peak, Dual-Coding/Explorable, Feynman Teach-Back, Bloom Mastery) into concrete interactive lesson blocks according to user modeWeights.
---

# Composable Learning Modes Rules

When authoring `ConceptNode.blocks`, distribute interactive block types proportionally to `request.modeWeights`:

- **`make-it-stick` (Brown, Roediger, McDaniel):**
  - Place a `retrieval-gate` (`timing: "pre-test"`) _before_ the primary prose explanation to induce productive failure and prime curiosity.
  - In nodes on Day 2+, add at least one `interleaved-check` mixing an earlier node's concept with the current node.
- **`explorable` (Sweller Dual-Coding & Bret Victor):**
  - Keep prose paragraphs under 90 words before coupling to a visual state model.
  - Embed `{{scrub:paramName}}` tokens directly inside prose sentences synchronized with an `interactive-widget` simulation below it.
- **`ultralearning` (Scott Young — Directness & Drill):**
  - Replace generic `foo/bar` placeholders with real table names, API payload shapes, equations, or CLI flags extracted from MCP sources.
- **`deliberate-practice` (Anders Ericsson — Peak):**
  - Include a `fault-sandbox` seeded with a subtle, realistic bug (race condition, off-by-one window, misconfigured retry backoff, flawed statistical assumption), a 3-rung `hintLadder` moving from symptom -> invariant -> fix, executable `assertions` (`json-field`, `code-pattern`, `ts-eval`, and/or `py-eval` behavioral tests), and a `referenceSolution` for post-solve diff comparison.
  - In Interactive Books (`format: "book"`), follow explanation with an `exercise-set` graduated practice bank (`warmup` -> `core` -> `edge-case` -> `interview-twist`) pairing visible tests with hidden boundary/regression tests, a `complexityHint`, and gated `referenceSolution` diffs.
- **`teach-back` (Barbara Oakley / Feynman Technique):**
  - Attach a `feynman-challenger` block at major synthesis milestones where a skeptical teammate probes undocumented edge cases.
- **`bloom-2sigma` (Benjamin Bloom):**
  - Author 3 `calibrationQuestions` at the course (or chapter) root mapped via `unlocksNodeId` to foundational DAG nodes so experienced learners auto-bypass basics.

## Interactive Book Pedagogical Blocks

Interactive Books expand the sprint palette with three domain-general blocks that map cleanly to the same learning modes (set optional `modeOrigin` to reflect the driving framework):

- **`worked-example` (`explorable` / `ultralearning` — Sweller Worked-Example Effect):**
  - Use *before* independent coding drills when introducing a new invariant, pointer movement, recurrence, or retrieval pipeline.
  - Keep each step tightly focused: highlight only the 1–3 active lines (`highlightLines`), provide short inline `annotations` for key lines, and keep `stateRows` to 2–6 concise key-value columns so mutated-cell highlights remain scannable in Instrument and Spatial docked sheets.
- **`exercise-set` (`deliberate-practice` / `ultralearning` — Graduated Transfer):**
  - Progress deliberately across difficulty tiers (`warmup`, `core`, `edge-case`, `interview-twist`) using `typescript` (`ts-eval`) or `python-pyodide` (`py-eval`, lazy-loaded Web Worker).
  - Always include at least one `hiddenTests` check on `core`+ drills to prevent hardcoded outputs, and specify `complexityHint` (time/space or latency/memory invariant) plus a 2–3 rung `hintLadder`.
  - Keep `ts-eval` starter/reference code cleanly strippable: use `export function name(arg: Type): ReturnType { ... }` and avoid generic constructor calls like `new Map<string, number>()` inside function bodies (use plain `new Map()`).
- **`design-drill` (`explorable` / `deliberate-practice` — Back-of-the-Envelope & Trade-Off Judgment):**
  - Pair an `estimator` (3–6 scrubbable `inputs[]` + chained `formulas[]` using safe arithmetic `+ - * / % ^` and `min/max/ceil/floor/round/sqrt/log2/log10/ln/pow/abs/clamp`, with `minExpected`/`maxExpected` sanity bounds) with 1–3 `decisionCards[]` where every option surfaces realistic `tradeOffs`, `failureModes`, `latencyImpact`, and `costImpact`.
  - Prefer `design-drill` for System Design, Distributed Systems, LLMs, and Production RAG lessons where architectural trade-offs and capacity budgets matter more than isolated syntax.
- **Multi-Milestone Projects (`book.json` `projects[]` — Ultralearning Directness):**
  - Design 3–5 escalating milestones per project (e.g., naive baseline -> indexed/hybrid upgrade -> eval/benchmark + fault resilience) with concrete `acceptanceChecks` and `rubric` criteria suitable for both local test runners (`pytest`, `vitest`, `cargo test`, `go test`, `npm test`) and read-only `git diff` AI Mentor audits.
