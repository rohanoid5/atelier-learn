import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ParameterBar, ScrubbableNumber } from "@atelier/ui-primitives";
import type { CourseFormat, DesignStudio, LearningMode } from "@atelier/schema";
import { useDesignSystem } from "../../design-system";
import { useFlag } from "../../flags";
import { updateCurrentSearchParams } from "../../platform/router";
import {
  MODE_IDS,
  MODE_META,
  MODE_PRESETS,
  matchPreset,
  rankModes,
  recommendedWeights,
  setModeWeight,
  sumWeights,
} from "../../intake/modes";
import {
  BUDGET_LIMITS,
  DEFAULT_LOCAL_PATH,
  EMPTY_DRAFT,
  GOAL_OPTIONS,
  PRIOR_OPTIONS,
  buildCourseRequest,
  clearDraft,
  compileCommandFor,
  draftFromCourseRequest,
  formatStudyTime,
  loadDraft,
  saveDraft,
  validateCourseRequest,
  withFormat,
  withTopic,
  type IntakeDraft,
} from "../../intake/request";
import { slugify } from "../../intake/slug";
import { STUDIO_IDS, STUDIO_META, recommendStudio } from "../../intake/studios";
import {
  formatRouteHref,
  getCompilerAdapter,
  getCourseLifecycleAdapter,
  getCurrentSearchParams,
} from "../../platform";
import {
  COMPILE_PHASE_LABELS,
  cancelBackgroundCompile,
  dismissCompileJob,
  formatCompileElapsed,
  getCompileJob,
  isHandoffCompile,
  startBackgroundCompile,
  useCompileManager,
} from "../../runtime/compileManager";
import { getCompiledCourse, useRegistryVersion } from "../../runtime/courseRegistry";
import { CompileJobPanel } from "./CompileJobPanel";
import {
  initialPreviewState,
  isPreviewMessage,
  previewFrameSrc,
  type PreviewMessage,
} from "./PreviewFramePage";
import { SampleLessonCard, type PreviewState } from "./SampleLessonCard";
import { SyllabusStep } from "./SyllabusStep";
import { TokenListInput } from "./TokenListInput";

const STEPS = [
  { id: "intake-scope", label: "Scope" },
  { id: "intake-mixer", label: "Mode Mixer" },
  { id: "intake-studio", label: "Choose Your Studio" },
  { id: "intake-preview", label: "Live Preview" },
  { id: "intake-save", label: "Save Request" },
] as const;

const FORMAT_OPTIONS: ReadonlyArray<{ id: CourseFormat; label: string; hint: string }> = [
  { id: "sprint", label: "Study Sprint", hint: "4–9 lessons over 1–60 days, compiled at once" },
  {
    id: "book",
    label: "Interactive Book",
    hint: "Chapters and projects over 1–12 weeks, compiled as you go",
  },
];

type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "conflict"; path: string }
  | { status: "saved"; path: string; command: string; copied: boolean }
  | { status: "error"; message: string };

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;

export function normalizeGitHubRepoInput(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?(?:\/.*)?$/i.exec(
      trimmed,
    );
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }
  return trimmed.replace(/\.git$/i, "");
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string; hint?: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="al-intake-field">
      <span className="al-intake-label" id={`seg-${label}`}>
        {label}
      </span>
      <div className="al-intake-segmented" role="radiogroup" aria-labelledby={`seg-${label}`}>
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={value === opt.id}
            data-active={value === opt.id ? "true" : "false"}
            className="al-intake-segmented__opt"
            onClick={() => onChange(opt.id)}
          >
            <span>{opt.label}</span>
            {opt.hint ? <span className="al-intake-segmented__hint">{opt.hint}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="al-intake-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="al-intake-toggle__text">
        <span>{label}</span>
        {hint ? <span className="al-intake-hint">{hint}</span> : null}
      </span>
    </label>
  );
}

function SourceOptions({ compact, count, children }: {
  compact: boolean;
  count: number;
  children: React.ReactNode;
}) {
  if (!compact) return <>{children}</>;
  return (
    <details className="al-source-options">
      <summary className="al-tabular">
        Repositories, files, docs &amp; tickets{count ? ` · ${count} selected` : ""}
      </summary>
      <div className="al-intake__section">{children}</div>
    </details>
  );
}

export function NewCoursePage({ navigate }: { navigate: (path: string) => void }) {
  const { mode } = useDesignSystem();
  const compact = useFlag("first-five-minutes") === "on";
  const [advanced, setAdvanced] = useState(false);
  const [draftSaved, setDraftSaved] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<IntakeDraft>(() => {
    const resumeSlug = getCurrentSearchParams().get("resume");
    const saved = loadDraft();
    if (resumeSlug) {
      if (compact && saved.slug === resumeSlug) return saved;
      const existingJob = getCompileJob(resumeSlug);
      if (existingJob) {
        return draftFromCourseRequest(existingJob.request);
      }
    }
    return saved;
  });
  const [preview, setPreview] = useState<PreviewState>(initialPreviewState);
  const [compare, setCompare] = useState<DesignStudio[]>(() => [draft.preferredStudio]);
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [touched, setTouched] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    tone: "pass" | "fail";
    message: string;
  } | null>(null);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const frameRefs = useRef<Partial<Record<DesignStudio, HTMLIFrameElement | null>>>({});
  const { jobs, jobsBySlug } = useCompileManager();

  useEffect(() => {
    const resumeSlug = getCurrentSearchParams().get("resume");
    if (!resumeSlug) return;
    const existingJob = getCompileJob(resumeSlug);
    if (existingJob) {
      setDraft((prev) =>
        prev.slug === existingJob.slug
          ? prev
          : draftFromCourseRequest(existingJob.request),
      );
    }
    const saveEl = document.getElementById("intake-save");
    saveEl?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, []);

  const update = useCallback((patch: Partial<IntakeDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setSave((s) => (s.status === "saving" ? s : { status: "idle" }));
  }, []);

  useEffect(() => {
    setDraftSaved(saveDraft(draft));
  }, [draft]);

  const recommendation = useMemo(
    () => recommendStudio(draft.weights, draft),
    [draft.weights, draft.githubRepos, draft.confluenceSpaces],
  );
  const studio: DesignStudio = draft.studioTouched ? draft.preferredStudio : recommendation.studio;
  useEffect(() => {
    if (compact) setCompare((prev) => prev.length === 1 ? [studio] : prev);
  }, [compact, studio]);
  const request = useMemo(
    () => buildCourseRequest({ ...draft, preferredStudio: studio }),
    [draft, studio],
  );
  const activeJob = request.slug ? jobsBySlug[request.slug] : undefined;
  const compiling = activeJob?.status === "running";
  useRegistryVersion();
  const awaitingAgent =
    activeJob?.target.kind === "course" &&
    activeJob.status === "completed" &&
    isHandoffCompile() &&
    !getCompiledCourse(request.slug).manifest;
  const shownSave: SaveState =
    save.status === "idle" && awaitingAgent
      ? {
          status: "saved",
          path: `courses/${request.slug}/request.json`,
          command: compileCommandFor(request.slug),
          copied: false,
        }
      : save;
  const otherRunningJobs = useMemo(
    () => jobs.filter((j) => j.status === "running" && j.slug !== request.slug),
    [jobs, request.slug],
  );

  useEffect(() => {
    if (!compiling && otherRunningJobs.length === 0) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [compiling, otherRunningJobs.length]);

  const validation = useMemo(() => validateCourseRequest(request), [request]);
  const isBook = draft.format === "book";
  const totalMinutes = draft.days * draft.minutesPerDay;
  const activePreset = matchPreset(draft.weights);
  const weightTotal = sumWeights(draft.weights);
  const previewState: PreviewState = { ...preview, topic: draft.topic, weights: draft.weights };

  const lockStudio = useCallback(
    (s: DesignStudio) => update({ preferredStudio: s, studioTouched: true }),
    [update],
  );

  const pickStudio = (s: DesignStudio) => {
    lockStudio(s);
    setCompare((prev) => (prev.length === 1 ? [s] : prev));
  };

  const toggleCompare = (s: DesignStudio) => {
    const next = compare.includes(s) ? compare.filter((x) => x !== s) : [...compare, s];
    if (next.length === 0) return;
    const ordered = STUDIO_IDS.filter((id) => next.includes(id));
    setCompare(ordered);
  };

  const postToFrames = useCallback(
    (msg: PreviewMessage, only?: Window | null) => {
      const targets = only
        ? [only]
        : Object.values(frameRefs.current).map((f) => f?.contentWindow ?? null);
      for (const target of targets) target?.postMessage(msg, window.location.origin);
    },
    [],
  );

  const stateMessage: PreviewMessage = useMemo(
    () => ({
      type: "atelier:preview-state",
      state: { ...preview, topic: draft.topic, weights: draft.weights },
      lockedStudio: studio,
    }),
    [preview, draft.topic, draft.weights, studio],
  );

  useEffect(() => {
    if (compare.length > 1) postToFrames(stateMessage);
  }, [compare.length, postToFrames, stateMessage]);

  const [frameHeights, setFrameHeights] = useState<Partial<Record<DesignStudio, number>>>({});
  const sharedFrameHeight = useMemo(
    () =>
      Math.max(
        640,
        ...compare.map((s) => frameHeights[s] ?? 640),
      ),
    [compare, frameHeights],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !isPreviewMessage(event.data)) return;
      const msg = event.data;
      if (msg.type === "atelier:preview-ready") {
        postToFrames(stateMessage, event.source as Window | null);
      } else if (msg.type === "atelier:preview-height") {
        setFrameHeights((prev) =>
          prev[msg.studio] === msg.height ? prev : { ...prev, [msg.studio]: msg.height },
        );
      } else if (msg.type === "atelier:preview-change") {
        setPreview((prev) => ({ ...prev, ...msg.patch }));
      } else if (msg.type === "atelier:preview-lock") {
        lockStudio(msg.studio);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [lockStudio, postToFrames, stateMessage]);

  const submit = async (overwrite: boolean) => {
    setTouched(true);
    if (!validation.ok) return;
    setSave({ status: "saving" });
    const adapter = getCompilerAdapter();
    const outcome = await adapter.saveCourseRequest(request, { overwrite });
    if (outcome.status === "conflict") {
      setSave({
        status: "conflict",
        path: outcome.path ?? `courses/${request.slug}/request.json`,
      });
      return;
    }
    if (outcome.status === "error") {
      setSave({
        status: "error",
        message: outcome.message ?? "Failed to save course request.",
      });
      return;
    }
    const command = outcome.compileCommand ?? compileCommandFor(request.slug);
    let copied = false;
    try {
      await navigator.clipboard.writeText(command);
      copied = true;
    } catch {
      copied = false;
    }
    setSave({ status: "saved", path: outcome.path ?? "", command, copied });
  };

  const triggerCompile = () => {
    setTouched(true);
    if (!validation.ok) return;
    startBackgroundCompile(request);
  };

  const handleLocalFileDrop = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (fileArray.length === 0) return;
    setUploadingFiles(true);
    setUploadStatus(null);
    const addedPaths: string[] = [];
    const errors: string[] = [];

    for (const file of fileArray) {
      try {
        const text = await file.text();
        const res = await getCourseLifecycleAdapter().uploadLocalSource(
          file.name,
          text,
        );
        addedPaths.push(res.relativePath);
      } catch (err) {
        errors.push(
          `${file.name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (addedPaths.length > 0) {
      setDraft((prev) => {
        const merged = [...prev.localPaths];
        for (const p of addedPaths) {
          if (!merged.includes(p)) merged.push(p);
        }
        return { ...prev, localPaths: merged };
      });
    }

    if (errors.length > 0) {
      setUploadStatus({ tone: "fail", message: errors.join(" · ") });
    } else if (addedPaths.length > 0) {
      setUploadStatus({
        tone: "pass",
        message: `Indexed ${addedPaths.length} file${addedPaths.length === 1 ? "" : "s"} into local-sources/: ${addedPaths.join(", ")}`,
      });
    }
    setUploadingFiles(false);
  };

  const issueFor = (path: string) =>
    touched || path === "modeWeights" ? validation.issues.find((i) => i.path === path) : undefined;
  const topicIssue = draft.topic.length > 0 ? validation.issues.find((i) => i.path === "topic") : issueFor("topic");
  const slugIssue = draft.slug.length > 0 ? validation.issues.find((i) => i.path === "slug") : issueFor("slug");
  const extraSourceCount = draft.githubRepos.length + draft.slackChannels.length +
    draft.jiraProjects.length + draft.confluenceSpaces.length + draft.localPaths.length;
  const changeWeights = (weights: IntakeDraft["weights"]) => update({ weights, weightsEdited: true });
  const reset = () => {
    if (activeJob && activeJob.status !== "running") dismissCompileJob(activeJob.slug);
    updateCurrentSearchParams((params) => params.delete("resume"));
    clearDraft();
    setDraft(EMPTY_DRAFT);
    setCompare(["editorial"]);
    setUploadStatus(null);
    setTouched(false);
    setSave({ status: "idle" });
    setAdvanced(false);
  };
  const formatPicker = (
    <Segmented
      label="Format"
      options={FORMAT_OPTIONS}
      value={draft.format}
      onChange={(format) => {
        setDraft((d) => withFormat(d, format));
        setSave({ status: "idle" });
      }}
    />
  );
  const priorPicker = (
    <Segmented
      label="Prior knowledge"
      options={PRIOR_OPTIONS}
      value={draft.priorKnowledge}
      onChange={(priorKnowledge) => update({ priorKnowledge })}
    />
  );
  const slugField = (
    <div className="al-intake-field">
      <label className="al-intake-label" htmlFor="intake-slug">Slug</label>
      <div className="al-intake-slug">
        <span className="al-intake-slug__prefix">courses/</span>
        <input
          id="intake-slug"
          className="al-intake-input al-intake-input--mono"
          value={draft.slug}
          aria-invalid={slugIssue ? true : undefined}
          onChange={(e) => update({ slug: slugify(e.target.value), slugEdited: true })}
        />
        <span className="al-intake-slug__prefix">/request.json</span>
        {draft.slugEdited && (
          <button type="button" className="al-intake-btn" data-variant="ghost"
            onClick={() => update({ slug: slugify(draft.topic), slugEdited: false })}>
            Auto
          </button>
        )}
      </div>
      {slugIssue && <p className="al-intake-hint" data-tone="fail">
        Slug must be lowercase letters, digits and dashes.
      </p>}
    </div>
  );

  return (
    <div className="al-intake" data-compact={compact}>
      <nav className="al-intake__rail" aria-label="Intake steps">
        <a
          href={formatRouteHref("/")}
          className="al-intake__back"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          ← Courses
        </a>
        {!compact && <ol className="al-intake__steps">
          {STEPS.map((step, i) => (
            <li key={step.id}>
              <a href={`#${step.id}`} className="al-intake__step">
                <span className="al-intake__step-idx">{String(i + 1).padStart(2, "0")}</span>
                <span>
                  {step.id === "intake-save" && isBook ? "Syllabus" : step.label}
                </span>
              </a>
            </li>
          ))}
        </ol>}
        <dl className="al-intake__summary">
          <div>
            <dt>Budget</dt>
            <dd>{formatStudyTime(totalMinutes)}</dd>
          </div>
          <div>
            <dt>Studio</dt>
            <dd>{STUDIO_META[studio].label}</dd>
          </div>
          <div>
            <dt>Mix</dt>
            <dd>{activePreset?.label ?? "Custom"}</dd>
          </div>
        </dl>
        {otherRunningJobs.length > 0 ? (
          <div className="al-intake__bg-jobs" aria-label="Background compiles">
            <span className="al-intake-label">Compiling in background</span>
            {otherRunningJobs.map((job) => (
              <button
                key={job.slug}
                type="button"
                className="al-intake__bg-job-btn"
                onClick={() => {
                  const nextDraft = draftFromCourseRequest(job.request);
                  saveDraft(nextDraft);
                  setDraft(nextDraft);
                  document
                    .getElementById("intake-save")
                    ?.scrollIntoView?.({ behavior: "smooth", block: "start" });
                }}
              >
                <span className="al-intake__bg-job-title">{job.request.topic}</span>
                <span className="al-intake__bg-job-meta">
                  {COMPILE_PHASE_LABELS[job.phase]} · {String(job.percent).padStart(2, "0")}% ·{" "}
                  {formatCompileElapsed(job.startedAt, nowMs)}
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </nav>

      <main className="al-intake__main">
        <header className="al-intake__masthead">
          {compact ? (
            <>
              <h1 className="al-intake__title">What do you want to learn?</h1>
              {draftSaved !== null && <p className="al-intake-hint" role={draftSaved ? "status" : "alert"} data-tone={draftSaved ? undefined : "fail"}>
                {draftSaved ? `${draft.topic ? "Draft saved on this device. " : ""}Sources are read only when you compile.`
                  : "Draft not saved. Check device storage before leaving."}
              </p>}
            </>
          ) : (
            <>
              <span className="al-intake__kicker">New study studio</span>
              <h1 className="al-intake__title">Compile a course request</h1>
              <p className="al-intake__lede">
                Describe what you need to learn and how. This writes{" "}
                <code>courses/&lt;slug&gt;/request.json</code>
                {isBook ? " and an editable book.json syllabus" : ""} for the Curriculum Compiler — nothing
                is fetched from your sources until you run it.
              </p>
            </>
          )}
        </header>

        {/* 1 — Scope */}
        <section id="intake-scope" className="al-intake__section" aria-labelledby="intake-scope-h">
          <h2 id="intake-scope-h" className={compact ? "al-visually-hidden" : "al-intake__h2"}>
            <span className="al-intake__h2-idx">01</span> Topic, time budget & source scope
          </h2>

          {!compact && formatPicker}

          <div className="al-intake-field">
            <label className="al-intake-label" htmlFor="intake-topic">
              Topic
            </label>
            <input
              id="intake-topic"
              className="al-intake-input al-intake-input--lg"
              value={draft.topic}
              placeholder="e.g. Kafka consumer group rebalancing"
              aria-invalid={topicIssue ? true : undefined}
              onChange={(e) => {
                const topic = e.target.value;
                setDraft((d) => withTopic(d, topic));
                setSave({ status: "idle" });
              }}
            />
            {topicIssue ? (
              <p className="al-intake-hint" data-tone="fail">
                Topic needs at least 3 characters.
              </p>
            ) : null}
          </div>

          {(!compact || (!advanced && (draft.slugEdited || slugIssue))) && slugField}

          <Segmented
            label="Outcome goal"
            options={GOAL_OPTIONS}
            value={draft.goal}
            onChange={(goal) => {
              if (compact && !draft.weightsEdited) update({ goal, weights: recommendedWeights(goal) });
              else update({ goal });
            }}
          />
          {!compact && priorPicker}
          {compact && formatPicker}

          <div className="al-intake-field">
            <span className="al-intake-label">Time budget</span>
            <ParameterBar
              ariaLabel="Time budget"
              parameters={[
                {
                  id: "budget-days",
                  label: "Days",
                  value: draft.days,
                  onChange: (days) => update({ days }),
                  ...(isBook ? BUDGET_LIMITS.bookDays : BUDGET_LIMITS.days),
                  step: 1,
                  showSlider: true,
                },
                {
                  id: "budget-minutes",
                  label: "Minutes / day",
                  value: draft.minutesPerDay,
                  onChange: (minutesPerDay) => update({ minutesPerDay }),
                  ...BUDGET_LIMITS.minutesPerDay,
                  step: 5,
                  unit: "min",
                  showSlider: true,
                },
              ]}
              readouts={[
                { label: "Total study", value: formatStudyTime(totalMinutes), tone: "accent" },
                { label: "Minutes", value: totalMinutes.toLocaleString() },
              ]}
            />
          </div>

          <fieldset className="al-intake-fieldset">
            <legend className="al-intake-label">{compact ? "Sources" : "MCP source scope"}</legend>
            {!compact && <p className="al-intake-hint">
              Retrieval is strictly read-only: the compiler never posts, edits or pushes to these sources.
            </p>}
            <div className="al-intake-grid2">
              <Toggle
                label="Web search"
                hint="Public docs, papers, RFCs"
                checked={draft.useWebSearch}
                onChange={(useWebSearch) => update({ useWebSearch })}
              />
              <Toggle
                label="Context7"
                hint="Versioned library docs"
                checked={draft.useContext7}
                onChange={(useContext7) => update({ useContext7 })}
              />
            </div>
            <SourceOptions compact={compact} count={extraSourceCount}>
            <div className="al-intake-grid2">
              <TokenListInput
                label="Confluence spaces"
                placeholder="Space key, e.g. PAY"
                values={draft.confluenceSpaces}
                onChange={(confluenceSpaces) => update({ confluenceSpaces })}
              />
              <TokenListInput
                label="Jira projects"
                placeholder="Project key, e.g. INC"
                values={draft.jiraProjects}
                onChange={(jiraProjects) => update({ jiraProjects })}
              />
              <TokenListInput
                label="Slack channels"
                placeholder="#channel"
                values={draft.slackChannels}
                onChange={(slackChannels) => update({ slackChannels })}
              />
              <TokenListInput
                label="GitHub repos"
                placeholder="owner/repo or https://github.com/owner/repo"
                normalize={normalizeGitHubRepoInput}
                validate={(t) => (REPO_RE.test(t) ? null : "Use owner/repo or a GitHub repo URL.")}
                onChange={(githubRepos) => update({ githubRepos })}
                values={draft.githubRepos}
              />
            </div>
            <TokenListInput
              label="Local paths"
              placeholder="./path/to/notes"
              hint="Relative to the repo root, or drop RFCs / Markdown / code files below."
              values={draft.localPaths}
              suggestions={[DEFAULT_LOCAL_PATH]}
              onChange={(localPaths) => update({ localPaths })}
            />
            <div
              className="al-dropzone"
              data-active={dropActive ? "true" : "false"}
              data-testid="local-source-dropzone"
              onDragOver={(e) => {
                e.preventDefault();
                setDropActive(true);
              }}
              onDragLeave={() => setDropActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDropActive(false);
                if (e.dataTransfer.files?.length) {
                  void handleLocalFileDrop(e.dataTransfer.files);
                }
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".md,.txt,.json,.yaml,.yml,.ts,.tsx,.js,.py,.rs,.go,.sql,.toml"
                className="al-dropzone__input"
                aria-label="Drop or select local source files"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleLocalFileDrop(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <div className="al-dropzone__body">
                <span className="al-dropzone__title">
                  {uploadingFiles
                    ? "Indexing files into ./local-sources/…"
                    : "Drop Markdown RFCs, notes, or code files here"}
                </span>
                <span className="al-intake-hint">
                  Files are copied into <code>./local-sources/</code> and added to this course&apos;s read-only scope.
                </span>
              </div>
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                disabled={uploadingFiles}
                onClick={() => fileInputRef.current?.click()}
              >
                Browse files…
              </button>
            </div>
            {uploadStatus ? (
              <p
                className="al-intake-hint"
                data-tone={uploadStatus.tone}
                role="status"
              >
                {uploadStatus.message}
              </p>
            ) : null}
            </SourceOptions>
          </fieldset>
        </section>

        {compact && (
          <div className="al-intake-options">
            <button
              type="button"
              className="al-link-btn"
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
            >
              {advanced ? "Hide advanced options" : "Advanced options"}
            </button>
            <span className="al-intake-hint">
              {PRIOR_OPTIONS.find((option) => option.id === draft.priorKnowledge)?.label}
              {" · "}{MODE_META[rankModes(draft.weights)[0]!].label} · {STUDIO_META[studio].label}
            </span>
          </div>
        )}
        {(!compact || advanced) && <>
        {compact && <>{slugField}{priorPicker}</>}
        {/* 2 — Mode mixer */}
        <section id="intake-mixer" className="al-intake__section" aria-labelledby="intake-mixer-h">
          <h2 id="intake-mixer-h" className="al-intake__h2">
            <span className="al-intake__h2-idx">02</span> Pedagogical mode mixer
          </h2>
          <div className="al-intake-presets" role="group" aria-label="Mode presets">
            {MODE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="al-intake-preset"
                aria-pressed={activePreset?.id === p.id}
                data-active={activePreset?.id === p.id ? "true" : "false"}
                onClick={() => changeWeights({ ...p.weights })}
              >
                <span className="al-intake-preset__label">{p.label}</span>
                <span className="al-intake-preset__blurb">{p.blurb}</span>
              </button>
            ))}
          </div>

          {compact && draft.weightsEdited && (
            <button type="button" className="al-link-btn"
              onClick={() => update({ weights: recommendedWeights(draft.goal), weightsEdited: false })}>
              Use suggested mix for this goal
            </button>
          )}
          <div className="al-intake-stack" role="img" aria-label={`Mode mix totals ${weightTotal}%`}>
            {rankModes(draft.weights).map((m) =>
              draft.weights[m] > 0 ? (
                <span
                  key={m}
                  className="al-intake-stack__seg"
                  data-mode-id={m}
                  style={{ flexGrow: draft.weights[m] }}
                  title={`${MODE_META[m].label} ${draft.weights[m]}%`}
                />
              ) : null,
            )}
          </div>

          <ul className="al-intake-mixer">
            {MODE_IDS.map((m: LearningMode) => (
              <li key={m} className="al-intake-mixer__row">
                <span className="al-intake-mixer__swatch" data-mode-id={m} aria-hidden="true" />
                <div className="al-intake-mixer__text">
                  <span className="al-intake-mixer__name">
                    {MODE_META[m].label}
                  </span>
                  <span className="al-intake-hint">{MODE_META[m].mechanic}</span>
                </div>
                <input
                  type="range"
                  className="al-param-bar__slider al-intake-mixer__slider"
                  aria-label={`${MODE_META[m].label} weight`}
                  min={0}
                  max={100}
                  step={1}
                  value={draft.weights[m]}
                  onChange={(e) => changeWeights(setModeWeight(draft.weights, m, Number(e.target.value)))}
                />
                <ScrubbableNumber
                  label={`${MODE_META[m].label} weight`}
                  value={draft.weights[m]}
                  onChange={(v) => changeWeights(setModeWeight(draft.weights, m, v))}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                />
              </li>
            ))}
          </ul>
          <ParameterBar
            ariaLabel="Mode mix readouts"
            readouts={[
              { label: "Total", value: `${weightTotal}%`, tone: weightTotal === 100 ? "pass" : "fail" },
              { label: "Preset", value: activePreset?.label ?? "Custom" },
              { label: "Lead mode", value: MODE_META[rankModes(draft.weights)[0]!].emits },
            ]}
          />
          <p className="al-intake-hint">
            These modes build on published research.{" "}
            <a
              className="al-text-link"
              href={formatRouteHref("/credits")}
              onClick={(e) => {
                e.preventDefault();
                navigate("/credits");
              }}
            >
              See who we learned from
            </a>
          </p>
        </section>

        {/* 3 — Studio */}
        <section id="intake-studio" className="al-intake__section" aria-labelledby="intake-studio-h">
          <h2 id="intake-studio-h" className="al-intake__h2">
            <span className="al-intake__h2-idx">03</span> Choose your studio
          </h2>
          <p className="al-intake__para">
            Recommended: <strong>{STUDIO_META[recommendation.studio].label}</strong> — {recommendation.reason}
          </p>
          <div className="al-intake-studios" role="radiogroup" aria-label="Preferred studio">
            {STUDIO_IDS.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={studio === s}
                data-active={studio === s ? "true" : "false"}
                className="al-intake-studio"
                onClick={() => pickStudio(s)}
              >
                <span className="al-intake-studio__head">
                  <span className="al-intake-studio__name">{STUDIO_META[s].label}</span>
                  {recommendation.studio === s ? <span className="al-intake-badge">Recommended</span> : null}
                </span>
                <span className="al-intake-studio__tag">{STUDIO_META[s].tagline}</span>
              </button>
            ))}
          </div>
          {draft.studioTouched && draft.preferredStudio !== recommendation.studio ? (
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              onClick={() => update({ studioTouched: false })}
            >
              Follow recommendation
            </button>
          ) : null}

          <div className="al-intake-table-wrap">
            <table className="al-intake-matrix">
              <caption className="al-intake-label">Compare studios</caption>
              <thead>
                <tr>
                  <th scope="col" aria-label="Criterion" />
                  {STUDIO_IDS.map((s) => (
                    <th key={s} scope="col" data-active={studio === s ? "true" : "false"}>
                      {STUDIO_META[s].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Pros</th>
                  {STUDIO_IDS.map((s) => (
                    <td key={s}>
                      <ul>
                        {STUDIO_META[s].pros.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Cons</th>
                  {STUDIO_IDS.map((s) => (
                    <td key={s}>
                      <ul>
                        {STUDIO_META[s].cons.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Ergonomics</th>
                  {STUDIO_IDS.map((s) => (
                    <td key={s}>{STUDIO_META[s].ergonomics}</td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Best fit</th>
                  {STUDIO_IDS.map((s) => (
                    <td key={s}>{STUDIO_META[s].bestFit}</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          <Toggle
            label="Allow switching studios while studying"
            hint="Off pins the compiled course to your preferred studio."
            checked={draft.allowDynamicStudioSwitch}
            onChange={(allowDynamicStudioSwitch) => update({ allowDynamicStudioSwitch })}
          />
        </section>

        {/* 4 — Preview */}
        <section id="intake-preview" className="al-intake__section al-intake__section--wide" aria-labelledby="intake-preview-h">
          <h2 id="intake-preview-h" className="al-intake__h2">
            <span className="al-intake__h2-idx">04</span> Live sample lesson
          </h2>
          <div className="al-intake-compare" role="group" aria-label="Studios to compare">
            <span className="al-intake-label">Compare side-by-side</span>
            {STUDIO_IDS.map((s) => (
              <label key={s} className="al-intake-toggle al-intake-toggle--inline">
                <input
                  type="checkbox"
                  checked={compare.includes(s)}
                  disabled={compare.length === 1 && compare[0] === s}
                  onChange={() => toggleCompare(s)}
                />
                <span>{STUDIO_META[s].label}</span>
              </label>
            ))}
          </div>

          {compare.length === 1 ? (
            <SampleLessonCard
              studio={compare[0] ?? studio}
              state={previewState}
              locked={studio === (compare[0] ?? studio)}
              onChange={(patch) => setPreview((p) => ({ ...p, ...patch }))}
              onLock={() => lockStudio(compare[0] ?? studio)}
            />
          ) : (
            <div className="al-intake-frames" data-count={compare.length}>
              {compare.map((s) => (
                <figure key={s} className="al-intake-frames__pane" data-active={studio === s ? "true" : "false"}>
                  <figcaption className="al-intake-frames__cap">
                    <span>{STUDIO_META[s].label}</span>
                    {studio === s ? <span className="al-intake-badge">Locked</span> : null}
                  </figcaption>
                  <iframe
                    ref={(el) => {
                      frameRefs.current[s] = el;
                    }}
                    title={`${STUDIO_META[s].label} preview`}
                    src={previewFrameSrc(s, mode)}
                    className="al-intake-frames__frame"
                    style={{ height: `${sharedFrameHeight}px` }}
                  />
                </figure>
              ))}
            </div>
          )}
        </section>

        </>}
        {/* 5 — Save */}
        <section id="intake-save" className="al-intake__section" aria-labelledby="intake-save-h">
          <h2 id="intake-save-h" className={compact && !isBook ? "al-visually-hidden" : "al-intake__h2"}>
            {(!compact || advanced) && <span className="al-intake__h2-idx">05</span>} {isBook ? "Syllabus" : "Save request"}
          </h2>
          {isBook ? (
            <SyllabusStep
              request={request}
              issues={uploadingFiles ? [...validation.issues, { path: "sources", message: "Wait for file uploads to finish." }] : validation.issues}
              job={activeJob}
              nowMs={nowMs}
              navigate={navigate}
            />
          ) : (
            <>
          {(!compact || advanced) && <pre className="al-intake-json" aria-label="request.json preview">
            {JSON.stringify(request, null, 2)}
          </pre>}

          {touched && !validation.ok ? (
            <ul className="al-intake-issues" role="alert">
              {validation.issues.map((i) => (
                <li key={`${i.path}-${i.message}`}>
                  <code>{i.path}</code> {i.message}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="al-intake-actions">
            <button
              type="button"
              className="al-intake-btn"
              data-variant="primary"
              disabled={save.status === "saving" || uploadingFiles}
              onClick={() => void submit(false)}
            >
              {save.status === "saving" ? "Saving…" : compact ? "Save request" : `Save courses/${draft.slug || "<slug>"}/request.json`}
            </button>
            <button
              type="button"
              className="al-intake-btn"
              data-variant="secondary"
              disabled={compiling || uploadingFiles}
              onClick={triggerCompile}
            >
              {compiling ? "Compiling…" : !compact ? "Start compile stream"
                : isHandoffCompile() ? "Prepare agent handoff" : "Start compilation"}
            </button>
            {compiling ? (
              <button
                type="button"
                className="al-intake-btn"
                data-variant="ghost"
                onClick={() => cancelBackgroundCompile(request.slug)}
              >
                Cancel compile
              </button>
            ) : null}
            <button
              type="button"
              className="al-intake-btn"
              data-variant="ghost"
              disabled={uploadingFiles}
              onClick={reset}
            >
              Reset form
            </button>
          </div>

          {activeJob?.target.kind === "course" ? (
            <CompileJobPanel
              job={activeJob}
              nowMs={nowMs}
              doneAction={
                awaitingAgent ? undefined : (
                  <a
                    href={formatRouteHref(`/course/${request.slug}`)}
                    className="al-intake-btn"
                    data-variant="primary"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/course/${request.slug}`);
                    }}
                  >
                    Open compiled studio →
                  </a>
                )
              }
            />
          ) : null}

          <div aria-live="polite">
            {save.status === "conflict" ? (
              <div className="al-intake-status" data-tone="conflict">
                <p>
                  <code>{save.path}</code> already exists.
                </p>
                <button type="button" className="al-intake-btn" data-variant="primary" onClick={() => void submit(true)}>
                  Overwrite
                </button>
                <button type="button" className="al-intake-btn" data-variant="ghost" onClick={() => setSave({ status: "idle" })}>
                  Cancel
                </button>
              </div>
            ) : null}
            {save.status === "error" ? (
              <div className="al-intake-status" data-tone="fail">
                <p>{save.message}</p>
              </div>
            ) : null}
            {shownSave.status === "saved" ? (
              <div className="al-intake-status" data-tone="pass">
                <p>
                  Wrote <code>{shownSave.path}</code>.{" "}
                  {shownSave.copied ? "Compile command copied to clipboard:" : "Copy this into your coding agent:"}
                </p>
                <input
                  className="al-intake-input al-intake-input--mono"
                  readOnly
                  value={shownSave.command}
                  aria-label="Compile command"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <button
                  type="button"
                  className="al-intake-btn"
                  data-variant="secondary"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(shownSave.command)
                      .then(() => setSave({ ...shownSave, copied: true }))
                      .catch(() => undefined);
                  }}
                >
                  {shownSave.copied ? "Copy again" : "Copy command"}
                </button>
              </div>
            ) : null}
          </div>
            </>
          )}
          {compact && isBook && (
            <button type="button" className="al-link-btn" onClick={reset} disabled={uploadingFiles}>
              Reset form
            </button>
          )}
        </section>
      </main>
    </div>
  );
}
