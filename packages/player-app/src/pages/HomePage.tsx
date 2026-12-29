import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GettingStartedStrip } from "../onboarding/GettingStartedStrip";
import { useFlag } from "../flags";
import {
  totalBookMinutes,
  type CourseRequest,
  type LearningMode,
} from "@atelier/schema";
import { MODE_IDS, MODE_PRESETS } from "../intake/modes";
import {
  EMPTY_DRAFT,
  clearDraft,
  draftFromCourseRequest,
  loadDraft,
  saveDraft,
} from "../intake/request";
import { STUDIO_META } from "../intake/studios";
import {
  formatActiveProviderLabel,
  formatRouteHref,
  getAiProviderAdapter,
  getCourseLifecycleAdapter,
  getDesktopCoursesAdapter,
  getDesktopExporterAdapter,
  getStorageAdapter,
  isAuthoringEnabled,
  isDesktopRuntime,
  isStaticSiteMode,
  type ProviderStatusResponse,
} from "../platform";
import {
  COMPILE_PHASE_LABELS,
  cancelBackgroundCompile,
  describeCompileTarget,
  dismissCompileJob,
  formatCompileElapsed,
  isHandoffCompile,
  useCompileManager,
  type CompileJob,
} from "../runtime/compileManager";
import { isMastered, lessonKey } from "../runtime/bookRuntime";
import { clearSession, readBookmark, type TrackNode } from "../runtime/studySession";
import { DailySessionCard } from "./DailySessionCard";
import {
  getBook,
  getCompiledCourse,
  listBooks,
  listCompiledCourses,
  loadBook,
  useRegistryVersion,
} from "../runtime/courseRegistry";
import {
  buildProgressBackupBundle,
  importProgressBackupJson,
  triggerProgressJsonDownload,
} from "../runtime/progressBackup";
import {
  formatReviewCountdown,
  isReviewDue,
  sortCrossCourseReviews,
  type CrossCourseReviewEntry,
} from "../runtime/spacedReview";
import type { CourseSummary } from "../server/courseBridge";
import { StaticAcademyHome } from "./StaticAcademyHome";
import { ExportStaticSiteModal } from "./export/ExportStaticSiteModal";

interface HomeCourseEntry extends CourseSummary {
  widgetCount?: number;
  nodeCount?: number;
  totalMinutes?: number;
  goal?: CourseRequest["goal"];
  modeWeights?: Partial<Record<LearningMode, number>>;
  request?: CourseRequest;
}

interface CourseProgressSummary {
  masteredCount: number;
  inProgressCount: number;
  percent: number;
  lastActivity: number;
  completed: boolean;
}

interface UpNextSession {
  courseTitle: string;
  /** "Day 2" for sprints, "Chapter 2" for books. */
  unitLabel: string;
  href: string;
  nodeTitle: string;
  nodeMinutes: number;
  remainingNodes: number;
  remainingMinutes: number;
  minutesPerDay: number;
  isContinuation: boolean;
  daily?: {
    slug: string;
    pending: TrackNode[];
    activeId?: string;
    lastActivity: number;
  };
}

/** Every lesson the learner can open now, in study order. */
function studyTrack(slug: string): { nodes: TrackNode[]; minutesPerDay: number } | null {
  const base = `/course/${encodeURIComponent(slug)}`;
  const { book } = getBook(slug);
  if (book) {
    return {
      minutesPerDay: book.request.timeBudget.minutesPerDay,
      nodes: book.chapters
        .filter((chapter) => chapter.status === "ready")
        .flatMap((chapter) =>
          chapter.lessonOutlines.map((lesson) => {
            const id = lessonKey(chapter.id, lesson.id);
            return {
              id,
              title: lesson.title,
              estimatedMinutes: lesson.estimatedMinutes,
              unitLabel: `Chapter ${chapter.order}`,
              href: `${base}?node=${encodeURIComponent(id)}`,
            };
          }),
        ),
    };
  }
  const { manifest } = getCompiledCourse(slug);
  if (!manifest) return null;
  return {
    minutesPerDay: manifest.request.timeBudget.minutesPerDay,
    nodes: manifest.nodes
      .filter((node) => !node.prunedByTimeBudget)
      .map((node) => ({
        id: node.id,
        title: node.title,
        estimatedMinutes: node.estimatedMinutes,
        unitLabel: `Day ${node.dayIndex}`,
        href: `${base}?day=${node.dayIndex}&node=${encodeURIComponent(node.id)}`,
      })),
  };
}

function isOpenable(course: Pick<HomeCourseEntry, "hasManifest" | "hasBook">): boolean {
  return course.hasManifest || Boolean(course.hasBook);
}

type LibraryFilter = "all" | "ready" | "drafts" | "learning" | "completed";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; courses: HomeCourseEntry[] }
  | { status: "error"; message: string };

type ArchiveNotice =
  | { tone: "pass" | "fail"; message: string }
  | {
      tone: "conflict";
      message: string;
      archivePath: string;
      slug: string;
    };

const GOAL_LABELS: Record<CourseRequest["goal"], string> = {
  "conceptual-fluency": "Conceptual Fluency",
  "on-call-readiness": "On-Call Readiness",
  "build-from-scratch": "Build From Scratch",
  "exam-mastery": "Exam Mastery",
};

function fallbackTitleFromSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatUpdatedDate(iso?: string): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function HomePage({ navigate }: { navigate: (path: string) => void }) {
  const staticSite = isStaticSiteMode();
  if (staticSite) {
    return <StaticAcademyHome navigate={navigate} />;
  }

  return <AuthoringHomePage navigate={navigate} />;
}

function AuthoringHomePage({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const authoringEnabled = isAuthoringEnabled();
  const desktopRuntime = isDesktopRuntime();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [providerStatus, setProviderStatus] =
    useState<ProviderStatusResponse | null>(null);
  const [providerUnavailable, setProviderUnavailable] = useState(false);
  const [progressBySlug, setProgressBySlug] = useState<
    Record<string, CourseProgressSummary>
  >({});
  const [globalReviews, setGlobalReviews] = useState<CrossCourseReviewEntry[]>(
    [],
  );
  const dailySessions = useFlag("daily-sessions") === "on";
  const learnerFirst = useFlag("first-five-minutes") === "on";
  const [upNextSession, setUpNextSession] = useState<UpNextSession | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>("all");
  const [allReviews, setAllReviews] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [archiveNotice, setArchiveNotice] = useState<ArchiveNotice | null>(
    null,
  );
  const [archiveBusySlug, setArchiveBusySlug] = useState<string | null>(null);
  const [importingArchive, setImportingArchive] = useState(false);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(
    null,
  );
  const [managedBusySlug, setManagedBusySlug] = useState<string | null>(null);
  const [deletedSlugs, setDeletedSlugs] = useState<string[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);
  const [progressRefreshTick, setProgressRefreshTick] = useState(0);
  const progressImportInputRef = useRef<HTMLInputElement | null>(null);
  const { jobs: compileJobs, jobsBySlug: compileJobsBySlug, completedVersion } =
    useCompileManager();
  const runningCompileJobs = useMemo(
    () => compileJobs.filter((job) => job.status === "running"),
    [compileJobs],
  );
  const registryVersion = useRegistryVersion();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (runningCompileJobs.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningCompileJobs.length]);

  const refreshDesktopCourses = useCallback(async () => {
    const [appdataCourses, catalog] = await Promise.all([
      getDesktopCoursesAdapter()
        .listCourses()
        .catch(() => []),
      getStorageAdapter()
        .listCourseCatalog()
        .catch(() => []),
    ]);
    const merged = new Map<string, HomeCourseEntry>();
    for (const item of catalog) {
      merged.set(item.slug, {
        slug: item.slug,
        hasRequest: item.hasRequest,
        hasManifest: item.hasManifest,
        topic: item.topic,
        preferredStudio: item.preferredStudio,
        updatedAt: item.updatedAt,
      });
    }
    for (const disk of appdataCourses) {
      const prev = merged.get(disk.slug);
      const req = disk.request;
      const budgetMinutes = req?.timeBudget
        ? req.timeBudget.days * req.timeBudget.minutesPerDay
        : undefined;
      merged.set(disk.slug, {
        slug: disk.slug,
        hasRequest: disk.hasRequest || Boolean(prev?.hasRequest),
        hasManifest:
          disk.hasManifest || (!disk.hasBook && Boolean(prev?.hasManifest)),
        hasBook: disk.hasBook,
        widgetCount: disk.widgetCount,
        topic: disk.topic ?? prev?.topic,
        preferredStudio: disk.preferredStudio ?? prev?.preferredStudio,
        updatedAt: disk.updatedAt || prev?.updatedAt,
        totalMinutes: prev?.totalMinutes ?? budgetMinutes,
        goal: req?.goal ?? prev?.goal,
        modeWeights: req?.modeWeights ?? prev?.modeWeights,
        request: req,
      });
    }
    await Promise.all(
      appdataCourses.filter((c) => c.hasBook).map((c) => loadBook(c.slug)),
    );
    setState({
      status: "ready",
      courses: [...merged.values()],
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getAiProviderAdapter()
      .getStatus()
      .then((res) => {
        if (!cancelled) setProviderStatus(res);
      })
      .catch(() => { if (!cancelled) setProviderUnavailable(true); });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (desktopRuntime) {
      void refreshDesktopCourses();
      return () => {
        cancelled = true;
      };
    }

    fetch("/api/courses")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { courses: CourseSummary[] };
        if (!cancelled) setState({ status: "ready", courses: body.courses });
      })
      .catch(() => {
        if (!cancelled) {
          setState({
            status: "error",
            message:
              "Course bridge unavailable — run `pnpm dev` to list courses.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    desktopRuntime,
    refreshDesktopCourses,
    completedVersion,
    refreshTick,
    registryVersion,
  ]);

  const startWithPreset = (presetId?: string) => {
    const preset = MODE_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      saveDraft({ ...EMPTY_DRAFT, weights: { ...preset.weights }, weightsEdited: true });
    } else {
      clearDraft();
    }
    navigate("/new");
  };

  const startCustomCourse = () => {
    if (!learnerFirst) clearDraft();
    navigate("/new");
  };

  const courses = useMemo(() => {
    const bySlug = new Map<string, HomeCourseEntry>();
    for (const entry of listCompiledCourses()) {
      const activeNodes = entry.manifest.nodes.filter(
        (n) => !n.prunedByTimeBudget,
      );
      const totalMinutes =
        activeNodes.reduce((sum, n) => sum + n.estimatedMinutes, 0) +
        entry.manifest.capstone.estimatedMinutes;
      const widgetNames = new Set<string>();
      for (const node of entry.manifest.nodes) {
        for (const block of node.blocks) {
          if (block.kind === "interactive-widget") {
            widgetNames.add(block.widgetComponent);
          }
        }
      }
      bySlug.set(entry.slug, {
        slug: entry.slug,
        hasRequest: true,
        hasManifest: true,
        topic: entry.manifest.request.topic,
        preferredStudio: entry.manifest.request.preferredStudio,
        updatedAt: entry.manifest.compiledAt,
        nodeCount: activeNodes.length,
        totalMinutes,
        widgetCount: widgetNames.size,
        goal: entry.manifest.request.goal,
        modeWeights: entry.manifest.request.modeWeights,
        request: entry.manifest.request,
      });
    }
    for (const { slug, book } of listBooks()) {
      bySlug.set(slug, {
        slug,
        hasRequest: true,
        hasManifest: false,
        hasBook: true,
        topic: book.request.topic,
        preferredStudio: book.request.preferredStudio,
        updatedAt: book.compiledAt,
        nodeCount: book.chapters.reduce((sum, c) => sum + c.lessonOutlines.length, 0),
        totalMinutes: totalBookMinutes(book),
        goal: book.request.goal,
        modeWeights: book.request.modeWeights,
        request: book.request,
      });
    }
    if (state.status === "ready") {
      for (const summary of state.courses) {
        const existing = bySlug.get(summary.slug);
        bySlug.set(summary.slug, {
          ...existing,
          ...summary,
          hasManifest: summary.hasManifest || Boolean(existing?.hasManifest),
          hasBook: summary.hasBook || Boolean(existing?.hasBook),
          topic: summary.topic ?? existing?.topic,
          preferredStudio: summary.preferredStudio ?? existing?.preferredStudio,
          nodeCount: summary.nodeCount ?? existing?.nodeCount,
          totalMinutes: summary.totalMinutes ?? existing?.totalMinutes,
          widgetCount: summary.widgetCount ?? existing?.widgetCount,
          goal: summary.goal ?? existing?.goal,
          modeWeights: summary.modeWeights ?? existing?.modeWeights,
          request: summary.request ?? existing?.request,
        });
      }
    }
    for (const job of compileJobs) {
      const existing = bySlug.get(job.slug);
      const budgetMinutes =
        job.request.timeBudget.days * job.request.timeBudget.minutesPerDay;
      bySlug.set(job.slug, {
        ...existing,
        slug: job.slug,
        hasRequest: true,
        hasManifest:
          Boolean(existing?.hasManifest) ||
          (job.target.kind === "course" &&
            job.status === "completed" &&
            !isHandoffCompile()),
        topic: job.request.topic || existing?.topic,
        preferredStudio:
          job.request.preferredStudio ?? existing?.preferredStudio,
        updatedAt:
          existing?.updatedAt ?? new Date(job.startedAt).toISOString(),
        totalMinutes: existing?.totalMinutes ?? budgetMinutes,
        goal: job.request.goal ?? existing?.goal,
        modeWeights: job.request.modeWeights ?? existing?.modeWeights,
        request: job.request,
      });
    }
    return [...bySlug.values()]
      .filter((entry) => !deletedSlugs.includes(entry.slug))
      .sort((a, b) => {
        const aRunning = compileJobsBySlug[a.slug]?.status === "running";
        const bRunning = compileJobsBySlug[b.slug]?.status === "running";
        if (aRunning && !bRunning) return -1;
        if (!aRunning && bRunning) return 1;
        return (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
      });
  }, [state, compileJobs, compileJobsBySlug, deletedSlugs, registryVersion]);

  const compiledCourses = useMemo(
    () => courses.filter(isOpenable),
    [courses],
  );
  const draftCourses = useMemo(
    () => courses.filter((c) => !isOpenable(c)),
    [courses],
  );

  // Hydrate per-course mastery progress, Up Next session, and cross-course spaced review inbox
  useEffect(() => {
    if (compiledCourses.length === 0) {
      setProgressBySlug({});
      setGlobalReviews([]);
      setUpNextSession(null);
      return;
    }
    let cancelled = false;
    const storage = getStorageAdapter();
    void Promise.all(
      compiledCourses.map(async (course) => {
        const persisted = await storage
          .loadCourseState(course.slug)
          .catch(() => null);
        const masteryMap = persisted?.mastery ?? {};
        const statuses = Object.values(masteryMap);
        const rawMastered = statuses.filter(
          (s) => s === "mastered" || s === "pre-mastered",
        ).length;
        const nodeCount = course.nodeCount ?? 0;
        const masteredCount =
          nodeCount > 0 ? Math.min(nodeCount, rawMastered) : rawMastered;
        const inProgressCount = statuses.filter(
          (s) => s === "in-progress",
        ).length;
        const percent =
          nodeCount > 0 ? Math.round((masteredCount / nodeCount) * 100) : 0;

        const track = studyTrack(course.slug);
        const nodeTitleById = new Map(
          (getCompiledCourse(course.slug).manifest?.nodes ?? track?.nodes ?? []).map(
            (n) => [n.id, n.title],
          ),
        );
        const courseTitle = course.topic ?? fallbackTitleFromSlug(course.slug);

        const pending = (track?.nodes ?? []).filter(
          (n) => !isMastered(masteryMap[n.id]) && masteryMap[n.id] !== "completed",
        );
        const bookmark = dailySessions || learnerFirst ? readBookmark(course.slug) : null;
        const activeId = bookmark?.nodeId ?? persisted?.activeNodeId;
        const started = masteredCount > 0 || inProgressCount > 0 || statuses.includes("completed");
        const lastActivity = bookmark?.savedAt ?? (persisted && (started || activeId)
          ? Date.parse(persisted.updatedAt) : 0);
        const completed = Boolean(track && track.nodes.length > 0 &&
          track.nodes.length === nodeCount && pending.length === 0);
        const nextNode = pending[0];
        let candidateSession: UpNextSession | null = null;
        if (nextNode && track) {
          const remaining = pending.filter((n) => n.unitLabel === nextNode.unitLabel);
          candidateSession = {
            courseTitle,
            unitLabel: nextNode.unitLabel,
            href: nextNode.href,
            nodeTitle: nextNode.title,
            nodeMinutes: nextNode.estimatedMinutes,
            remainingNodes: remaining.length,
            remainingMinutes: remaining.reduce((sum, n) => sum + n.estimatedMinutes, 0),
            minutesPerDay: track.minutesPerDay,
            isContinuation: started || Boolean(dailySessions && activeId),
            daily: dailySessions ? {
              slug: course.slug,
              pending,
              activeId,
              lastActivity,
            } : undefined,
          };
        }

        const courseReviews: CrossCourseReviewEntry[] = [];
        for (const item of Object.values(persisted?.spacedReviews ?? {})) {
          if (item.stage >= 3) continue;
          courseReviews.push({
            slug: course.slug,
            courseTitle,
            nodeId: item.nodeId,
            nodeTitle: nodeTitleById.get(item.nodeId) ?? item.nodeId,
            item,
            due: isReviewDue(item),
          });
        }

        return {
          pair: [
            course.slug,
            { masteredCount, inProgressCount, percent, lastActivity, completed },
          ] as const,
          courseReviews,
          candidateSession,
        };
      }),
    ).then((rows) => {
      if (!cancelled) {
        setProgressBySlug(Object.fromEntries(rows.map((r) => r.pair)));
        setGlobalReviews(
          sortCrossCourseReviews(rows.flatMap((r) => r.courseReviews)),
        );
        const sessions = rows
          .map((r) => r.candidateSession)
          .filter((s): s is UpNextSession => s !== null);
        if (dailySessions) {
          sessions.sort((a, b) => (b.daily?.lastActivity ?? 0) - (a.daily?.lastActivity ?? 0));
        }
        const preferred =
          sessions.find((s) => s.isContinuation) ?? sessions[0] ?? null;
        setUpNextSession(preferred);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [compiledCourses, dailySessions, learnerFirst, progressRefreshTick]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = courses.filter((c) => {
      const progress = progressBySlug[c.slug];
      if (libraryFilter === "learning" && (!progress?.lastActivity || progress.completed)) return false;
      if (libraryFilter === "completed" && !progress?.completed) return false;
      if (libraryFilter === "ready" && !isOpenable(c)) return false;
      if (libraryFilter === "drafts" && isOpenable(c)) return false;
      if (!q) return true;
      const studioLabel =
        c.preferredStudio && c.preferredStudio in STUDIO_META
          ? STUDIO_META[c.preferredStudio as keyof typeof STUDIO_META].label
          : "Editorial Lab";
      const goalLabel = c.goal ? GOAL_LABELS[c.goal] : "";
      const haystack = [
        c.topic ?? fallbackTitleFromSlug(c.slug),
        studioLabel,
        goalLabel,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
    if (learnerFirst) {
      matches.sort((a, b) => (progressBySlug[b.slug]?.lastActivity ?? 0) -
        (progressBySlug[a.slug]?.lastActivity ?? 0) || Number(isOpenable(b)) - Number(isOpenable(a)));
    }
    return matches;
  }, [courses, learnerFirst, libraryFilter, progressBySlug, searchQuery]);

  const studioTotals = useMemo(() => {
    let totalMinutes = 0;
    let totalNodes = 0;
    let masteredNodes = 0;
    for (const c of compiledCourses) {
      totalMinutes += c.totalMinutes ?? 0;
      totalNodes += c.nodeCount ?? 0;
      masteredNodes += progressBySlug[c.slug]?.masteredCount ?? 0;
    }
    return { totalMinutes, totalNodes, masteredNodes };
  }, [compiledCourses, progressBySlug]);

  const resumeDraftCompile = (course: HomeCourseEntry) => {
    const job = compileJobsBySlug[course.slug];
    const req = job?.request ?? course.request;
    if (req) {
      saveDraft(draftFromCourseRequest(req));
    }
    navigate(`/new?resume=${encodeURIComponent(course.slug)}`);
  };

  const inspectCompileJob = (job: CompileJob) => {
    saveDraft(draftFromCourseRequest(job.request));
    navigate(`/new?resume=${encodeURIComponent(job.slug)}`);
  };

  const handleExportAtelierArchive = async (slug: string) => {
    setArchiveNotice(null);
    setArchiveBusySlug(slug);
    try {
      const exporter = getDesktopExporterAdapter();
      const savePath = await exporter.pickAtelierArchiveSavePath(slug);
      if (!savePath) return;
      const report = await exporter.exportAtelierArchive(slug, savePath);
      const chapterPart = report.hasBook
        ? `${report.chapterCount ?? 0} chapter${report.chapterCount === 1 ? "" : "s"}, `
        : "";
      setArchiveNotice({
        tone: "pass",
        message: `Exported "${report.slug}" (${chapterPart}${report.widgetCount} widget${report.widgetCount === 1 ? "" : "s"}, ${Math.max(1, Math.round(report.bytesWritten / 1024))} KB) to ${report.archivePath}.`,
      });
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setArchiveBusySlug(null);
    }
  };

  const runImportArchive = async (archivePath: string, overwrite: boolean) => {
    setImportingArchive(true);
    setArchiveNotice(null);
    try {
      const report = await getDesktopExporterAdapter().importAtelierArchive(
        archivePath,
        overwrite,
      );
      if (report.status === "conflict") {
        setArchiveNotice({
          tone: "conflict",
          message: `Course "${report.slug}" already exists in Desktop Studio. Overwrite with imported archive?`,
          archivePath,
          slug: report.slug,
        });
        return;
      }
      await refreshDesktopCourses();
      setArchiveNotice({
        tone: "pass",
        message: `Imported "${report.topic ?? report.slug}" (${report.widgetCount} widget${report.widgetCount === 1 ? "" : "s"}).`,
      });
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setImportingArchive(false);
    }
  };

  const handleImportAtelierArchive = async () => {
    setArchiveNotice(null);
    try {
      const picked =
        await getDesktopExporterAdapter().pickAtelierArchiveForImport();
      if (!picked) return;
      await runImportArchive(picked, false);
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleDuplicateCourse = async (course: HomeCourseEntry) => {
    setArchiveNotice(null);
    setManagedBusySlug(course.slug);
    try {
      const existingSlugs = new Set(courses.map((c) => c.slug));
      let candidate = `${course.slug}-copy`;
      let idx = 2;
      while (existingSlugs.has(candidate)) {
        candidate = `${course.slug}-copy-${idx++}`;
      }
      const res = await getCourseLifecycleAdapter().duplicateCourse(
        course.slug,
        candidate,
      );
      setRefreshTick((t) => t + 1);
      setArchiveNotice({
        tone: "pass",
        message: `Duplicated "${course.topic ?? course.slug}" into draft "${res.slug}" (${res.path}).`,
      });
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setManagedBusySlug(null);
    }
  };

  const handleDeleteCourse = async (course: HomeCourseEntry) => {
    setArchiveNotice(null);
    setManagedBusySlug(course.slug);
    try {
      await getCourseLifecycleAdapter().deleteCourse(course.slug);
      clearSession(course.slug);
      setDeletedSlugs((prev) =>
        prev.includes(course.slug) ? prev : [...prev, course.slug],
      );
      setConfirmDeleteSlug(null);
      setRefreshTick((t) => t + 1);
      setArchiveNotice({
        tone: "pass",
        message: `Deleted course "${course.topic ?? course.slug}" (${course.slug}).`,
      });
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setManagedBusySlug(null);
    }
  };

  const handleExportProgressJson = async () => {
    setArchiveNotice(null);
    const bundle = await buildProgressBackupBundle(
      compiledCourses.map((c) => c.slug),
    );
    triggerProgressJsonDownload(bundle);
    const count = Object.keys(bundle.courses).length;
    setArchiveNotice({
      tone: "pass",
      message: `Exported study progress JSON (${count} course${count === 1 ? "" : "s"}).`,
    });
  };

  const handleImportProgressJson = async (file: File) => {
    setArchiveNotice(null);
    try {
      const text = await file.text();
      const res = await importProgressBackupJson(text);
      setProgressRefreshTick((t) => t + 1);
      setArchiveNotice({
        tone: "pass",
        message: `Restored progress for ${res.importedSlugs.length} course${res.importedSlugs.length === 1 ? "" : "s"} (${res.importedSlugs.join(", ")}).`,
      });
    } catch (err) {
      setArchiveNotice({
        tone: "fail",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const dueGlobalReviews = useMemo(
    () => globalReviews.filter((entry) => entry.due),
    [globalReviews],
  );
  const isEmpty = state.status !== "loading" && courses.length === 0;
  const activeProviderLabel = providerUnavailable ? "Status unavailable" : formatActiveProviderLabel(providerStatus);
  const reviewLimit = learnerFirst ? Math.min(3, dueGlobalReviews.length) : 6;
  const draftTopic = useMemo(
    () => learnerFirst ? loadDraft().topic.trim() : "",
    [learnerFirst, completedVersion],
  );

  const createCourse = (
    <button
      type="button"
      className="al-intake-btn"
      data-variant={learnerFirst && upNextSession ? "secondary" : "primary"}
      onClick={startCustomCourse}
      title={draftTopic || undefined}
    >
      {draftTopic ? "Resume draft" : "Create new course"}
    </button>
  );
  const tools = authoringEnabled ? (
          <div className="al-studio-home__actions">
            {!learnerFirst && createCourse}
            {compiledCourses.length > 0 ? (
              <>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  onClick={() => void handleExportProgressJson()}
                >
                  Backup Progress
                </button>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  onClick={() => progressImportInputRef.current?.click()}
                >
                  Restore Progress
                </button>
                <input
                  ref={progressImportInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="al-dropzone__input"
                  aria-label="Restore progress JSON file"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleImportProgressJson(file);
                      e.target.value = "";
                    }
                  }}
                />
              </>
            ) : null}
            {desktopRuntime ? (
              <>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  disabled={importingArchive}
                  onClick={() => void handleImportAtelierArchive()}
                >
                  {importingArchive ? "Importing…" : "Import .atelier"}
                </button>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  disabled={compiledCourses.length === 0}
                  onClick={() => setExportModalOpen(true)}
                >
                  Export Static Website
                </button>
              </>
            ) : null}
          </div>
        ) : null;
  const telemetry = (
      <section
        className="al-studio-telemetry"
        aria-label="Studio workspace telemetry"
      >
        <div className="al-studio-telemetry__cell">
          <span className="al-studio-telemetry__label">Compiled studios</span>
          <span className="al-studio-telemetry__value">
            {String(compiledCourses.length).padStart(2, "0")}
          </span>
        </div>
        <div className="al-studio-telemetry__cell">
          <span className="al-studio-telemetry__label">
            {runningCompileJobs.length > 0 ? "Compiling" : "Drafts"}
          </span>
          <span
            className="al-studio-telemetry__value"
            data-tone={runningCompileJobs.length > 0 ? "pass" : undefined}
          >
            {runningCompileJobs.length > 0
              ? `${String(runningCompileJobs.length).padStart(2, "0")} active`
              : String(draftCourses.length).padStart(2, "0")}
          </span>
        </div>
        <div className="al-studio-telemetry__cell">
          <span className="al-studio-telemetry__label">Mastery</span>
          <span className="al-studio-telemetry__value">
            {studioTotals.totalNodes > 0
              ? `${String(studioTotals.masteredNodes).padStart(2, "0")}/${String(studioTotals.totalNodes).padStart(2, "0")} nodes`
              : "—"}
          </span>
        </div>
        <div className="al-studio-telemetry__cell">
          <span className="al-studio-telemetry__label">Spaced review</span>
          <span
            className="al-studio-telemetry__value"
            data-tone={dueGlobalReviews.length > 0 ? "due" : undefined}
          >
            {dueGlobalReviews.length > 0
              ? `${String(dueGlobalReviews.length).padStart(2, "0")} due`
              : globalReviews.length > 0
                ? `${String(globalReviews.length).padStart(2, "0")} queued`
                : "00 due"}
          </span>
        </div>
        <div className="al-studio-telemetry__cell">
          <span className="al-studio-telemetry__label">Library time</span>
          <span className="al-studio-telemetry__value">
            {studioTotals.totalMinutes > 0
              ? `${studioTotals.totalMinutes} min`
              : "—"}
          </span>
        </div>
        {authoringEnabled ? (
          <button
            type="button"
            className="al-studio-telemetry__cell al-studio-telemetry__cell--interactive"
            onClick={() => navigate(desktopRuntime ? "/settings/ai-provider" : "/settings")}
            title={desktopRuntime ? "Configure AI compiler provider" : "Browser compilation uses your coding agent"}
          >
            <span className="al-studio-telemetry__label">AI Compiler</span>
            <span
              className="al-studio-telemetry__value al-studio-telemetry__value--provider"
              data-testid="home-active-provider"
            >
              {activeProviderLabel}
            </span>
          </button>
        ) : null}
      </section>
  );
  const setup = authoringEnabled ? <GettingStartedStrip navigate={navigate} /> : null;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <main className="al-studio-home" data-testid="studio-home" data-learner-first={learnerFirst}>
      <header className="al-studio-home__header">
        <div className="al-studio-home__title-block">
          {learnerFirst ? (
            <>
              <span className="al-intake__kicker al-tabular">
                {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
              </span>
              <h1 className="al-intake__title">{isEmpty ? "Start learning" : `${greeting}.`}</h1>
              {isEmpty && <p className="al-intake__lede">Try a short lesson or create a course from your own sources.</p>}
            </>
          ) : (
            <>
              <span className="al-intake__kicker">
                {desktopRuntime ? "Atelier Learn · Desktop Studio" : "Atelier Learn · Authoring Studio"}
              </span>
              <h1 className="al-intake__title">
                {isEmpty ? "Start your first study studio" : "Study Studio"}
              </h1>
              <p className="al-intake__lede">
                {isEmpty
                  ? "Pick a topic, a time budget, and a learning mix. The Curriculum Compiler synthesizes interactive simulations grounded in your own sources."
                  : "Your local-first library of compiled interactive studios, active simulations, and in-progress drafts."}
              </p>
            </>
          )}
        </div>
        {learnerFirst ? authoringEnabled && createCourse : tools}
      </header>
      {!learnerFirst && <>{setup}{telemetry}</>}

      {upNextSession?.daily ? (
        <DailySessionCard
          key={upNextSession.daily.slug}
          {...upNextSession.daily}
          courseTitle={upNextSession.courseTitle}
          budget={upNextSession.minutesPerDay}
          isContinuation={upNextSession.isContinuation}
          navigate={navigate}
        />
      ) : upNextSession ? (
        <section
          className="al-home-upnext"
          aria-label="Up next study session"
          data-testid="home-up-next"
        >
          <div className="al-home-upnext__main">
            <span className="al-intake__kicker">
              UP NEXT · {upNextSession.unitLabel.toUpperCase()} STUDY SESSION
            </span>
            <h2 className="al-home-upnext__title">
              {upNextSession.courseTitle}
            </h2>
            <p className="al-home-upnext__meta">
              Next: <strong>{upNextSession.nodeTitle}</strong> (
              {upNextSession.nodeMinutes}m) ·{" "}
              <span className="al-tabular">
                {upNextSession.remainingNodes} node
                {upNextSession.remainingNodes === 1 ? "" : "s"} remaining on{" "}
                {upNextSession.unitLabel} ({upNextSession.remainingMinutes}m
                {" / "}
                {upNextSession.minutesPerDay}m daily budget)
              </span>
            </p>
          </div>
          <a
            href={formatRouteHref(upNextSession.href)}
            className="al-intake-btn"
            data-variant="primary"
            onClick={(e) => {
              e.preventDefault();
              navigate(upNextSession.href);
            }}
          >
            {upNextSession.isContinuation ? "Continue" : "Start"}{" "}
            {upNextSession.unitLabel} ({upNextSession.remainingMinutes}m) →
          </a>
        </section>
      ) : null}

      {globalReviews.length > 0 ? (
        <section
          className="al-home-review"
          aria-label="Spaced review queue across courses"
          data-testid="home-review-queue"
        >
          <div className="al-home-review__head">
            <div>
              <span className="al-intake__kicker">
                3 / 7 / 21-DAY ACTIVE RECALL INBOX
              </span>
              <h2 className="al-home-review__title">
                {dueGlobalReviews.length > 0
                  ? `${dueGlobalReviews.length} review${dueGlobalReviews.length === 1 ? "" : "s"} due today`
                  : `${globalReviews.length} upcoming review${globalReviews.length === 1 ? "" : "s"} scheduled`}
              </h2>
            </div>
            <span className="al-home-review__meta">
              {String(dueGlobalReviews.length).padStart(2, "0")} DUE ·{" "}
              {String(globalReviews.length).padStart(2, "0")} ACTIVE
            </span>
          </div>

          <ul className="al-home-review__list">
            {globalReviews.slice(0, allReviews ? globalReviews.length : reviewLimit).map((entry) => {
              const reviewHref = `/course/${encodeURIComponent(entry.slug)}?review=${encodeURIComponent(entry.nodeId)}`;
              return (
                <li
                  key={`${entry.slug}::${entry.nodeId}`}
                  className="al-home-review__item"
                  data-due={entry.due ? "true" : "false"}
                >
                  <div className="al-home-review__info">
                    <span className="al-home-review__course">
                      {entry.courseTitle}
                    </span>
                    <span className="al-home-review__node">
                      {entry.nodeTitle}
                    </span>
                    <span className="al-home-review__schedule">
                      {formatReviewCountdown(entry.item)} · Stage{" "}
                      {entry.item.stage}/3
                    </span>
                  </div>
                  <a
                    href={formatRouteHref(reviewHref)}
                    className="al-intake-btn"
                    data-variant={entry.due ? "primary" : "ghost"}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(reviewHref);
                    }}
                  >
                    {entry.due ? "Review now →" : "Practice early →"}
                  </a>
                </li>
              );
            })}
          </ul>
          {learnerFirst && globalReviews.length > reviewLimit && (
            <button type="button" className="al-link-btn" aria-expanded={allReviews}
              onClick={() => setAllReviews(!allReviews)}>
              {allReviews ? "Show fewer reviews" : "Show all reviews"}
            </button>
          )}
        </section>
      ) : null}

      {learnerFirst && setup}
      {learnerFirst && (
        <details className="al-library-tools">
          <summary>Library tools &amp; statistics</summary>
          {tools}
          {telemetry}
        </details>
      )}
      {compileJobs.length > 0 ? (
        <section
          className="al-bg-builds"
          aria-label="Background course compilation"
          aria-live="polite"
          data-testid="home-background-builds"
        >
          {compileJobs.map((job) => {
            const awaitingAgent =
              job.target.kind === "course" &&
              isHandoffCompile() &&
              !getCompiledCourse(job.slug).manifest;
            const stateAttr =
              job.status === "failed"
                ? "error"
                : job.status === "cancelled"
                  ? "cancelled"
                  : job.status === "completed"
                    ? "done"
                    : "running";
            const statusText =
              job.status === "running"
                ? `COMPILING · ${COMPILE_PHASE_LABELS[job.phase]}`
                : job.status === "completed"
                  ? isHandoffCompile()
                    ? "INPUTS STAGED · RUN IN YOUR CODING AGENT"
                    : job.target.kind === "course"
                    ? "READY · COMPILE COMPLETE"
                    : "STEP COMPLETE"
                  : job.status === "cancelled"
                    ? "CANCELLED"
                    : "COMPILE FAILED";
            return (
              <div
                key={job.slug}
                className="al-bg-build"
                data-state={stateAttr}
                data-testid={`bg-compile-job-${job.slug}`}
              >
                <div className="al-bg-build__head">
                  <div className="al-bg-build__title-row">
                    <span
                      className="al-compile-panel__beacon"
                      data-state={stateAttr}
                      aria-hidden="true"
                    />
                    <span className="al-bg-build__status">{statusText}</span>
                    <strong className="al-bg-build__topic">
                      {describeCompileTarget(job.request, job.target)}
                    </strong>
                  </div>
                  <div className="al-bg-build__metrics">
                    <span>
                      {formatCompileElapsed(
                        job.startedAt,
                        job.finishedAt ?? nowMs,
                      )}
                    </span>
                    <span>{String(job.percent).padStart(2, "0")}%</span>
                  </div>
                </div>

                <div
                  className="al-compile-progress"
                  role="progressbar"
                  aria-label={`${job.request.topic} compilation progress`}
                  aria-valuenow={job.percent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="al-compile-progress__fill"
                    data-state={stateAttr}
                    style={{ width: `${job.percent}%` }}
                  />
                  {job.status === "running" ? (
                    <span
                      className="al-compile-progress__shuttle"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>

                <div className="al-bg-build__foot">
                  <span className="al-bg-build__msg">{job.latestMessage}</span>
                  <div className="al-bg-build__actions">
                    {job.status === "running" ? (
                      <>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="secondary"
                          onClick={() => inspectCompileJob(job)}
                        >
                          View progress →
                        </button>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="ghost"
                          onClick={() => cancelBackgroundCompile(job.slug)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : job.status === "completed" &&
                      (job.target.kind === "blueprint" || awaitingAgent) ? (
                      <>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="primary"
                          onClick={() => inspectCompileJob(job)}
                        >
                          {awaitingAgent ? "View command →" : "Review syllabus →"}
                        </button>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="ghost"
                          onClick={() => dismissCompileJob(job.slug)}
                        >
                          Dismiss
                        </button>
                      </>
                    ) : job.status === "completed" ? (
                      <>
                        <a
                          href={formatRouteHref(`/course/${job.slug}`)}
                          className="al-intake-btn"
                          data-variant="primary"
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/course/${job.slug}`);
                          }}
                        >
                          Open studio →
                        </a>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="ghost"
                          onClick={() => dismissCompileJob(job.slug)}
                        >
                          Dismiss
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="secondary"
                          onClick={() => inspectCompileJob(job)}
                        >
                          Inspect logs →
                        </button>
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="ghost"
                          onClick={() => dismissCompileJob(job.slug)}
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      {archiveNotice ? (
        <div
          className="al-intake-status"
          data-tone={archiveNotice.tone}
          role="status"
          data-testid="atelier-archive-notice"
        >
          <p>{archiveNotice.message}</p>
          {archiveNotice.tone === "conflict" ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              disabled={importingArchive}
              onClick={() =>
                void runImportArchive(archiveNotice.archivePath, true)
              }
            >
              Overwrite “{archiveNotice.slug}”
            </button>
          ) : null}
          <button
            type="button"
            className="al-intake-btn"
            data-variant="ghost"
            onClick={() => setArchiveNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {state.status === "loading" && courses.length === 0 ? (
        <p className="al-intake-hint">Loading studio library…</p>
      ) : null}
      {state.status === "error" && courses.length === 0 ? (
        <p className="al-intake-hint" data-tone="fail">
          {state.message}
        </p>
      ) : null}

      {courses.length > 0 ? (
        <section
          className="al-studio-shelf"
          aria-labelledby="studio-library-heading"
        >
          <div className="al-studio-shelf__head">
            <h2 id="studio-library-heading" className="al-intake__h2">
              {learnerFirst ? "Your courses" : <><span className="al-intake__h2-idx">01</span> Library</>}
            </h2>
            {courses.length > 1 ? (
              <div className="al-studio-shelf__controls">
                <input
                  type="search"
                  className="al-intake-input al-studio-shelf__search"
                  aria-label="Filter courses"
                  placeholder="Filter by title, studio, or goal…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <div
                  className="al-academy__filters"
                  role="group"
                  aria-label="Filter library status"
                >
                  {(
                    learnerFirst ? [
                      ["all", "Recent first"],
                      ["learning", "In progress"],
                      ["completed", "Completed"],
                      ["drafts", "Drafts"],
                    ] as const : [
                      ["all", "All"],
                      ["ready", "Ready"],
                      ["drafts", "Drafts"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className="al-academy__filter-btn"
                      data-active={libraryFilter === value ? "true" : "false"}
                      aria-pressed={libraryFilter === value}
                      onClick={() => setLibraryFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {filteredCourses.length === 0 ? (
            <p className="al-intake-hint">
              No courses match “{searchQuery.trim() || libraryFilter}”.
            </p>
          ) : (
            <ul
              className="al-studio-grid"
              data-testid="studio-course-grid"
            >
              {filteredCourses.map((c) => {
                const title = c.topic?.trim() || fallbackTitleFromSlug(c.slug);
                const studioLabel =
                  c.preferredStudio && c.preferredStudio in STUDIO_META
                    ? STUDIO_META[c.preferredStudio as keyof typeof STUDIO_META]
                        .label
                    : "Editorial Lab";
                const progress = progressBySlug[c.slug];
                const updatedLabel = learnerFirst && progress?.lastActivity
                  ? `Studied ${formatUpdatedDate(new Date(progress.lastActivity).toISOString())}`
                  : formatUpdatedDate(c.updatedAt);
                const job = compileJobsBySlug[c.slug];
                const isCompilingCard = job?.status === "running";

                return (
                  <li
                    key={c.slug}
                    className="al-studio-card"
                    data-status={
                      isCompilingCard
                        ? "compiling"
                        : isOpenable(c)
                          ? "ready"
                          : "draft"
                    }
                    data-testid={`studio-course-${c.slug}`}
                  >
                    <div className="al-studio-card__top">
                      {isCompilingCard && job ? (
                        <span
                          className="al-intake-badge al-studio-card__compiling-badge"
                          data-tone="pass"
                        >
                          <span
                            className="al-compile-panel__beacon"
                            data-state="running"
                            aria-hidden="true"
                          />
                          Compiling · {String(job.percent).padStart(2, "0")}%
                        </span>
                      ) : (
                        <span
                          className="al-intake-badge"
                          data-tone={isOpenable(c) ? "pass" : "pending"}
                        >
                          {learnerFirst && progress?.completed ? "Completed"
                            : c.hasBook ? "Book" : c.hasManifest ? learnerFirst ? "Sprint" : "Ready" : "Draft"}
                        </span>
                      )}
                      <span className="al-studio-card__studio">
                        {studioLabel}
                      </span>
                      {isCompilingCard && job ? (
                        <span className="al-studio-card__date">
                          {formatCompileElapsed(job.startedAt, nowMs)}
                        </span>
                      ) : updatedLabel ? (
                        <span className="al-studio-card__date">
                          {updatedLabel}
                        </span>
                      ) : null}
                    </div>

                    <h3 className="al-studio-card__title">
                      {isCompilingCard ? (
                        <button
                          type="button"
                          className="al-studio-card__title-link al-studio-card__title-btn"
                          onClick={() => resumeDraftCompile(c)}
                        >
                          {title}
                        </button>
                      ) : isOpenable(c) ? (
                        <a
                          href={formatRouteHref(`/course/${c.slug}`)}
                          data-tour="library-course"
                          className="al-studio-card__title-link"
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/course/${c.slug}`);
                          }}
                        >
                          {title}
                        </a>
                      ) : c.request && authoringEnabled ? (
                        <button
                          type="button"
                          className="al-studio-card__title-link al-studio-card__title-btn"
                          onClick={() => resumeDraftCompile(c)}
                        >
                          {title}
                        </button>
                      ) : (
                        <span>{title}</span>
                      )}
                    </h3>

                    <div className="al-studio-card__meta">
                      {c.goal ? (
                        <span className="al-studio-card__goal">
                          {GOAL_LABELS[c.goal]}
                        </span>
                      ) : null}
                      {c.totalMinutes ? (
                        <span>{c.totalMinutes} min</span>
                      ) : null}
                      {typeof c.nodeCount === "number" && c.nodeCount > 0 ? (
                        <span>
                          {String(c.nodeCount).padStart(2, "0")}{" "}
                          {c.hasBook
                            ? c.nodeCount === 1 ? "lesson" : "lessons"
                            : c.nodeCount === 1 ? "node" : "nodes"}
                        </span>
                      ) : null}
                      {typeof c.widgetCount === "number" &&
                      c.widgetCount > 0 ? (
                        <span>
                          {String(c.widgetCount).padStart(2, "0")}{" "}
                          {c.widgetCount === 1 ? "simulation" : "simulations"}
                        </span>
                      ) : null}
                    </div>

                    {isCompilingCard && job ? (
                      <div className="al-studio-card__compile">
                        <div className="al-studio-card__progress-row">
                          <span>{COMPILE_PHASE_LABELS[job.phase]}</span>
                          <span>{String(job.percent).padStart(2, "0")}%</span>
                        </div>
                        <div
                          className="al-compile-progress"
                          role="progressbar"
                          aria-label={`${title} live compile progress`}
                          aria-valuenow={job.percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="al-compile-progress__fill"
                            data-state="running"
                            style={{ width: `${job.percent}%` }}
                          />
                          <span
                            className="al-compile-progress__shuttle"
                            aria-hidden="true"
                          />
                        </div>
                        <span className="al-studio-card__compile-msg">
                          {job.latestMessage}
                        </span>
                      </div>
                    ) : isOpenable(c) &&
                      typeof c.nodeCount === "number" &&
                      c.nodeCount > 0 &&
                      progress ? (
                      <div className="al-studio-card__progress">
                        <div className="al-studio-card__progress-row">
                          <span>Mastery</span>
                          <span>
                            {String(progress.masteredCount).padStart(2, "0")}/
                            {String(c.nodeCount).padStart(2, "0")} (
                            {progress.percent}%)
                          </span>
                        </div>
                        <div
                          className="al-studio-card__bar"
                          role="progressbar"
                          aria-label={`${title} mastery progress`}
                          aria-valuenow={progress.percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className="al-studio-card__bar-fill"
                            style={{ width: `${progress.percent}%` }}
                          />
                        </div>
                      </div>
                    ) : null}

                    <div className="al-studio-card__footer">
                      {isCompilingCard ? (
                        <button
                          type="button"
                          className="al-intake-btn"
                          data-variant="secondary"
                          onClick={() => resumeDraftCompile(c)}
                        >
                          View progress →
                        </button>
                      ) : isOpenable(c) ? (
                        <a
                          href={formatRouteHref(`/course/${c.slug}`)}
                          className="al-intake-btn"
                          data-variant="primary"
                          onClick={(e) => {
                            e.preventDefault();
                            navigate(`/course/${c.slug}`);
                          }}
                        >
                          Open studio →
                        </a>
                      ) : c.request && authoringEnabled ? (
                        <button
                          type="button"
                          className="al-intake-badge al-home__open"
                          data-tone="pending"
                          onClick={() => resumeDraftCompile(c)}
                        >
                          {c.widgetCount && c.widgetCount > 0
                            ? `${c.widgetCount} widget${c.widgetCount === 1 ? "" : "s"} · Resume compile →`
                            : "Resume compile →"}
                        </button>
                      ) : (
                        <span className="al-intake-badge" data-tone="pending">
                          Awaiting compile
                        </span>
                      )}

                      {isCompilingCard ? (
                        <button
                          type="button"
                          className="al-intake-btn al-home__archive-btn"
                          data-variant="ghost"
                          onClick={() => cancelBackgroundCompile(c.slug)}
                        >
                          Cancel
                        </button>
                      ) : desktopRuntime ? (
                        <button
                          type="button"
                          className="al-intake-btn al-home__archive-btn"
                          data-variant="ghost"
                          disabled={archiveBusySlug === c.slug}
                          onClick={() => void handleExportAtelierArchive(c.slug)}
                        >
                          {archiveBusySlug === c.slug
                            ? "Archiving…"
                            : "Export .atelier"}
                        </button>
                      ) : null}
                    </div>

                    {authoringEnabled && !isCompilingCard ? (
                      <div
                        className="al-studio-card__manage"
                        aria-label={`Manage ${title}`}
                      >
                        {c.request ? (
                          <button
                            type="button"
                            className="al-studio-card__manage-btn"
                            onClick={() => resumeDraftCompile(c)}
                          >
                            {c.hasBook ? "Edit syllabus" : "Edit request"}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="al-studio-card__manage-btn"
                          disabled={managedBusySlug === c.slug}
                          onClick={() => void handleDuplicateCourse(c)}
                        >
                          Duplicate
                        </button>
                        {confirmDeleteSlug === c.slug ? (
                          <>
                            <button
                              type="button"
                              className="al-studio-card__manage-btn al-studio-card__manage-btn--danger"
                              disabled={managedBusySlug === c.slug}
                              onClick={() => void handleDeleteCourse(c)}
                            >
                              Confirm delete
                            </button>
                            <button
                              type="button"
                              className="al-studio-card__manage-btn"
                              onClick={() => setConfirmDeleteSlug(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="al-studio-card__manage-btn al-studio-card__manage-btn--danger"
                            disabled={managedBusySlug === c.slug}
                            onClick={() => setConfirmDeleteSlug(c.slug)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {authoringEnabled ? (
        <section
          className="al-studio-shelf"
          aria-labelledby="home-cta-h"
        >
          <div className="al-studio-shelf__head">
            <h2 id="home-cta-h" className="al-intake__h2">
              {!learnerFirst && <span className="al-intake__h2-idx">
                {courses.length > 0 ? "02" : "01"}
              </span>}{" "}
              {isEmpty
                ? "Quick start from a learning mix"
                : "Quick-start studio presets"}
            </h2>
          </div>

          <div className="al-studio-presets">
            {MODE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="al-studio-preset"
                onClick={() => startWithPreset(p.id)}
              >
                <span className="al-intake-preset__label">{p.label}</span>
                <span className="al-intake-preset__blurb">{p.blurb}</span>
                <span
                  className="al-studio-preset__mix"
                  aria-hidden="true"
                >
                  {MODE_IDS.map((modeId) => {
                    const weight = p.weights[modeId] ?? 0;
                    if (weight <= 0) return null;
                    return (
                      <span
                        key={modeId}
                        className="al-intake-stack__seg"
                        data-mode-id={modeId}
                        style={{ flexGrow: weight }}
                      />
                    );
                  })}
                </span>
              </button>
            ))}
          </div>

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
            <a
              href={formatRouteHref("/kitchen-sink")}
              className="al-intake-btn"
              data-variant="ghost"
              onClick={(e) => {
                e.preventDefault();
                navigate("/kitchen-sink");
              }}
            >
              Primitives kitchen sink
            </a>
          </footer>
        </section>
      ) : null}

      {desktopRuntime ? (
        <ExportStaticSiteModal
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          courses={compiledCourses}
        />
      ) : null}
    </main>
  );
}
