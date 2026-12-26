# Atelier Learn: user guide

This guide walks through the whole app: what every page is for, what the buttons do, and what the words mean. I wrote it by running the app and using it, so the screenshots are real.

## What is Atelier Learn?

You tell it what you want to learn, how much time you have, and where your material lives (repos, docs, tickets, notes). An AI "compiler" reads that material and builds a course out of it. You then study the course in the app: reading, moving numbers around in live simulations, fixing broken code, answering questions, and building projects in a real folder on your machine.

Your courses, progress and notes are files on your own machine. The one thing that leaves it: when a course is compiled, the text of your sources goes to the AI you chose (unless that AI runs locally).

![The Library page (the home page) on a fresh install](images/home-overview.png)

*The Library page (the home page) on a fresh install.*

## The big picture

There are three steps, and every feature belongs to one of them.

| Step | What happens | Where |
|---|---|---|
| **1. Ask** | You fill in a form. The app saves a *request*. | [New Course](04-new-course.md) |
| **2. Compile** | An AI reads your sources and writes the course. | [New Course](04-new-course.md), [Books](05-interactive-books.md) |
| **3. Study** | You learn, practise, get reviewed, and build things. | [Studying](06-studying.md) onwards |

```text
your sources ──► request ──► compiler ──► course ──► you study
(repos, docs,    (the form)  (an AI you   (lessons,      │
 tickets, notes)              choose)      practice)     │
                                 ▲                       │
                                 └── how you are doing ──┘
                                     (books only)
```

## Where to start

- **Never used it?** Read [Getting started](01-getting-started.md), then do the [Tutorial](02-tutorial.md).
- **Looking for one thing?** Use the table below.
- **Confused by a word?** Go to the [Glossary](13-glossary.md).
- **Something looks wrong?** See [Troubleshooting](14-shortcuts-and-troubleshooting.md#when-something-looks-wrong).

| File | What is in it |
|---|---|
| [01 Getting started](01-getting-started.md) | Install, run, the three versions of the app, the top bar |
| [02 Tutorial](02-tutorial.md) | Start to finish: study a course, make one, start a book, build a project, share it |
| [03 Library](03-library.md) | The home page: cards, Up Next, review inbox, backup |
| [04 New Course](04-new-course.md) | The form, sources, learning modes, layouts, compiling |
| [05 Interactive Books](05-interactive-books.md) | Syllabus, chapters that compile as you go, book navigation |
| [06 Studying](06-studying.md) | The toolbar, calibration, the three layouts |
| [07 Lesson blocks](07-lesson-blocks.md) | Text and sources, questions, simulations, code drills, design drills, teach-back |
| [08 Mentor](08-mentor.md) | The AI helper on the right |
| [09 Projects](09-projects.md) | Building in a real folder, running tests, getting a review |
| [10 Progress and reviews](10-progress-and-reviews.md) | Mastery rules, spaced review, freshness, capstone |
| [11 Settings](11-settings.md) | AI provider and source connections |
| [12 Desktop and sharing](12-desktop-and-sharing.md) | Desktop-only features, `.atelier` files, publishing a website |
| [13 Glossary](13-glossary.md) | Every term, in plain words, and what it connects to |
| [14 Shortcuts and troubleshooting](14-shortcuts-and-troubleshooting.md) | Keys, links, files on disk, common problems |

## How to read the pictures

Blue boxes with numbers are mine; they are not part of the app. The table under each picture explains each number. Where a picture has no table (mostly in the tutorial), the page linked next to it has the full version.

**About the desktop pictures.** They show the app's real desktop screens connected to the real desktop backend, but drawn in a browser window, so you will not see the Mac window frame. No AI account was signed in while I made this guide. The parts that need a live AI (building a course inside the app, live Mentor answers, live teach-back, AI project reviews) are described from the screens and the code, not from watching them run.
