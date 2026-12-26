import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  totalBookMinutes,
  type BookBlueprint,
  type CourseManifest,
  type LearningMode,
} from "@atelier/schema";
import { readUrlStudioParam, useDesignSystem } from "../design-system";
import { MODE_META } from "../intake/modes";
import { STUDIO_META } from "../intake/studios";
import { formatRouteHref, getStorageAdapter } from "../platform";
import { listBooks, listCompiledCourses } from "../runtime/courseRegistry";
import {
  buildProgressBackupBundle,
  importProgressBackupJson,
  triggerProgressJsonDownload,
} from "../runtime/progressBackup";
import { isReviewDue } from "../runtime/spacedReview";
import {
  loadStaticCatalog,
  type StaticCatalog,
  type StaticCatalogCourse,
} from "../runtime/staticCatalog";

const GOAL_LABELS: Record<StaticCatalogCourse["goal"], string> = {
  "conceptual-fluency": "Conceptual Fluency",
  "on-call-readiness": "On-Call Readiness",
  "build-from-scratch": "Build From Scratch",
  "exam-mastery": "Exam Mastery",
};

interface CourseProgressBadge {
  masteredCount: number;
  inProgressCount: number;
  dueReviewCount: number;
  percent: number;
  status: "not-started" | "in-progress" | "completed";
}

type StatusFilter = "all" | "in-progress" | "completed" | "not-started";

function catalogEntryFromManifest(manifest: CourseManifest): StaticCatalogCourse {
  const activeNodes = manifest.nodes.filter((n) => !n.prunedByTimeBudget);
  const totalMinutes =
    activeNodes.reduce((sum, n) => sum + n.estimatedMinutes, 0) +
    manifest.capstone.estimatedMinutes;
  const widgetNames = new Set<string>();
  for (const node of manifest.nodes) {
    for (const block of node.blocks) {
      if (block.kind === "interactive-widget") {
        widgetNames.add(block.widgetComponent);
      }
    }
  }
  return {
    slug: manifest.request.slug,
    format: "sprint",
    title: manifest.request.topic,
    goal: manifest.request.goal,
    priorKnowledge: manifest.request.priorKnowledge,
    totalMinutes,
    budgetMinutes:
      manifest.request.timeBudget.days *
      manifest.request.timeBudget.minutesPerDay,
    days: manifest.request.timeBudget.days,
    minutesPerDay: manifest.request.timeBudget.minutesPerDay,
    nodeCount: activeNodes.length,
    totalNodeCount: manifest.nodes.length,
    preferredStudio: manifest.request.preferredStudio,
    allowDynamicStudioSwitch: manifest.request.allowDynamicStudioSwitch,
    modeWeights: manifest.request.modeWeights,
    compiledAt: manifest.compiledAt,
    widgetCount: widgetNames.size,
  };
}

function catalogEntryFromBook(book: BookBlueprint): StaticCatalogCourse {
  const readyChapters = book.chapters.filter((c) => c.status === "ready");
  const totalLessons = book.chapters.reduce(
    (sum, c) => sum + c.lessonOutlines.length,
    0,
  );
  const compiledLessons = readyChapters.reduce(
    (sum, c) => sum + c.lessonOutlines.length,
    0,
  );
  const widgetCount = readyChapters.reduce(
    (sum, c) => sum + c.plannedVisualizers.length,
    0,
  );
  return {
    slug: book.request.slug,
    format: "book",
    title: book.request.topic,
    goal: book.request.goal,
    priorKnowledge: book.request.priorKnowledge,
    totalMinutes: totalBookMinutes(book),
    budgetMinutes:
      book.request.timeBudget.days * book.request.timeBudget.minutesPerDay,
    days: book.request.timeBudget.days,
    minutesPerDay: book.request.timeBudget.minutesPerDay,
    nodeCount: compiledLessons > 0 ? compiledLessons : totalLessons,
    totalNodeCount: totalLessons,
    preferredStudio: book.request.preferredStudio,
    allowDynamicStudioSwitch: book.request.allowDynamicStudioSwitch,
    modeWeights: book.request.modeWeights,
    compiledAt: book.compiledAt,
    widgetCount,
    chapterCount: book.chapters.length,
    compiledChapterCount: readyChapters.length,
    projectCount: book.projects.length,
  };
}

function topModes(
  weights: Partial<Record<LearningMode, number>>,
): Array<{ id: LearningMode; label: string; weight: number }> {
  return (Object.entries(weights) as Array<[LearningMode, number]>)
    .filter(([, weight]) => typeof weight === "number" && weight > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id, weight]) => ({
      id,
      label: MODE_META[id]?.label ?? id,
      weight: Math.round(weight),
    }));
}

export function StaticAcademyHome({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const { initializeCourseDesign } = useDesignSystem();
  const [loading, setLoading] = useState(true);
  const [catalog, setCatalog] = useState<StaticCatalog | null>(null);
  const [redirectingSlug, setRedirectingSlug] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [progressBySlug, setProgressBySlug] = useState<
    Record<string, CourseProgressBadge>
  >({});
  const [progressVersion, setProgressVersion] = useState(0);
  const [backupNotice, setBackupNotice] = useState<{
    tone: "pass" | "fail";
    message: string;
  } | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadStaticCatalog().then((loaded) => {
      if (cancelled) return;
      if (loaded) {
        setCatalog(loaded);
        if (loaded.siteTitle && typeof document !== "undefined") {
          document.title = loaded.siteTitle;
        }
        if (loaded.defaultStudio) {
          const urlStudio = readUrlStudioParam();
          let savedStudio: string | null = null;
          try {
            savedStudio = window.localStorage.getItem("atelier.design");
          } catch {
            savedStudio = null;
          }
          if (!urlStudio && !savedStudio) {
            initializeCourseDesign(loaded.defaultStudio);
          }
        }
        // Single-course static export boots directly into /#/course/<slug>.
        if (loaded.courses.length === 1 && loaded.courses[0]) {
          const onlySlug = loaded.courses[0].slug;
          setRedirectingSlug(onlySlug);
          setLoading(false);
          navigate(`/course/${onlySlug}`);
          return;
        }
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [initializeCourseDesign, navigate]);

  const courses = useMemo<StaticCatalogCourse[]>(() => {
    if (catalog) {
      return catalog.courses;
    }
    return [
      ...listBooks().map((entry) => catalogEntryFromBook(entry.book)),
      ...listCompiledCourses().map((entry) =>
        catalogEntryFromManifest(entry.manifest),
      ),
    ];
  }, [catalog]);

  // Hydrate per-course progress badges from visitor's IndexedDB.
  useEffect(() => {
    if (courses.length === 0) return;
    let cancelled = false;
    const storage = getStorageAdapter();

    void Promise.all(
      courses.map(async (course) => {
        const persisted = await storage
          .loadCourseState(course.slug)
          .catch(() => null);
        const statuses = Object.values(persisted?.mastery ?? {});
        const rawMastered = statuses.filter(
          (s) => s === "mastered" || s === "pre-mastered",
        ).length;
        const masteredCount = Math.min(course.nodeCount, rawMastered);
        const inProgressCount = statuses.filter(
          (s) => s === "in-progress",
        ).length;
        const dueReviewCount = Object.values(
          persisted?.spacedReviews ?? {},
        ).filter((item) => isReviewDue(item)).length;
        const percent =
          course.nodeCount > 0
            ? Math.round((masteredCount / course.nodeCount) * 100)
            : 0;
        const status: CourseProgressBadge["status"] =
          course.nodeCount > 0 && masteredCount >= course.nodeCount
            ? "completed"
            : masteredCount > 0 || inProgressCount > 0
              ? "in-progress"
              : "not-started";

        return [
          course.slug,
          {
            masteredCount,
            inProgressCount,
            dueReviewCount,
            percent,
            status,
          },
        ] as const;
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setProgressBySlug(Object.fromEntries(pairs));
    });

    return () => {
      cancelled = true;
    };
  }, [courses, progressVersion]);

  const handleExportProgress = async () => {
    setBackupNotice(null);
    const bundle = await buildProgressBackupBundle(courses.map((c) => c.slug));
    triggerProgressJsonDownload(bundle);
    const count = Object.keys(bundle.courses).length;
    setBackupNotice({
      tone: "pass",
      message: `Exported progress snapshot (${count} course${count === 1 ? "" : "s"}).`,
    });
  };

  const handleImportProgressFile = async (file: File) => {
    setBackupNotice(null);
    try {
      const raw = await file.text();
      const res = await importProgressBackupJson(raw);
      setProgressVersion((v) => v + 1);
      setBackupNotice({
        tone: "pass",
        message: `Restored progress for ${res.importedSlugs.length} course${res.importedSlugs.length === 1 ? "" : "s"} (${res.importedSlugs.join(", ")}).`,
      });
    } catch (err) {
      setBackupNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    return courses.filter((course) => {
      const progress = progressBySlug[course.slug];
      const badgeStatus = progress?.status ?? "not-started";
      if (statusFilter !== "all" && badgeStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const modeText = topModes(course.modeWeights)
        .map((m) => m.label)
        .join(" ");
      const studioLabel =
        STUDIO_META[course.preferredStudio]?.label ?? course.preferredStudio;
      const haystack = [
        course.title,
        course.slug,
        course.format === "book" ? "book interactive book" : "sprint",
        GOAL_LABELS[course.goal] ?? course.goal,
        course.priorKnowledge,
        studioLabel,
        modeText,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [courses, progressBySlug, query, statusFilter]);

  const totals = useMemo(() => {
    let totalMinutes = 0;
    let totalNodes = 0;
    let masteredNodes = 0;
    for (const c of courses) {
      totalMinutes += c.totalMinutes;
      totalNodes += c.nodeCount;
      masteredNodes += progressBySlug[c.slug]?.masteredCount ?? 0;
    }
    return { totalMinutes, totalNodes, masteredNodes };
  }, [courses, progressBySlug]);

  if (redirectingSlug) {
    return (
      <main className="al-home" data-testid="static-single-course-boot">
        <header className="al-intake__masthead">
          <span className="al-intake__kicker">Atelier Learn · Static Player</span>
          <h1 className="al-intake__title">Opening course…</h1>
        </header>
      </main>
    );
  }

  const siteTitle =
    catalog?.siteTitle ||
    (courses.length > 1 ? "Atelier Learn Academy" : "Your courses");
  const isEmpty = !loading && courses.length === 0;

  return (
    <main className="al-academy" data-testid="static-academy-home">
      <header className="al-intake__masthead al-academy__head">
        <span className="al-intake__kicker">
          {courses.length > 1
            ? "Atelier Learn · Static Player · Academy Portal"
            : "Atelier Learn · Static Player"}
        </span>
        <h1 className="al-intake__title">
          {isEmpty ? "No compiled courses bundled" : siteTitle}
        </h1>
        {isEmpty ? (
          <p className="al-intake__lede">
            This read-only static export contains no compiled course manifests yet.
          </p>
        ) : (
          <div className="al-academy__metrics" aria-label="Academy summary">
            <span>
              {String(courses.length).padStart(2, "0")}{" "}
              {courses.length === 1 ? "course" : "courses"}
            </span>
            <span>{totals.totalMinutes} total min</span>
            <span>
              {String(totals.masteredNodes).padStart(2, "0")}/
              {String(totals.totalNodes).padStart(2, "0")} nodes mastered
            </span>
          </div>
        )}
        {!isEmpty ? (
          <div className="al-academy__backup-bar">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => void handleExportProgress()}
            >
              Export Progress JSON
            </button>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => importInputRef.current?.click()}
            >
              Import Progress JSON
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="al-dropzone__input"
              aria-label="Import progress JSON file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImportProgressFile(file);
                  e.target.value = "";
                }
              }}
            />
          </div>
        ) : null}
        {backupNotice ? (
          <p
            className="al-intake-hint"
            data-tone={backupNotice.tone}
            role="status"
            data-testid="academy-progress-notice"
          >
            {backupNotice.message}
          </p>
        ) : null}
      </header>

      {loading && courses.length === 0 ? (
        <p className="al-intake-hint">Loading academy catalog…</p>
      ) : null}

      {courses.length > 1 ? (
        <section
          className="al-academy__controls"
          aria-label="Filter academy courses"
        >
          <input
            type="search"
            className="al-intake-input al-academy__search"
            aria-label="Search academy courses"
            placeholder="Search courses by title, slug, goal, or learning mode…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div
            className="al-academy__filters"
            role="group"
            aria-label="Filter by progress"
          >
            {(
              [
                ["all", "All"],
                ["in-progress", "In progress"],
                ["completed", "Completed"],
                ["not-started", "Not started"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="al-academy__filter-btn"
                data-active={statusFilter === value ? "true" : "false"}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {courses.length > 0 && filteredCourses.length === 0 ? (
        <p className="al-intake-hint" data-testid="academy-empty-search">
          No courses match “{query.trim() || statusFilter}”.
        </p>
      ) : null}

      {filteredCourses.length > 0 ? (
        <ul className="al-academy__grid" data-testid="academy-course-list">
          {filteredCourses.map((course) => {
            const progress = progressBySlug[course.slug] ?? {
              masteredCount: 0,
              inProgressCount: 0,
              dueReviewCount: 0,
              percent: 0,
              status: "not-started" as const,
            };
            const modes = topModes(course.modeWeights);
            const studioLabel =
              STUDIO_META[course.preferredStudio]?.label ?? "Editorial Lab";
            const badgeTone =
              progress.status === "completed"
                ? "pass"
                : progress.status === "in-progress"
                  ? "active"
                  : "pending";
            const badgeText =
              progress.status === "completed"
                ? `Completed · ${String(progress.masteredCount).padStart(2, "0")}/${String(course.nodeCount).padStart(2, "0")}`
                : progress.status === "in-progress"
                  ? `In progress · ${String(progress.masteredCount).padStart(2, "0")}/${String(course.nodeCount).padStart(2, "0")} (${progress.percent}%)`
                  : `Not started · 00/${String(course.nodeCount).padStart(2, "0")}`;

            return (
              <li
                key={course.slug}
                className="al-academy__row"
                data-testid={`academy-course-${course.slug}`}
              >
                <div className="al-academy__row-main">
                  <div className="al-academy__row-top">
                    <span className="al-home__slug">{course.slug}</span>
                    {course.format === "book" ? (
                      <span
                        className="al-intake-badge"
                        data-tone="pass"
                        data-testid={`academy-book-badge-${course.slug}`}
                      >
                        Book
                      </span>
                    ) : null}
                    <span className="al-academy__goal">
                      {GOAL_LABELS[course.goal] ?? course.goal}
                    </span>
                    <span className="al-home__meta">{studioLabel}</span>
                  </div>

                  <h2 className="al-academy__course-title">
                    <a
                      href={formatRouteHref(`/course/${course.slug}`)}
                      className="al-home__link"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate(`/course/${course.slug}`);
                      }}
                    >
                      {course.title}
                    </a>
                  </h2>

                  <div className="al-academy__row-stats">
                    <span>
                      {course.totalMinutes} min ({course.days}d ×{" "}
                      {course.minutesPerDay}m)
                    </span>
                    {course.format === "book" &&
                    typeof course.chapterCount === "number" ? (
                      <span>
                        {String(course.compiledChapterCount ?? course.chapterCount).padStart(
                          2,
                          "0",
                        )}
                        /{String(course.chapterCount).padStart(2, "0")} chapters
                      </span>
                    ) : null}
                    <span>
                      {String(course.nodeCount).padStart(2, "0")}{" "}
                      {course.format === "book" ? "lessons" : "nodes"}
                    </span>
                    {course.format === "book" &&
                    typeof course.projectCount === "number" &&
                    course.projectCount > 0 ? (
                      <span>
                        {String(course.projectCount).padStart(2, "0")}{" "}
                        {course.projectCount === 1 ? "project" : "projects"}
                      </span>
                    ) : null}
                    {course.widgetCount > 0 ? (
                      <span>
                        {String(course.widgetCount).padStart(2, "0")}{" "}
                        {course.widgetCount === 1 ? "simulation" : "simulations"}
                      </span>
                    ) : null}
                    {modes.length > 0 ? (
                      <span className="al-academy__modes">
                        {modes.map((m) => `${m.label} ${m.weight}%`).join(" · ")}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="al-academy__row-side">
                  <div className="al-academy__progress">
                    <span
                      className="al-intake-badge al-academy__progress-badge"
                      data-tone={badgeTone}
                      data-testid={`academy-progress-${course.slug}`}
                    >
                      {badgeText}
                    </span>
                    {progress.dueReviewCount > 0 ? (
                      <span className="al-academy__due">
                        {progress.dueReviewCount} review
                        {progress.dueReviewCount === 1 ? "" : "s"} due
                      </span>
                    ) : null}
                    <div
                      className="al-academy__bar"
                      role="progressbar"
                      aria-label={`${course.title} progress`}
                      aria-valuenow={progress.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="al-academy__bar-fill"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>

                  <a
                    href={formatRouteHref(`/course/${course.slug}`)}
                    className="al-intake-btn"
                    data-variant="primary"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/course/${course.slug}`);
                    }}
                  >
                    {progress.status === "completed"
                      ? "Review →"
                      : progress.status === "in-progress"
                        ? "Continue →"
                        : "Open studio →"}
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      <footer className="al-studio-home__footer">
        <a
          href={formatRouteHref("/credits")}
          className="al-intake-btn"
          data-variant="ghost"
          onClick={(e) => {
            e.preventDefault();
            navigate("/credits");
          }}
        >
          Credits &amp; licence
        </a>
      </footer>
    </main>
  );
}
