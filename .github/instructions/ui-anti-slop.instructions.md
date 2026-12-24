---
applyTo: "packages/ui-primitives/**,packages/player-app/**,courses/**/widgets/**"
---

# UI & Interactive Simulation Rules

Follow the authoritative brand & component standards in [`STYLE_GUIDE.md`](../../STYLE_GUIDE.md):

- **One Unified Theme ("Warm Archival Atelier"):** All screens and all three workshop layout modes (`editorial`, `instrument`, `spatial`) share the exact same color palette and typography tokens from `packages/player-app/src/styles/tokens.css`. Never introduce separate accent colors or font families per mode.
- **Workshop-Only Mode Switching:** Keep non-studio app routes (`/`, `/new`, `/settings`) on the unified Atelier App Shell without layout-mode overrides or mode switcher controls.
- Consume semantic CSS custom properties from `packages/player-app/src/styles/tokens.css` (`var(--surface-canvas)`, `var(--ink-primary)`, `var(--accent-interactive)`, `var(--border-hairline)`).
- Avoid arbitrary Tailwind hex values (`bg-[#...]`), decorative CSS gradients, neon glows, or default indigo/violet accents.
- Enforce `font-variant-numeric: tabular-nums` on every numeric readout, axis label, timer, and `ScrubbableNumber`.
- Verify every component adapts across `[data-design="editorial"]`, `[data-design="instrument"]`, and `[data-design="spatial"]` in both light and dark modes.
- Inside `courses/<slug>/widgets/*.tsx` and `courses/<slug>/chapters/<chapterId>/widgets/*.tsx`, compose `@atelier/ui-primitives` (`SimulationFrame`, `ScrubbableNumber`, `ParameterBar`, `ProvenancePopover`, `CodeSnippet`, `WorkedExampleStepper`, `ExerciseSet`, `DesignDrill`) rather than raw HTML inputs.
