import React, { useEffect, useMemo, useRef, useState } from "react";
import type { MilestoneProject } from "@atelier/schema";

type ProjectMilestone = MilestoneProject["milestones"][number];
import { InlineFormattedText } from "@atelier/ui-primitives";
import {
  ALLOWLISTED_RUNNERS,
  getProjectWorkspaceAdapter,
  type ProjectTestEvent,
  type RunTestsHandle,
  type ScaffoldWorkspaceResult,
  type WorkspaceDiffSnapshot,
  type WorkspaceInspection,
} from "../../platform/projectWorkspace";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { useFlag } from "../../flags";
import {
  createEmptyMilestoneProgress,
  type AllowlistedTestRunner,
  type ProjectMilestoneProgress,
  type ProjectWorkspaceState,
} from "../../runtime/persistence";

export function computeProjectProgress(
  project: MilestoneProject,
  workspace: ProjectWorkspaceState | undefined,
): {
  completedMilestones: number;
  totalMilestones: number;
  percent: number;
  started: boolean;
  lastTestPassed: boolean | null;
  lastVerdict: "ready" | "needs-work" | "incomplete" | null;
} {
  const totalMilestones = project.milestones.length;
  if (!workspace) {
    return {
      completedMilestones: 0,
      totalMilestones,
      percent: 0,
      started: false,
      lastTestPassed: null,
      lastVerdict: null,
    };
  }

  let completedMilestones = 0;
  let started = Boolean(workspace.localPath || workspace.notes.trim().length > 0);
  let lastTestPassed: boolean | null = null;
  let lastTestTime = "";
  let lastVerdict: "ready" | "needs-work" | "incomplete" | null = null;
  let lastAuditTime = "";

  for (const milestone of project.milestones) {
    const prog = workspace.milestoneResults[milestone.id];
    if (!prog) continue;
    if (prog.completed) completedMilestones += 1;
    if (
      prog.completed ||
      prog.checkedAcceptanceIndices.length > 0 ||
      prog.checkedRubricIndices.length > 0 ||
      prog.notes.trim().length > 0 ||
      prog.lastTestRun ||
      prog.lastAudit
    ) {
      started = true;
    }
    if (prog.lastTestRun && prog.lastTestRun.ranAt >= lastTestTime) {
      lastTestTime = prog.lastTestRun.ranAt;
      lastTestPassed = prog.lastTestRun.passed;
    }
    if (prog.lastAudit && prog.lastAudit.auditedAt >= lastAuditTime) {
      lastAuditTime = prog.lastAudit.auditedAt;
      lastVerdict = prog.lastAudit.verdict;
    }
  }

  const percent =
    totalMilestones > 0
      ? Math.round((completedMilestones / totalMilestones) * 100)
      : 0;

  return {
    completedMilestones,
    totalMilestones,
    percent,
    started,
    lastTestPassed,
    lastVerdict,
  };
}

function resolveActiveMilestone(
  project: MilestoneProject,
  workspace: ProjectWorkspaceState,
): ProjectMilestone {
  return (
    project.milestones.find((m) => m.id === workspace.activeMilestoneId) ??
    project.milestones[0]!
  );
}

function toggleIndex(indices: number[], idx: number): number[] {
  const next = new Set(indices);
  if (next.has(idx)) next.delete(idx);
  else next.add(idx);
  return [...next].sort((a, b) => a - b);
}

function verdictLabel(verdict: "ready" | "needs-work" | "incomplete"): string {
  if (verdict === "ready") return "READY";
  if (verdict === "incomplete") return "INCOMPLETE";
  return "NEEDS WORK";
}

export interface ProjectBriefPaneProps {
  project: MilestoneProject;
  /** Title of the chapter to finish first, or null once unlocked. */
  unlockTitle: string | null;
  allProjects?: ReadonlyArray<{ id: string; code: string; title: string }>;
  onSelectProject?: (projectId: string) => void;
  onOpenProjectsHub?: () => void;
}

/**
 * Narrative column for a milestone project: unlock advisory, brief,
 * milestone selector rail, and persisted acceptance/rubric checklists.
 */
export function ProjectBriefPane({
  project,
  unlockTitle,
  allProjects,
  onSelectProject,
  onOpenProjectsHub,
}: ProjectBriefPaneProps) {
  const { manifest, getProjectWorkspace, updateProjectWorkspace } = useCourseRuntime();
  const coaching = useFlag("adaptive-mentor") === "on";
  const workspace = getProjectWorkspace(project.id);
  const activeMilestone = resolveActiveMilestone(project, workspace);
  const activeIndex = project.milestones.findIndex(
    (m) => m.id === activeMilestone.id,
  );
  const progress = computeProjectProgress(project, workspace);
  const milestoneProg: ProjectMilestoneProgress =
    workspace.milestoneResults[activeMilestone.id] ??
    createEmptyMilestoneProgress();

  const updateMilestone = (
    updater: (prev: ProjectMilestoneProgress) => ProjectMilestoneProgress,
  ) => {
    updateProjectWorkspace(project.id, (prev) => {
      const current =
        prev.milestoneResults[activeMilestone.id] ??
        createEmptyMilestoneProgress();
      return {
        ...prev,
        milestoneResults: {
          ...prev.milestoneResults,
          [activeMilestone.id]: updater(current),
        },
      };
    });
  };

  const acceptanceTotal = activeMilestone.acceptanceChecks.length;
  const acceptanceChecked = milestoneProg.checkedAcceptanceIndices.length;
  const rubricTotal = activeMilestone.rubric.length;
  const rubricChecked = milestoneProg.checkedRubricIndices.length;

  return (
    <div className="al-project" data-testid="project-brief-pane">
      {(allProjects && allProjects.length > 1) || onOpenProjectsHub ? (
        <div className="al-project__switcher" aria-label="Book milestone projects">
          {allProjects && allProjects.length > 1 && onSelectProject ? (
            <div className="al-project__switcher-pills" role="group" aria-label="Switch project">
              {allProjects.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="al-project__pill"
                  data-active={item.id === project.id ? "true" : "false"}
                  onClick={() => onSelectProject(item.id)}
                >
                  <span className="al-tabular">{item.code}</span>
                  <span>{item.title}</span>
                </button>
              ))}
            </div>
          ) : null}
          {onOpenProjectsHub ? (
            <button
              type="button"
              className="al-course-btn"
              onClick={onOpenProjectsHub}
            >
              All Projects Hub
            </button>
          ) : null}
        </div>
      ) : null}

      {unlockTitle ? (
        <p className="al-project__lock" data-testid="project-unlock-banner">
          Best started after you finish “{unlockTitle}”. You can read ahead now.
        </p>
      ) : null}

      <div className="al-project__brief">
        <InlineFormattedText text={project.brief} blockifyCode />
      </div>

      <div className="al-project__progress-strip">
        <div className="al-project__progress-meta">
          <span className="al-project__kicker">MILESTONE TRACKER</span>
          <span className="al-tabular al-project__progress-count">
            {String(progress.completedMilestones).padStart(2, "0")}/
            {String(progress.totalMilestones).padStart(2, "0")} COMPLETE ·{" "}
            {progress.percent}%
          </span>
        </div>
        <div className="al-project__progress-bar" aria-hidden="true">
          <span style={{ width: `${progress.percent}%` }} />
        </div>
      </div>

      <div
        className="al-project-tabs"
        role="tablist"
        aria-label="Project milestones"
      >
        {project.milestones.map((milestone, idx) => {
          const mState = workspace.milestoneResults[milestone.id];
          const done = mState?.completed === true;
          const active = milestone.id === activeMilestone.id;
          return (
            <button
              key={milestone.id}
              type="button"
              role="tab"
              aria-selected={active}
              className="al-project-tabs__btn"
              data-active={active ? "true" : "false"}
              data-done={done ? "true" : "false"}
              onClick={() =>
                updateProjectWorkspace(project.id, (prev) => ({
                  ...prev,
                  activeMilestoneId: milestone.id,
                }))
              }
            >
              <span className="al-project-tabs__code al-tabular">
                M{idx + 1}
              </span>
              <span className="al-project-tabs__title">{milestone.title}</span>
              {done ? (
                <span className="al-project-tabs__check" aria-label="Completed">
                  ✓
                </span>
              ) : mState?.lastTestRun ? (
                <span
                  className="al-project-tabs__dot"
                  data-tone={mState.lastTestRun.passed ? "pass" : "fail"}
                  aria-label={
                    mState.lastTestRun.passed ? "Tests passing" : "Tests failing"
                  }
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <section
        className="al-project__active-milestone"
        role="tabpanel"
        aria-label={`Milestone ${activeIndex + 1}: ${activeMilestone.title}`}
        data-testid="active-milestone-panel"
      >
        <div className="al-project__milestone-head">
          <div>
            <span className="al-project__kicker al-tabular">
              MILESTONE {String(activeIndex + 1).padStart(2, "0")} OF{" "}
              {String(project.milestones.length).padStart(2, "0")}
            </span>
            <h3 className="al-project__h3">{activeMilestone.title}</h3>
          </div>
          <button
            type="button"
            className={`al-course-btn ${
              milestoneProg.completed ? "" : "al-course-btn--primary"
            }`}
            data-active={milestoneProg.completed ? "true" : "false"}
            onClick={() =>
              updateMilestone((prev) => ({
                ...prev,
                completed: !prev.completed,
              }))
            }
          >
            {milestoneProg.completed
              ? "Milestone Completed ✓"
              : "Mark Milestone Complete"}
          </button>
        </div>

        <div className="al-project__milestone-brief">
          <InlineFormattedText text={activeMilestone.brief} blockifyCode />
        </div>

        {acceptanceTotal > 0 ? (
          <div className="al-project__checklist-block">
            <div className="al-project__checklist-head">
              <h4 className="al-project__h4">Done when</h4>
              <span
                className="al-capstone__score"
                data-complete={
                  acceptanceChecked === acceptanceTotal ? "true" : "false"
                }
              >
                {String(acceptanceChecked).padStart(2, "0")}/
                {String(acceptanceTotal).padStart(2, "0")}
              </span>
            </div>
            <ul className="al-capstone__rubric">
              {activeMilestone.acceptanceChecks.map((check, idx) => {
                const checked =
                  milestoneProg.checkedAcceptanceIndices.includes(idx);
                return (
                  <li
                    key={check}
                    className="al-capstone__criterion"
                    data-checked={checked ? "true" : "false"}
                  >
                    <label className="al-capstone__criterion-label">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          updateMilestone((prev) => ({
                            ...prev,
                            checkedAcceptanceIndices: toggleIndex(
                              prev.checkedAcceptanceIndices,
                              idx,
                            ),
                          }))
                        }
                      />
                      <span className="al-capstone__criterion-idx">
                        A{String(idx + 1).padStart(2, "0")}
                      </span>
                      <span>
                        <InlineFormattedText text={check} />
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {rubricTotal > 0 ? (
          <div className="al-project__checklist-block">
            <div className="al-project__checklist-head">
              <h4 className="al-project__h4">Reviewed for</h4>
              <span
                className="al-capstone__score"
                data-complete={rubricChecked === rubricTotal ? "true" : "false"}
              >
                {String(rubricChecked).padStart(2, "0")}/
                {String(rubricTotal).padStart(2, "0")}
              </span>
            </div>
            <ul className="al-capstone__rubric">
              {activeMilestone.rubric.map((point, idx) => {
                const checked =
                  milestoneProg.checkedRubricIndices.includes(idx);
                return (
                  <li
                    key={point}
                    className="al-capstone__criterion"
                    data-checked={checked ? "true" : "false"}
                  >
                    <label className="al-capstone__criterion-label">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          updateMilestone((prev) => ({
                            ...prev,
                            checkedRubricIndices: toggleIndex(
                              prev.checkedRubricIndices,
                              idx,
                            ),
                          }))
                        }
                      />
                      <span className="al-capstone__criterion-idx">
                        R{String(idx + 1).padStart(2, "0")}
                      </span>
                      <span>
                        <InlineFormattedText text={point} />
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {coaching && (
          <label className="al-coaching">
            Which lesson did you apply in this milestone?
            <select value={milestoneProg.appliedLessonId ?? ""} onChange={(event) => {
              const appliedLessonId = event.target.value || undefined;
              updateMilestone((prev) => ({ ...prev, appliedLessonId }));
            }}>
              <option value="">Not recorded</option>
              {manifest.nodes.map((node) => <option key={node.id} value={node.id}>{node.title}</option>)}
            </select>
            <small>For your learning history only. This does not award mastery.</small>
          </label>
        )}
        <div className="al-project__checklist-block">
          <label
            htmlFor={`milestone-notes-${project.id}-${activeMilestone.id}`}
            className="al-project__h4"
          >
            Milestone Notes &amp; Trade-Offs
          </label>
          <textarea
            id={`milestone-notes-${project.id}-${activeMilestone.id}`}
            className="al-capstone__notes"
            rows={4}
            placeholder="Record implementation decisions, latency measurements, or edge cases you verified…"
            value={milestoneProg.notes}
            onChange={(e) =>
              updateMilestone((prev) => ({
                ...prev,
                notes: e.target.value,
              }))
            }
          />
        </div>
      </section>
    </div>
  );
}

/**
 * Interactive stage for a milestone project: confined local workspace binding,
 * starter file scaffolding, allowlisted streaming test runner, and read-only
 * git diff AI milestone audit.
 */
export function ProjectWorkspaceStage({
  project,
}: {
  project: MilestoneProject;
}) {
  const { manifest, getProjectWorkspace, updateProjectWorkspace } =
    useCourseRuntime();
  const adapter = getProjectWorkspaceAdapter();
  const workspace = getProjectWorkspace(project.id);
  const activeMilestone = resolveActiveMilestone(project, workspace);
  const milestoneProg =
    workspace.milestoneResults[activeMilestone.id] ??
    createEmptyMilestoneProgress();

  const [pathInput, setPathInput] = useState(workspace.localPath ?? "");
  const [inspection, setInspection] = useState<WorkspaceInspection | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);

  const [scaffoldOpen, setScaffoldOpen] = useState(false);
  const [scaffoldTemplate, setScaffoldTemplate] =
    useState<AllowlistedTestRunner>(
      workspace.scaffoldTemplate ?? workspace.preferredRunner ?? "vitest",
    );
  const [scaffoldResult, setScaffoldResult] =
    useState<ScaffoldWorkspaceResult | null>(null);
  const [scaffoldBusy, setScaffoldBusy] = useState(false);
  const [scaffoldError, setScaffoldError] = useState<string | null>(null);

  const [selectedRunner, setSelectedRunner] = useState<AllowlistedTestRunner>(
    workspace.preferredRunner ?? "vitest",
  );
  const [testFilter, setTestFilter] = useState("");
  const [testRunning, setTestRunning] = useState(false);
  const [liveOutput, setLiveOutput] = useState("");
  const [testError, setTestError] = useState<string | null>(null);
  const activeRunRef = useRef<RunTestsHandle | null>(null);

  const [auditBusy, setAuditBusy] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [lastDiff, setLastDiff] = useState<WorkspaceDiffSnapshot | null>(null);
  const [showDiffPreview, setShowDiffPreview] = useState(false);

  const clearWorkspaceResults = () => {
    setInspection(null);
    setInspectError(null);
    setScaffoldResult(null);
    setScaffoldError(null);
    setLiveOutput("");
    setTestError(null);
    setLastDiff(null);
    setAuditError(null);
  };

  // Results belong to one project, so start clean when switching projects.
  useEffect(clearWorkspaceResults, [project.id]);

  // Saved progress can load after mount, so keep the inputs in step with it.
  useEffect(() => {
    setPathInput(workspace.localPath ?? "");
  }, [project.id, workspace.localPath]);

  useEffect(() => {
    if (workspace.preferredRunner) {
      setSelectedRunner(workspace.preferredRunner);
    }
  }, [project.id, workspace.preferredRunner]);

  // Auto-inspect already linked local path on mount.
  useEffect(() => {
    if (!workspace.localPath || !adapter.canUseLocalWorkspace) return;
    let cancelled = false;
    void adapter
      .inspectWorkspace(workspace.localPath)
      .then((info) => {
        if (cancelled) return;
        setInspection(info);
        if (
          !workspace.preferredRunner &&
          info.detectedRunners.length > 0
        ) {
          setSelectedRunner(info.detectedRunners[0]!);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setInspectError(err instanceof Error ? err.message : String(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, workspace.localPath, workspace.preferredRunner]);

  useEffect(() => {
    return () => {
      activeRunRef.current?.cancel();
    };
  }, []);

  const linkedPath = workspace.localPath;
  const detectedSet = useMemo(
    () => new Set(inspection?.detectedRunners ?? []),
    [inspection?.detectedRunners],
  );

  const linkDirectory = async (candidatePath: string) => {
    const trimmed = candidatePath.trim();
    if (!trimmed) {
      setInspectError("Enter a local folder path first.");
      return;
    }
    setInspectBusy(true);
    setInspectError(null);
    try {
      const info = await adapter.inspectWorkspace(trimmed);
      if (info.canonicalPath !== linkedPath) clearWorkspaceResults();
      setInspection(info);
      setPathInput(info.canonicalPath);
      const nextRunner =
        workspace.preferredRunner ?? info.detectedRunners[0] ?? selectedRunner;
      setSelectedRunner(nextRunner);
      updateProjectWorkspace(project.id, (prev) => ({
        ...prev,
        localPath: info.canonicalPath,
        preferredRunner: nextRunner,
      }));
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : String(err));
    } finally {
      setInspectBusy(false);
    }
  };

  const handleBrowse = async () => {
    try {
      const picked = await adapter.pickWorkspaceDirectory();
      if (picked) {
        setPathInput(picked);
        await linkDirectory(picked);
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUnlink = () => {
    activeRunRef.current?.cancel();
    clearWorkspaceResults();
    setPathInput("");
    updateProjectWorkspace(project.id, (prev) => ({
      ...prev,
      localPath: undefined,
    }));
  };

  const handleScaffold = async () => {
    const target = pathInput.trim() || linkedPath || "";
    if (!target) {
      setScaffoldError(
        "Enter a destination folder path above before scaffolding starter files.",
      );
      return;
    }
    setScaffoldBusy(true);
    setScaffoldError(null);
    setScaffoldResult(null);
    try {
      const result = await adapter.scaffoldWorkspace({
        localPath: target,
        project,
        template: scaffoldTemplate,
        overwrite: false,
      });
      setScaffoldResult(result);
      setPathInput(result.workspacePath);
      setSelectedRunner(scaffoldTemplate);
      updateProjectWorkspace(project.id, (prev) => ({
        ...prev,
        localPath: result.workspacePath,
        preferredRunner: scaffoldTemplate,
        scaffoldTemplate,
      }));
      const info = await adapter.inspectWorkspace(result.workspacePath);
      setInspection(info);
      setInspectError(null);
    } catch (err) {
      setScaffoldError(err instanceof Error ? err.message : String(err));
    } finally {
      setScaffoldBusy(false);
    }
  };

  const handleRunTests = async () => {
    if (!linkedPath || testRunning) return;
    setTestRunning(true);
    setTestError(null);
    setLiveOutput("");

    const handle = adapter.runTests(
      {
        localPath: linkedPath,
        runner: selectedRunner,
        testFilter: testFilter.trim() || undefined,
      },
      (event: ProjectTestEvent) => {
        if (event.kind === "output") {
          setLiveOutput((prev) => prev + event.chunk);
        } else if (event.kind === "failed") {
          setTestError(event.error);
        } else if (event.kind === "completed") {
          setLiveOutput(event.output);
        }
      },
    );
    activeRunRef.current = handle;

    try {
      const record = await handle.done;
      if (record) {
        updateProjectWorkspace(project.id, (prev) => {
          const current =
            prev.milestoneResults[activeMilestone.id] ??
            createEmptyMilestoneProgress();
          return {
            ...prev,
            preferredRunner: selectedRunner,
            milestoneResults: {
              ...prev.milestoneResults,
              [activeMilestone.id]: {
                ...current,
                lastTestRun: record,
              },
            },
          };
        });
      }
    } finally {
      activeRunRef.current = null;
      setTestRunning(false);
    }
  };

  const handleAudit = async () => {
    if (!linkedPath || auditBusy) return;
    setAuditBusy(true);
    setAuditError(null);
    try {
      const { diff, audit } = await adapter.auditMilestone({
        slug: manifest.request.slug,
        project,
        milestone: activeMilestone,
        localPath: linkedPath,
        testOutput: milestoneProg.lastTestRun?.output,
        testPassed: milestoneProg.lastTestRun?.passed,
        notes: [workspace.notes, milestoneProg.notes]
          .filter((s) => s.trim().length > 0)
          .join("\n\n"),
      });
      setLastDiff(diff);
      updateProjectWorkspace(project.id, (prev) => {
        const current =
          prev.milestoneResults[activeMilestone.id] ??
          createEmptyMilestoneProgress();
        return {
          ...prev,
          milestoneResults: {
            ...prev.milestoneResults,
            [activeMilestone.id]: {
              ...current,
              lastAudit: audit,
            },
          },
        };
      });
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuditBusy(false);
    }
  };

  const displayedRun = milestoneProg.lastTestRun;
  const displayedOutput = testRunning
    ? liveOutput
    : liveOutput || displayedRun?.output || "";
  const displayedAudit = milestoneProg.lastAudit;

  return (
    <div className="al-project-ws" data-testid="project-workspace-stage">
      {/* 1. Confined Local Workspace Binding & Starter Scaffolding */}
      <section className="al-project-panel" aria-labelledby={`ws-bind-${project.id}`}>
        <div className="al-project-panel__head">
          <div>
            <span className="al-project__kicker">
              LOCAL WORKSPACE · CONFINED DIRECTORY
            </span>
            <h3 id={`ws-bind-${project.id}`} className="al-project-panel__title">
              {project.supportsLocalWorkspace
                ? "Bind Local Folder or Git Repository"
                : "Optional Local Workspace"}
            </h3>
          </div>
          <span
            className="al-project-badge"
            data-tone={
              !adapter.canUseLocalWorkspace
                ? "muted"
                : linkedPath
                  ? "pass"
                  : "neutral"
            }
          >
            {!adapter.canUseLocalWorkspace
              ? "STATIC READ-ONLY"
              : linkedPath
                ? "LINKED"
                : "UNLINKED"}
          </span>
        </div>

        {!adapter.canUseLocalWorkspace ? (
          <p className="al-project-panel__hint">
            Local folder binding, allowlisted test runs, and git-diff audits are
            available in Desktop Studio and local Vite Dev (<code>pnpm dev</code>).
            You can still track milestone checklists and architecture notes here.
          </p>
        ) : (
          <>
            <div className="al-project-ws__path-row">
              <input
                type="text"
                className="al-project-ws__input"
                aria-label="Local workspace folder path"
                placeholder="/Users/you/projects/retrieval-eval-harness"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void linkDirectory(pathInput);
                  }
                }}
              />
              {adapter.mode === "tauri" ? (
                <button
                  type="button"
                  className="al-course-btn"
                  onClick={() => void handleBrowse()}
                  disabled={inspectBusy}
                >
                  Browse…
                </button>
              ) : null}
              <button
                type="button"
                className="al-course-btn al-course-btn--primary"
                onClick={() => void linkDirectory(pathInput)}
                disabled={inspectBusy || pathInput.trim().length === 0}
              >
                {inspectBusy ? "Inspecting…" : linkedPath ? "Re-Inspect" : "Link Folder"}
              </button>
              {linkedPath ? (
                <button
                  type="button"
                  className="al-course-btn"
                  onClick={handleUnlink}
                >
                  Unlink
                </button>
              ) : null}
            </div>

            {inspectError ? (
              <p className="al-project-ws__error" role="alert">
                {inspectError}
              </p>
            ) : null}

            {inspection ? (
              <div className="al-project-ws__meta" data-testid="workspace-meta">
                <span className="al-project-ws__meta-item">
                  <strong>Repo:</strong>{" "}
                  {inspection.isGitRepo
                    ? `git${inspection.gitBranch ? ` (${inspection.gitBranch})` : ""}`
                    : "Local folder"}
                </span>
                <span className="al-project-ws__meta-item al-tabular">
                  <strong>Files:</strong> {inspection.fileCount}
                </span>
                <span className="al-project-ws__meta-item">
                  <strong>Detected:</strong>{" "}
                  {inspection.detectedRunners.length > 0
                    ? inspection.detectedRunners.join(", ")
                    : "none yet"}
                </span>
              </div>
            ) : null}

            <div className="al-project-ws__scaffold-bar">
              <button
                type="button"
                className="al-course-btn"
                aria-expanded={scaffoldOpen}
                onClick={() => setScaffoldOpen((prev) => !prev)}
              >
                {scaffoldOpen
                  ? "Hide Starter Templates"
                  : "Scaffold Starter Files…"}
              </button>
              <span className="al-project-panel__hint">
                Generates <code>README.md</code>, <code>MILESTONES.md</code>, and
                starter tests without overwriting existing files.
              </span>
            </div>

            {scaffoldOpen ? (
              <div className="al-project-ws__scaffold" data-testid="scaffold-drawer">
                <div
                  className="al-project-ws__runner-row"
                  role="group"
                  aria-label="Starter template"
                >
                  {ALLOWLISTED_RUNNERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="al-project-ws__runner-btn"
                      data-active={scaffoldTemplate === item.id ? "true" : "false"}
                      onClick={() => setScaffoldTemplate(item.id)}
                    >
                      <span>{item.label}</span>
                      <span className="al-project-ws__runner-hint">{item.hint}</span>
                    </button>
                  ))}
                </div>
                <div className="al-project-ws__scaffold-actions">
                  <button
                    type="button"
                    className="al-course-btn al-course-btn--primary"
                    onClick={() => void handleScaffold()}
                    disabled={scaffoldBusy}
                  >
                    {scaffoldBusy ? "Scaffolding…" : `Create ${scaffoldTemplate} Starter`}
                  </button>
                </div>
                {scaffoldError ? (
                  <p className="al-project-ws__error" role="alert">
                    {scaffoldError}
                  </p>
                ) : null}
                {scaffoldResult ? (
                  <div className="al-project-ws__scaffold-result" role="status">
                    <strong>Scaffolded in {scaffoldResult.workspacePath}</strong>
                    {scaffoldResult.createdFiles.length > 0 ? (
                      <div>
                        Created: {scaffoldResult.createdFiles.join(", ")}
                      </div>
                    ) : null}
                    {scaffoldResult.skippedFiles.length > 0 ? (
                      <div>
                        Kept existing: {scaffoldResult.skippedFiles.join(", ")}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* 2. Strictly Allowlisted Test Runner */}
      {adapter.canUseLocalWorkspace ? (
        <section
          className="al-project-panel"
          aria-labelledby={`ws-tests-${project.id}`}
        >
          <div className="al-project-panel__head">
            <div>
              <span className="al-project__kicker">
                ALLOWLISTED TEST RUNNER · NO SHELL INTERPOLATION
              </span>
              <h3 id={`ws-tests-${project.id}`} className="al-project-panel__title">
                Verify {activeMilestone.title}
              </h3>
            </div>
            {displayedRun ? (
              <span
                className="al-project-badge al-tabular"
                data-tone={displayedRun.passed ? "pass" : "fail"}
                data-testid="milestone-test-status"
              >
                {displayedRun.passed ? "PASS" : "FAIL"} · {displayedRun.durationMs}ms
              </span>
            ) : null}
          </div>

          <div
            className="al-project-ws__runner-row"
            role="group"
            aria-label="Allowlisted test runner"
          >
            {ALLOWLISTED_RUNNERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className="al-project-ws__runner-btn"
                data-active={selectedRunner === item.id ? "true" : "false"}
                data-detected={detectedSet.has(item.id) ? "true" : "false"}
                onClick={() => {
                  setSelectedRunner(item.id);
                  updateProjectWorkspace(project.id, (prev) => ({
                    ...prev,
                    preferredRunner: item.id,
                  }));
                }}
              >
                <span>
                  {item.label}
                  {detectedSet.has(item.id) ? " •" : ""}
                </span>
                <span className="al-project-ws__runner-hint">{item.command}</span>
              </button>
            ))}
          </div>

          <div className="al-project-ws__run-row">
            <input
              type="text"
              className="al-project-ws__input"
              aria-label="Optional test filter"
              placeholder={
                selectedRunner === "npm-test"
                  ? "npm test runs the package test script directly"
                  : "Optional test filter (letters, digits, _ . : / -)"
              }
              disabled={selectedRunner === "npm-test" || !linkedPath}
              value={testFilter}
              onChange={(e) => setTestFilter(e.target.value)}
            />
            {testRunning ? (
              <button
                type="button"
                className="al-course-btn"
                onClick={() => {
                  activeRunRef.current?.cancel();
                  setTestRunning(false);
                }}
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                className="al-course-btn al-course-btn--primary"
                disabled={!linkedPath}
                onClick={() => void handleRunTests()}
              >
                Run Tests
              </button>
            )}
          </div>

          {testError ? (
            <p className="al-project-ws__error" role="alert">
              {testError}
            </p>
          ) : null}

          {displayedOutput || testRunning ? (
            <div className="al-project-terminal" data-testid="project-test-output">
              <div className="al-project-terminal__head">
                <span className="al-tabular">
                  {testRunning
                    ? `RUNNING ${selectedRunner.toUpperCase()}…`
                    : `${displayedRun?.commandLabel ?? selectedRunner} · exit ${
                        displayedRun?.exitCode ?? "—"
                      }`}
                </span>
                {displayedRun ? (
                  <span className="al-tabular">{displayedRun.durationMs} ms</span>
                ) : null}
              </div>
              <pre className="al-project-terminal__body">
                {displayedOutput || "Waiting for test output…"}
              </pre>
            </div>
          ) : (
            <p className="al-project-panel__hint">
              {linkedPath
                ? "Output streams live into this milestone and persists with your course progress."
                : "Link a local folder above to run allowlisted test suites confined to that directory."}
            </p>
          )}
        </section>
      ) : null}

      {/* 3. Read-Only git diff AI Milestone Audit */}
      {adapter.canUseLocalWorkspace ? (
        <section
          className="al-project-panel"
          aria-labelledby={`ws-audit-${project.id}`}
        >
          <div className="al-project-panel__head">
            <div>
              <span className="al-project__kicker">
                READ-ONLY GIT DIFF AUDIT · RUBRIC &amp; COMPLEXITY
              </span>
              <h3 id={`ws-audit-${project.id}`} className="al-project-panel__title">
                AI Milestone Review
              </h3>
            </div>
            {displayedAudit ? (
              <span
                className="al-project-badge"
                data-tone={
                  displayedAudit.verdict === "ready"
                    ? "pass"
                    : displayedAudit.verdict === "incomplete"
                      ? "fail"
                      : "warn"
                }
                data-testid="milestone-audit-verdict"
              >
                {verdictLabel(displayedAudit.verdict)}
              </span>
            ) : null}
          </div>

          <div className="al-project-ws__audit-actions">
            <button
              type="button"
              className="al-course-btn al-course-btn--primary"
              disabled={!linkedPath || auditBusy}
              onClick={() => void handleAudit()}
            >
              {auditBusy ? "Auditing Diff…" : "Inspect Diff & Audit Milestone"}
            </button>
            {lastDiff && lastDiff.diffText.trim().length > 0 ? (
              <button
                type="button"
                className="al-course-btn"
                aria-expanded={showDiffPreview}
                onClick={() => setShowDiffPreview((prev) => !prev)}
              >
                {showDiffPreview ? "Hide Captured Diff" : "View Captured Diff"}
              </button>
            ) : null}
            <span className="al-project-panel__hint">
              Strictly read-only · capped at 24 KB · never mutates your repo.
            </span>
          </div>

          {auditError ? (
            <p className="al-project-ws__error" role="alert">
              {auditError}
            </p>
          ) : null}

          {lastDiff && showDiffPreview ? (
            <div className="al-project-terminal">
              <div className="al-project-terminal__head">
                <span>
                  {lastDiff.diffStat}
                  {lastDiff.truncated ? " (capped at 24 KB)" : ""}
                </span>
                <span className="al-tabular">{lastDiff.totalBytes} B</span>
              </div>
              <pre className="al-project-terminal__body">{lastDiff.diffText}</pre>
            </div>
          ) : null}

          {displayedAudit ? (
            <div className="al-project-audit" data-testid="project-audit-report">
              <div className="al-project-audit__meta">
                <span>{displayedAudit.providerLabel}</span>
                <span className="al-tabular">{displayedAudit.diffStat}</span>
              </div>
              <p className="al-project-audit__summary">
                <InlineFormattedText text={displayedAudit.summary} />
              </p>

              {displayedAudit.rubricCoverage.length > 0 ? (
                <div className="al-project-audit__section">
                  <h4 className="al-project__h4">Rubric Coverage</h4>
                  <ul className="al-project-audit__list">
                    {displayedAudit.rubricCoverage.map((item) => (
                      <li
                        key={item.criterion}
                        className="al-project-audit__item"
                        data-tone={item.met ? "pass" : "warn"}
                      >
                        <span className="al-project-audit__tag">
                          {item.met ? "MET" : "GAP"}
                        </span>
                        <div>
                          <div className="al-project-audit__item-title">
                            <InlineFormattedText text={item.criterion} />
                          </div>
                          {item.note ? (
                            <div className="al-project-audit__item-detail">
                              <InlineFormattedText text={item.note} />
                            </div>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {displayedAudit.findings.length > 0 ? (
                <div className="al-project-audit__section">
                  <h4 className="al-project__h4">
                    Complexity, Correctness &amp; Edge Cases
                  </h4>
                  <ul className="al-project-audit__list">
                    {displayedAudit.findings.map((finding, idx) => (
                      <li
                        key={`${finding.category}-${idx}`}
                        className="al-project-audit__item"
                        data-tone={finding.severity}
                      >
                        <span className="al-project-audit__tag">
                          {finding.category.toUpperCase()}
                        </span>
                        <div>
                          <div className="al-project-audit__item-title">
                            {finding.title}
                          </div>
                          <div className="al-project-audit__item-detail">
                            <InlineFormattedText text={finding.detail} />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 4. Project-Wide Architecture Notes */}
      <section className="al-project-panel" aria-labelledby={`ws-notes-${project.id}`}>
        <label
          id={`ws-notes-${project.id}`}
          htmlFor={`project-notes-${project.id}`}
          className="al-project__h4"
        >
          Project Architecture &amp; Benchmark Evidence
        </label>
        <textarea
          id={`project-notes-${project.id}`}
          className="al-capstone__notes"
          rows={4}
          placeholder="Document overall architecture, benchmark measurements (recall@10, p99 latency, memory), or PR/commit references…"
          value={workspace.notes}
          onChange={(e) =>
            updateProjectWorkspace(project.id, (prev) => ({
              ...prev,
              notes: e.target.value,
            }))
          }
        />
      </section>
    </div>
  );
}

/** Combined single-column view when a caller renders narrative + stage together. */
export function ProjectWorkspaceView(props: ProjectBriefPaneProps) {
  return (
    <div className="al-project-combined">
      <ProjectBriefPane {...props} />
      <ProjectWorkspaceStage project={props.project} />
    </div>
  );
}
