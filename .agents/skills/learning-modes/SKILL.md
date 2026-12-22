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
  - Include a `fault-sandbox` seeded with a subtle, realistic bug (race condition, off-by-one window, misconfigured retry backoff, flawed statistical assumption), a 3-rung `hintLadder` moving from symptom -> invariant -> fix, executable `assertions` (`json-field`, `code-pattern`, and/or `ts-eval` behavioral tests), and a `referenceSolution` for post-solve diff comparison.
- **`teach-back` (Barbara Oakley / Feynman Technique):**
  - Attach a `feynman-challenger` block at major synthesis milestones where a skeptical teammate probes undocumented edge cases.
- **`bloom-2sigma` (Benjamin Bloom):**
  - Author 3 `calibrationQuestions` at the course root mapped via `unlocksNodeId` to foundational DAG nodes so experienced learners auto-bypass basics.
