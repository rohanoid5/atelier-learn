# 01. Getting started

## What you need

- **Node.js 22 or newer** and **pnpm 9 or newer**.
- **Rust**, only if you want the desktop app.

## Run it in the browser

```bash
pnpm install
pnpm dev
```

Open <http://localhost:5173>. The repo comes with two sprints and two books that are ready to study.

In development and desktop beta builds, choose **Try a lesson** in the Library to predict how long retries take, then use the slider to fit them into a time budget. No AI account or sample courses are needed. **Explore the interface and shortcuts** opens the optional tour.

## Run the desktop app

```bash
pnpm tauri:dev
```

The first time it opens, a setup guide helps you connect an AI provider, add sources, look around a sample, and create a course. You can skip it. Come back through **Continue setup** in the Library or **Open the setup guide** in Settings. The guide is still being rolled out, so stable releases may not show it yet.

## Three versions of the same app

The studying part is the same everywhere. What differs is who does the AI work and what can touch your disk.

| | Browser (`pnpm dev`) | Desktop (`pnpm tauri:dev`) | Exported website |
|---|---|---|---|
| Study, simulations, code drills | Yes | Yes | Yes |
| Create and edit courses | Yes | Yes | No |
| **Who compiles a course** | **Your coding agent.** The app gives you a command to paste | **The app itself**, using the AI you picked in Settings | Nobody |
| Mentor | Simple answers built from the lesson text | Your AI, with the simple version as a fallback | Simple version |
| Teach-back | Self-check that looks for key words | Real conversation with your AI | Self-check |
| Projects: link a folder, run tests | Yes | Yes | No, checklist and notes only |
| Project review | Simple rule-based check | Your AI | No |
| `.atelier` files, website export | No | Yes | No |
| Progress is stored in | The browser (IndexedDB) | A SQLite file | The visitor's browser |

The one that trips people up is the third row. **In the browser, pressing "compile" does not build anything.** It saves your request and hands you a command. [More on that here](04-new-course.md#compiling-in-the-browser).

Browser and desktop also keep **separate progress**. To move it across, use [Backup and Restore](03-library.md#back-up-and-restore-your-progress).

## The top bar

On the main pages you get this:

![Top bar on the Library, New Course and Settings pages](images/home-topbar.png)

*Top bar on the Library, New Course and Settings pages.*

| # | What | What it does |
|---|---|---|
| 1 | **Logo** | Click it to get back to the Library from anywhere. |
| 2 | **Library** | Home. All your courses, books and drafts. |
| 3 | **New Course** | Opens an empty New Course form. Clicking this clears any half-filled form you had. |
| 4 | **Settings** | AI provider, runtime info and MCP servers (your sources). |
| 5 | **Light / Dark** | Switches the theme. Same as pressing D. |

Inside a course, the page links are replaced by layout controls:

![Inside a course, the top bar changes](images/topbar-course.png)

*Inside a course, the top bar changes.*

| # | What | What it does |
|---|---|---|
| 1 | **Logo** | Back to the Library. |
| 2 | **Current layout** | Which of the three layouts you are in. |
| 3 | **Layout switch** | Editorial, Instrument, Spatial. Same as keys 1, 2, 3. Nothing you typed or answered is lost when you switch. |
| 4 | **Pros/Cons** | Opens the layout guide and the auto-adapt switch. |
| 5 | **Light / Dark** | Same as pressing D. |

Dark mode works everywhere:

![Dark mode (press D)](images/dark.png)

*Dark mode (press D).*

It also works on a phone-sized screen, though a laptop is nicer for anything with code:

![A course on a phone-sized screen](images/mobile-course.png)

*A course on a phone-sized screen.*

Next: [the tutorial](02-tutorial.md).
