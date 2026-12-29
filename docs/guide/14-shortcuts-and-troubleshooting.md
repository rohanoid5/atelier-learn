# 14. Shortcuts and troubleshooting

## Keyboard shortcuts

Single-letter keys do nothing while you are typing in a box.

| Key | What it does | Where |
|---|---|---|
| **D** | Light / dark | Everywhere |
| **1** **2** **3** | Editorial / Instrument / Spatial | Courses |
| **M** | Open or close the Mentor | Courses |
| **J** / **K** | Next / previous lesson | Instrument |
| **⌘K** or **Ctrl+K** | Jump to a lesson | Instrument |
| **[** | Hide or show the left list | Instrument, and books in Editorial |
| **⌘Enter** or **Ctrl+Enter** | Run the code | Inside a code editor |
| **Tab** | Indent | Inside a code editor |
| **←** **→** **Home** **End** | Move through steps | A worked example you clicked on |
| **Esc** | Close the Mentor (when it covers the lesson or you are using it), the lesson sheet, jump box, source details, Pros/Cons, or a settings/export panel | – |
| **Enter** / **Shift+Enter** | Send / new line | Mentor |

For dragging numbers, see [Simulations](07-lesson-blocks.md#simulations).

## Links you can bookmark

Add these to the end of a course address, such as `/course/distributed-rate-limiting?day=2`.

| Add | Opens |
|---|---|
| `?day=2` | Only Day 2 (sprints) |
| `?node=<lesson id>` | One lesson |
| `?review=<lesson id>` | That lesson's recall check |
| `?studio=editorial` (or `instrument`, `spatial`) | In that layout |
| `?mode=dark` (or `light`) | In that theme |
| `?chapter=<chapter id>` | A chapter (books) |
| `?project=<project id>` | A project (books) |
| `?view=projects` | All projects (books) |
| `?view=overview&studio=spatial` | The chapter map (books) |

In a book, lesson ids look like `ch-01-linear-invariants::two-pointer-compression`.

## Where things are on disk

```text
courses/<name>/
  request.json              what you asked for
  manifest.json             the finished course (sprints)
  widgets/                  its simulations (sprints)
  book.json                 the outline and projects (books)
  chapters/<chapter>/
    manifest.json           a finished chapter
    widgets/                its simulations
    learner-context.json    how you did so far (browser version)
local-sources/              files you dropped in
.mcp.json                   your source connections
```

The desktop app keeps its own courses and progress in the app data folder. On a Mac that is `~/Library/Application Support/com.atelier.learn/`, with progress in `atelier.db`. Debug builds may also have a `dev-sandbox/` folder there, used to test a fresh install. It is safe to delete while the app is closed and showing your real data.

## When something looks wrong

**"Inputs staged", but there is no course.**
You are in the browser version. It only saves the request. Run the command it shows in your coding agent. [Details](04-new-course.md#compiling-in-the-browser).

**"Course has no compiled manifest yet".**
Same reason. If your agent did finish, check that `courses/<name>/manifest.json` exists and run `pnpm check` to see if it is valid.

**"Course bridge unavailable" in the Library.**
The dev server is not running. Start it with `pnpm dev`.

**Port 5173 is already in use.**
The app only uses that port. Close the other copy.

**Settings says "Desktop app only".**
The browser cannot check or run AI tools. Set them up in the desktop app.

**My progress is gone.**
Progress belongs to one browser on one machine, and the desktop app has its own. Private windows forget it. Use **Restore Progress** if you have a backup.

**My Mentor chat is gone.**
Chats are not kept after a reload. Save practice to the lesson, and put things worth keeping in Memory.

**A lesson will not turn "mastered".**
Look for a missed recall question, an unsolved exercise, a non-recommended design decision or an unticked rubric box. In evidence mode **Mark complete** advances the plan without awarding mastery.

**A Python exercise fails to load.**
Check your connection and retry. **Run not scored** means the runtime failed, not your solution. When offline Python is enabled, download it in Settings before disconnecting. If the download is damaged, remove and download it again. Behind a company firewall, someone can host it and set `VITE_PYODIDE_INDEX_URL`.

**"Refusing to bind a system root directory".**
Choose a normal folder for your project, not `/`, `/etc` and so on.

**Vitest says it cannot be found.**
Run `npm install` in the project folder first.

**I removed an MCP server by accident.**
There is no undo after you confirm. Get `.mcp.json` back from git, or add it again.

**Export Static Website is greyed out (desktop).**
You need at least one sprint or book that is ready. Drafts do not count.

**The exported website has no books, projects or Mentor.**
Restart the desktop app with `pnpm tauri:dev`, which refreshes the website files, and export again.
