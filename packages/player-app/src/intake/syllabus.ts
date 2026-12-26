import {
  BookBlueprintSchema,
  type BookBlueprint,
  type BookChapter,
  type CourseRequest,
  type LessonOutline,
  type MilestoneProject,
} from "@atelier/schema";
import { scopedKey } from "../platform/profileScope";

const MAX_STARTER_CHAPTERS = 12;
const LESSONS_PER_STARTER_CHAPTER = 3;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function uniqueId(prefix: string, taken: Iterable<string>, width = 1): string {
  const used = new Set(taken);
  for (let n = 1; ; n += 1) {
    const id = `${prefix}-${String(n).padStart(width, "0")}`;
    if (!used.has(id)) return id;
  }
}

function roundDownToFive(minutes: number): number {
  return Math.max(5, Math.floor(minutes / 5) * 5);
}

/**
 * A blank outline sized to the time budget: one chapter per study week plus a final
 * project. It holds placeholders only, for learners who write their own syllabus.
 */
export function createStarterBlueprint(request: CourseRequest): BookBlueprint {
  const budget = request.timeBudget.days * request.timeBudget.minutesPerDay;
  const chapterCount = Math.min(
    MAX_STARTER_CHAPTERS,
    Math.max(1, Math.round(request.timeBudget.days / 7)),
  );
  const lessonMinutes = roundDownToFive(
    (budget * 0.75) / (chapterCount * LESSONS_PER_STARTER_CHAPTER),
  );
  const chapters: BookChapter[] = Array.from({ length: chapterCount }, (_, i) => ({
    id: `ch-${pad(i + 1)}`,
    order: i + 1,
    title: `Chapter ${i + 1}`,
    summary: "",
    estimatedMinutes: lessonMinutes * LESSONS_PER_STARTER_CHAPTER,
    prerequisites: i > 0 ? [`ch-${pad(i)}`] : [],
    status: "planned",
    lessonOutlines: Array.from({ length: LESSONS_PER_STARTER_CHAPTER }, (_, j) => ({
      id: `lesson-${j + 1}`,
      title: `Lesson ${j + 1}`,
      objective: "",
      estimatedMinutes: lessonMinutes,
    })),
    plannedVisualizers: [],
  }));

  return {
    version: "1.0",
    compiledAt: new Date().toISOString(),
    request,
    chapters,
    projects: [
      {
        id: "proj-01",
        title: "Final project",
        unlocksAfterChapterId: chapters[chapters.length - 1]!.id,
        estimatedMinutes: roundDownToFive(budget * 0.2),
        brief: "",
        supportsLocalWorkspace: false,
        milestones: [
          {
            id: "milestone-1",
            title: "Milestone 1",
            brief: "",
            acceptanceChecks: [],
            rubric: [],
          },
        ],
      },
    ],
  };
}

/** Renumbers chapters and drops prerequisites that no longer point backwards. */
function withChapters(book: BookBlueprint, chapters: BookChapter[]): BookBlueprint {
  const earlier = new Set<string>();
  const renumbered = chapters.map((chapter, index) => {
    const next = {
      ...chapter,
      order: index + 1,
      prerequisites: chapter.prerequisites.filter((id) => earlier.has(id)),
    };
    earlier.add(chapter.id);
    return next;
  });
  return { ...book, chapters: renumbered };
}

function moveItem<T>(items: T[], from: number, delta: -1 | 1): T[] {
  const to = from + delta;
  if (from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = [...items];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export function updateChapter(
  book: BookBlueprint,
  chapterId: string,
  patch: Partial<Omit<BookChapter, "id" | "order">>,
): BookBlueprint {
  return withChapters(
    book,
    book.chapters.map((c) => (c.id === chapterId ? { ...c, ...patch } : c)),
  );
}

export function moveChapter(
  book: BookBlueprint,
  chapterId: string,
  delta: -1 | 1,
): BookBlueprint {
  const index = book.chapters.findIndex((c) => c.id === chapterId);
  return withChapters(book, moveItem(book.chapters, index, delta));
}

export function addChapter(book: BookBlueprint): BookBlueprint {
  const previous = book.chapters[book.chapters.length - 1];
  const id = uniqueId(
    "ch",
    // AI-drafted ids look like "ch-03-hybrid-ranking"; reserve their number too.
    book.chapters.flatMap((c) => [c.id, c.id.split("-").slice(0, 2).join("-")]),
    2,
  );
  return withChapters(book, [
    ...book.chapters,
    {
      id,
      order: book.chapters.length + 1,
      title: `Chapter ${book.chapters.length + 1}`,
      summary: "",
      estimatedMinutes: 30,
      prerequisites: previous ? [previous.id] : [],
      status: "planned",
      lessonOutlines: [
        { id: "lesson-1", title: "Lesson 1", objective: "", estimatedMinutes: 30 },
      ],
      plannedVisualizers: [],
    },
  ]);
}

/** Removes a chapter and re-attaches its projects to the nearest remaining chapter. */
export function removeChapter(book: BookBlueprint, chapterId: string): BookBlueprint {
  const index = book.chapters.findIndex((c) => c.id === chapterId);
  if (index < 0 || book.chapters.length === 1) return book;
  const chapters = book.chapters.filter((c) => c.id !== chapterId);
  const fallbackId = chapters[Math.max(0, index - 1)]!.id;
  return {
    ...withChapters(book, chapters),
    projects: book.projects.map((p) =>
      p.unlocksAfterChapterId === chapterId
        ? { ...p, unlocksAfterChapterId: fallbackId }
        : p,
    ),
  };
}

function lessonMinutes(lessons: LessonOutline[]): number {
  return lessons.reduce((sum, lesson) => sum + lesson.estimatedMinutes, 0);
}

/** Replaces a chapter's lessons, keeping any slack the chapter had beyond them. */
function withLessons(
  book: BookBlueprint,
  chapterId: string,
  edit: (lessons: LessonOutline[]) => LessonOutline[],
): BookBlueprint {
  const chapter = book.chapters.find((c) => c.id === chapterId);
  if (!chapter) return book;
  const lessonOutlines = edit(chapter.lessonOutlines);
  const slack = Math.max(
    0,
    chapter.estimatedMinutes - lessonMinutes(chapter.lessonOutlines),
  );
  return updateChapter(book, chapterId, {
    lessonOutlines,
    estimatedMinutes: lessonMinutes(lessonOutlines) + slack,
  });
}

export function addLesson(book: BookBlueprint, chapterId: string): BookBlueprint {
  return withLessons(book, chapterId, (lessons) => [
    ...lessons,
    {
      id: uniqueId("lesson", lessons.map((l) => l.id)),
      title: `Lesson ${lessons.length + 1}`,
      objective: "",
      estimatedMinutes: 20,
    },
  ]);
}

export function updateLesson(
  book: BookBlueprint,
  chapterId: string,
  lessonId: string,
  patch: Partial<Omit<LessonOutline, "id">>,
): BookBlueprint {
  return withLessons(book, chapterId, (lessons) =>
    lessons.map((l) => (l.id === lessonId ? { ...l, ...patch } : l)),
  );
}

export function moveLesson(
  book: BookBlueprint,
  chapterId: string,
  lessonId: string,
  delta: -1 | 1,
): BookBlueprint {
  return withLessons(book, chapterId, (lessons) =>
    moveItem(lessons, lessons.findIndex((l) => l.id === lessonId), delta),
  );
}

export function removeLesson(
  book: BookBlueprint,
  chapterId: string,
  lessonId: string,
): BookBlueprint {
  return withLessons(book, chapterId, (lessons) =>
    lessons.length > 1 ? lessons.filter((l) => l.id !== lessonId) : lessons,
  );
}

type Milestone = MilestoneProject["milestones"][number];

export function addProject(book: BookBlueprint): BookBlueprint {
  const project: MilestoneProject = {
    id: uniqueId(
      "proj",
      book.projects.flatMap((p) => [p.id, p.id.split("-").slice(0, 2).join("-")]),
      2,
    ),
    title: `Project ${book.projects.length + 1}`,
    unlocksAfterChapterId: book.chapters[book.chapters.length - 1]!.id,
    estimatedMinutes: 60,
    brief: "",
    supportsLocalWorkspace: false,
    milestones: [
      { id: "milestone-1", title: "Milestone 1", brief: "", acceptanceChecks: [], rubric: [] },
    ],
  };
  return { ...book, projects: [...book.projects, project] };
}

export function updateProject(
  book: BookBlueprint,
  projectId: string,
  patch: Partial<Omit<MilestoneProject, "id">>,
): BookBlueprint {
  return {
    ...book,
    projects: book.projects.map((p) => (p.id === projectId ? { ...p, ...patch } : p)),
  };
}

export function removeProject(book: BookBlueprint, projectId: string): BookBlueprint {
  return { ...book, projects: book.projects.filter((p) => p.id !== projectId) };
}

function withMilestones(
  book: BookBlueprint,
  projectId: string,
  edit: (milestones: Milestone[]) => Milestone[],
): BookBlueprint {
  const project = book.projects.find((p) => p.id === projectId);
  return project
    ? updateProject(book, projectId, { milestones: edit(project.milestones) })
    : book;
}

export function addMilestone(book: BookBlueprint, projectId: string): BookBlueprint {
  return withMilestones(book, projectId, (milestones) => [
    ...milestones,
    {
      id: uniqueId("milestone", milestones.map((m) => m.id)),
      title: `Milestone ${milestones.length + 1}`,
      brief: "",
      acceptanceChecks: [],
      rubric: [],
    },
  ]);
}

export function updateMilestone(
  book: BookBlueprint,
  projectId: string,
  milestoneId: string,
  patch: Partial<Omit<Milestone, "id">>,
): BookBlueprint {
  return withMilestones(book, projectId, (milestones) =>
    milestones.map((m) => (m.id === milestoneId ? { ...m, ...patch } : m)),
  );
}

export function removeMilestone(
  book: BookBlueprint,
  projectId: string,
  milestoneId: string,
): BookBlueprint {
  return withMilestones(book, projectId, (milestones) =>
    milestones.length > 1 ? milestones.filter((m) => m.id !== milestoneId) : milestones,
  );
}

const DRAFT_PREFIX = "atelier.syllabusDraft.";

/** Unsaved syllabus edits survive a reload; book.json on disk is the saved copy. */
export function loadSyllabusDraft(slug: string): BookBlueprint | null {
  try {
    const raw = window.localStorage.getItem(scopedKey(DRAFT_PREFIX + slug));
    const parsed = raw ? BookBlueprintSchema.safeParse(JSON.parse(raw)) : null;
    return parsed?.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveSyllabusDraft(book: BookBlueprint): void {
  try {
    window.localStorage.setItem(
      scopedKey(DRAFT_PREFIX + book.request.slug),
      JSON.stringify(book),
    );
  } catch {
    // Storage unavailable
  }
}

export function clearSyllabusDraft(slug: string): void {
  try {
    window.localStorage.removeItem(scopedKey(DRAFT_PREFIX + slug));
  } catch {
    // Storage unavailable
  }
}
