import React, { useEffect, useState } from "react";
import { draftFromCourseRequest, saveDraft } from "../intake/request";
import {
  COMPILE_PHASE_LABELS,
  describeCompileTarget,
  formatCompileElapsed,
  useCompileManager,
} from "../runtime/compileManager";

/**
 * Compact bottom-right live status pill shown when navigating to secondary
 * routes (e.g. /settings or another /course/:slug) while one or more courses
 * are compiling in the background. Hidden on `/` and `/new` where full
 * progress panels are already visible.
 */
export function BackgroundCompilePill({
  pathname,
  navigate,
}: {
  pathname: string;
  navigate: (path: string) => void;
}) {
  const { jobs } = useCompileManager();
  const runningJobs = jobs.filter((job) => job.status === "running");
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (runningJobs.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runningJobs.length]);

  if (runningJobs.length === 0 || pathname === "/" || pathname === "/new") {
    return null;
  }

  const primary = runningJobs[0]!;
  const extraCount = runningJobs.length - 1;

  const openJob = () => {
    if (primary.target.kind === "chapter") {
      navigate(
        `/course/${encodeURIComponent(primary.slug)}?chapter=${encodeURIComponent(primary.target.chapterId)}`,
      );
      return;
    }
    saveDraft(draftFromCourseRequest(primary.request));
    navigate(`/new?resume=${encodeURIComponent(primary.slug)}`);
  };

  return (
    <aside
      className="al-bg-pill"
      aria-label="Background course compilation status"
      data-testid="background-compile-pill"
    >
      <button
        type="button"
        className="al-bg-pill__btn"
        onClick={openJob}
      >
        <span
          className="al-compile-panel__beacon"
          data-state="running"
          aria-hidden="true"
        />
        <span className="al-bg-pill__title">
          Compiling {describeCompileTarget(primary.request, primary.target)}
          {extraCount > 0 ? ` (+${extraCount})` : ""}
        </span>
        <span className="al-bg-pill__meta">
          {COMPILE_PHASE_LABELS[primary.phase]} ·{" "}
          {String(primary.percent).padStart(2, "0")}% ·{" "}
          {formatCompileElapsed(primary.startedAt, nowMs)}
        </span>
      </button>
    </aside>
  );
}
