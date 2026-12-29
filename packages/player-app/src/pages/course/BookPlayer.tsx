import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { BookBlueprint, BookChapter } from "@atelier/schema";
import { useDesignSystem } from "../../design-system";
import { getFlag } from "../../flags";
import { readBookmark } from "../../runtime/studySession";
import { chapterCommandFor } from "../../intake/request";
import {
  EditorialLayout,
  InstrumentLayout,
  SpatialLayout,
  type BookNav,
  type ShellNode,
} from "../../layouts";
import { getCurrentSearchParams, isAuthoringEnabled } from "../../platform";
import {
  chapterIdFromKey,
  chapterToPrecompile,
  lessonKey,
  toChapterCourseManifest,
} from "../../runtime/bookRuntime";
import { useCompileJob } from "../../runtime/compileManager";
import { loadBookChapter, type ChapterLookupResult } from "../../runtime/courseRegistry";
import {
  CourseRuntimeProvider,
  useCourseRuntime,
} from "../../runtime/CourseRuntimeContext";
import type { PersistedCourseState } from "../../runtime/persistence";
import {
  bookSequence,
  buildBookChapters,
  buildOverviewNodes,
  chapterCode,
  projectIdFromKey,
  projectKey,
  resumeKey,
} from "./bookNav";
import { CalibrationPanel } from "./CalibrationPanel";
import { BookProjectsHub } from "./CapstoneView";
import { ChapterCompileControl, compileChapter } from "./ChapterCompileControl";
import { CourseToolbar } from "./CourseToolbar";
import { useLessonShellNodes, type LessonShellOptions } from "./lessonShellNodes";
import { MentorSidebar } from "./MentorSidebar";
import {
  ProjectBriefPane,
  ProjectWorkspaceStage,
  computeProjectProgress,
} from "./ProjectWorkspaceView";

interface BookRoute {
  /** Lesson key or `project:<id>`. */
  key: string;
  overview: boolean;
  projectsHub: boolean;
}

/** Reads ?node=, ?review=, ?chapter=, ?project= and ?view=overview|projects. */
function readRoute(book: BookBlueprint, state: PersistedCourseState): BookRoute {
  const params = getCurrentSearchParams();
  const view = params.get("view");
  const overview = view === "overview";
  const projectsHub = view === "projects";

  const projectId = params.get("project");
  if (projectId && book.projects.some((p) => p.id === projectId)) {
    return { key: projectKey(projectId), overview, projectsHub };
  }
  const node = params.get("node") ?? params.get("review");
  const nodeChapter = node && chapterIdFromKey(node);
  if (node && book.chapters.some((c) => c.id === nodeChapter)) {
    return { key: node, overview, projectsHub };
  }
  const chapter = book.chapters.find((c) => c.id === params.get("chapter"));
  if (chapter) {
    return {
      key: lessonKey(chapter.id, chapter.lessonOutlines[0]!.id),
      overview,
      projectsHub,
    };
  }
  if (!overview && !projectsHub && getFlag("daily-sessions") === "on") {
    const saved = readBookmark(book.request.slug);
    if (saved && book.chapters.some((c) => c.status === "ready" &&
      c.lessonOutlines.some((lesson) => lessonKey(c.id, lesson.id) === saved.nodeId))) {
      return { key: saved.nodeId, overview: false, projectsHub: false };
    }
  }
  // A learner who has not started sees the whole map first in Spatial Studio.
  return {
    key: resumeKey(book, state),
    overview: !projectsHub && (overview || state.activeNodeId === undefined),
    projectsHub,
  };
}

/** Builds a course URL that keeps unrelated parameters such as ?mode= and ?studio=. */
function routePath(slug: string, route: BookRoute): string {
  const params = getCurrentSearchParams();
  for (const name of ["node", "review", "chapter", "project", "view", "day"]) {
    params.delete(name);
  }
  const projectId = projectIdFromKey(route.key);
  if (projectId) params.set("project", projectId);
  else params.set("node", route.key);
  if (route.projectsHub) params.set("view", "projects");
  else if (route.overview) params.set("view", "overview");
  return `/course/${encodeURIComponent(slug)}?${params.toString()}`;
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function chapterIdForKey(book: BookBlueprint, key: string): string {
  const projectId = projectIdFromKey(key);
  const id = projectId
    ? book.projects.find((p) => p.id === projectId)?.unlocksAfterChapterId
    : chapterIdFromKey(key);
  return book.chapters.some((c) => c.id === id) ? id! : book.chapters[0]!.id;
}

export function BookPlayer({
  book,
  initialState,
  reload,
  navigate,
}: {
  book: BookBlueprint;
  initialState: PersistedCourseState;
  reload: () => void;
  navigate: (path: string) => void;
}) {
  const slug = book.request.slug;
  const [route, setRoute] = useState<BookRoute>(() => readRoute(book, initialState));
  const targetChapterId = chapterIdForKey(book, route.key);
  const [loaded, setLoaded] = useState<{
    chapterId: string;
    lookup: ChapterLookupResult;
  } | null>(null);

  // The previous chapter stays on screen until the next one has loaded.
  useEffect(() => {
    let cancelled = false;
    const target = book.chapters.find((c) => c.id === targetChapterId);
    const lookup: Promise<ChapterLookupResult> =
      target?.status === "ready"
        ? loadBookChapter(slug, targetChapterId)
        : Promise.resolve({ status: "planned" });
    void lookup
      .catch(
        (err: unknown): ChapterLookupResult => ({
          status: "invalid",
          issues: [err instanceof Error ? err.message : String(err)],
        }),
      )
      .then((result) => {
        if (!cancelled) setLoaded({ chapterId: targetChapterId, lookup: result });
      });
    return () => {
      cancelled = true;
    };
  }, [book, slug, targetChapterId]);

  useEffect(() => {
    const sync = () => setRoute(readRoute(book, initialState));
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, [book, initialState]);

  const go = useCallback(
    (next: BookRoute) => {
      setRoute(next);
      navigate(routePath(slug, next));
    },
    [navigate, slug],
  );
  const openKey = useCallback(
    (key: string) => go({ key, overview: false, projectsHub: false }),
    [go],
  );
  const openOverview = useCallback(
    () => go({ key: route.key, overview: true, projectsHub: false }),
    [go, route.key],
  );
  const toggleProjectsHub = useCallback(
    () =>
      go({
        key: route.key,
        overview: false,
        projectsHub: !route.projectsHub,
      }),
    [go, route.key, route.projectsHub],
  );

  const chapter = book.chapters.find((c) => c.id === loaded?.chapterId);
  const compiled = loaded?.lookup.status === "ready" ? loaded.lookup.manifest : null;
  const manifest = useMemo(
    () => (chapter ? toChapterCourseManifest(book, chapter, compiled) : null),
    [book, chapter, compiled],
  );

  if (!loaded || !chapter || !manifest) {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">BOOK // LOADING</div>
        <h1>Opening “{book.request.topic}”…</h1>
      </main>
    );
  }

  return (
    <CourseRuntimeProvider
      manifest={manifest}
      chapterId={chapter.id}
      requestedNodeId={route.key}
      onNodeSelected={openKey}
    >
      <BookShell
        book={book}
        chapter={chapter}
        chapterReady={compiled !== null}
        chapterIssues={loaded.lookup.status === "invalid" ? loaded.lookup.issues : []}
        projectId={projectIdFromKey(route.key)}
        overview={route.overview}
        projectsHub={route.projectsHub}
        openKey={openKey}
        openOverview={openOverview}
        toggleProjectsHub={toggleProjectsHub}
        reload={reload}
        navigate={navigate}
      />
    </CourseRuntimeProvider>
  );
}

function BookShell({
  book,
  chapter,
  chapterReady,
  chapterIssues,
  projectId,
  overview,
  projectsHub,
  openKey,
  openOverview,
  toggleProjectsHub,
  reload,
  navigate,
}: {
  book: BookBlueprint;
  chapter: BookChapter;
  chapterReady: boolean;
  chapterIssues: string[];
  projectId: string | null;
  overview: boolean;
  projectsHub: boolean;
  openKey: (key: string) => void;
  openOverview: () => void;
  toggleProjectsHub: () => void;
  reload: () => void;
  navigate: (path: string) => void;
}) {
  const { design } = useDesignSystem();
  const { state, activeNodeId, setActiveNodeId, mentorOpen } = useCourseRuntime();
  const activeProject = useMemo(
    () => (projectId ? book.projects.find((p) => p.id === projectId) ?? null : null),
    [book.projects, projectId],
  );

  const shellOptions = useMemo<LessonShellOptions>(
    () => ({
      chapterOrder: chapter.order,
      planned: chapterReady
        ? undefined
        : (nodeId) => {
            const lesson = chapter.lessonOutlines.find(
              (l) => lessonKey(chapter.id, l.id) === nodeId,
            );
            return {
              subtitle: lesson?.objective || "Planned lesson",
              body: (
                <PlannedChapter
                  book={book}
                  chapter={chapter}
                  issues={chapterIssues}
                  state={state}
                  onReload={reload}
                />
              ),
            };
          },
    }),
    [book, chapter, chapterIssues, chapterReady, reload, state],
  );
  const lessonNodes = useLessonShellNodes(shellOptions);

  const chapters = useMemo(
    () =>
      buildBookChapters(book, state, { chapterId: chapter.id, nodes: lessonNodes }),
    [book, chapter.id, lessonNodes, state],
  );

  const allProjectChoices = useMemo(
    () =>
      book.projects.map((p, index) => ({
        id: p.id,
        code: `P${index + 1}`,
        title: p.title,
      })),
    [book.projects],
  );

  const renderProject = useCallback(
    (id: string) => {
      const project = book.projects.find((p) => p.id === id);
      if (!project) return { narrative: null, stage: null };
      const gate = chapters.find((c) => c.id === project.unlocksAfterChapterId);
      return {
        narrative: (
          <ProjectBriefPane
            project={project}
            unlockTitle={gate && gate.progress.percent < 100 ? gate.title : null}
            allProjects={allProjectChoices}
            onSelectProject={(nextId) => openKey(projectKey(nextId))}
            onOpenProjectsHub={toggleProjectsHub}
          />
        ),
        stage: <ProjectWorkspaceStage project={project} />,
      };
    },
    [allProjectChoices, book.projects, chapters, openKey, toggleProjectsHub],
  );

  const spatial = design === "spatial";
  const mapOpen = spatial && (overview || projectId !== null);
  const overviewNodes = useMemo(
    () => buildOverviewNodes(book, chapters, state, renderProject),
    [book, chapters, renderProject, state],
  );

  let nodes: ShellNode[] = lessonNodes;
  let activeId = activeNodeId;
  if (mapOpen) {
    nodes = overviewNodes;
    activeId = projectId ? projectKey(projectId) : "";
  } else if (projectId) {
    activeId = projectKey(projectId);
    nodes = overviewNodes.filter((node) => node.id === activeId);
  }

  const sequence = useMemo(() => bookSequence(chapters), [chapters]);
  const nav: BookNav = {
    chapters,
    activeChapterId: chapter.id,
    activeKey: projectId ? projectKey(projectId) : activeNodeId,
    sequence,
    onOpen: openKey,
    overviewOpen: mapOpen,
    onOpenOverview: openOverview,
  };

  const selectNode = (id: string) => {
    const target = mapOpen ? chapters.find((c) => c.id === id) : undefined;
    if (target) {
      const unfinished = target.lessons.find(
        (l) => l.masteryStatus !== "mastered" && l.masteryStatus !== "pre-mastered" &&
          l.masteryStatus !== "completed",
      );
      openKey((unfinished ?? target.lessons[0]!).key);
    } else if (projectIdFromKey(id)) {
      openKey(id);
    } else {
      setActiveNodeId(id);
    }
  };

  const lessonTitles = useMemo(
    () => new Map(sequence.map((item) => [item.key, item.title])),
    [sequence],
  );
  const bookProgress = chapters.reduce(
    (sum, c) => ({
      mastered: sum.mastered + c.progress.mastered,
      total: sum.total + c.progress.total,
    }),
    { mastered: 0, total: 0 },
  );
  const { days, minutesPerDay } = book.request.timeBudget;

  const completedProjects = useMemo(
    () =>
      book.projects.filter((project) => {
        const prog = computeProjectProgress(
          project,
          state.projectWorkspaces[project.id],
        );
        return prog.totalMilestones > 0 && prog.percent === 100;
      }).length,
    [book.projects, state.projectWorkspaces],
  );

  const toolbarBook = {
    lessonOpen: !projectId && !mapOpen && !projectsHub,
    bookProgress: mapOpen || projectsHub ? bookProgress : undefined,
    chapterReady,
    lessonTitles,
    recompileCommand: chapterCommandFor(book.request.slug, chapter.id),
    recompileChapter: () => compileChapter(book, chapter, state),
    projects:
      book.projects.length > 0
        ? {
            completed: completedProjects,
            total: book.projects.length,
            hubOpen: projectsHub,
            onToggleHub: toggleProjectsHub,
          }
        : undefined,
  };

  const shellProps = {
    courseTitle: book.request.topic,
    courseSubtitle: mapOpen
      ? `${countOf(chapters.length, "chapter")} · ${countOf(book.projects.length, "project")}`
      : `${chapterCode(chapter)} · ${chapter.title}`,
    timeBudgetLabel: `${days} DAYS × ${minutesPerDay} MIN`,
    nodes,
    activeNodeId: activeId,
    onSelectNode: selectNode,
    book: nav,
    topSlot: (
      <>
        <CourseToolbar navigate={navigate} book={toolbarBook} />
        {projectId || mapOpen ? null : <CalibrationPanel key={chapter.id} />}
        <NextChapterOffer book={book} chapter={chapter} state={state} />
      </>
    ),
  };

  const mainContent = projectsHub ? (
    <div className="al-course-capstone-shell">
      <CourseToolbar navigate={navigate} book={toolbarBook} />
      <BookProjectsHub
        book={book}
        chapters={chapters}
        onOpenProject={(id) => openKey(projectKey(id))}
        onReturnToLessons={() => {
          if (projectId) {
            openKey(lessonKey(chapter.id, chapter.lessonOutlines[0]!.id));
          } else {
            toggleProjectsHub();
          }
        }}
      />
    </div>
  ) : design === "instrument" ? (
    <InstrumentLayout {...shellProps} />
  ) : spatial ? (
    <SpatialLayout {...shellProps} />
  ) : (
    <EditorialLayout {...shellProps} />
  );

  return (
    <div
      className="al-course-workspace"
      data-mentor-open={mentorOpen ? "true" : "false"}
    >
      <div className="al-course-workspace__main">{mainContent}</div>
      <MentorSidebar activeProject={activeProject} chapterReady={chapterReady} />
    </div>
  );
}

function PlannedChapter({
  book,
  chapter,
  issues,
  state,
  onReload,
}: {
  book: BookBlueprint;
  chapter: BookChapter;
  issues: string[];
  state: PersistedCourseState;
  onReload: () => void;
}) {
  return (
    <div className="al-planned" data-testid="planned-chapter">
      <p>{chapter.summary}</p>
      {issues.length > 0 ? (
        <div className="al-planned__note" data-tone="fail" role="alert">
          This chapter was compiled, but its manifest is invalid. Compile it again to fix it.
          <ul>
            {issues.slice(0, 5).map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="al-planned__note">
          {chapterCode(chapter)} is planned but not compiled yet. Compiling now adapts it to your
          results so far.
        </p>
      )}
      <ChapterCompileControl book={book} chapter={chapter} state={state} onReload={onReload} />
      {chapter.plannedVisualizers.length > 0 ? (
        <>
          <h3 className="al-project__h4">Planned simulations</h3>
          <ul>
            {chapter.plannedVisualizers.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Offers to compile the next chapter in the background once this one is mostly mastered. */
function NextChapterOffer({
  book,
  chapter,
  state,
}: {
  book: BookBlueprint;
  chapter: BookChapter;
  state: PersistedCourseState;
}) {
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const job = useCompileJob(book.request.slug);
  const next = chapterToPrecompile(book, chapter.id, state.mastery);
  const alreadyRequested =
    job?.status === "running" ||
    (job?.target.kind === "chapter" && job.target.chapterId === next?.id);

  if (!next || dismissedId === next.id || alreadyRequested || !isAuthoringEnabled()) {
    return null;
  }
  return (
    <div className="al-adapt-banner al-next-chapter" role="status" data-testid="next-chapter-offer">
      <div className="al-adapt-banner__text">
        <span className="al-adapt-banner__kicker">{chapterCode(next)}</span>
        <span>
          You have mastered most of this chapter. Compile “{next.title}” now so it is ready when
          you are.
        </span>
      </div>
      <div className="al-adapt-banner__actions">
        <button
          type="button"
          className="al-course-btn al-course-btn--primary"
          onClick={() => compileChapter(book, next, state)}
        >
          Compile in background
        </button>
        <button type="button" className="al-course-btn" onClick={() => setDismissedId(next.id)}>
          Not now
        </button>
      </div>
    </div>
  );
}
