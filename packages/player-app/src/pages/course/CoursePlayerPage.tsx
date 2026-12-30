import React, { useEffect, useState } from "react";
import { useDesignSystem } from "../../design-system";
import { compileCommandFor } from "../../intake/request";
import {
  isAuthoringEnabled,
  isDesktopRuntime,
  isStaticSiteMode,
} from "../../platform";
import {
  EditorialLayout,
  InstrumentLayout,
  SpatialLayout,
} from "../../layouts";
import {
  getCompiledCourse,
  loadCompiledCourse,
  useRegistryVersion,
  type CourseLookupResult,
} from "../../runtime/courseRegistry";
import {
  CourseRuntimeProvider,
  useCourseRuntime,
} from "../../runtime/CourseRuntimeContext";
import { CalibrationPanel } from "./CalibrationPanel";
import { CapstoneView } from "./CapstoneView";
import { CourseToolbar } from "./CourseToolbar";
import { BookPlayer } from "./BookPlayer";
import { useLessonShellNodes } from "./lessonShellNodes";
import { MentorSidebar } from "./MentorSidebar";
import { useBook } from "./useBook";

const GOAL_LABELS: Record<string, string> = {
  "conceptual-fluency": "Conceptual Fluency",
  "on-call-readiness": "On-Call Readiness",
  "build-from-scratch": "Build From Scratch",
  "exam-mastery": "Exam Mastery",
};

function CoursePlayerShell({
  navigate,
}: {
  navigate: (path: string) => void;
}) {
  const { design } = useDesignSystem();
  const {
    manifest,
    activeNodeId,
    activeView,
    setActiveNodeId,
    setActiveView,
    mentorOpen,
  } = useCourseRuntime();

  const shellNodes = useLessonShellNodes();

  const timeBudgetLabel = `${manifest.request.timeBudget.days} DAYS × ${manifest.request.timeBudget.minutesPerDay} MIN`;
  const courseSubtitle = `${GOAL_LABELS[manifest.request.goal] ?? manifest.request.goal} · ${manifest.request.priorKnowledge} track`;

  const topSlot = (
    <>
      <CourseToolbar navigate={navigate} />
      <CalibrationPanel />
    </>
  );

  const footerSlot = (
    <div className="al-capstone-cta">
      <div>
        <span className="al-capstone-cta__kicker">FINAL MILESTONE</span>
        <div className="al-capstone-cta__title">{manifest.capstone.title}</div>
      </div>
      <button
        type="button"
        className="al-course-btn al-course-btn--primary"
        onClick={() => setActiveView("capstone")}
      >
        Open Capstone Rubric ({manifest.capstone.estimatedMinutes}m)
      </button>
    </div>
  );

  const shellProps = {
    courseTitle: manifest.request.topic,
    courseSubtitle,
    timeBudgetLabel,
    nodes: shellNodes,
    activeNodeId,
    onSelectNode: setActiveNodeId,
    topSlot,
    footerSlot,
  };

  const mainContent =
    activeView === "capstone" ? (
      <div className="al-course-capstone-shell">
        <CourseToolbar navigate={navigate} />
        <CapstoneView />
      </div>
    ) : design === "instrument" ? (
      <InstrumentLayout {...shellProps} />
    ) : design === "spatial" ? (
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
      <MentorSidebar />
    </div>
  );
}

/** Opens a book when the course has book.json, and a single-manifest sprint otherwise. */
export function CoursePlayerPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: (path: string) => void;
}) {
  const lookup = useBook(slug);

  if (lookup.status === "ready") {
    return <BookPlayer key={slug} {...lookup} navigate={navigate} />;
  }
  if (lookup.status === "invalid") {
    return <InvalidCourse slug={slug} issues={lookup.issues} navigate={navigate} />;
  }
  if (lookup.status === "loading") {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">BOOK // LOADING</div>
        <h1>Opening “{slug}”…</h1>
      </main>
    );
  }
  return <SprintPlayerPage slug={slug} navigate={navigate} />;
}

function InvalidCourse({
  slug,
  issues,
  navigate,
}: {
  slug: string;
  issues: string[];
  navigate: (path: string) => void;
}) {
  return (
    <main className="al-not-found">
      <div className="al-not-found__code">COURSE // INVALID MANIFEST</div>
      <h1>Manifest validation failed for “{slug}”</h1>
      <p>
        Run <code>pnpm check</code> to inspect full diagnostics.
      </p>
      {issues.length > 0 ? (
        <ul className="al-course-error-list">
          {issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        className="al-intake-btn"
        data-variant="primary"
        onClick={() => navigate("/")}
      >
        Back to courses
      </button>
    </main>
  );
}

function SprintPlayerPage({
  slug,
  navigate,
}: {
  slug: string;
  navigate: (path: string) => void;
}) {
  const desktopRuntime = isDesktopRuntime();
  const staticSite = isStaticSiteMode();
  const registryVersion = useRegistryVersion();
  const needsAsyncLookup = desktopRuntime || staticSite;
  const initialLookup = getCompiledCourse(slug);
  const [lookup, setLookup] = useState<CourseLookupResult>(initialLookup);
  const [loadingRemote, setLoadingRemote] = useState<boolean>(
    needsAsyncLookup && initialLookup.status === "not-found",
  );

  useEffect(() => {
    const syncLookup = getCompiledCourse(slug);
    setLookup(syncLookup);

    if (!needsAsyncLookup || (staticSite && syncLookup.status !== "not-found")) {
      setLoadingRemote(false);
      return;
    }

    let cancelled = false;
    if (syncLookup.status === "not-found") {
      setLoadingRemote(true);
    }
    void loadCompiledCourse(slug).then((resolved) => {
      if (cancelled) return;
      if (resolved.status !== "not-found" || syncLookup.status === "not-found") {
        setLookup(resolved);
      }
      setLoadingRemote(false);
    });

    return () => {
      cancelled = true;
    };
  }, [needsAsyncLookup, registryVersion, slug]);

  if (loadingRemote && lookup.status === "not-found") {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">COURSE // LOADING</div>
        <h1>
          {staticSite
            ? `Loading “${slug}” course manifest…`
            : `Loading “${slug}” from Desktop Studio…`}
        </h1>
      </main>
    );
  }

  if (lookup.status === "not-found") {
    return (
      <main className="al-not-found">
        <div className="al-not-found__code">COURSE // NOT COMPILED</div>
        <h1>Course “{slug}” has no compiled manifest yet</h1>
        <p>
          Compile it with your coding harness using{" "}
          <code>{compileCommandFor(slug)}</code>. Once{" "}
          <code>courses/{slug}/manifest.json</code> exists, Vite hot-reloads it
          with zero restart.
        </p>
        <div className="al-intake-actions">
          <button
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            onClick={() => navigate("/")}
          >
            Back to courses
          </button>
          {isAuthoringEnabled() ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => navigate("/new")}
            >
              Configure a new course
            </button>
          ) : null}
        </div>
      </main>
    );
  }

  if (lookup.status === "invalid" || !lookup.manifest) {
    return (
      <InvalidCourse slug={slug} issues={lookup.issues ?? []} navigate={navigate} />
    );
  }

  return (
    <CourseRuntimeProvider key={lookup.manifest.request.slug} manifest={lookup.manifest}>
      <CoursePlayerShell navigate={navigate} />
    </CourseRuntimeProvider>
  );
}
