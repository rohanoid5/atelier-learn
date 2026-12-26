# 12. Desktop and sharing

These need the desktop app (`pnpm tauri:dev`).

![The Library in the desktop app has extra buttons](images/desk-home.png)

*The Library in the desktop app has extra buttons.*

| # | What | What it does |
|---|---|---|
| 1 | **Desktop Studio** | How to tell you are in the desktop app. |
| 2 | **Import .atelier** | Load a course someone sent you. |
| 3 | **Export Static Website** | Turn courses into a website anyone can open. |
| 4 | **Export .atelier** | Save one course as a single file. |

What else is different in the desktop app:

- It compiles courses itself. See [Compiling in the desktop app](04-new-course.md#compiling-in-the-desktop-app).
- The Mentor, teach-back and project reviews use your AI.
- Folder pickers: **Browse…** for projects and **Choose Folder…** for exports.
- Progress is stored in a SQLite file.

## `.atelier` files

One file with one course or book in it: the request, the lessons and the simulations. Send it to someone who also has the desktop app. They click **Import .atelier** and can study and edit it.

Your progress is **not** in it.

![Importing a course you already have](images/desk-import-conflict.png)

*Importing a course you already have.*

| # | What | What it does |
|---|---|---|
| 1 | **Overwrite** | Replaces your copy with the imported one. |
| 2 | **Dismiss** | Keeps yours. |

## Publish as a website

Good for a team. People open a link and study; they install nothing.

![Export Static Website](images/desk-export.png)

*Export Static Website.*

| # | What | What it does |
|---|---|---|
| 1 | **Courses** | Pick one for a single-course site. Pick two or more and visitors get a searchable home page. |
| 2 | **Site title** | Shown to visitors. |
| 3 | **Default studio** | The layout it opens in. Auto uses each course’s own. |
| 4 | **Where you will host it** | GitHub Pages, Netlify, or internal wiki / S3 / Nginx. Adds the right extra files. |
| 5 | **Strip internal URLs** | Removes private Slack, Jira, Confluence and Google Doc links. Titles, dates and conflict notes stay, so still read those before you publish. |
| 6 | **Output folder** | Where the site is written. |
| 7 | **Export** | Usually takes a second or two. |

![After exporting](images/desk-export-report.png)

*After exporting.*

| # | What | What it does |
|---|---|---|
| 1 | **Summary** | How many courses and simulations, where, and how many private links were removed. |
| 2 | **Preview address** | A small local server so you can check the site first. |
| 3 | **Stop Preview** | Shuts that server down. |

The folder has a `DEPLOY.md` with the steps for the host you chose.

This is what visitors see:

![An exported site with several courses](images/academy.png)

*An exported site with several courses.*

| # | What | What it does |
|---|---|---|
| 1 | **Summary** | Courses, minutes, and what this visitor has mastered. |
| 2 | **Backup / restore** | Visitors’ progress lives in their own browser, so they can back it up too. |
| 3 | **Search and filter** | All, In progress, Completed, Not started. |
| 4 | **Course** | Same course, read-only. No New Course and no Settings. |

What visitors get and do not get:

- They can study, run code, use the simple Mentor and do reviews.
- Their progress stays in their own browser. You cannot see it.
- They cannot create or edit courses, or open Settings.
- In projects they get the steps and notes, but cannot link folders or run tests.
- Chapters you have not compiled show up as "not compiled when the site was exported".

**Before you publish**, read through the course. The "strip" option removes private *links*, but the titles, dates and conflict notes stay, and so does the lesson text.

**If books, projects or the Mentor are missing from the exported site**, the site was made with an old copy of the app. `pnpm tauri:dev` refreshes that copy every time it starts, so restart the app and export again.

## Which one do I want?

| I want to… | Use |
|---|---|
| Give a colleague a course they can change | `.atelier` file |
| Let a team study something | Website |
| Move *my progress* to another machine | [Backup Progress](03-library.md#back-up-and-restore-your-progress) |
