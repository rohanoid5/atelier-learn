# Changelog

All notable changes to **Atelier Learn** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0-beta.1] - Unreleased

### Added
- **Daily sessions:** Choose a shorter study budget, split long lessons and resume at your last reading position. The timer pauses when you leave and stops at the daily limit without locking the lesson.
- **Offline Python:** Download the core Python runtime from Settings or a Python drill before disconnecting. Extra packages are not included.
- **Guided workshops:** Choose **Guide me** for optional steps, personal reflections and ungraded recall. Predict simulation results, compare configurations and save your experiments.
- **Adaptive Mentor:** Get local, dismissible coaching after missed predictions or repeated failures. Choose whether to change your review date, try another exercise or request a practice focus in later chapters.
- **Release manager:** A repository Copilot agent checks readiness and prepares desktop releases. Staging a draft requires approval; publication remains manual.

### Changed
- **Library and setup:** Today's plan and due reviews come first. Try a short lesson without AI setup, then create a Sprint or Book with a compact form that remembers your draft.
- **Evidence-based mastery:** Manual completion advances the plan without awarding mastery. Calibration and passed assessments count toward mastery; verified delayed recall shows retention.
- **Workshop navigation:** Calibration is optional, secondary controls are grouped under **Lesson tools**, and Spatial Studio offers a searchable list on small screens.

### Fixed
- Python runtime failures no longer count as failed assertions. Editing a solution clears outdated results.
- Generated visualizations using older surface and border tokens now render correctly in light and dark themes.

### Upgrade notes
- Back up progress before installing the beta manually. Desktop migration 0004 adds lesson evidence storage. On opening older lessons, unsupported mastery credits may become manual completions, lowering mastery counts without deleting progress.
- The six new features are enabled by default in desktop beta and development, not stable or standalone static exports. Desktop MCP access remains limited to the tested Copilot and OpenCode integrations.
- macOS builds without an Apple certificate use ad-hoc signing. If macOS cannot verify a trusted download, review it in **System Settings → Privacy & Security**.

## [0.1.0-beta.3] - Tagged 2026-12-26

### Added
- **Setup guide (`/welcome`) and in-app tour:** on a fresh desktop install, walks through connecting an AI provider, adding sources, looking around a sample, and creating a first course. A provider only counts as connected after it answers a test prompt. On in dev and beta, off in stable.
- **Feature flags and a debug page (`/debug`):** per-channel defaults, a Labs section in Settings, and a debug-only page to switch variants or open an empty copy of the app without touching real data. See `docs/FEATURE_FLAGS.md`.
- **MCP sources in desktop compiles:** GitHub Copilot and OpenCode can now use the servers saved in Settings, through a proxy that hides and blocks tools that write. OpenCode compiles no longer load servers from your own OpenCode config. Claude Code and Codex are behind the `all` variant until tested. On in dev and beta, off in stable.
- **Credits page (`/credits`) and `CREDITS.md`** listing the books and research behind the learning modes, linked from the Library, New Course, and exported sites.
- **AGPL-3.0 licence** (`LICENSE`).
- **Interactive Books (Phase A):**
  - Added `format: "sprint" | "book"` to `CourseRequest` (books allow up to 84 days) and new `BookBlueprint`, `ChapterManifest`, and `MilestoneProject` contracts in `packages/schema` and Rust. Existing sprint courses are unchanged.
  - Added an **Interactive Book** format to `/new` with an editable syllabus: reorder, rename, add, or remove chapters, lessons, projects, and milestones, and attach local sources per chapter.
  - Added chapter-by-chapter compilation (`compile_book_blueprint`, `compile_book_chapter`) with the same self-healing loop as sprints. Each chapter's prompt includes mastery, weak spots, and misconceptions from earlier chapters, and the player offers to compile the next chapter at 70% mastery.
  - Added book navigation to all three studios: a contents sidebar with one lesson per page (Editorial), a chapter tree with an **Unsolved / Weak Spots** filter (Instrument), and a chapter map that opens into each chapter's lessons (Spatial).
  - Added the `book_progress` SQLite table for per-chapter calibration, learner profile, and saved bonus exercises. All three are included in progress backups.
- **Unified Interactive Book Primitives & Lazy In-Browser Python (Phase B):**
  - Added `worked-example`, `exercise-set`, and `design-drill` lesson blocks plus `py-eval` assertions across `packages/schema`, `src-tauri/src/manifest_schema.rs`, `scripts/validate-courses.ts`, and `CourseRuntimeContext`.
  - Built `WorkedExampleStepper` (synchronized syntax-highlighted code + tabular trace with mutated-cell diff highlights and keyboard stepping), `ExerciseSet` (graduated `warmup`/`core`/`edge-case`/`interview-twist` drill bank with visible + hidden tests, gated reference diffs, and Mentor variation hook), and `DesignDrill` (zero-dep recursive-descent safe arithmetic `estimatorMath.ts` + scrubbable inputs + chained formulas with sanity bounds + architecture decision matrix).
  - Added zero-dep lazy-loaded Python Pyodide WASM Web Worker (`pyodideWorker.ts` + `pyodideClient.ts`, 3.26 kB worker chunk loaded only on Python run, `VITE_PYODIDE_INDEX_URL` override, timeout & hung-worker respawn).
- **Multi-Milestone Capstone Projects & Confined Local Workspaces (Phase C):**
  - Added Multi-Project Book Hub (`?view=projects`, toolbar `Projects (X/Y)`) and interactive `ProjectWorkspaceView` adapting across Editorial, Instrument, and Spatial.
  - Added confined local workspace binding, non-destructive starter scaffolding, strictly allowlisted streaming test execution (`pytest`, `vitest`, `cargo-test`, `go-test`, `npm-test` with zero shell interpolation and flag/metacharacter injection guards), and read-only 24 KB-capped `git diff` AI milestone rubric audits (`src-tauri/src/project_workspace.rs`, `projectWorkspaceBridge.ts`, SQLite migration `0003_project_workspaces.sql`).
- **Persistent Collapsible AI Book Mentor & Saved Bonus Exercises (Phase D):**
  - Promoted the toolbar tutor drawer into a persistent collapsible right-hand AI Book Mentor (`MentorSidebar.tsx`, `M` hotkey) docking cleanly across Editorial, Instrument, Spatial, capstones, and milestone projects (`100dvh` overlay below `1080px`).
  - Added live context bridging (prose, `[OVR]`/`[STALE]` citations, sim params, live code buffers + failing assertions, active milestone state, `learnerProfile`), 4 pedagogical stances (`Socratic Guide`, `Explain / Analogize`, `Review My Work`, `Generate Bonus Exercise`), transparent learner-editable Mentor Memory (`learnerProfile`), and dual Rust + TS schema-validated **Save to Lesson** bonus exercises (`AI PRACTICE`, integrated with Spaced Review & Progress Backup JSON).
- **Flagship Reference Interactive Books, Upgraded Compiler Skills & Static/Archive Book Export (Phase E):**
  - Upgraded `.agents/skills/{compile-course,learning-modes,interactive-visuals,verify-course}/SKILL.md` and `.github/agents/curriculum-compiler.agent.md` for Interactive Books, new primitives, and inline projects.
  - Added two 4-week flagship reference Interactive Books: `courses/dsa-visual-mastery` (`SlidingWindowInvariantSim`, `DijkstraFrontierSim`, TS/Python coding drills, Autocomplete Trie & Routing Graph projects) and `courses/production-llm-rag` (`ChunkBoundaryOverlapSim`, `HybridRrfFusionSim`, 3 capacity/cost/latency `DesignDrill` blocks, RAG Eval Harness & Cited Hybrid RAG projects).
  - Extended `src-tauri/src/static_exporter.rs`, `src-tauri/src/atelier_archive.rs`, `StaticAcademyHome.tsx`, `HomePage.tsx`, and `ExportStaticSiteModal.tsx` to export, sanitize, transpile, import, and render multi-chapter Interactive Books cleanly alongside Study Sprints.
- **Real In-Browser `FaultSandbox` Execution Engine:**
  - Extended `fault-sandbox` schema (`packages/schema` and `src-tauri/src/manifest_schema.rs`) with optional, backwards-compatible `assertions` (`json-field`, `code-pattern`, `ts-eval`) and `referenceSolution`.
  - Built zero-dependency TypeScript type stripping + isolated async behavioral test runner (with shadowed browser globals and 2s timeout), dot-path JSON assertions, and comment-stripped structural checks.
  - Added line-wrap toggle (`Wrap` / `Unwrap`), sticky line gutter, and a gated **Compare Reference Fix** line-by-line diff with **Apply Reference Fix**.
  - Populated real executable assertions and reference fixes across `distributed-rate-limiting` and `bayesian-ab-testing`.
- **Active-Recall Spaced Review & Home Inbox:**
  - Upgraded the 3/7/21-day Spaced Review drawer to run inline active-recall challenges derived from node retrieval gates, calibration questions, and teach-back/sandbox rubrics.
  - Added a cross-course **"3 / 7 / 21-Day Active Recall Inbox"** and telemetry readout on Home (`/`) with `?review=<nodeId>` deep-linking.
- **Live `.mcp.json` Management & Runtime Read-Only Guardrails:**
  - Replaced `ApproveAllHandler` in the Tauri Copilot SDK compiler with `ReadOnlyMcpPermissionHandler`, blocking mutating/unrecognized MCP tools, blocking mutating external shell commands, and confining file writes to the target course directory.
  - Added `.mcp.json` CRUD + connectivity probe endpoints in both Vite dev server (`/api/mcp/servers`, `/api/mcp/probe`) and Tauri commands (`list_mcp_servers`, `save_mcp_server`, `remove_mcp_server`, `probe_mcp_server`), wired into a live **Settings → MCP Servers** manager.
- **Unified Top Chrome & Spatial Studio Architectural Workspace:**
  - Docked `DesignSystemSwitcher` into a clean 44px sticky studio bar (`--al-topbar-h`), eliminating floating collisions across Editorial, Instrument, and Spatial layouts.
  - Upgraded `CalibrationPanel` with upfront potential savings (`skip up to Xm`) and exact minutes saved after pre-mastering nodes.
  - Upgraded `SpatialLayout` with a 1:1-scale docked right-hand architectural sheet, mastery/prerequisite status DAG cards (replacing raw pixel coordinates), live DAG search & filter chips (`All`, `D1..DN`, `Pending`, `Mastered`, `OVR`), and persisted node dragging with `Reset layout`.
- **Schema-Backed Simulation `paramSpecs`, Daily Session Mode & Citation-Grounded Node Tutor:**
  - Added optional `paramSpecs` (`min`, `max`, `step`, `unit`, `label`, `precision`) to `interactive-widget` blocks and synchronized inline `{{scrub:param}}` prose tokens to exact widget bounds.
  - Added Daily Session Focus Mode (`All | D1 | D2 | ...`), an unobtrusive tabular study timer (`00:00 / 45m`), `?day=&node=` deep-linking, and a Home **"Up Next"** study continuation card.
  - Added an inline **Ask Tutor** drawer grounded in node prose, live simulation parameters, and authoritative/`tribal-override` citations (live AI via `ask_node_tutor` in Desktop Studio + deterministic grounded local index offline).
  - Upgraded static teach-back self-check with stemmed concept grading (`DETECTED` / `PARTIAL` / `MISSING`), targeted probe-linked follow-up hints, and one-click **Check detected**.
- **Source Freshness, Local Drop-In, Course Management & Team Export Presets:**
  - Added **Source Freshness & Drift Detection** (`Freshness` drawer) auditing citation ages, `[OVR]`/`[STALE]` statuses, and local file modifications since `compiledAt`, with targeted incremental node recompile commands.
  - Added local file drag-and-drop into `./local-sources/` and automatic GitHub URL → `owner/repo` normalization in `/new`.
  - Added **Edit request**, **Duplicate**, and two-click confirmed **Delete** course management actions on Home cards (Vite bridge + Tauri Desktop commands).
  - Added **GitHub Pages**, **Netlify** (`_redirects`, `_headers`), and **Internal Wiki / S3 / Nginx** deployment presets (`DEPLOY.md`) in the Rust Static Site Exporter and Export modal.
  - Added portable **Progress Backup / Restore JSON** across both Authoring Studio and exported Static Team Academies.

### Changed
- **Learning modes have plain names:** Ultralearning is now **Real-World Practice**, Make It Stick is **Active Recall**, and Bloom 2-Sigma is **Skip What You Know**. The Feynman challenger is now the **Teach-Back Challenge**.
- The saved ids changed to match: `real-world-practice`, `active-recall`, `skip-what-you-know`, and the `teach-back-challenge` block. Courses, drafts, `.atelier` archives, and progress backups that use the old ids still load.

### Fixed
- **Sample simulations in packaged apps:** the four sample courses are now included in the bundle, so their simulations load outside a source checkout.
- **Desktop release builds:** added the full app icon set, which Windows builds require, and macOS builds no longer fail when no Apple certificate is configured.
- **Tools installed with npm on Windows:** project tests, `npx` MCP servers, and npm-installed AI tools now start. The app looked for `npm` instead of `npm.cmd`.
- **Browser compile no longer claims success:** on the Vite dev server, a sprint compile now shows **Inputs staged** with the command to run, and its Library card stays a draft until `manifest.json` exists.
- **Browser drafts can be edited and resumed:** `/api/courses` returns the saved request, so draft cards get **Resume compile** and **Edit request**.
- **Settings in the browser** shows **Desktop app only** instead of reporting AI tools as not installed, and no longer pretends to save a provider.
- **Static export from `tauri dev` uses the current player:** the player template is rebuilt on every start, and debug builds read it directly instead of a stale copy.
- **Export Static Website** is available when the library only has books.
- **Milestone projects** list the created starter files the first time, and keep results when only the test runner changes.
- **Removing an MCP server** asks for confirmation.
- **`Esc` closes the Mentor** when it covers the lesson or has focus.
- Fixed the dev server not noticing newly compiled courses until it was restarted.
- Fixed the compiler write guardrail accepting paths that leave the course directory through `..`.
- Fixed narrow-viewport (`<= 1024px`) Instrument command rail overflow and wrapping badges in top bar.
- Fixed async IndexedDB/SQLite course hydration clobbering explicit `?node=<nodeId>` deep-links on initial load.
- Fixed static teach-back summary displaying `"strong synthesis!"` when rubric items were only partially covered.

## [0.1.0] - 2026-12-18

### Added
- Initial local-first **Atelier Learn** monorepo (`@atelier/schema`, `@atelier/ui-primitives`, `@atelier/player-app`, `src-tauri`).
- Three live-switchable design systems (`editorial`, `instrument`, `spatial`) with light/dark semantic tokens and anti-slop tokenized color linting (`pnpm check`).
- Six composable pedagogical modes (`ultralearning`, `make-it-stick`, `deliberate-practice`, `explorable`, `teach-back`, `bloom-2sigma`) and `.agents/skills/` curriculum compiler workflow.
- Tauri v2 Desktop Studio with SQLite persistence, OS Keychain AI provider vault, Oxc TSX-to-ESM widget compilation via `atelier://`, `.atelier` archive round-trip, and zero-Node static website export.
- Seed compiled reference courses: `distributed-rate-limiting` (`TokenBucketVsSlidingLogSim`) and `bayesian-ab-testing` (`BetaPosteriorExplorer`).
