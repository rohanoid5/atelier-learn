# 04. New Course

This page writes a *request*: a small file that says what you want to learn and how. The compiler turns it into a course.

In compact setup (the default in development and desktop beta), enter your topic, choose an outcome, set your study time and pick your sources. Keep **Study Sprint** for a short course or choose **Interactive Book** to plan chapters. Expand **Repositories, files, docs & tickets** to add your own material.

Atelier suggests a learning mix from the outcome and a layout from your mix and sources. **Advanced options** lets you change the slug, prior knowledge, mix and layout, compare previews and inspect the Sprint request. Manual choices take precedence over later suggestions. **New Course** restores the last form on this device. Use **Reset form** for a fresh start. This does not delete an existing syllabus.

![The New Course page](images/new-overview.png)

*The New Course page.*

| # | What | What it does |
|---|---|---|
| 1 | **Step list** | Jumps to each section. It is one long page, so you can fill it in any order. |
| 2 | **Live summary** | Total study time, chosen layout and learning mix. Updates as you type. |
| 3 | **What this page does** | It writes a `request.json` file. Nothing is read from your sources until you actually compile. |
| 4 | **Form** | Starts with the biggest choice: Sprint or Book. |

What you type is saved as you go. In the original layout shown above, clicking **New Course** from another page gives you a clean form.

## 01. Topic, time and sources

![Section 01: what, how deep, how long](images/new-scope.png)

*Section 01: what, how deep, how long.*

| # | What | What it does |
|---|---|---|
| 1 | **Format** | **Study Sprint**: 4–9 lessons, 1–60 days, built in one go. **Interactive Book**: chapters and projects, 1–12 weeks, built one chapter at a time. |
| 2 | **Topic** | What you want to learn. At least 3 characters. Be specific; “Kafka consumer group rebalancing” gives a better course than “Kafka”. |
| 3 | **Slug** | The folder name under `courses/`. Filled in from the topic. If you edit it by hand, an **Auto** button appears to go back. |
| 4 | **Outcome goal** | What “done” means for you. The compiler uses it to decide what kind of lessons to write. |
| 5 | **Prior knowledge** | Novice, Intermediate or Senior-adjacent (you already work next to this topic). |
| 6 | **Time budget** | Days × minutes per day. Drag the sliders, drag the number itself, or double-click the number and type. The total on the right is the ceiling for the whole course. |

### Sprint or Book?

| | Study Sprint | Interactive Book |
|---|---|---|
| Good for | One topic, soon | A big subject, over weeks |
| Length | 1–60 days | 7–84 days |
| Contents | 4–9 lessons and a final task | Chapters, lessons and projects |
| Built | All at once | Outline first, then one chapter at a time |
| Adapts to you | No | Yes, each new chapter looks at how you did |

### Outcome goal

| Goal | Pick it when you want to |
|---|---|
| Conceptual fluency | Explain it clearly |
| On-call readiness | Debug it at 3 AM |
| Build from scratch | Ship a working version |
| Exam mastery | Pass a test |

### Time budget

Days × minutes per day is a hard limit. If something useful does not fit, the compiler does not quietly drop it. It keeps it as an *optional* lesson and says why. [See optional lessons](06-studying.md#optional-lessons).

### Sources

![Still section 01: where the compiler is allowed to read](images/new-sources.png)

*Still section 01: where the compiler is allowed to read.*

| # | What | What it does |
|---|---|---|
| 1 | **Web search and Context7** | Two on/off switches. Web search covers public docs and papers. Context7 is a service with up-to-date library docs. Both are on by default. |
| 2 | **Confluence spaces** | Type a space key, press Enter or comma. Each entry becomes a chip you can remove with ×. |
| 3 | **Jira projects** | Project keys, such as INC. |
| 4 | **Slack channels** | Channel names. |
| 5 | **GitHub repos** | You can paste a full URL. I pasted a pull request link and it was shortened to `apache/kafka`. |
| 6 | **Local paths** | Files or folders on your machine, relative to the repo. The **+ ./local-sources** button adds the default folder. |
| 7 | **Drop zone** | Drop or browse for text files (.md, .txt, .json, .yaml, .ts, .py, .rs, .go, .sql and similar). They are **copied** into `local-sources/` and added to Local paths. |
| 8 | **Upload result** | Tells you which files were copied. |

The compiler only **reads** these. It never posts, edits or pushes anything.

Confluence, Jira, Slack and GitHub only work if the matching connection is set up in [Settings](11-settings.md#connections-mcp-servers). Files you drop in always work.

## 02. Learning modes

Six ways of teaching. You decide how much of each.

![Section 02: how you want to be taught](images/new-mixer.png)

*Section 02: how you want to be taught.*

| # | What | What it does |
|---|---|---|
| 1 | **Presets** | Four ready-made mixes. The active one is highlighted. |
| 2 | **Mix strip** | The current mix as one coloured bar. |
| 3 | **Mode row** | Name, and what it adds to your lessons. |
| 4 | **Slider** | Move one and the other five shift so the total stays at 100%. |
| 5 | **Exact value** | Drag sideways on the number, or double-click it and type. |
| 6 | **Readouts** | Total (always 100%), the preset name or “Custom”, and what the heaviest mode will give you most of. |

| Mode | In plain words | What you get more of |
|---|---|---|
| **Real-World Practice** | Practise the real thing, with real names and real commands | True-to-life examples and drills |
| **Active Recall** | Try to remember before you are told | Questions before and after reading |
| **Deliberate Practice** | Work on the hard bit, get feedback, repeat | Broken code to fix |
| **Explorable** | Change a number, see what happens | Simulations |
| **Teach-Back** | If you can explain it, you know it | Explaining to a sceptical colleague |
| **Skip What You Know** | Do not waste time on what you already know | The calibration quiz at the start |

These ideas come from published books and research. The **See who we learned from** link under the mixer opens the [Credits page](03-library.md#credits-and-licence).

The four presets:

| Preset | Leans on |
|---|---|
| On-Call Incident Ready | Deliberate Practice 35, Active Recall 20, Real-World Practice 20, Teach-Back 15, Explorable 5, Skip What You Know 5 |
| First-Principles Visual Deep Dive (default) | Explorable 40, Teach-Back 20, Active Recall 15, Skip What You Know 10, Real-World Practice 10, Deliberate Practice 5 |
| Fast Senior Onboarding | Skip What You Know 30, Real-World Practice 30, Active Recall 15, Deliberate Practice 15, Explorable 5, Teach-Back 5 |
| Math & Stats Intuition | Explorable 35, Active Recall 25, Deliberate Practice 15, Skip What You Know 10, Teach-Back 10, Real-World Practice 5 |

## 03. Layout ("studio")

![Section 03: pick a layout](images/new-studio.png)

*Section 03: pick a layout.*

| # | What | What it does |
|---|---|---|
| 1 | **Recommendation** | Based on your mix and sources, with the reason. It switches to Spatial Studio if you add two or more repos. |
| 2 | **Layout picker** | Pick the layout the course opens in. If you override the suggestion, a **Follow recommendation** button appears. |
| 3 | **Compare studios** | Pros, cons, how you use it, and what it suits. |
| 4 | **Allow switching** | On: you can change layout any time while studying. Off: the course is pinned to the one you picked. |

How the recommendation is made:

- Two or more GitHub repos, or one repo and two Confluence spaces: **Spatial Studio**.
- Otherwise, if Deliberate Practice + Real-World Practice is more than Explorable + Teach-Back: **Precision Instrument**.
- Otherwise: **Editorial Lab**.

[What each layout looks like](06-studying.md#the-three-layouts).

## 04. Try a sample lesson

![Section 04: try a sample lesson](images/new-preview-single.png)

*Section 04: try a sample lesson.*

| # | What | What it does |
|---|---|---|
| 1 | **Compare side by side** | Tick more than one to see them next to each other. |
| 2 | **Sample lesson** | A real, working mini lesson. Your topic is in the title, but the content is always the same retry example. It is a preview of the look, not of your course. |
| 3 | **Scrub number** | Try dragging it. The chart and the total change with it. This is how numbers work in real lessons too. |
| 4 | **Block order from your mix** | The top four things your lessons will lean on, from your mode mix. |
| 5 | **Lock in** | Sets this as the course layout. |

Tick more than one layout to compare:

![All three layouts compared side by side. A number changed in one changes in all three](images/new-preview-compare.png)

*All three layouts compared side by side. A number changed in one changes in all three.*

## 05. Save and compile

*(For a book this section is the [Syllabus](05-interactive-books.md) instead.)*

![Section 05: save and compile](images/new-save.png)

*Section 05: save and compile.*

| # | What | What it does |
|---|---|---|
| 1 | **request.json preview** | Exactly what will be written to disk. |
| 2 | **Save** | Writes the file. If it already exists you are asked before it is overwritten. |
| 3 | **Start compile stream** | Starts the compiler. In the desktop app this builds the course for you. In the browser it only prepares the request; see the text below. |
| 4 | **Reset form** | Clears everything. |
| 5 | **Saved** | Shows the path and the command to give your coding agent. It is already on your clipboard. |

![Saving over an existing request asks first](images/new-overwrite.png)

*Saving over an existing request asks first.*

| # | What | What it does |
|---|---|---|
| 1 | **Overwrite** | Replaces the saved request. |
| 2 | **Cancel** | Leaves the old one alone. |

If something is missing, a list under the preview says what, for example "topic: must contain at least 3 characters".

### Compiling in the browser

The browser version cannot run an AI. **Start compile stream** saves the request and shows this:

![The compile panel for a sprint, in the browser](images/new-compile-browser.png)

*The compile panel for a sprint, in the browser.*

| # | What | What it does |
|---|---|---|
| 1 | **Inputs staged** | Your request is saved and ready for your coding agent. **No course has been built yet.** |
| 2 | **Log** | What the app did. |
| 3 | **Command** | What to run in your coding agent. |
| 4 | **Copy command** | Copies it. |

Then:

1. Copy the command.
2. Paste it into your coding agent with this repo open.
3. Wait for it to write `courses/<name>/manifest.json`.
4. The course appears in the app by itself. No restart.

If you open the course too early:

![What you see if you open a course that has not been compiled](images/course-not-compiled.png)

*What you see if you open a course that has not been compiled.*

### Compiling in the desktop app

Choose an AI in [Settings](11-settings.md) first. Then **Start compile stream** does the work inside the app and goes through these steps:

| Step | What it is doing |
|---|---|
| **Discover** | Reading your sources |
| **Reconcile** | Finding places where a newer source contradicts an older one |
| **DAG** | Planning the lessons, their order, and what fits in your time |
| **Widgets** | Writing the lessons and simulations |
| **Validate** | Checking that everything is well-formed and the simulations compile |
| **Done** | Ready to open |

If the check finds mistakes, it sends them back to the AI to fix, up to 3 times. You will see `SelfHealing 1/3` in the log. You can leave the page; it keeps going. **Cancel compile** stops it.
