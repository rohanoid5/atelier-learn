---
name: verify-course
description: Visually inspect and test compiled courses in a real browser across Editorial Lab, Precision Instrument, and Spatial Studio themes to catch runtime errors, layout clipping, or contrast bugs.
---

# Visual & Interactive QA Checklist

1. Ensure `pnpm check` passes cleanly.
2. Start or attach to `http://localhost:5173` using the built-in browser subagent (Antigravity) or Playwright MCP (Claude Code / Codex).
3. Open the compiled course (or Interactive Book) and cycle the top-right **Workshop Layout Switcher** through all 3 modes:
   - `?design=editorial`: Verify `680px` serif reading rhythm, wide frameless simulation stage breakout, right-margin provenance notes (collapsing gracefully below `1200px`), and for Books, the collapsible Book TOC + single-lesson pagination.
   - `?design=instrument`: Verify collapsible left command rail (or Chapter -> Lesson tree for Books), `J`/`K` keyboard step navigation, `Cmd+K` palette, and zero horizontal overflow in split workbench mode.
   - `?design=spatial`: Verify pan/zoom on the dot-grid Concept DAG canvas (and Macro Book DAG -> Chapter Lesson DAG breadcrumb zoom for Books) and click-to-expand docked architectural sheets.
4. Toggle Dark/Light mode on each design direction, test interactive blocks (`ScrubbableNumber`, `WorkedExampleStepper`, `ExerciseSet` visible/hidden checks, `DesignDrill` estimator/decisions, `FaultSandbox`), toggle the `M` Mentor sidebar, and confirm zero console errors and zero horizontal overflow (including at `390px` mobile width).
