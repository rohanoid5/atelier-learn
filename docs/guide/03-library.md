# 03. Library (the home page)

The Library lists everything you have and tells you what to do next.

With the new Library enabled (the default in development and desktop beta), start or resume today's session at the top. Due reviews come next; **Show all reviews** includes future checks. **Your courses** lists recently studied courses first. Filter by **In progress**, **Completed** or **Drafts**. A completed plan can include manually finished lessons, so its mastery score may still be below 100%.

Use **Library tools & statistics** for progress backup and restore, compiler settings, and desktop import and export. **Resume draft** reopens the course form you were editing. The screenshots below show the original Library.

![The Library page (the home page) on a fresh install](images/home-overview.png)

*The Library page (the home page) on a fresh install.*

| # | What | What it does |
|---|---|---|
| 1 | **Top bar** | Always there. Takes you between Library, New Course and Settings, and has the light/dark switch on the right. |
| 2 | **Main actions** | Create new course, back up your progress to a file, restore it from a file. The desktop app adds two more buttons here. |
| 3 | **Numbers strip** | A quick count of what you have and how far along you are. |
| 4 | **Up Next** | The next thing to study, picked for you. |
| 5 | **Search and filter** | Narrow the list below. |
| 6 | **Course card** | One card per course or book. |

## The numbers strip

![The numbers strip](images/home-telemetry.png)

*The numbers strip.*

| # | What | What it does |
|---|---|---|
| 1 | **Compiled studios** | How many courses and books are ready to open. |
| 2 | **Drafts** | Requests you saved but have not compiled yet. While something is compiling this cell changes to “Compiling” with a live count. |
| 3 | **Mastery** | Lessons you have mastered out of all lessons in all ready courses. |
| 4 | **Spaced review** | Reviews due right now. If nothing is due but some are scheduled it says “queued”. |
| 5 | **Library time** | Planned minutes across everything that is ready. |
| 6 | **AI Compiler** | Opens provider setup on desktop. In the browser it opens Settings, where you can see how to compile with your coding agent. |

## Up Next

This card picks your next lesson for you.

With daily sessions enabled, the card plans only the time left today. Pick a shorter budget if needed. Start the timer in the lesson; it pauses when you leave or hide the tab. **Done for today** stops the clock, not your access. At local midnight your usual budget returns. Your bookmark and unfinished work stay on this device.

- If you are part-way through a course, it picks that one, and the button says **Continue**.
- Otherwise it suggests something you have not started, and the button says **Start**.
- It shows how many lessons and minutes are left for that day (sprints) or chapter (books), next to your daily budget.

## Active Recall Inbox

Once you have mastered at least one lesson, reviews from all your courses show up here.

![The Library four days after finishing a sprint](images/home-with-progress.png)

*The Library four days after finishing a sprint.*

| # | What | What it does |
|---|---|---|
| 1 | **Numbers strip** | Now shows 5 mastered lessons and 5 reviews due. |
| 2 | **Up Next** | The sprint is finished, so the app suggests the next course. If you are halfway through something, that comes first and the button says **Continue**. |
| 3 | **Active Recall Inbox** | Reviews from every course in one place, due ones first (it lists up to six). Only shows up once you have mastered something. |
| 4 | **Review now** | Opens the course with the recall question ready. If it is not due yet, the button says **Practice early**. |

To take this picture I moved the clock four days ahead, so the reviews are due. [How reviews work](10-progress-and-reviews.md#spaced-review).

## Course cards

![A course card](images/home-card.png)

*A course card.*

| # | What | What it does |
|---|---|---|
| 1 | **Status** | **Ready** = a compiled Study Sprint. **Book** = an Interactive Book. **Draft** = only the request exists. **Compiling** = being built right now. |
| 2 | **Preferred layout** | The layout the course opens in the first time. |
| 3 | **Last updated** | When the course files last changed (or were compiled). |
| 4 | **Title** | Click to open the course. |
| 5 | **Goal and size** | Outcome goal, planned minutes, number of lessons (“nodes”), number of simulations. |
| 6 | **Mastery bar** | Lessons mastered out of the total. |
| 7 | **Open studio** | Opens the course. |
| 8 | **Manage row** | **Edit request** reopens the New Course form with this course filled in (books say **Edit syllabus**). **Duplicate** makes a copy. **Delete** asks once more, then removes the folder. |

### Drafts

A draft is a request that has not been compiled.

![A draft card](images/home-draft-card.png)

*A draft card.*

| # | What | What it does |
|---|---|---|
| 1 | **Draft** | There is a `request.json` but nothing has been compiled. |
| 2 | **Resume compile** | Opens the form with everything filled in, at the save and compile step. |
| 3 | **Manage row** | Edit the request, duplicate it, or delete it. |

If the saved request is damaged and cannot be read, the card says **Awaiting compile** and cannot be edited.

### Deleting

![Delete takes two clicks](images/home-delete-confirm.png)

*Delete takes two clicks.*

| # | What | What it does |
|---|---|---|
| 1 | **Confirm delete** | Second click. This removes the whole `courses/<slug>/` folder. There is no undo in the app. |
| 2 | **Cancel** | Keeps the course. |

## Search and filter

![Filtering the Library](images/home-filter.png)

*Filtering the Library.*

| # | What | What it does |
|---|---|---|
| 1 | **Search box** | Matches the title, the layout name and the goal. Here “on-call” finds the two courses whose goal is On-Call Readiness. |
| 2 | **Status filter** | **All**, **Ready** (sprints and books you can open), or **Drafts**. |

## Back up and restore your progress

![Backup and restore buttons](images/home-backup.png)

*Backup and restore buttons.*

| # | What | What it does |
|---|---|---|
| 1 | **Backup Progress** | Downloads one JSON file. |
| 2 | **Restore Progress** | Pick that file to load it back, on this machine or another one. |

The file is called `atelier-progress-<date>.json`. It holds everything *you* did: mastery, answers, code drafts, review dates, notes, Mentor memory, saved AI practice and project status. It does **not** hold the courses themselves. For that, see [`.atelier` files](12-desktop-and-sharing.md#atelier-files).

Restoring **replaces** your progress for every course in the file. Courses that are not in the file are left alone.

## Quick-start presets

![Quick-start presets at the bottom of the Library](images/home-presets.png)

*Quick-start presets at the bottom of the Library.*

| # | What | What it does |
|---|---|---|
| 1 | **Preset** | Opens New Course with this learning mix already set. Everything else stays blank. |
| 2 | **Mix strip** | Each colour is one learning mode. Wider = more of it. |
| 3 | **Credits & licence** | Who came up with the teaching ideas, and what you may do with the code. See [below](#credits-and-licence). |
| 4 | **Primitives kitchen sink** | A demo page with every building block on it. Handy if you write widgets; you can ignore it otherwise. |

The kitchen sink page looks like this. It is a made-up course that uses every building block.

![The kitchen sink page (/kitchen-sink)](images/kitchen-sink.png)

*The kitchen sink page (/kitchen-sink).*

## Credits and licence

The six learning modes come from published books and research. The Credits page (`/credits`) names the people behind each one, with links to the originals where there is one.

![The Credits page](images/credits.png)

*The Credits page.*

| # | What | What it does |
|---|---|---|
| 1 | **Mode** | The name used in the app. |
| 2 | **The idea** | What we took from it, in one or two sentences. |
| 3 | **Where it comes from** | Title, authors and year. Underlined titles open the original. |

At the bottom it also says that none of these authors are connected to Atelier Learn, and which licence the code is under (AGPL-3.0). You can also reach the page from the learning mode section in New Course and from the bottom of an exported website.

## While something is compiling

- A progress bar shows at the top of the Library, with **View progress** and **Cancel**.
- The course card shows a percentage and moves to the front of the list.
- On other pages, a small pill in the bottom-right corner shows progress. Click it to go back to the job.
- In the browser, a finished job says **Inputs staged · run in your coding agent**, because nothing is built yet. **View command** shows what to run.
- In the desktop app, when it is done you get **Open studio**, **Review syllabus** (for a book outline), or **Inspect logs** if it failed.
