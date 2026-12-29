# 07. Lesson blocks

A lesson is a stack of blocks. There are eight kinds. Which ones you get depends on the [learning mix](04-new-course.md#02-learning-modes) you chose.

| Block | You… | Needed for mastery? |
|---|---|---|
| [Text with sources](#text-with-sources) | read | No |
| [Recall question](#recall-questions) | answer | Yes |
| [Simulation](#simulations) | play | No |
| [Worked example](#worked-examples) | step through | No |
| [Fault sandbox](#fault-sandboxes) | fix broken code | Yes |
| [Exercise set](#exercise-sets) | write code | Yes, every problem in it |
| [Design drill](#design-drills) | estimate and decide | Yes, answer every decision |
| [Teach-back](#teach-back) | explain | Yes |

At the bottom of each lesson is this strip:

![The strip at the bottom of every lesson](images/mastery-bar-progress.png)

*The strip at the bottom of every lesson.*

| # | What | What it does |
|---|---|---|
| 1 | **Status** | unstarted → in-progress → mastered. Or pre-mastered, from calibration. |
| 2 | **Prerequisites** | Whether the lessons this one builds on are done. It is advice; nothing is ever locked. |
| 3 | **Mark complete** | In [evidence mode](10-progress-and-reviews.md#mastery), this advances the plan without awarding mastery. Older builds show **Mark node mastered** instead. |

## Text with sources

Every claim can carry its source. In the Instrument and Spatial layouts it is a small chip. In Editorial it is a note in the margin.

![Clicking a source chip](images/provenance-chip.png)

*Clicking a source chip.*

| # | What | What it does |
|---|---|---|
| 1 | **[STALE]** | An older source that has since been replaced. Kept so you know the old rule existed. |
| 2 | **[OVR]** | Override. A newer message, ticket or PR that beats the official doc. |
| 3 | **Plain chip** | A normal, trusted source. Shows the type and date. |
| 4 | **Details** | Title, date, what the conflict was, which source lost (−) and which won (+), and a link to the source if there is one. |

**Why this matters.** Real documentation disagrees with itself. A 2024 spec says one thing; a Slack thread after last month's outage says another. The compiler compares dates and decides which one counts, then shows you both so you can judge.

| Label | Meaning |
|---|---|
| Authoritative | A normal source you can trust |
| `[STALE]` / Superseded | Old. Something newer replaced it |
| `[OVR]` / Tribal override | Newer knowledge from the team that beats the official document |

If two sources disagree, believe `[OVR]` first, then plain, then `[STALE]`. The Mentor uses the same order.

## Recall questions

![A recall question answered wrong](images/gate-wrong.png)

*A recall question answered wrong.*

| # | What | What it does |
|---|---|---|
| 1 | **Type of check** | **Pre-Test** comes before the reading, so guessing is fine. **Interleaved Check** comes later and mixes in older lessons. |
| 2 | **Attempts** | How many tries, and “Misconception” or “Calibrated”. |
| 3 | **Your pick** | Wrong answers turn red. You can click another one straight away. |
| 4 | **Why it is wrong** | Every wrong option has its own explanation. This is the useful part; read it. |
| 5 | **Reveal rationale** | Shows the right answer. The lesson still needs you to click it yourself to count. |
| 6 | **Reset check** | Clears your answer and the attempt count. |

![The same question answered right](images/gate-right.png)

*The same question answered right.*

Your attempts are counted. Getting it right on the second try still counts for mastery, but in a book the lesson is marked as a weak spot.

## Simulations

With guided workshops enabled, expand **Try an experiment** below the controls. Choose a result and predict whether it will change. This captures your starting settings. Adjust one parameter and compare the two columns. The check compares the displayed results, including any rounding. In the bundled simulations, try to reach the stated target and read why the result changed.

Add a note and choose **Save comparison**. Expand the saved comparison to restore either configuration or remove the comparison. These notes stay with the lesson, including in progress backups. You can also just use the simulation without making a prediction.

![A simulation](images/simulation.png)

*A simulation.*

| # | What | What it does |
|---|---|---|
| 1 | **Title** | What you are looking at. |
| 2 | **Playback** | Step back, step forward, run, reset. Only shown when the simulation has a timeline. |
| 3 | **Picture** | Redraws as you change anything. In this one you can also click a bar to jump to that moment. |
| 4 | **Scrub number** | Drag left or right. Shift = 10× faster, Alt = 10× finer. Arrow keys work too. Double-click to type a value. |
| 5 | **Slider** | Same value, as a slider. |
| 6 | **Readouts** | Live results. Here: requests allowed (200) / rejected (429). |

Numbers in the text are linked to the simulation:

![Numbers in the text and in the simulation are the same number](images/scrub-linked.png)

*Numbers in the text and in the simulation are the same number.*

| # | What | What it does |
|---|---|---|
| 1 | **Number in the text** | I changed this from 12 to 30… |
| 2 | **Same number in the simulation** | …and this moved to 30 as well. They are one value. |
| 3 | **Picture** | The chart redrew: a bigger bucket lets more of the burst through. |

Ways to change a number:

| Do this | Result |
|---|---|
| Drag left or right | Changes in steps |
| Hold Shift while dragging | 10× bigger steps |
| Hold Alt/Option while dragging | 10× smaller steps |
| Arrow keys | One step |
| Page Up / Page Down | Ten steps |
| Home / End | Smallest / largest |
| Double-click, or Enter | Type a value |

## Worked examples

![A worked example](images/worked-example.png)

*A worked example.*

| # | What | What it does |
|---|---|---|
| 1 | **Step through** | Prev / Next. When the block is focused, ← → Home and End work too. |
| 2 | **Steps** | Jump to any step. |
| 3 | **Code** | The lines this step is about are highlighted. |
| 4 | **State table** | The values at this step. Cells that just changed are highlighted. |

## Fault sandboxes

You get code or config with a real bug in it. Find it and fix it.

![A fault sandbox after running the broken code and opening two hints](images/sandbox-fail.png)

*A fault sandbox after running the broken code and opening two hints.*

| # | What | What it does |
|---|---|---|
| 1 | **Language and problem** | What is broken. Can be TypeScript, Python, JSON or SQL. |
| 2 | **Score** | Checks passed, and how many times you have run it. |
| 3 | **Wrap / Copy / Reset** | **Wrap** folds long lines. **Copy** copies the code. **Reset** puts the broken code back and clears hints and results. |
| 4 | **Run Assertions** | Runs the checks. Same as ⌘Enter / Ctrl+Enter inside the editor. |
| 5 | **Editor** | Edit the code right here. Tab indents by two spaces. |
| 6 | **Hint ladder** | Three hints, one at a time: SYMPTOM (what you see), INVARIANT (the rule that is broken), FIX (what to change). |
| 7 | **Reveal Hint** | Shows the next one. |
| 8 | **Results** | PASS or FAIL per check, with the reason. Read the reason; it usually tells you what to fix. |

![Comparing your code with the reference fix](images/sandbox-diff.png)

*Comparing your code with the reference fix.*

| # | What | What it does |
|---|---|---|
| 1 | **Compare Reference Fix** | Appears only after you pass, or after you have opened all three hints. |
| 2 | **Apply Reference Fix** | Replaces your code with the reference answer. You still have to run it. |
| 3 | **Difference** | Red (−) is your code, green (+) is the reference. |

![The same sandbox, fixed](images/sandbox-pass.png)

*The same sandbox, fixed.*

| # | What | What it does |
|---|---|---|
| 1 | **All passing** | This is what counts towards mastering the lesson. |
| 2 | **Results** | Every check is green. |

Some sandboxes use config files instead of code:

![A JSON sandbox. Same tools, but you fix a config instead of code](images/sandbox-json.png)

*A JSON sandbox. Same tools, but you fix a config instead of code.*

**What really runs?**

| Language | What happens |
|---|---|
| TypeScript | Runs in your browser, with a 2-second limit. Page and network functions are blocked |
| Python | Runs in your browser. Downloads Python the first time |
| JSON | Values are checked one by one |
| SQL | **Not run against a database.** Without custom checks, it only looks at whether the statement is complete and whether you changed it |

Using **Apply Reference Fix** and passing counts as passing. The app trusts you.

## Exercise sets

Several problems, easy to hard. Here you write the code from a stub.

![An exercise set after running the unfinished stub](images/exercise-set.png)

*An exercise set after running the unfinished stub.*

| # | What | What it does |
|---|---|---|
| 1 | **Solved count and variation** | **Generate 1 more variation** opens the Mentor with a request for another problem like this one. |
| 2 | **Problems** | Easy to hard: Warmup, Core, Edge Case, Interview Twist. ✓ = solved. |
| 3 | **Problem** | What to write, the language, and the speed/memory to aim for. |
| 4 | **Run Tests** | Same as ⌘Enter / Ctrl+Enter. |
| 5 | **Your code** | Starts with a stub. Saved as you type. |
| 6 | **Hints** | Up to three hints: APPROACH, INVARIANT, SOLUTION. |
| 7 | **Visible tests** | Tests you can see up front. |
| 8 | **Hidden edge cases** | Extra tests. They open on their own if one fails; **Inspect Cases** shows or hides them. |

![All three solved](images/exercise-solved.png)

*All three solved.*

![A Python exercise, solved](images/exercise-python.png)

*A Python exercise, solved.*

| # | What | What it does |
|---|---|---|
| 1 | **Python** | Runs in your browser. With offline Python enabled, choose **Download Python for offline use** here or in Settings before disconnecting. Otherwise, the first run needs a connection. |
| 2 | **Score** | Visible and hidden tests together. |

**Compare Reference** appears once you solve the problem or open all the hints.

## Design drills

Back-of-the-envelope maths, then a decision.

![A design drill](images/design-drill.png)

*A design drill.*

| # | What | What it does |
|---|---|---|
| 1 | **Inputs** | Scrub numbers. The range is in brackets. |
| 2 | **Estimates** | Formula, result, and a sanity check: IN RANGE, LOW or OVER BOUND. Change an input and it recalculates. |
| 3 | **Decision** | Pick what you would do. The recommended one is marked after you choose. |
| 4 | **What it costs you** | Trade-offs, how it fails, latency and cost of your pick. |
| 5 | **Compare All Options** | Every option side by side. |

There is no wrong answer that blocks you. Any choice counts as answered; the point is to read what each one costs.

## Teach-back

Explain it to someone who does not believe you.

![Teach-back in the browser](images/teach-back.png)

*Teach-back in the browser.*

| # | What | What it does |
|---|---|---|
| 1 | **Who is asking** | A made-up sceptical colleague. |
| 2 | **Rubric score** | How many key points you have ticked. |
| 3 | **The challenge** | What you have to explain. |
| 4 | **Your explanation** | Plain words, from memory. Avoid copying from the lesson. |
| 5 | **Edge-case probes** | Follow-up questions. Open them one at a time with **Next Probe**. |
| 6 | **Self-check result** | Looks for the key points in what you wrote. It matches words, it does not understand them, so treat it as a nudge. |
| 7 | **Rubric** | DETECTED, PARTIAL or MISSING per point, with a hint for what you left out. You tick the boxes yourself, or use **Check detected**. All ticked = this block is done. |

In the desktop app, this is a real conversation with your AI:

![Teach-back in the desktop app: a real back-and-forth](images/desk-teach-back.png)

*Teach-back in the desktop app: a real back-and-forth.*

| # | What | What it does |
|---|---|---|
| 1 | **Your explanation** | Sent as your first message. |
| 2 | **Reply** | Answer the follow-ups. |
| 3 | **Send Socratic Reply** | The AI answers in character and ticks the rubric points you covered. Needs a working AI provider. |
| 4 | **Rubric** | You can still tick or untick by hand. |

## AI practice

If you save an exercise from the [Mentor](08-mentor.md#make-more-practice), it shows up at the end of the lesson with an **AI PRACTICE** badge. It does not affect mastery, but it is used first when the lesson comes up for review.

![Saved practice inside the lesson](images/bonus-saved.png)

*Saved practice inside the lesson.*

| # | What | What it does |
|---|---|---|
| 1 | **AI PRACTICE** | So you can always tell it from the original lesson. |
| 2 | **Remove** | Takes it out of the lesson again. |
