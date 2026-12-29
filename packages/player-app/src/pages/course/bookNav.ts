import type React from "react";
import type { BookBlueprint, BookChapter } from "@atelier/schema";
import type { BookNav, BookNavChapter, ShellNode } from "../../layouts";
import {
  chapterIdFromKey,
  chapterProgress,
  isMastered,
  lessonKey,
  weakSpotReason,
} from "../../runtime/bookRuntime";
import type { PersistedCourseState } from "../../runtime/persistence";
import { computeProjectProgress } from "./ProjectWorkspaceView";

const PROJECT_PREFIX = "project:";

export function projectKey(projectId: string): string {
  return PROJECT_PREFIX + projectId;
}

export function projectIdFromKey(key: string): string | null {
  return key.startsWith(PROJECT_PREFIX) ? key.slice(PROJECT_PREFIX.length) : null;
}

export function chapterCode(chapter: Pick<BookChapter, "order">): string {
  return `CH ${String(chapter.order).padStart(2, "0")}`;
}

/** Builds the book tree. The open chapter lists its real nodes, others their outline. */
export function buildBookChapters(
  book: BookBlueprint,
  state: PersistedCourseState,
  open: { chapterId: string; nodes: ShellNode[] },
): BookNavChapter[] {
  return book.chapters.map((chapter) => {
    const progress = chapterProgress(chapter, state.mastery);
    const lessons =
      chapter.id === open.chapterId
        ? open.nodes.map((node) => ({
            key: node.id,
            code: node.code,
            title: node.title,
            estimatedMinutes: node.estimatedMinutes,
          }))
        : chapter.lessonOutlines.map((lesson, index) => ({
            key: lessonKey(chapter.id, lesson.id),
            code: `${chapter.order}.${index + 1}`,
            title: lesson.title,
            estimatedMinutes: lesson.estimatedMinutes,
          }));
    return {
      id: chapter.id,
      code: chapterCode(chapter),
      title: chapter.title,
      status: chapter.status,
      progress,
      lessons: lessons.map((lesson) => ({
        ...lesson,
        kind: "lesson" as const,
        masteryStatus: state.mastery[lesson.key] ?? ("unstarted" as const),
        attention: weakSpotReason(lesson.key, state) ?? undefined,
      })),
      projects: book.projects
        .map((project, index) => ({ project, code: `P${index + 1}` }))
        .filter(({ project }) => project.unlocksAfterChapterId === chapter.id)
        .map(({ project, code }) => {
          const projProgress = computeProjectProgress(
            project,
            state.projectWorkspaces[project.id],
          );
          const masteryStatus =
            projProgress.totalMilestones > 0 && projProgress.percent === 100
              ? ("mastered" as const)
              : projProgress.started
                ? ("in-progress" as const)
                : ("unstarted" as const);
          return {
            key: projectKey(project.id),
            kind: "project" as const,
            code,
            title: project.title,
            estimatedMinutes: project.estimatedMinutes,
            masteryStatus,
            locked: progress.percent < 100,
          };
        }),
    };
  });
}

export function bookSequence(chapters: BookNavChapter[]): BookNav["sequence"] {
  return chapters.flatMap((chapter) => [...chapter.lessons, ...chapter.projects]);
}

const COLUMN_WIDTH = 350;
const ROW_HEIGHT = 190;

/**
 * Lays out the Book DAG for Spatial Studio: a chapter's column is its longest
 * prerequisite chain, and projects sit one column after the chapter they follow.
 */
export function buildOverviewNodes(
  book: BookBlueprint,
  chapters: BookNavChapter[],
  state: PersistedCourseState,
  renderProject: (projectId: string) => {
    narrative: React.ReactNode;
    stage: React.ReactNode;
  },
): ShellNode[] {
  const columnById = new Map<string, number>();
  const rowsUsed = new Map<number, number>();
  const place = (column: number) => {
    const row = rowsUsed.get(column) ?? 0;
    rowsUsed.set(column, row + 1);
    return { x: 80 + column * COLUMN_WIDTH, y: 120 + row * ROW_HEIGHT };
  };

  const chapterNodes = book.chapters.map((chapter, index): ShellNode => {
    const column = Math.max(
      0,
      ...chapter.prerequisites.map((id) => (columnById.get(id) ?? 0) + 1),
    );
    columnById.set(chapter.id, column);
    const nav = chapters[index]!;
    const lessonCount = `${nav.lessons.length} lesson${nav.lessons.length === 1 ? "" : "s"}`;
    const started = nav.lessons.some((l) => l.masteryStatus !== "unstarted");
    return {
      id: chapter.id,
      index,
      code: nav.code,
      title: chapter.title,
      subtitle:
        chapter.status === "ready" ? lessonCount : `Planned · ${lessonCount}`,
      estimatedMinutes: chapter.estimatedMinutes,
      prerequisites: chapter.prerequisites,
      position: place(column),
      tags: [],
      masteryStatus:
        nav.progress.percent === 100 ? "mastered" : started ? "in-progress" : "unstarted",
      progress: nav.progress,
      opensLevel: true,
      narrative: null,
    };
  });

  const projectNodes = book.projects.map((project, index): ShellNode => {
    const column = (columnById.get(project.unlocksAfterChapterId) ?? 0) + 1;
    const projProgress = computeProjectProgress(
      project,
      state.projectWorkspaces[project.id],
    );
    const rendered = renderProject(project.id);
    return {
      id: projectKey(project.id),
      index: chapterNodes.length + index,
      code: `P${index + 1}`,
      title: project.title,
      subtitle: `Project · ${projProgress.completedMilestones}/${projProgress.totalMilestones} milestone${projProgress.totalMilestones === 1 ? "" : "s"}`,
      estimatedMinutes: project.estimatedMinutes,
      prerequisites: [project.unlocksAfterChapterId],
      position: place(column),
      tags: [],
      masteryStatus:
        projProgress.totalMilestones > 0 && projProgress.percent === 100
          ? "mastered"
          : projProgress.started
            ? "in-progress"
            : "unstarted",
      progress: {
        mastered: projProgress.completedMilestones,
        total: projProgress.totalMilestones,
        percent: projProgress.percent,
      },
      narrative: rendered.narrative,
      stage: rendered.stage,
    };
  });
  return [...chapterNodes, ...projectNodes];
}

/** Where to resume: the last open lesson, else the first unmastered one, else the first. */
export function resumeKey(book: BookBlueprint, state: PersistedCourseState): string {
  const keys = book.chapters.flatMap((chapter) =>
    chapter.lessonOutlines.map((lesson) => lessonKey(chapter.id, lesson.id)),
  );
  const lastChapter = state.activeNodeId && chapterIdFromKey(state.activeNodeId);
  if (state.activeNodeId && book.chapters.some((c) => c.id === lastChapter)) {
    return state.activeNodeId;
  }
  return keys.find((key) => !isMastered(state.mastery[key]) && state.mastery[key] !== "completed") ?? keys[0]!;
}
