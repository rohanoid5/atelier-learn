---
name: interactive-visuals
description: Author high-craft interactive React/SVG/Canvas learning simulations using @atelier/ui-primitives that adapt cleanly across Editorial Lab, Precision Instrument, and Spatial Studio themes without LLM UI clichés.
---

# Interactive Visualizer Authoring Rules

Every widget in `courses/<slug>/widgets/*.tsx` (Sprints) or `courses/<slug>/chapters/<chapterId>/widgets/*.tsx` (Interactive Books) MUST adhere to these standards:

1. **Compose Primitives Only:** Wrap simulations in `<SimulationFrame title="..." caption={caption} onReset={resetParams} controls={...}>` and render controls with `<ParameterBar>` + `<ScrubbableNumber>` from `@atelier/ui-primitives`.
2. **Formatted & Highlighted Code Inside Visualizers:** Whenever a simulation displays source code (such as class/enum definitions, ownership/lifetime traces, SQL queries, or compiler diagnostics), NEVER render raw monochrome `<pre>` or unhighlighted SVG `<text>` blocks. Instead:
   - For HTML/side-by-side code panels inside a `SimulationFrame`, compose `<CodeSnippet code={...} language="..." startLine={...} highlightLines={[...]} errorLines={[...]} annotations={{...}} compact />` from `@atelier/ui-primitives`.
   - For code embedded directly inside an SVG diagram (e.g. lifetime region brackets or pointer arrows), call `tokenizeCodeLines(code, language)` + `SYNTAX_TOKEN_VAR` from `@atelier/ui-primitives` and render syntax-colored `<tspan fill={SYNTAX_TOKEN_VAR[tok.kind]}>` elements.
   - Ensure SVG viewBox widths and text margins never clip long expressions or headers.
3. **Token-Driven SVG & Canvas (Unified Warm Archival Atelier):** Never hardcode hex colors inside SVG paths, fills, or strokes. Use CSS variables from `tokens.css` (`stroke="var(--ink-primary)"`, `fill="var(--surface-stage)"`, `fill="var(--accent-subtle)"`, `stroke="var(--accent-interactive)"`, `fill="var(--status-pass)"`, `fill="var(--provenance-conflict)"`, `fill="var(--syntax-keyword)"`) so Light/Dark and all three workshop layouts (`editorial`, `instrument`, `spatial`) stay visually unified.
4. **Tabular Precision:** Any live numeric readout inside SVG `<text>` or HTML overlays must set `style={{ fontVariantNumeric: "tabular-nums", fontFamily: "var(--font-mono)" }}` so values never jitter during 60fps scrubbing.
5. **Cause-and-Effect Immediacy:** Avoid "Submit / Recalculate" buttons on visualizers. Dragging a parameter or scrubbing a timeline must mutate the visual geometry continuously on the same frame.
6. **Synchronized `paramSpecs` & Distinct Mental Models:** Declare matching `paramSpecs` (`min`, `max`, `step`, optional `precision`/`unit`/`label`) in `manifest.json` for every `initialParams` key used by `{{scrub:...}}` prose tokens. For multi-day courses and multi-chapter books, build distinct visualizers for separate mental models rather than reusing a single widget everywhere.
7. **Layout Ergonomics & Static-Export Compatibility (Books & Sprints):**
   - Design responsive SVGs (`viewBox` + `width="100%"`, concise labels) that render cleanly inside Editorial wide breakouts (`1080px`), Instrument split panes (`~520px`), Spatial docked architectural sheets (`~560px`), and `390px` mobile viewports with zero horizontal overflow — including when the `380px` right-hand Mentor sidebar is docked open.
   - Export the widget component as a **named export matching `widgetComponent`** (matching the filename `<WidgetComponent>.tsx`). Only import `react` and `@atelier/ui-primitives` (no external npm packages or relative imports outside the widget file) so Desktop `atelier://` bundling and Static Team Academy exports (`./courses/<slug>/chapters/<chapterId>/widgets/<WidgetComponent>.js`) compile and run identically.
   - Do not re-implement a step-by-step trace table or capacity calculator inside a custom widget when the built-in `worked-example` or `design-drill` lesson block already fits the mental model; reserve custom TSX widgets for spatial/geometric intuition (sliding windows, tree/graph traversals, chunk boundary overlap, RRF fusion curves, latency waterfalls).
