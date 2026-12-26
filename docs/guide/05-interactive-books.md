# 05. Interactive Books

A book is a long course split into chapters, with projects in between. You agree on the outline first. Then chapters are built one at a time, as you reach them.

**Why not build it all at once?** Because by the time you reach Chapter 3, the app knows what you found easy and what you got wrong in Chapters 1 and 2. That goes into Chapter 3.

## The syllabus

Choose **Interactive Book** in [New Course](04-new-course.md) and go to section 05.

![For a book, section 05 is the syllabus instead of “Save request”](images/book-syllabus-start.png)

*For a book, section 05 is the syllabus instead of “Save request”.*

| # | What | What it does |
|---|---|---|
| 1 | **Prepare AI draft** | Browser wording. Saves the request and gives you a command for your coding agent. In the desktop app the button is **Draft syllabus with AI** and it does the drafting itself. |
| 2 | **Start from a blank outline** | Write the outline yourself. No AI needed. |

In the browser, "Prepare AI draft" gives you a command to run:

![After “Prepare AI draft” in the browser](images/book-syllabus-handoff.png)

*After “Prepare AI draft” in the browser.*

| # | What | What it does |
|---|---|---|
| 1 | **Inputs staged** | The request is saved and ready for your agent. |
| 2 | **Command** | Paste this into your coding agent (Copilot, Claude Code, Codex…). |
| 3 | **Load book.json** | Click after the agent has finished. The outline appears here for you to edit. |

### Editing the outline

![The syllabus editor](images/book-syllabus-editor.png)

*The syllabus editor.*

| # | What | What it does |
|---|---|---|
| 1 | **Totals** | Chapters, lessons, planned time and your budget. “Planned” turns red if you go over budget, and you cannot save until it fits. |
| 2 | **Chapter title** | Type to rename. |
| 3 | **Chapter time** | Added up from its lessons. |
| 4 | **Move and remove** | ↑ ↓ reorder, × removes. |
| 5 | **Edit details** | Opens the chapter: summary, lessons, what it builds on, planned simulations, extra sources. |
| 6 | **Add chapter** | Adds one at the end. |
| 7 | **Projects** | Hands-on builds that use what several chapters taught. |
| 8 | **Save and compile Chapter 1** | Saves the outline and starts on the first chapter only. |
| 9 | **Save syllabus** | Saves `book.json` without compiling. |
| 10 | **Discard edits** | Goes back to the last saved version. Only shows when you have unsaved changes. |

Your edits are kept even if you close the page before saving.

![Chapter details](images/book-chapter-details.png)

*Chapter details.*

| # | What | What it does |
|---|---|---|
| 1 | **Summary** | One or two lines on what the chapter covers. The compiler reads this. |
| 2 | **Lesson** | Title, objective (“what you can do afterwards”), minutes, reorder and remove. |
| 3 | **Add lesson** | Adds a lesson to this chapter. |
| 4 | **Builds on** | Tick the earlier chapters this one depends on. |
| 5 | **Planned simulations** | Name the interactive pictures you would like. Suggestions for the compiler. |
| 6 | **Local sources for this chapter** | Extra files read only for this chapter, on top of the book’s sources. |

![Project details](images/book-project-details.png)

*Project details.*

| # | What | What it does |
|---|---|---|
| 1 | **Brief** | What to build and why. |
| 2 | **Unlocks after** | The chapter you should finish first. |
| 3 | **Built in a local folder** | Marks the project as one you build in a real folder or git repo on your machine. |
| 4 | **Milestone** | A step of the project, with a title, what to build, and acceptance checks (one per line). |
| 5 | **Add milestone** | Projects normally have 3 to 5. |

If something does not add up, you get a list, and saving is blocked until you fix it:

![Over budget: you cannot save yet](images/book-over-budget.png)

*Over budget: you cannot save yet.*

| # | What | What it does |
|---|---|---|
| 1 | **Problem list** | Says exactly what is wrong. Here the plan is longer than the time budget. |
| 2 | **Save buttons** | Both stay disabled until the list is empty. |

You can come back later through **Edit syllabus** on the book's card. If you add a lesson to a chapter that was already compiled, that chapter needs compiling again.

## Studying a book

![An Interactive Book in Editorial Lab](images/layout-book.png)

*An Interactive Book in Editorial Lab.*

| # | What | What it does |
|---|---|---|
| 1 | **Book name** | **Hide** folds the contents away. Same as the [ key. |
| 2 | **All / Unsolved** | “Unsolved / Weak Spots” keeps only lessons you have not finished or struggled with. |
| 3 | **Chapter** | Click to fold or unfold. Shows lessons mastered, or “Planned” if it is not compiled yet. |
| 4 | **Lesson** | Numbered chapter.lesson, with minutes. A ✓ replaces the minutes when mastered. |
| 5 | **Project** | Sits under the chapter it belongs to. “Finish the chapter to unlock” is only advice; you can open it now. |
| 6 | **Projects** | All projects in the book. Replaces “Capstone Rubric”. |
| 7 | **One lesson per page** | Unlike a sprint, a book shows one lesson at a time. |

![Page buttons at the bottom of every book lesson](images/book-pager.png)

*Page buttons at the bottom of every book lesson.*

| # | What | What it does |
|---|---|---|
| 1 | **Next lesson** | Goes on through the whole book, including into the next chapter. ← Prev appears from the second lesson on. |

In Spatial Studio, a book has two maps: one with the chapters, and one inside each chapter.

![A book in Spatial Studio: chapters and projects as a map](images/book-map.png)

*A book in Spatial Studio: chapters and projects as a map.*

| # | What | What it does |
|---|---|---|
| 1 | **Level** | **Book Overview** is the top level. Open a chapter and its name appears next to it; click Book Overview to come back. |
| 2 | **Chapter card** | Lessons mastered and minutes. Click to go inside and see its lessons as a map. |
| 3 | **Project card** | Opens the project in a sheet on the right. |

The first time you open a book in Spatial Studio it starts on this map. To go back up from a chapter, click **Book Overview**, or keep zooming out.

### Finding your weak spots

![Unsolved / Weak Spots](images/weak-spots.png)

*Unsolved / Weak Spots.*

| # | What | What it does |
|---|---|---|
| 1 | **Filter on** | Finished lessons are hidden. Chapters that are only planned are left out. |
| 2 | **What is left** | Lessons you have not finished, plus finished ones you struggled with. The reason is under the title. Lesson 1.1 is mastered (✓) but took three tries on a question, so it stays on the list. |

A lesson is flagged when:

- its code drill is still failing,
- you said you did not remember it in your last review,
- a question took you more than one try, or
- you ran the code three times or more.

This filter is in the Editorial and Instrument layouts.

## Chapters that are not built yet

![A chapter that has not been compiled](images/chapter-planned.png)

*A chapter that has not been compiled.*

| # | What | What it does |
|---|---|---|
| 1 | **Not compiled yet** | Only the outline exists. When you compile it, your results so far are taken into account. |
| 2 | **Compile Chapter** | Starts it. Desktop builds it for you; the browser prepares the files and shows a command. |
| 3 | **Planned simulations** | What the outline asks for. |

In the browser you then get a command:

![After Compile Chapter in the browser](images/chapter-handoff.png)

*After Compile Chapter in the browser.*

| # | What | What it does |
|---|---|---|
| 1 | **Command** | Run this in your coding agent. |
| 2 | **Copy command** | Copies it. |
| 3 | **Check for the chapter** | Looks for the finished chapter and opens it. |

In the desktop app you get a progress bar instead, and can carry on studying.

### The offer to build the next chapter

![Shown once you have mastered 70% or more of a chapter and the next one is not compiled](images/next-chapter-offer.png)

*Shown once you have mastered 70% or more of a chapter and the next one is not compiled.*

| # | What | What it does |
|---|---|---|
| 1 | **Compile in background** | Gets the next chapter ready while you finish this one. |
| 2 | **Not now** | Hides the offer. You can still compile from the chapter itself. |

### What the compiler is told about you

Along with the outline, the compiler gets a short summary for each earlier chapter:

- how much of it you mastered,
- which lessons were weak, and why,
- your [Mentor Memory](08-mentor.md#memory): what you know, what you mix up, and how detailed you like explanations.

In the browser version you can read it yourself: `courses/<book>/chapters/<chapter>/learner-context.json`. Git ignores this file.
