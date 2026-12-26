# 13. Glossary

Every word the app uses, what it means, and what it is connected to.

- [Courses and how they are made](#courses-and-how-they-are-made)
- [Sources](#sources)
- [Learning](#learning)
- [Things inside a lesson](#things-inside-a-lesson)
- [Progress](#progress)
- [Layouts and screens](#layouts-and-screens)
- [Projects](#projects)
- [Sharing and technical words](#sharing-and-technical-words)

## Courses and how they are made

| Term | Meaning | Connected to |
|---|---|---|
| **Course** | Anything you study here. Either a sprint or a book | Library, slug |
| **Study Sprint** | A short course: 4–9 lessons, up to 60 days, ends with a capstone | Capstone, days, `manifest.json` |
| **Interactive Book** | A long course: chapters and projects, up to 12 weeks | Syllabus, chapter, projects |
| **Request** | The form you filled in, saved as a file | Compiler; `request.json` |
| **Draft** | A request with no course yet | Library cards |
| **Slug** | The short name used for the folder and the web address, such as `distributed-rate-limiting` | `courses/<slug>/` |
| **Compile** | Turning the request into a course | Curriculum compiler, phases |
| **Curriculum compiler** | The AI that writes the course. A coding agent (browser) or the app's own (desktop) | AI provider, request, sources |
| **Coding agent / harness** | An AI tool you use for code, such as Copilot, Claude Code or Codex | Compile command |
| **Compile command** | The `@curriculum-compiler …` line you paste into your coding agent | Browser version |
| **Inputs staged** | Everything is saved and waiting for your coding agent. Nothing is built yet | Browser version |
| **Phases** | Discover, Reconcile, DAG, Widgets, Validate, Done | Compile panel |
| **Self-healing** | The app sends mistakes back to the AI to fix, up to 3 times | Validate phase |
| **Manifest** | The finished course or chapter, as a file | `manifest.json` |
| **Syllabus / Blueprint** | The outline of a book | `book.json`, chapters, projects |
| **Chapter** | A part of a book with its own lessons and calibration | Planned, just-in-time |
| **Planned** | A chapter that is only an outline so far | Compile Chapter |
| **Just-in-time (JIT)** | Building a chapter when you get to it, not before | Learner context, 70% offer |
| **Learner context** | The summary of how you did, given to the compiler for the next chapter | Mastery, weak spots, Memory |
| **Time budget** | Days × minutes per day | Optional lessons, timer, Up Next |
| **Outcome goal** | What you want to be able to do afterwards | Request, search in the Library |
| **Prior knowledge** | How much you know already: novice, intermediate, senior-adjacent | Request |

## Sources

| Term | Meaning | Connected to |
|---|---|---|
| **Source** | Something the compiler reads: a doc, ticket, repo, message or file | Sources in New Course |
| **MCP server** | A connection that lets the AI read another tool | Settings, `.mcp.json` |
| **Context7** | A service with current documentation for code libraries | Sources in New Course |
| **Local paths / `local-sources`** | Files on your machine. Dropped files are copied into `local-sources/` | Drop zone, freshness |
| **Read-only** | The compiler can look but not change | Settings |
| **Citation / Provenance** | Where a claim comes from | Chips, margin notes, Mentor |
| **Authoritative** | A trusted source | Citation |
| **`[STALE]` / Superseded** | Replaced by something newer | Override, freshness |
| **`[OVR]` / Tribal override** | Newer team knowledge that beats the official doc. "Tribal" as in "the team just knows this" | Stale, OVR filter, Mentor |
| **Conflict note** | One line saying what disagreed and who won | Override |
| **Freshness / Drift** | Whether the sources are getting old or your files have changed | Aging, re-sync |
| **Aging** | A source older than 180 days | Freshness |
| **Re-sync** | Rebuilding only the lessons whose sources drifted | Freshness, compile command |

## Learning

| Term | Meaning | Connected to |
|---|---|---|
| **Learning mode** | One of six ways of teaching | Lesson blocks |
| **Mode mix / weights** | How much of each mode, adding up to 100% | Request, layout recommendation |
| **Preset** | A ready-made mix | Library, New Course |
| **Real-World Practice** | Practise the real thing | Real names and commands in lessons |
| **Active Recall** | Remember before you are told | Recall questions, spaced review |
| **Deliberate Practice** | Work on the hard bit with feedback | Fault sandboxes, exercises |
| **Explorable** | Learn by changing numbers | Simulations, scrub numbers |
| **Teach-Back** | Learn by explaining | Teach-back block |
| **Skip What You Know** | Skip what you know | Calibration, pre-mastered |

## Things inside a lesson

| Term | Meaning | Connected to |
|---|---|---|
| **Node / Concept node / Module** | A lesson. The app uses these words for the same thing | Everything |
| **Block** | One piece of a lesson | [Lesson blocks](07-lesson-blocks.md) |
| **Retrieval gate / Recall question** | A question with a reason for each wrong answer | Mastery, spaced review |
| **Pre-test** | A question before the reading | Active Recall |
| **Interleaved check** | A question that mixes in earlier lessons | Active Recall, reviews |
| **Simulation / Widget / Visualizer** | An interactive picture made for this lesson | Scrub numbers, Mentor |
| **Scrub number** | A number you can drag. Linked to the simulation | Simulation, estimator |
| **Worked example** | A solution, step by step, with the values at each step | – |
| **State trace** | The table of values in a worked example | Worked example |
| **Fault sandbox** | Broken code or config to fix | Assertions, hint ladder |
| **Assertion** | One automatic check: pass or fail | Sandbox, exercises, Mentor |
| **Invariant** | A rule that must always hold, such as "never let more than 10 through" | Hint 2, lessons |
| **Hint ladder** | Up to three hints, from vague to specific | Reference fix |
| **Reference fix / solution** | A known good answer, shown next to yours | Unlocks after passing or all hints |
| **Exercise set / Exercise bank** | Several problems: Warmup, Core, Edge Case, Interview Twist | Hidden tests |
| **Hidden tests** | Extra tests you do not see up front | Exercise set, mastery |
| **Design drill** | Rough maths plus a decision | Estimator, decision card |
| **Estimator / Sanity bound** | Inputs and formulas, and whether the result is sensible | Design drill |
| **Decision card** | A choice, with what each option costs | Design drill, mastery |
| **Probe** | A follow-up question in teach-back | Teach-back |
| **Rubric** | A list of what a good answer has | Teach-back, capstone, projects |
| **AI Practice** | An exercise from the Mentor that you saved | Mentor, spaced review, backup |
| **Pyodide** | What lets Python run inside the browser | Python exercises |

## Progress

| Term | Meaning | Connected to |
|---|---|---|
| **Mastery** | Whether you have done what counts in a lesson | [The rules](10-progress-and-reviews.md#mastery) |
| **Pre-mastered** | Mastered through calibration | Calibration |
| **Calibration** | The quiz at the start. ("Calibrated" on a question just means you got it right) | Pre-mastered, minutes saved |
| **Prerequisite** | A lesson or chapter to do first. Advice only | Prerequisite Map, Spatial |
| **DAG** | The map of what depends on what. Short for "directed acyclic graph": arrows that never go in a circle | Prerequisite Map, Spatial |
| **Root node / Foundational** | A lesson with no prerequisites | DAG |
| **Optional / Pruned** | A lesson that did not fit your time. Still there if you want it | Time budget, toolbar tick box |
| **Day filter** | Show only one day | Up Next, timer |
| **Spaced review** | A check after 3, 7 and 21 days | Mastery, Recall Inbox |
| **Stage** | How far along those three checks you are, 0 to 3 | Spaced review |
| **Reinforce** | "I forgot." Back to 3 days | Weak spots |
| **Graduated** | All checks done | Spaced review |
| **Weak spot** | A lesson you struggled with | Book contents filter, learner context |
| **Capstone** | The final task of a sprint | Rubric |
| **Up Next** | The next lesson, chosen for you | Library |
| **Active Recall Inbox** | Reviews from all courses | Library |
| **Progress backup** | A file with everything you did | Library |

## Layouts and screens

| Term | Meaning | Connected to |
|---|---|---|
| **Studio** | Used for two things: a layout ("Choose your studio") and a course you can open ("Open studio") | Top bar, Library |
| **Editorial Lab** | Reading layout | Margin notes |
| **Precision Instrument** | Split layout for practice | Rail, ⌘K, J/K |
| **Spatial Studio** | Map layout | DAG, sheet |
| **Stage** | The area where simulations and code sit. (Also the review step; see Progress) | Instrument layout |
| **Rail** | The list on the left in Instrument | `[` key |
| **Palette** | The ⌘K jump box | Instrument layout |
| **Sheet** | The panel with the lesson in Spatial | Spatial Studio |
| **Fit DAG** | Zoom so the whole map fits | Spatial Studio |
| **Auto-adapt** | The app suggests a better layout for what you are doing | Pros/Cons |
| **Mentor** | The AI helper | Stance, Memory |
| **Stance** | How the Mentor should help | Mentor |
| **Memory / Learner profile** | What the Mentor knows about you | Mentor, learner context |

## Projects

| Term | Meaning | Connected to |
|---|---|---|
| **Project** | Something you build, in a book | Chapter that unlocks it |
| **Milestone** | One step of a project | Tests, review |
| **Acceptance checks / Done when** | What must be true for a milestone to be finished | Milestone |
| **Workspace** | The folder you linked | Test runner, review |
| **Bind / Link** | Connect a folder to a project | Workspace |
| **Scaffold** | Create starter files | Test runner |
| **Test runner** | The tool that runs your tests | Vitest, Pytest, Cargo, Go, npm |
| **Allowlisted** | On the list of things the app may run. Nothing else runs | Test runner |
| **Diff** | What you changed | Review |
| **Audit / Milestone review** | Checking your changes against the rubric | Rubric, AI provider |

## Sharing and technical words

| Term | Meaning | Connected to |
|---|---|---|
| **AI provider** | The AI the desktop app uses | Settings |
| **BYOK** | Bring your own key: use your own API key | AI provider |
| **Keychain** | Where your system keeps passwords | AI provider |
| **Tauri** | What the desktop app is built with | Desktop version |
| **`.atelier` file** | A course in one file | Import, export |
| **Static website / Academy** | Courses published as a website | Export |
| **Kitchen sink** | A page that shows every building block | For people making widgets |
