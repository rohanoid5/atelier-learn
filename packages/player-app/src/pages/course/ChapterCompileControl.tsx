import React, { useEffect, useState } from "react";
import type { BookBlueprint, BookChapter } from "@atelier/schema";
import { chapterCommandFor } from "../../intake/request";
import { getCompilerAdapter, isAuthoringEnabled } from "../../platform";
import { buildLearnerContext } from "../../runtime/bookRuntime";
import {
  cancelBackgroundCompile,
  startBackgroundCompile,
  useCompileJob,
} from "../../runtime/compileManager";
import type { PersistedCourseState } from "../../runtime/persistence";

export function compileChapter(
  book: BookBlueprint,
  chapter: BookChapter,
  state: PersistedCourseState,
): void {
  startBackgroundCompile(book.request, {
    kind: "chapter",
    chapterId: chapter.id,
    title: chapter.title,
    learnerContext: buildLearnerContext(book, chapter.id, state),
  });
}

/** Compile button for one planned chapter, with live progress and recovery. */
export function ChapterCompileControl({
  book,
  chapter,
  state,
  onReload,
}: {
  book: BookBlueprint;
  chapter: BookChapter;
  state: PersistedCourseState;
  onReload: () => void;
}) {
  const slug = book.request.slug;
  const job = useCompileJob(slug);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!isAuthoringEnabled()) {
    return (
      <p className="al-planned__note">
        This chapter was not compiled when the site was exported.
      </p>
    );
  }

  const running = job?.status === "running" ? job : null;
  const own =
    job?.target.kind === "chapter" && job.target.chapterId === chapter.id ? job : null;

  if (running && running !== own) {
    return (
      <p className="al-planned__note" role="status">
        Another part of this book is compiling. You can compile this chapter when it finishes.
      </p>
    );
  }

  if (running) {
    return (
      <div className="al-planned__job" role="status">
        <div
          className="al-compile-progress"
          role="progressbar"
          aria-label={`${chapter.title} compile progress`}
          aria-valuenow={running.percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="al-compile-progress__fill"
            data-state="running"
            style={{ width: `${running.percent}%` }}
          />
        </div>
        <div className="al-planned__job-row">
          <span>{running.latestMessage}</span>
          <button
            type="button"
            className="al-course-btn"
            onClick={() => cancelBackgroundCompile(slug)}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const command = chapterCommandFor(slug, chapter.id);
  const awaitingHarness =
    own?.status === "completed" && getCompilerAdapter().mode === "vite-dev-sse";
  if (awaitingHarness) {
    return (
      <div className="al-planned__job">
        <p className="al-planned__note">
          Your results so far are saved for the compiler. Run this in your coding agent:
        </p>
        <code className="al-planned__command">{command}</code>
        <div className="al-planned__actions">
          <button
            type="button"
            className="al-course-btn al-course-btn--primary"
            onClick={() => {
              void navigator.clipboard?.writeText(command).then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy command"}
          </button>
          <button type="button" className="al-course-btn" onClick={onReload}>
            Check for the chapter
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="al-planned__job">
      {own?.status === "failed" ? (
        <p className="al-planned__note" data-tone="fail" role="alert">
          The last compile failed: {own.error}
        </p>
      ) : null}
      <button
        type="button"
        className="al-course-btn al-course-btn--primary"
        onClick={() => compileChapter(book, chapter, state)}
      >
        {own?.status === "failed" ? "Try again" : "Compile Chapter"}
      </button>
    </div>
  );
}
