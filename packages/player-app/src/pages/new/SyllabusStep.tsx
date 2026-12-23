import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookBlueprintSchema,
  validateBookBlueprintSemantics,
  type BookBlueprint,
  type CourseRequest,
} from "@atelier/schema";
import { blueprintCommandFor, type RequestValidation } from "../../intake/request";
import {
  clearSyllabusDraft,
  createStarterBlueprint,
  loadSyllabusDraft,
  saveSyllabusDraft,
} from "../../intake/syllabus";
import { getCompilerAdapter, getStorageAdapter } from "../../platform";
import { buildLearnerContext } from "../../runtime/bookRuntime";
import {
  cancelBackgroundCompile,
  startBackgroundCompile,
  type CompileJob,
} from "../../runtime/compileManager";
import { CompileJobPanel } from "./CompileJobPanel";
import { SyllabusEditor } from "./SyllabusEditor";

type Notice = { tone: "pass" | "fail"; message: string };

/**
 * Step 1 drafts an outline (AI or blank) and lets the learner edit it.
 * Step 2 saves book.json and compiles the first chapter.
 */
export function SyllabusStep({
  request,
  issues: requestIssues,
  job,
  nowMs,
  navigate,
}: {
  request: CourseRequest;
  issues: RequestValidation["issues"];
  job: CompileJob | undefined;
  nowMs: number;
  navigate: (path: string) => void;
}) {
  const { slug } = request;
  const adapter = getCompilerAdapter();
  const isDevHandoff = adapter.mode === "vite-dev-sse";
  const [book, setBook] = useState<BookBlueprint | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmRedraft, setConfirmRedraft] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const requestReady = requestIssues.length === 0;
  const compiling = job?.status === "running";

  const loadFromDisk = useCallback(async () => {
    const saved = await getCompilerAdapter()
      .loadBookBlueprint(slug)
      .catch(() => null);
    const parsed = BookBlueprintSchema.safeParse(saved);
    return parsed.success ? parsed.data : null;
  }, [slug]);

  // Reopen unsaved edits first, then the saved syllabus for this slug.
  useEffect(() => {
    let cancelled = false;
    const draft = slug ? loadSyllabusDraft(slug) : null;
    setBook(draft);
    setDirty(draft !== null);
    setNotice(null);
    if (!draft && slug) {
      void loadFromDisk().then((saved) => {
        if (!cancelled && saved) setBook(saved);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [loadFromDisk, slug]);

  // Pick up the outline once a draft job finishes, exactly once per job.
  const handledJobRef = useRef<number | null>(null);
  useEffect(() => {
    if (job?.target.kind !== "blueprint" || job.status !== "completed") return;
    if (handledJobRef.current === job.startedAt) return;
    handledJobRef.current = job.startedAt;
    void loadFromDisk().then((saved) => {
      if (!saved) return;
      clearSyllabusDraft(slug);
      setBook(saved);
      setDirty(false);
    });
  }, [job, loadFromDisk, slug]);

  const editedBook = useMemo(() => (book ? { ...book, request } : null), [book, request]);
  const bookIssues = useMemo(() => {
    if (!editedBook) return [];
    const parsed = BookBlueprintSchema.safeParse(editedBook);
    return parsed.success
      ? validateBookBlueprintSemantics(parsed.data)
      : parsed.error.issues.map((issue) => {
          const [group, index, field] = issue.path;
          const where =
            typeof index === "number"
              ? `${group === "projects" ? "Project" : "Chapter"} ${index + 1}`
              : String(group ?? "Syllabus");
          return {
            path: issue.path.join("."),
            message: `${where}${field ? ` (${issue.path.slice(2).join(".")})` : ""}: ${issue.message}`,
          };
        });
  }, [editedBook]);

  const edit = (update: (current: BookBlueprint) => BookBlueprint) => {
    if (!editedBook) return;
    const next = update(editedBook);
    setBook(next);
    setDirty(true);
    setNotice(null);
    saveSyllabusDraft(next);
  };

  const save = async (): Promise<BookBlueprint | null> => {
    if (!editedBook) return null;
    setSaving(true);
    try {
      const outcome = await adapter.saveBookBlueprint(editedBook);
      if (outcome.status === "error") {
        setNotice({ tone: "fail", message: outcome.message });
        return null;
      }
      clearSyllabusDraft(slug);
      setBook(outcome.book);
      setDirty(false);
      setNotice({ tone: "pass", message: `Saved courses/${slug}/book.json.` });
      return outcome.book;
    } finally {
      setSaving(false);
    }
  };

  const saveAndCompile = async () => {
    const saved = await save();
    const first = saved?.chapters[0];
    if (!saved || !first) return;
    const state = getStorageAdapter().loadCourseStateSync(slug);
    startBackgroundCompile(saved.request, {
      kind: "chapter",
      chapterId: first.id,
      title: first.title,
      learnerContext: buildLearnerContext(saved, first.id, state),
    });
  };

  const draftWithAi = () => {
    setConfirmRedraft(false);
    setNotice(null);
    startBackgroundCompile(request, { kind: "blueprint" });
  };

  const startBlank = () => {
    const starter = createStarterBlueprint(request);
    setBook(starter);
    setDirty(true);
    saveSyllabusDraft(starter);
  };

  const discardEdits = async () => {
    clearSyllabusDraft(slug);
    setBook(await loadFromDisk());
    setDirty(false);
    setNotice(null);
  };

  const openBook = (
    <button
      type="button"
      className="al-intake-btn"
      data-variant="primary"
      onClick={() => navigate(`/course/${slug}`)}
    >
      Open book →
    </button>
  );
  const draftLabel = isDevHandoff ? "Prepare AI draft" : "Draft syllabus with AI";
  const firstReady = book?.chapters[0]?.status === "ready";

  return (
    <>
      <p className="al-intake__para">
        Draft the outline, change anything you like, then compile Chapter 1. Later chapters compile
        as you reach them, using your results so far.
      </p>

      {!requestReady ? (
        <ul className="al-intake-issues">
          {requestIssues.map((issue) => (
            <li key={`${issue.path}-${issue.message}`}>
              <code>{issue.path}</code> {issue.message}
            </li>
          ))}
        </ul>
      ) : null}

      {!book ? (
        <div className="al-intake-actions">
          <button
            type="button"
            className="al-intake-btn"
            data-variant="primary"
            disabled={!requestReady || compiling}
            onClick={draftWithAi}
          >
            {draftLabel}
          </button>
          <button
            type="button"
            className="al-intake-btn"
            disabled={!requestReady || compiling}
            onClick={startBlank}
          >
            Start from a blank outline
          </button>
        </div>
      ) : null}

      {editedBook ? (
        <>
          <SyllabusEditor
            key={slug}
            book={editedBook}
            budgetMinutes={request.timeBudget.days * request.timeBudget.minutesPerDay}
            onEdit={edit}
          />

          {bookIssues.length > 0 ? (
            <ul className="al-intake-issues" role="alert">
              {bookIssues.map((issue) => (
                <li key={`${issue.path}-${issue.message}`}>{issue.message}</li>
              ))}
            </ul>
          ) : null}

          <div className="al-intake-actions">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              disabled={!requestReady || bookIssues.length > 0 || saving || compiling}
              onClick={() => void saveAndCompile()}
            >
              {firstReady ? "Save and recompile Chapter 1" : "Save and compile Chapter 1"}
            </button>
            <button
              type="button"
              className="al-intake-btn"
              disabled={!requestReady || bookIssues.length > 0 || saving}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save syllabus"}
            </button>
            {confirmRedraft ? (
              <>
                <button type="button" className="al-intake-btn" onClick={draftWithAi}>
                  Replace this outline
                </button>
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="ghost"
                  onClick={() => setConfirmRedraft(false)}
                >
                  Keep it
                </button>
              </>
            ) : (
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                disabled={!requestReady || compiling}
                onClick={() => (isDevHandoff ? draftWithAi() : setConfirmRedraft(true))}
              >
                {isDevHandoff ? draftLabel : "Redraft with AI"}
              </button>
            )}
            {dirty ? (
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                onClick={() => void discardEdits()}
              >
                Discard edits
              </button>
            ) : null}
            {!dirty && firstReady ? openBook : null}
          </div>
        </>
      ) : null}

      {job && job.target.kind !== "course" ? (
        <>
          <CompileJobPanel
            job={job}
            nowMs={nowMs}
            doneAction={job.target.kind === "chapter" ? openBook : undefined}
          />
          {compiling ? (
            <div className="al-intake-actions">
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                onClick={() => cancelBackgroundCompile(slug)}
              >
                Cancel
              </button>
            </div>
          ) : null}
          {isDevHandoff && job.target.kind === "blueprint" && job.status === "completed" && !book ? (
            <div className="al-intake-status" data-tone="pass">
              <p>Run this in your coding agent, then load the result:</p>
              <input
                className="al-intake-input al-intake-input--mono"
                readOnly
                value={blueprintCommandFor(slug)}
                aria-label="Syllabus command"
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                className="al-intake-btn"
                onClick={() =>
                  void loadFromDisk().then((saved) => {
                    if (saved) setBook(saved);
                    else {
                      setNotice({
                        tone: "fail",
                        message: `courses/${slug}/book.json does not exist yet.`,
                      });
                    }
                  })
                }
              >
                Load book.json
              </button>
            </div>
          ) : null}
        </>
      ) : null}

      {notice ? (
        <div className="al-intake-status" data-tone={notice.tone} role="status">
          <p>{notice.message}</p>
        </div>
      ) : null}
    </>
  );
}
