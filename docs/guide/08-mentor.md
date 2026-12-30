# 08. Mentor

The Mentor is a helper that sits next to your lesson. Open and close it with **M** or the toolbar button. It works in lessons, projects and the capstone.

**Local Mentor** uses lesson content and practice results without a live AI provider. On desktop, the sidebar shows the configured provider and identifies live replies. If a request fails, the reply is labeled **Local fallback** and the next question retries the provider.

## Optional coaching

With **Adaptive Mentor** enabled, the lesson can offer help without opening chat. Fail a coding drill twice to see a hint offer. After a pass, choose a suggested exercise or draft a practice request. A draft is not sent until you press **Ask Mentor**. After a missed simulation prediction, you can restore the starting values and try one change. For conflicting sources, expand the explanation to see which guidance takes priority.

Open **M → Learning signals & suggestions** to compare your confidence with current results, hint use, saved predictions, delayed recall and project applications. **Not rated** clears your confidence. If a review is more than 24 hours away and the Mentor suggests reinforcement, **Move review to tomorrow** brings it forward without grading you or advancing the review stage.

For a Book, **Practice in future chapters** lets you choose **Reinforce** or **Stretch** for this lesson. This adds the lesson title and your choice to future chapter compilation requests. **No preference** removes it. Your confidence, reflections and milestone links stay local and are included in progress backups. **Add to watchlist** explicitly saves a missed answer in Mentor Memory, which is shared with the configured Mentor and compiler.

Tips can be dismissed and restored from the lesson’s **Memory** panel. With daily sessions enabled, returning after at least three days away offers a recap. Mastering a chapter shows strengths and lessons worth revisiting.

![The Mentor open beside a lesson](images/mentor-overview.png)

*The Mentor open beside a lesson.*

| # | What | What it does |
|---|---|---|
| 1 | **What it is looking at** | The lesson (or project milestone) you have open. It follows you around. Each lesson keeps its own chat. |
| 2 | **Memory** | What it remembers about you. The number is how many notes there are. |
| 3 | **Stance** | How it should help: **Socratic**, **Explain**, **Review** or **Exercise**. |
| 4 | **Context** | What it can see right now: number of sources (OVR ACTIVE if one overrides another), your code and failing tests, the current simulation values, saved practice. |
| 5 | **Quick questions** | Ready-made questions. They change with the stance. |
| 6 | **Answer** | With the sources it used at the bottom, and a label saying who answered. |
| 7 | **Ask** | Enter sends, Shift+Enter makes a new line. |

## What it can see

You do not have to paste anything. It already has:

- the lesson text and its sources,
- the current numbers in the simulation,
- your code and which tests are failing,
- the project milestone you are on, with its last test run and review,
- your Memory (below).

## Four ways to help

| Stance | What it does | Good for |
|---|---|---|
| **Socratic** | Asks you a question instead of telling you | When you want to work it out |
| **Explain** (default) | Explains plainly, with sources | When you are lost |
| **Review** | Looks at your code, failing tests or milestone | When something fails and you cannot see why |
| **Exercise** | Makes a new practice block | When you want more |

## Make more practice

![Asking the Mentor for practice](images/mentor-exercise.png)

*Asking the Mentor for practice.*

| # | What | What it does |
|---|---|---|
| 1 | **Exercise stance** | Then pick Edge-case check (a question), Coding variation or Worked trace, or type your own request. Those three buttons are scrolled out of view here. |
| 2 | **Save to Lesson** | Adds it to the bottom of the lesson for good. |
| 3 | **Preview** | You can try it here before saving. |

The **Generate 1 more variation** button in exercise sets brings you here with the request already typed.

Saved practice is part of your progress. It is in your backups, and you can remove it from the lesson at any time.

## Memory

![Mentor Memory. You can edit all of it](images/mentor-memory.png)

*Mentor Memory. You can edit all of it.*

| # | What | What it does |
|---|---|---|
| 1 | **Explanation depth** | Concise, Balanced or In-Depth. |
| 2 | **Mastered concepts** | Things you already know. Add or remove your own. |
| 3 | **Recurring misconceptions** | Things you keep getting wrong. For books, both lists are also handed to the compiler when it writes the next chapter. |

Memory belongs to one course or book; it is not shared between them.

## Who is answering?

Look at the small label above each answer.

- **Browser and exported sites:** there is no AI. Answers are put together from the lesson text, its sources and your current state. It sticks to the lesson, but it cannot really hold a conversation.
- **Desktop app:** your AI from [Settings](11-settings.md) answers. If that fails, you get the simple version.

## Good to know

- Each lesson has its own chat.
- **Chats are not saved.** They disappear when you reload. Saved practice and Memory do stay.
- On a window narrower than about 1080 pixels, the Mentor covers the lesson. Close it with **M**, **Esc**, **Close**, or by clicking outside.
- On a wider window, Esc closes the Mentor only while you are typing or clicking in it. That way Esc still works for other things, such as closing a lesson sheet.
