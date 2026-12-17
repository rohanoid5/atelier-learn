---
name: verify-course
description: Visually inspect and test compiled courses in a real browser across Editorial Lab, Precision Instrument, and Spatial Studio themes to catch runtime errors, layout clipping, or contrast bugs.
---

# Visual & Interactive QA Checklist

1. Ensure `pnpm check` passes cleanly.
2. Start or attach to `http://localhost:5173` using the built-in browser subagent (Antigravity) or Playwright MCP (Claude Code / Codex).
3. Open the compiled course and cycle the top-right **Design Language Switcher** through all 3 modes:
   - `?design=editorial`: Verify `680px` serif reading rhythm, wide frameless simulation stage breakout, and right-margin provenance notes (collapsing gracefully below `1200px`).
   - `?design=instrument`: Verify collapsible left command rail, `J`/`K` keyboard step navigation, `Cmd+K` palette, and zero horizontal overflow in split workbench mode.
   - `?design=spatial`: Verify pan/zoom on the dot-grid Concept DAG canvas and click-to-expand inline node sheets.
4. Toggle Dark/Light mode on each design direction and drag at least one `ScrubbableNumber` and run one `FaultSandbox` assertion check while asserting zero console errors.
