---
applyTo: "packages/ui-primitives/**,packages/player-app/**,courses/**/widgets/**"
---

# UI & Interactive Simulation Rules

- Consume semantic CSS custom properties from `packages/player-app/src/styles/tokens.css` (`var(--surface-canvas)`, `var(--ink-primary)`, `var(--accent-interactive)`, `var(--border-hairline)`).
- Avoid arbitrary Tailwind hex values (`bg-[#...]`), decorative CSS gradients, neon glows, or default indigo/violet accents.
- Enforce `font-variant-numeric: tabular-nums` on every numeric readout, axis label, timer, and `ScrubbableNumber`.
- Verify every component adapts across `[data-design="editorial"]`, `[data-design="instrument"]`, and `[data-design="spatial"]` in both light and dark modes.
- Inside `courses/<slug>/widgets/*.tsx`, compose `@atelier/ui-primitives` (`SimulationFrame`, `ScrubbableNumber`, `ParameterBar`, `ProvenancePopover`) rather than raw HTML inputs.
