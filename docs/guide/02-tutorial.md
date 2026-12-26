# 02. Tutorial

This takes you through the whole app once. Do the parts in order the first time. Each part links to the page with the full details.

- [Part 1: Study a course that is already there](#part-1-study-a-course-that-is-already-there)
- [Part 2: Make your own course](#part-2-make-your-own-course)
- [Part 3: Start a book](#part-3-start-a-book)
- [Part 4: Build a project](#part-4-build-a-project)
- [Part 5: Keep it going](#part-5-keep-it-going)
- [Part 6: Share it](#part-6-share-it-desktop-app)

## Part 1: Study a course that is already there

We will use **Distributed Rate Limiting with Redis**. It is small: 3 days, 45 minutes a day.

**1. Open it.** Run `pnpm dev`, go to <http://localhost:5173>, find the card and click **Open studio**.

![A course card](images/home-card.png)

*A course card.*

**2. Do the calibration, or skip it.** You get three questions about the basics. If you know this stuff, answer them. Every right answer marks a lesson as already known. If you would be guessing, click **Skip calibration**.

![Calibration: a short quiz before you start](images/calibration.png)

*Calibration: a short quiz before you start.*

**3. Look around.** This course opens in the *Precision Instrument* layout: lessons on the far left, reading in the middle, things to play with on the right. Press **J** and **K** to move between lessons.

![Precision Instrument layout](images/layout-instrument.png)

*Precision Instrument layout.*

**4. Answer the first question before you read.** Yes, before. You will probably get it wrong, and that is fine: trying first helps the answer stick. Wrong answers tell you *why* they are wrong.

![A recall question answered wrong](images/gate-wrong.png)

*A recall question answered wrong.*

**5. Play with a number.** In the text, find an orange number and drag it left or right. The simulation on the right changes with it.

![Numbers in the text and in the simulation are the same number](images/scrub-linked.png)

*Numbers in the text and in the simulation are the same number.*

**6. Click a yellow chip** like `[OVR] SLACK`. This shows where a claim comes from, and that a newer Slack message beat an older document.

![Clicking a source chip](images/provenance-chip.png)

*Clicking a source chip.*

**7. Fix something broken.** Press **J** for lesson 2. The right side has broken code. Click **Run Assertions** and read what fails. Edit the code and run it again. Stuck? Open hints one at a time. After the third hint you can compare with the reference answer.

![A fault sandbox after running the broken code and opening two hints](images/sandbox-fail.png)

*A fault sandbox after running the broken code and opening two hints.*

**8. See it turn green.** When the question and the code are both right, the lesson becomes **mastered** by itself. The count in the toolbar goes up, and the lesson is booked for a review in 3 days.

![The same sandbox, fixed](images/sandbox-pass.png)

*The same sandbox, fixed.*

**9. Ask for help.** Press **M** to open the Mentor. Click **Check source overrides**.

![The Mentor open beside a lesson](images/mentor-overview.png)

*The Mentor open beside a lesson.*

**10. Try the other layouts.** Press **1** for a reading view, **3** for a map, **2** to come back. Your answers and code stay put.

![Spatial Studio layout with a lesson open](images/layout-spatial.png)

*Spatial Studio layout with a lesson open.*

**11. Finish.** The last lesson asks you to explain the topic to a sceptical colleague. After that, open **Capstone Rubric** in the toolbar for the final task.

That is the whole loop: question, read, play, fix, explain. Every course works like this.

*Details: [Studying](06-studying.md), [Lesson blocks](07-lesson-blocks.md), [Mentor](08-mentor.md).*

## Part 2: Make your own course

**1.** Click **New Course** at the top. Leave the format on **Study Sprint**.

**2.** Type a specific topic. "Kafka consumer group rebalancing" is better than "Kafka". Pick your goal, what you already know, and how many days and minutes you have.

![Section 01: what, how deep, how long](images/new-scope.png)

*Section 01: what, how deep, how long.*

**3.** Add sources. Drop in a Markdown file or two, or paste a GitHub link. No sources is fine too; web search and library docs are on by default.

![Still section 01: where the compiler is allowed to read](images/new-sources.png)

*Still section 01: where the compiler is allowed to read.*

**4.** Pick a learning mix. If you are not sure, click the preset that sounds most like you.

**5.** Keep the recommended layout.

**6.** Compile:

- **In the desktop app:** click **Start compile stream** and wait. You can leave the page; it carries on in the background. You need an AI set up first, see [Settings](11-settings.md).
- **In the browser:** click **Save**. A command is copied to your clipboard. Paste it into your coding agent (GitHub Copilot, Claude Code, Codex and so on) with this repo open:

  ```text
  @curriculum-compiler Compile courses/kafka-consumer-group-rebalancing/request.json
  ```

  When the agent is done, the course shows up in your Library.

![Section 05: save and compile](images/new-save.png)

*Section 05: save and compile.*

*Details: [New Course](04-new-course.md).*

## Part 3: Start a book

A book is for bigger topics, over weeks.

**1.** Click **New Course**, choose **Interactive Book**, and type a topic. Set the days (7 to 84) and minutes.

**2.** Go to section 05, **Syllabus**. Let AI draft the outline, or click **Start from a blank outline** and write it yourself.

**3.** Rename chapters, move them, remove what you do not need. Keep **Planned** under **Budget**.

![The syllabus editor](images/book-syllabus-editor.png)

*The syllabus editor.*

**4.** Click **Save and compile Chapter 1**. Only the first chapter gets built. The rest stay as an outline.

**5.** Study Chapter 1. Once you have mastered 70% of a chapter, the app offers to build the next one, using what you did well and badly so far.

![Shown once you have mastered 70% or more of a chapter and the next one is not compiled](images/next-chapter-offer.png)

*Shown once you have mastered 70% or more of a chapter and the next one is not compiled.*

*Details: [Interactive Books](05-interactive-books.md).*

## Part 4: Build a project

**1.** Open **Algorithms & Data Structures** from the Library and click **Projects** in the toolbar.

**2.** Open the first project. Read the brief and look at the first milestone.

![A project: what to build](images/project-brief.png)

*A project: what to build.*

**3.** Scroll down to **Bind Local Folder**. Type the full path of a new folder, such as `/Users/you/projects/autocomplete`. Click **Scaffold Starter Files…**, choose a test tool, and click **Create**. The app makes the folder with a README, a stub and a failing test.

**4.** Click **Run Tests**. It fails. That is the starting point.

![Running the tests of the starter project. It fails on purpose until you write the code](images/project-tests-fail.png)

*Running the tests of the starter project. It fails on purpose until you write the code.*

**5.** Open the folder in your editor, write the code, come back, and run the tests again until they pass.

**6.** Click **Inspect Diff & Audit Milestone** for a review. Fix the gaps, then click **Mark Milestone Complete**.

*Details: [Projects](09-projects.md).*

## Part 5: Keep it going

Open the Library each day.

- **Up Next** has your next lesson.
- **Active Recall Inbox** has lessons due for a quick check. Do these first; they are short.
- Every now and then, click **Backup Progress**.

![The Library four days after finishing a sprint](images/home-with-progress.png)

*The Library four days after finishing a sprint.*

*Details: [Library](03-library.md), [Progress and reviews](10-progress-and-reviews.md).*

## Part 6: Share it (desktop app)

- To give someone a course they can edit, click **Export .atelier** on its card.
- To give people something they can just open, click **Export Static Website**.

![Export Static Website](images/desk-export.png)

*Export Static Website.*

*Details: [Desktop and sharing](12-desktop-and-sharing.md).*
