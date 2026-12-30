# Atelier Learn — Brand & Design Style Guide

**Status:** Authoritative · **Applies to:** All UI primitives (`packages/ui-primitives`), Player & App Shell (`packages/player-app`), and generated Course Widgets (`courses/**/widgets/**`).

Every future contributor and coding agent extending Atelier Learn **must** follow this guide so the platform feels like one cohesive, unmistakable instrument rather than a collection of disconnected screens.

---

## 1. Brand Identity & Design Ethos

**Name:** Atelier Learn  
**Visual Metaphor:** *The Warm Archival Atelier* — an engineer’s drafting table meets a finely typeset technical press (inspired by Stripe Press, Bret Victor’s Explorable Explanations, and tactile studio instruments).

### Core Principles
1. **One Theme, Multiple Ergonomics:** The entire platform—Library, Onboarding/Intake, Settings, and all three Workshop modes (**Editorial**, **Instrument**, **Spatial**)—uses **one unified color palette and one typography system**. Switching layout modes inside a workshop rearranges *space and interaction*, never color or font identity, keeping cognitive load near zero.
2. **Prose Over Chrome:** Never trap explanatory prose inside nested bordered cards. Let generous margins, crisp `1px` hairlines, and typographic hierarchy carry structure.
3. **Tactile Precision:** Numbers, sliders, timers, scores, axis ticks, and code gutters must feel calibrated (`font-variant-numeric: tabular-nums`, monospace labels, instant 60fps direct manipulation).
4. **Honest Provenance:** Citations, staleness warnings (`[STALE]`), and tribal overrides (`[OVR]`) are first-class visual citizens, never buried in footnotes.

---

## 2. Logo & Brand Mark Direction

Atelier Learn uses a geometric **Drafting `A` Monogram** paired with the `Newsreader` wordmark.

- **Mark Anatomy:** A rounded square (`rx="5"` on a `24×24` grid) filled with `--ink-primary`, containing a crisp geometric `A` in `--surface-canvas` crowned by a subtle **Atelier Vermilion** (`--accent-interactive`) drafting apex dot (`r="1.3"`).
- **Wordmark Lockup:** `Atelier Learn` in `Newsreader` Medium (`500`), `-0.01em` tracking, horizontally aligned with `0.45rem` gap from the `20×20` mark.
- **Usage Rules:**
  - Always derive mark fills from semantic CSS custom properties (`var(--ink-primary)`, `var(--surface-canvas)`, `var(--accent-interactive)`) so it adapts automatically between Light and Dark modes.
  - Maintain clearspace equal to at least half the mark height (`10px`) around the lockup.
  - Never add drop shadows, neon glows, gradients, or extra decorative badges to the logo.
  - For future native desktop/favicon assets (`src-tauri/icons/`, `index.html`), anchor the icon background to Carbon `#191918`, monogram to Paper `#FAF8F5`, and apex accent to Vermilion `#D94E28`.

---

## 3. Unified Color System (`tokens.css`)

All colors **must** be consumed via semantic CSS custom properties defined in [`packages/player-app/src/styles/tokens.css`](./packages/player-app/src/styles/tokens.css). Hardcoded hex values or arbitrary Tailwind hex classes (`bg-[#...]`, `text-[#...]`) are forbidden and fail `pnpm check`.

For new widgets use `--surface-elevated`, `--border-hairline` and `--font-ui`. The player also resolves `--surface-card`, `--surface-raised`, `--border-subtle` and `--font-sans` for existing generated widgets.

### Surface & Ink Tokens

| Token | Light ("Warm Paper") | Dark ("Obsidian") | Usage |
|---|---|---|---|
| `--surface-canvas` | `#FAF8F5` | `#141413` | Primary page & reading background |
| `--surface-elevated` | `#F3EFEA` | `#1C1C1A` | Top bar, command rails, drawers, cards, popovers |
| `--surface-stage` | `#F4F1EC` | `#191917` | Simulation stages, split panes, secondary panels |
| `--ink-primary` | `#191918` | `#ECE9E2` | Headings, body prose, primary controls |
| `--ink-secondary` | `#575551` | `#A6A29A` | Subtitles, metadata, inactive nav labels |
| `--ink-muted` | `#8A8680` | `#6E6B65` | Kickers, line numbers, timestamps, hints |

### Brand Accent, Provenance & Semantic Status

| Token | Light | Dark | Usage |
|---|---|---|---|
| `--accent-interactive` | `#D94E28` *(Atelier Vermilion)* | `#EB6841` *(Luminous Vermilion)* | Primary CTAs, active nav/mode pill, focus rings, scrub handles, active DAG edges |
| `--accent-subtle` | `rgba(217, 78, 40, 0.10)` | `rgba(235, 104, 65, 0.14)` | Active nav pill tint, inline scrub chip fill, selection tint |
| `--provenance-conflict` | `#B45309` | `#F59E0B` | `[OVR]` tribal overrides, `[STALE]` superseded specs, hint ladder accents |
| `--provenance-bg` | `#FEF3C7` | `rgba(245, 158, 11, 0.12)` | Conflict note banners, override chip background |
| `--status-pass` | `#15803D` | `#4ADE80` | Passed assertions, mastered badges, ready MCP probes, positive diffs |
| `--status-fail` | `#B91C1C` | `#F87171` | Failed assertions, validation errors, unreachable probes, destructive actions |
| `--border-hairline` | `rgba(25, 25, 24, 0.10)` | `rgba(236, 233, 226, 0.10)` | Default structural dividers, card & table borders |
| `--border-strong` | `rgba(25, 25, 24, 0.22)` | `rgba(236, 233, 226, 0.22)` | Inputs, interactive buttons, elevated modals & drawers |
| `--canvas-dot` | `rgba(25, 25, 24, 0.15)` | `rgba(236, 233, 226, 0.14)` | Spatial Studio drafting canvas dot grid |

### Syntax Highlighting Tokens (`--syntax-*`)
Code blocks (`CodeSnippet`), `FaultSandbox` editors, and SVG code diagrams must consume `--syntax-surface`, `--syntax-header-bg`, `--syntax-keyword`, `--syntax-type`, `--syntax-string`, `--syntax-number`, `--syntax-function`, `--syntax-comment`, `--syntax-property`, `--syntax-operator`, `--syntax-line-active`, `--syntax-line-highlight`, and `--syntax-line-error` via `SYNTAX_TOKEN_VAR` from `@atelier/ui-primitives`.

---

## 4. Typography System

| Role | Token | Font Family | Usage |
|---|---|---|---|
| **Display & Headings** | `--font-display` / `--font-heading` | `"Newsreader", Georgia, serif` | Page titles, course/lesson headings, brand wordmark, italic step indices (`01`, `02`) |
| **Long-Form Prose** | `--font-body` | `"Newsreader", Georgia, serif` | Lesson explanations, retrieval prompts, quotes, capstone briefs |
| **Interface & Controls** | `--font-ui` | `"Instrument Sans", "Inter", system-ui, sans-serif` | Navigation, buttons, form labels, cards, drawers, tables |
| **Code & Telemetry** | `--font-mono` | `"JetBrains Mono", ui-monospace, monospace` | Code editors/snippets, kickers, hotkeys (`⌘K`), badges, timers, scrub readouts |

### Typographic Rules
- **Tabular Numerals Everywhere:** Apply `font-variant-numeric: var(--tabular, tabular-nums)` to every numeric readout, progress bar percentage, timer, countdown, slider, SVG axis tick, and line number.
- **Readable Measures:** Keep long-form prose between `620px` and `680px` (`--prose-measure`). Never stretch paragraphs edge-to-edge on ultrawide monitors.
- **Kickers & Eyebrows:** Uppercase `--font-mono`, `0.66rem–0.72rem`, `0.06em–0.08em` letter-spacing, weight `600`, colored `--accent-interactive` or `--ink-muted`.

---

## 5. Application Shell vs. Workshop Modes

Atelier Learn enforces a strict boundary between **App Management Screens** and **Learning Workshops**:

### A. Unified Non-Studio App Shell (`/`, `/welcome`, `/new`, `/settings`, Static Academy)
- **Single Consistent UI:** Library, Course Creation/Onboarding, and Settings **never** change layout when a user switches workshop modes inside a course.
- **Top Bar (`--al-topbar-h: 44px`, sticky):**
  - Left: Atelier Monogram + `Atelier Learn` wordmark → divider → primary navigation (`Library`, `New Course`, `Settings`).
  - Right: `D Light / Dark` theme toggle **only**.
  - **No** `Editorial / Instrument / Spatial` mode controls and **no** `1`/`2`/`3` hotkeys on non-studio routes.
- **Page Anatomy:** Centered container (`max-width: 1120px` for Library, `1440px` 2-column step-rail + form for Intake, `820px` for Settings), generous vertical rhythm (`2rem` top padding), hairline-bordered sections, uppercase mono kickers, and `Newsreader` page titles.

### B. Workshop Routes (`/course/:slug`, `/kitchen-sink`)
- **Top Bar:** Atelier Monogram + `Atelier Learn / <Active Mode>` on the left; **Workshop Layout Switcher** (`1 Editorial | 2 Instrument | 3 Spatial`), quiet `Pros/Cons` guide popover, and `D Light / Dark` toggle on the right.
- **Layout-Only Differences Across the 3 Workshop Modes:**

| Mode | `--radius-sm / md` | `--shadow-sheet` | `--body-size / leading` | Architectural Ergonomics |
|---|---|---|---|---|
| **Editorial Lab** (`editorial`) | `4px / 6px` | `none` | `1.125rem / 1.72` | `680px` reading column, `1080px` frameless stage breakouts, right-margin provenance sidenotes |
| **Precision Instrument** (`instrument`) | `3px / 5px` | Subtle `1px` depth | `0.96875rem / 1.62` | Collapsible `240px` command rail, 2-pane split workbench (`Prose` \| `Stage`), `J`/`K` + `Cmd+K` |
| **Spatial Studio** (`spatial`) | `5px / 8px` | Architectural sheet shadow | `1rem / 1.65` | Pan/zoom dot-grid DAG canvas, mastery/prereq node cards, filter chips, 1:1 docked right-hand sheet |

---

## 6. Component & Simulation Craft Rules

1. **Compose `@atelier/ui-primitives`:** All course widgets (`courses/<slug>/widgets/*.tsx` and `courses/<slug>/chapters/<chapterId>/widgets/*.tsx`) and new lesson blocks must compose `SimulationFrame`, `ParameterBar`, `ScrubbableNumber`, `ProvenancePopover`, `RetrievalGate`, `FaultSandbox`, `CodeSnippet`, `WorkedExampleStepper`, `ExerciseSet`, and `DesignDrill`.
2. **Inline Scrubs Stay Synchronized:** Always declare `paramSpecs` (`min`, `max`, `step`, `precision`, `label`) on `interactive-widget` blocks so inline `{{scrub:param}}` prose controls share exact widget domain bounds.
3. **Tokenized SVG & Canvas:** Every SVG stroke, fill, gridline, and label inside a visualizer must reference CSS custom properties (`var(--ink-primary)`, `var(--accent-interactive)`, `var(--surface-stage)`, `var(--syntax-*)`). Never hardcode colors.
4. **Syntax-Highlighted Code Everywhere:** Never render raw unhighlighted `<pre>` or monochrome SVG code `<text>`. Use `<CodeSnippet>` or `tokenizeCodeLines` + `SYNTAX_TOKEN_VAR`.
5. **Motion & Responsiveness:** Use `--transition-fast` (`120ms cubic-bezier(0.2, 0, 0, 1)`) for hover/active feedback. Direct-manipulation scrubbing must update geometry synchronously on the same frame with zero "Recalculate" button.
6. **Keyboard & Accessibility:**
   - Never fire global hotkeys (`1`, `2`, `3`, `D`, `M`, `J`, `K`, `[`) when focus is inside an `<input>`, `<textarea>`, `<select>`, or `contentEditable` element (`isEditableTarget`).
   - Every interactive control requires a visible `:focus-visible` ring (`2px solid var(--accent-interactive)`), proper `aria-label` / `aria-pressed` / `aria-expanded`, and sufficient contrast in both Light and Dark modes.

---

## 7. Anti-Slop Checklist (Mandatory Pre-Ship Audit)

Before merging any UI change or compiled course, verify:
- [ ] **Zero decorative gradients, neon glows, glassmorphism blurs, or indigo/violet defaults.**
- [ ] **Zero hardcoded hex colors** outside `packages/player-app/src/styles/tokens.css` (enforced by `pnpm check`).
- [ ] **Zero generic icon clutter** (do not put a Lucide/emoji icon next to every heading or card title).
- [ ] **Zero prose-in-cards:** Explanatory paragraphs sit directly on `--surface-canvas` / reading columns, not inside stacked rounded boxes.
- [ ] **Zero top-chrome collisions:** Sticky toolbars respect `--al-topbar-h` and never overlap rails, cards, or scroll targets.
- [ ] **Tabular numbers verified** on all readouts, timers, progress counters, and axes.
- [ ] **Verified across Light + Dark** and across **App Shell (`/`, `/new`, `/settings`) + all 3 Workshop modes (`editorial`, `instrument`, `spatial`)**.
