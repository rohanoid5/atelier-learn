---
name: interactive-visuals
description: Author high-craft interactive React/SVG/Canvas learning simulations using @atelier/ui-primitives that adapt cleanly across Editorial Lab, Precision Instrument, and Spatial Studio themes without LLM UI clichés.
---

# Interactive Visualizer Authoring Rules

Every widget in `courses/<slug>/widgets/*.tsx` MUST adhere to these standards:

1. **Compose Primitives Only:** Wrap simulations in `<SimulationFrame title="..." subtitle="..." onReset={...}>` and render controls with `<ParameterBar>` + `<ScrubbableNumber>` from `@atelier/ui-primitives`.
2. **Formatted & Highlighted Code Inside Visualizers:** Whenever a simulation displays source code (such as class/enum definitions, ownership/lifetime traces, SQL queries, or compiler diagnostics), NEVER render raw monochrome `<pre>` or unhighlighted SVG `<text>` blocks. Instead:
   - For HTML/side-by-side code panels inside a `SimulationFrame`, compose `<CodeSnippet code={...} language="..." startLine={...} highlightLines={[...]} errorLines={[...]} annotations={{...}} compact />` from `@atelier/ui-primitives`.
   - For code embedded directly inside an SVG diagram (e.g. lifetime region brackets or pointer arrows), call `tokenizeCodeLines(code, language)` + `SYNTAX_TOKEN_VAR` from `@atelier/ui-primitives` and render syntax-colored `<tspan fill={SYNTAX_TOKEN_VAR[tok.kind]}>` elements.
   - Ensure SVG viewBox widths and text margins never clip long expressions or headers.
3. **Token-Driven SVG & Canvas:** Never hardcode hex colors inside SVG paths or strokes. Use CSS variables (`stroke="var(--ink-primary)"`, `fill="var(--accent-subtle)"`, `stroke="var(--accent-interactive)"`, `fill="var(--syntax-keyword)"`) so switching between `editorial`, `instrument`, and `spatial` (and light/dark modes) restyles the graphic instantaneously.
4. **Tabular Precision:** Any live numeric readout inside SVG `<text>` or HTML overlays must set `style={{ fontVariantNumeric: "tabular-nums", fontFamily: "var(--font-mono)" }}` so values never jitter during 60fps scrubbing.
5. **Cause-and-Effect Immediacy:** Avoid "Submit / Recalculate" buttons on visualizers. Dragging a parameter or scrubbing a timeline must mutate the visual geometry continuously on the same frame.
6. **Synchronized `paramSpecs` & Distinct Mental Models:** Declare matching `paramSpecs` (`min`, `max`, `step`, optional `precision`/`unit`/`label`) in `manifest.json` for every `initialParams` key used by `{{scrub:...}}` prose tokens. For multi-day courses, build distinct visualizers for separate mental models rather than reusing a single widget everywhere.
