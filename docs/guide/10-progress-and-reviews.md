# 10. Progress and reviews

## Mastery

In development and desktop beta builds, **evidence mode** separates finishing a lesson from showing what you know:

- **Learning** means you opened the lesson. **Practiced** means you attempted an assessment.
- **Mark complete** skips the lesson in your daily plan. It does not add to mastery, count toward unlocks or schedule a review. Use **Undo completion** to put it back.
- **Demonstrated** requires a calibration pass or all graded blocks, including recommended design decisions and hidden tests. Editing code clears the old test result. When you open a previously mastered lesson without supporting evidence, it becomes manually completed instead.
- **Retained** means you passed a due multiple-choice review on the first attempt. Self-reports and early practice do not earn that label.

Without evidence mode the original rules below apply.

| Status | Meaning |
|---|---|
| **Unstarted** | You have not touched it |
| **In progress** | You answered, ran or moved something |
| **Mastered** | You did everything that counts, or marked it yourself |
| **Pre-mastered** | You got its calibration question right |

A lesson becomes **mastered** by itself once all of these that it contains are done:

- every recall question is on the right answer,
- every fault sandbox passes all checks,
- every exercise is solved, including the hidden tests,
- every decision in a design drill has an answer,
- the teach-back has an explanation and every rubric box is ticked.

Text, simulations and worked examples do not count. If a lesson has only those, use **Mark node mastered** at the bottom.

What mastery affects:

- the counts and bars in the Library and toolbar,
- what **Up Next** picks,
- which lessons get reviews,
- in books: when the next chapter is offered (70%), when a project shows as unlocked (100% of its chapter), and what the compiler is told about you.

## Spaced review

People forget. A quick check at the right time fixes most of that. When you master a lesson, it is booked for a check in **3 days**. Remember it, and the next is **7 days** later, then **21 days**. After that it has **graduated** and will not bother you again.

```text
 mastered ──► 3 days ──► 7 days ──► 21 days ──► graduated
                ▲           │           │
                └───────────┴───────────┘
                    did not remember
```

![Spaced Review with a recall check open](images/review-drawer.png)

*Spaced Review with a recall check open.*

| # | What | What it does |
|---|---|---|
| 1 | **Lesson** | Click to open it. |
| 2 | **Schedule** | When it is due, the current gap, and stage 0 to 3. |
| 3 | **Recall Check** | Opens a question to test yourself. This is the honest way. |
| 4 | **Recalled (+next cycle)** | You remembered. Moves to the next gap: 3 → 7 → 21 days → graduated. |
| 5 | **Reinforce (3d)** | You did not. Goes back to 3 days. |
| 6 | **The question** | Taken from your saved AI practice first, then the lesson’s own questions. |

After you answer, choose what happens next:

- **Advance Schedule**: you knew it.
- **Reset to 3d**: you did not. The app suggests this one if you missed.

In evidence mode, use **Recall Check** when available. Correct answers allow you to advance; you can always choose **Reinforce**. Without evidence mode **Recalled** can also skip the question.

Some lessons have no multiple-choice question. Then you write what you remember, click **Reveal Checkpoints**, and judge yourself.

Due reviews from all courses are also [on the Library page](03-library.md#active-recall-inbox). There are no notifications; you have to open the app.

## Freshness

Sources get old. This drawer tells you which parts of a course might be out of date.

![Freshness](images/freshness.png)

*Freshness.*

| # | What | What it does |
|---|---|---|
| 1 | **Summary** | When it was compiled, how many sources, how many have drifted or been replaced. |
| 2 | **Re-check** | Runs the scan again. |
| 3 | **Badge** | **FRESH** fine · **AGING** older than 180 days · **SUPERSEDED** replaced by something newer · **OVR ACTIVE** an override is in force. |
| 4 | **Lessons affected** | Jump to the lessons that use this source. |

![Bottom of the Freshness drawer](images/freshness-foot.png)

*Bottom of the Freshness drawer.*

| # | What | What it does |
|---|---|---|
| 1 | **Re-sync command** | The exact command for your coding agent, listing only the lessons that need work. |
| 2 | **Copy or recompile** | Copy the command, or start a full recompile. |

It also lists local files you changed after the course was built. It does **not** go online to look for newer versions; it goes by dates and by what the compiler recorded.

- **Copy Re-sync Command** is for your coding agent and updates only the affected lessons. (In a book, it recompiles the chapter.)
- **Recompile Course** starts the full thing again. In the browser, that only prepares the request, as [explained here](04-new-course.md#compiling-in-the-browser).

## Capstone (sprints)

The last task of a sprint. Nobody checks it but you.

![The capstone at the end of a sprint](images/capstone.png)

*The capstone at the end of a sprint.*

| # | What | What it does |
|---|---|---|
| 1 | **Time and readiness** | Planned minutes, and how many lessons you have finished. You can start anyway. |
| 2 | **Brief** | What to build or write. |
| 3 | **Criteria met** | Counts your ticks. |
| 4 | **Rubric** | What a good answer has. You mark yourself. Be honest. |
| 5 | **Notes** | Links, numbers, decisions. Saved as you type. |
| 6 | **Return** | Back to the lessons. |
