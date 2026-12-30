import type {
  BookBlueprint,
  BookChapter,
  ChapterManifest,
  CourseManifest,
} from "@atelier/schema";
import type {
  ExplanationDepth,
  NodeMasteryStatus,
  PersistedCourseState,
} from "./persistence";
import { getFlag } from "../flags";

const KEY_SEPARATOR = "::";

/** Mastery at which the player offers to compile the next chapter. */
export const PRECOMPILE_MASTERY_PERCENT = 70;

/**
 * Lesson ids are only unique within a chapter, so learner state for the whole
 * book is keyed by `chapterId::lessonId`.
 */
export function lessonKey(chapterId: string, lessonId: string): string {
  return `${chapterId}${KEY_SEPARATOR}${lessonId}`;
}

export function chapterIdFromKey(key: string): string | null {
  const index = key.indexOf(KEY_SEPARATOR);
  return index > 0 ? key.slice(0, index) : null;
}

export function isMastered(status: NodeMasteryStatus | undefined): boolean {
  return status === "mastered" || status === "pre-mastered";
}

export interface ChapterProgress {
  mastered: number;
  total: number;
  percent: number;
}

export function chapterProgress(
  chapter: BookChapter,
  mastery: PersistedCourseState["mastery"],
): ChapterProgress {
  const total = chapter.lessonOutlines.length;
  const mastered = chapter.lessonOutlines.filter((lesson) =>
    isMastered(mastery[lessonKey(chapter.id, lesson.id)]),
  ).length;
  return { mastered, total, percent: Math.round((mastered / total) * 100) };
}

/** The next chapter, when it still needs compiling and the learner is nearly ready for it. */
export function chapterToPrecompile(
  book: BookBlueprint,
  chapterId: string,
  mastery: PersistedCourseState["mastery"],
): BookChapter | null {
  const index = book.chapters.findIndex((c) => c.id === chapterId);
  const current = book.chapters[index];
  const next = book.chapters[index + 1];
  if (!current || !next || next.status === "ready") return null;
  return chapterProgress(current, mastery).percent >= PRECOMPILE_MASTERY_PERCENT
    ? next
    : null;
}

/** Placeholder nodes let a planned chapter appear in every layout before it is compiled. */
function outlineNodes(chapter: BookChapter): CourseManifest["nodes"] {
  return chapter.lessonOutlines.map((lesson, index) => ({
    id: lesson.id,
    title: lesson.title,
    dayIndex: 1,
    estimatedMinutes: lesson.estimatedMinutes,
    prerequisites: index > 0 ? [chapter.lessonOutlines[index - 1]!.id] : [],
    prunedByTimeBudget: false,
    activeModes: [],
    position: { x: 80 + index * 340, y: 120 },
    blocks: [],
  }));
}

/**
 * Presents one chapter as a sprint manifest so the whole lesson runtime (mastery,
 * sandboxes, tutor, reviews) works on books unchanged. Milestone projects replace
 * the capstone, so that field is an unused stub.
 */
export function toChapterCourseManifest(
  book: BookBlueprint,
  chapter: BookChapter,
  compiled: ChapterManifest | null,
): CourseManifest {
  const key = (id: string) => lessonKey(chapter.id, id);
  const { sources } = book.request;
  const extra = chapter.chapterSources;
  const merge = (a: string[], b: string[] = []) => [...new Set([...a, ...b])];

  return {
    version: "1.0",
    compiledAt: compiled?.compiledAt ?? book.compiledAt,
    request: {
      ...book.request,
      sources: {
        ...sources,
        confluenceSpaces: merge(sources.confluenceSpaces, extra?.confluenceSpaces),
        jiraProjects: merge(sources.jiraProjects, extra?.jiraProjects),
        slackChannels: merge(sources.slackChannels, extra?.slackChannels),
        githubRepos: merge(sources.githubRepos, extra?.githubRepos),
        localPaths: merge(sources.localPaths, extra?.localPaths),
      },
    },
    citations: compiled?.citations ?? [],
    calibrationQuestions: (compiled?.calibrationQuestions ?? []).map((q) => ({
      ...q,
      unlocksNodeId: key(q.unlocksNodeId),
    })),
    nodes: (compiled?.nodes ?? outlineNodes(chapter)).map((node) => ({
      ...node,
      id: key(node.id),
      prerequisites: node.prerequisites.map(key),
    })),
    capstone: {
      title: chapter.title,
      brief: chapter.summary,
      estimatedMinutes: 0,
      evaluationRubric: [],
    },
  };
}

/** Why a lesson deserves another look, or null when nothing went wrong. */
export function weakSpotReason(
  key: string,
  state: PersistedCourseState,
): string | null {
  const prefix = `${key}${KEY_SEPARATOR}`;
  const drafts = Object.entries(state.sandboxDrafts)
    .filter(([blockKey]) => blockKey.startsWith(prefix))
    .map(([, draft]) => draft);
  if (drafts.some((d) => d.results?.some((result) => !result.passed))) {
    return "Sandbox still failing";
  }
  if (state.spacedReviews[key]?.history.at(-1)?.outcome === "reinforce") {
    return "Missed the last spaced review";
  }
  const attempts = Math.max(
    0,
    ...Object.entries(state.retrievalGates)
      .filter(([blockKey]) => blockKey.startsWith(prefix))
      .map(([, gate]) => gate.attempts),
  );
  if (attempts > 1) return `Took ${attempts} attempts on a recall question`;
  const runs = Math.max(0, ...drafts.map((d) => d.runCount));
  if (runs >= 3) return `Needed ${runs} sandbox runs`;
  return null;
}

export interface LearnerContext {
  learnerProfile: {
    masteredConcepts: string[];
    misconceptions: string[];
    explanationDepth: ExplanationDepth;
  };
  priorChapters: Array<{
    chapterId: string;
    title: string;
    masteryPercent: number;
    weakSpots: Array<{ lesson: string; reason: string }>;
    practiceFocus?: Array<{ lesson: string; focus: "reinforce" | "stretch" }>;
  }>;
}

/** Study results from every chapter before `chapterId`, for adapting its compile. */
export function buildLearnerContext(
  book: BookBlueprint,
  chapterId: string,
  state: PersistedCourseState,
): LearnerContext {
  const index = book.chapters.findIndex((c) => c.id === chapterId);
  const mastered = new Set(state.learnerProfile.masteredConcepts);
  const adaptive = getFlag("adaptive-mentor") === "on";

  const priorChapters = book.chapters.slice(0, Math.max(0, index)).map((chapter) => {
    const progress = chapterProgress(chapter, state.mastery);
    const weakSpots: Array<{ lesson: string; reason: string }> = [];
    const practiceFocus: Array<{ lesson: string; focus: "reinforce" | "stretch" }> = [];
    for (const lesson of chapter.lessonOutlines) {
      const key = lessonKey(chapter.id, lesson.id);
      const done = isMastered(state.mastery[key]);
      const focus = state.lessonNotes[key]?.practiceFocus;
      if (adaptive && focus) {
        practiceFocus.push({ lesson: lesson.title, focus });
      }
      const reason = weakSpotReason(key, state) ?? (done ? null : "Not mastered yet");
      if (reason) weakSpots.push({ lesson: lesson.title, reason });
      else mastered.add(lesson.title);
    }
    return {
      chapterId: chapter.id,
      title: chapter.title,
      masteryPercent: progress.percent,
      weakSpots,
      ...(practiceFocus.length ? { practiceFocus } : {}),
    };
  });

  return {
    learnerProfile: { ...state.learnerProfile, masteredConcepts: [...mastered] },
    priorChapters,
  };
}
