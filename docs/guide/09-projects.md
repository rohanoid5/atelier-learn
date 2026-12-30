# 09. Projects

Books have projects. A project is something you build on your own machine, in your own editor. The app gives you the steps, runs your tests and reviews your changes. (Sprints have a [capstone](10-progress-and-reviews.md#capstone-sprints) instead.)

## All projects in a book

Click **Projects** in the toolbar.

![Projects page of a book](images/projects-hub.png)

*Projects page of a book.*

| # | What | What it does |
|---|---|---|
| 1 | **Totals** | Projects and milestones done across the book. |
| 2 | **Badges** | Planned minutes, and **BEST AFTER CH 01** or **UNLOCKED**. Later also **LOCAL REPO LINKED** and **TESTS PASS/FAIL**. |
| 3 | **Milestones** | The steps of the project. Done ones get a ✓. |
| 4 | **Open Workspace** | Opens the project. Works even if the chapter is not finished. |

## The project page

With Adaptive Mentor enabled, **Which lesson did you apply in this milestone?** links a milestone to a lesson from its companion chapter. The lesson’s Mentor panel counts these applications separately from mastery. Choose **Not recorded** to remove the link. This does not change the milestone checklist or run any tests.

![A project: what to build](images/project-brief.png)

*A project: what to build.*

| # | What | What it does |
|---|---|---|
| 1 | **Switch project** | Jump between projects, or back to the Projects page. |
| 2 | **Advice** | Which chapter to finish first. It does not stop you. |
| 3 | **Milestone tracker** | How many milestones you have marked complete. |
| 4 | **Milestones** | Pick the one you are working on. A dot shows the last test run (green or red), a ✓ means complete. |
| 5 | **Mark Milestone Complete** | You decide when it is done. Passing tests does not tick it for you. |
| 6 | **Done when** | Things that must be true. Tick as you go. |
| 7 | **Reviewed for** | Quality points a reviewer would look at. |
| 8 | **Notes** | Decisions and measurements. Included in the review later. |

In the Instrument layout, the steps are on the left and your folder and tests are on the right:

![The same project in Precision Instrument: what to build on the left, folder and tests on the right](images/project-instrument.png)

*The same project in Precision Instrument: what to build on the left, folder and tests on the right.*

## Step 1: Link a folder

![Linking a folder and creating starter files](images/project-link.png)

*Linking a folder and creating starter files.*

| # | What | What it does |
|---|---|---|
| 1 | **LINKED** | UNLINKED until you connect a folder. |
| 2 | **Folder path** | The full path to your project folder. The desktop app also has a Browse button. |
| 3 | **Link Folder / Re-Inspect** | Connects the folder, or looks at it again after you change things. |
| 4 | **What it found** | Whether it is a git repo, number of files, and which test tools it recognised. |
| 5 | **Starter templates** | Vitest, Pytest, Cargo, Go Test or npm test. |
| 6 | **Result** | The files it made. It never overwrites a file you already have; those are listed as “Kept existing”. |

Starter files are a `README.md`, a `MILESTONES.md`, a `.gitignore`, a stub to fill in, and one test that fails. Vitest needs `npm install` in the folder first. For Pytest, Cargo and Go you need those tools installed.

If you want the review in step 3 to show only your own work, run `git init` and commit the starter files before you begin.

## Step 2: Run your tests

![Running the tests of the starter project. It fails on purpose until you write the code](images/project-tests-fail.png)

*Running the tests of the starter project. It fails on purpose until you write the code.*

| # | What | What it does |
|---|---|---|
| 1 | **Test tool** | Only these five can run. A • marks the ones found in your folder. |
| 2 | **Filter** | Run only matching tests. Not available for npm test. |
| 3 | **Run Tests** | Runs them in your folder. Turns into **Stop** while running. |
| 4 | **Result** | PASS or FAIL and how long it took. Saved with the milestone. |
| 5 | **Output** | The same text you would see in a terminal, live. |

The output is saved with the milestone, so it is still there tomorrow.

## Step 3: Get a review

![Reviewing a milestone](images/project-audit.png)

*Reviewing a milestone.*

| # | What | What it does |
|---|---|---|
| 1 | **Verdict** | READY, NEEDS WORK or INCOMPLETE. |
| 2 | **Inspect Diff & Audit** | Reads what you changed (up to 24 KB) and checks it against the milestone. It only reads; it never changes your code. |
| 3 | **Captured diff** | Exactly what was looked at. |
| 4 | **Who reviewed** | In the browser this is a simple rule-based check. The desktop app uses your AI provider. |
| 5 | **Rubric coverage** | MET or GAP for each quality point. |

Do not take the browser version's review too seriously. It looks for words from the rubric in your changes and notes. In my run it marked "handles empty string" as a gap simply because nothing mentioned it. Adding a note or a test fixes that.

Then click **Mark Milestone Complete**. When all milestones are complete, so is the project.

## What the app is allowed to do in your folder

- It works only inside the folder you link. System folders such as `/etc`, and paths with `..`, are refused.
- It creates files only when you ask for starter files, and never overwrites one.
- It runs only the five test commands listed, nothing else.
- The review reads up to 24 KB of changes. It never edits, commits or pushes.

Your tests are your own code, though, and they run with your normal permissions. Only link folders you trust.
