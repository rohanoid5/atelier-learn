import { Channel, invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { MilestoneProject } from "@atelier/schema";

export type ProjectMilestone = MilestoneProject["milestones"][number];
import type {
  AllowlistedTestRunner,
  ProjectAuditFinding,
  ProjectAuditRecord,
  ProjectTestRunRecord,
} from "../runtime/persistence";
import type { ChannelFactory, TauriInvokeFn } from "./compiler";
import { isDesktopRuntime, isStaticSiteMode } from "./runtime";

export const ALLOWLISTED_RUNNERS: ReadonlyArray<{
  id: AllowlistedTestRunner;
  label: string;
  command: string;
  hint: string;
}> = [
  { id: "vitest", label: "Vitest", command: "vitest run", hint: "TypeScript / JS" },
  { id: "pytest", label: "Pytest", command: "pytest -q", hint: "Python" },
  { id: "cargo-test", label: "Cargo", command: "cargo test", hint: "Rust" },
  { id: "go-test", label: "Go Test", command: "go test ./...", hint: "Go" },
  { id: "npm-test", label: "npm test", command: "npm test", hint: "Node / package.json" },
];

export interface WorkspaceInspection {
  canonicalPath: string;
  exists: boolean;
  isGitRepo: boolean;
  gitBranch?: string;
  detectedRunners: AllowlistedTestRunner[];
  fileCount: number;
  topEntries: string[];
}

export interface ScaffoldWorkspaceResult {
  workspacePath: string;
  createdFiles: string[];
  skippedFiles: string[];
}

export interface WorkspaceDiffSnapshot {
  workspacePath: string;
  isGitRepo: boolean;
  branch?: string;
  changedFiles: string[];
  diffStat: string;
  diffText: string;
  truncated: boolean;
  totalBytes: number;
}

export type ProjectTestEvent =
  | {
      kind: "started";
      runner: AllowlistedTestRunner;
      commandLabel: string;
      workspacePath: string;
      timestamp: string;
    }
  | {
      kind: "output";
      stream: "stdout" | "stderr";
      chunk: string;
      timestamp: string;
    }
  | {
      kind: "completed";
      runner: AllowlistedTestRunner;
      commandLabel: string;
      passed: boolean;
      exitCode: number | null;
      output: string;
      durationMs: number;
      truncated: boolean;
      timestamp: string;
    }
  | {
      kind: "failed";
      error: string;
      timestamp: string;
    };

export interface ProjectAuditInput {
  slug: string;
  project: MilestoneProject;
  milestone: ProjectMilestone;
  localPath: string;
  testOutput?: string;
  testPassed?: boolean;
  notes?: string;
}

export interface RunTestsHandle {
  cancel: () => void;
  done: Promise<ProjectTestRunRecord | null>;
}

export interface ProjectWorkspaceAdapter {
  readonly mode: "tauri" | "vite-dev" | "disabled";
  readonly canUseLocalWorkspace: boolean;
  pickWorkspaceDirectory(): Promise<string | null>;
  inspectWorkspace(localPath: string): Promise<WorkspaceInspection>;
  scaffoldWorkspace(input: {
    localPath: string;
    project: MilestoneProject;
    template: AllowlistedTestRunner;
    overwrite?: boolean;
  }): Promise<ScaffoldWorkspaceResult>;
  runTests(
    input: {
      localPath: string;
      runner: AllowlistedTestRunner;
      testFilter?: string;
    },
    onEvent: (event: ProjectTestEvent) => void,
  ): RunTestsHandle;
  collectDiff(localPath: string): Promise<WorkspaceDiffSnapshot>;
  auditMilestone(
    input: ProjectAuditInput,
  ): Promise<{ diff: WorkspaceDiffSnapshot; audit: ProjectAuditRecord }>;
}

function parseSseFrames(
  chunkText: string,
  emit: (data: string) => void,
): string {
  const frames = chunkText.split("\n\n");
  const remainder = frames.pop() ?? "";
  for (const frame of frames) {
    const dataLines = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());
    if (dataLines.length > 0) {
      emit(dataLines.join("\n"));
    }
  }
  return remainder;
}

function extractKeywords(text: string): string[] {
  const stop = new Set([
    "with",
    "that",
    "this",
    "from",
    "into",
    "have",
    "when",
    "your",
    "code",
    "each",
    "both",
    "more",
    "than",
    "handles",
    "handle",
    "should",
    "must",
    "least",
    "every",
  ]);
  return [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9_@]+/)
        .filter((t) => t.length >= 3 && !stop.has(t)),
    ),
  ];
}

/**
 * Deterministic read-only milestone auditor for Vite Dev / Browser mode and
 * offline Desktop fallback. Evaluates real git diff + test status + notes
 * against the milestone's rubric, complexity, and edge-case heuristics.
 */
export function auditMilestoneLocally(
  input: ProjectAuditInput,
  diff: WorkspaceDiffSnapshot,
): ProjectAuditRecord {
  const corpus = `${diff.diffText}\n${diff.changedFiles.join(" ")}\n${input.notes ?? ""}`.toLowerCase();
  const hasCode = diff.diffText.trim().length > 0;
  const findings: ProjectAuditFinding[] = [];

  if (!hasCode) {
    findings.push({
      category: "correctness",
      severity: "fail",
      title: "No implementation changes detected",
      detail: diff.isGitRepo
        ? "Working tree has no uncommitted diff or untracked source files. Edit your solution files in the linked repo and re-run the audit."
        : "No readable source files were found inside the linked folder. Scaffold starter files or add your implementation first.",
    });
  } else {
    findings.push({
      category: "correctness",
      severity: input.testPassed === true ? "pass" : input.testPassed === false ? "fail" : "warn",
      title:
        input.testPassed === true
          ? "Allowlisted test suite passing"
          : input.testPassed === false
            ? "Allowlisted test suite failing"
            : "Local tests not yet executed",
      detail:
        input.testPassed === true
          ? `Verified across ${diff.diffStat}. Latest allowlisted run exited 0.`
          : input.testPassed === false
            ? "Resolve the failing assertions in the test runner before marking this milestone complete."
            : "Run one of the allowlisted test runners above so correctness is backed by execution evidence.",
    });
  }

  // Complexity signal scan over added/present lines
  const codeLines = diff.diffText
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("-") && !line.startsWith("+++") && !line.startsWith("---"));
  const loopLines = codeLines.filter((l) => /\b(for|while)\b/.test(l));
  const nestedLoopSignal = codeLines.some((line, idx) => {
    if (!/\b(for|while)\b/.test(line)) return false;
    const windowLines = codeLines.slice(idx + 1, idx + 8);
    return windowLines.some((next) => /^\+?\s{4,}(for|while)\b/.test(next));
  });

  if (hasCode) {
    findings.push({
      category: "complexity",
      severity: nestedLoopSignal ? "warn" : "pass",
      title: nestedLoopSignal
        ? "Nested iteration detected — verify worst-case complexity"
        : loopLines.length > 0
          ? "Linear/bounded loop structure observed"
          : "Compact implementation footprint",
      detail: nestedLoopSignal
        ? "Detected nested `for`/`while` loops in the diff. Confirm whether an index, hash map, or bounded top-k heap avoids O(n^2) growth."
        : "No obvious quadratic nesting spotted in the captured diff. Document your expected time/space bounds in Architecture Notes.",
    });

    const hasGuard =
      /\b(if\s*\(|if\s+not\b|=== 0|== 0|len\(|length\s*===?\s*0|is_empty|unwrap_or|catch|try|raise|throw|Err\()/.test(
        diff.diffText,
      );
    findings.push({
      category: "edge-case",
      severity: hasGuard ? "pass" : "warn",
      title: hasGuard
        ? "Explicit boundary/error guards present"
        : "Verify empty-input and zero-hit edge cases",
      detail: hasGuard
        ? "Diff includes explicit conditional/empty-state guards. Double-check zero-element, duplicate, and degenerate inputs."
        : "No explicit empty-collection or error-path guards stood out in the diff. Add tests covering empty inputs, missing keys, or divide-by-zero cases.",
    });
  }

  const rubricCoverage = input.milestone.rubric.map((criterion) => {
    const terms = extractKeywords(criterion);
    const matched = terms.filter((t) => corpus.includes(t));
    const ratio = terms.length > 0 ? matched.length / terms.length : 0;
    const met = hasCode && (ratio >= 0.35 || (input.testPassed === true && ratio >= 0.2));
    return {
      criterion,
      met,
      note: met
        ? `Signals found in workspace (${matched.slice(0, 3).join(", ") || "passing tests"}).`
        : hasCode
          ? "Not clearly evidenced in current diff or notes — add targeted tests or document how this criterion is satisfied."
          : "Awaiting implementation diff in linked workspace.",
    };
  });

  const allRubricMet =
    rubricCoverage.length === 0 || rubricCoverage.every((r) => r.met);
  const verdict: ProjectAuditRecord["verdict"] = !hasCode
    ? "incomplete"
    : input.testPassed === true && allRubricMet
      ? "ready"
      : "needs-work";

  const metCount = rubricCoverage.filter((r) => r.met).length;
  const summary = !hasCode
    ? `Workspace inspected (${diff.diffStat}), but no implementation changes were found yet for "${input.milestone.title}".`
    : verdict === "ready"
      ? `Read-only audit across ${diff.diffStat} looks solid: tests pass and ${metCount}/${rubricCoverage.length} rubric criteria show direct evidence.`
      : `Audited ${diff.diffStat}: ${metCount}/${rubricCoverage.length} rubric criteria evidenced. ${input.testPassed === true ? "Tighten the flagged rubric/edge-case notes below." : "Run and pass the allowlisted test suite, then address the findings below."}`;

  return {
    summary,
    verdict,
    findings,
    rubricCoverage,
    providerLabel: "Local Grounded Diff Auditor (read-only)",
    diffStat: diff.diffStat,
    auditedAt: new Date().toISOString(),
  };
}

export class TauriProjectWorkspaceAdapter implements ProjectWorkspaceAdapter {
  readonly mode = "tauri" as const;
  readonly canUseLocalWorkspace = true;
  private readonly invokeFn: TauriInvokeFn;
  private readonly createChannel: ChannelFactory;

  constructor(
    invokeFn: TauriInvokeFn = invoke,
    createChannel: ChannelFactory = () => new Channel(),
  ) {
    this.invokeFn = invokeFn;
    this.createChannel = createChannel;
  }

  async pickWorkspaceDirectory(): Promise<string | null> {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      title: "Select Local Project Workspace Folder",
    });
    return typeof selected === "string" && selected.trim().length > 0
      ? selected
      : null;
  }

  inspectWorkspace(localPath: string): Promise<WorkspaceInspection> {
    return this.invokeFn<WorkspaceInspection>("inspect_project_workspace_dir", {
      localPath,
    });
  }

  scaffoldWorkspace(input: {
    localPath: string;
    project: MilestoneProject;
    template: AllowlistedTestRunner;
    overwrite?: boolean;
  }): Promise<ScaffoldWorkspaceResult> {
    return this.invokeFn<ScaffoldWorkspaceResult>("scaffold_project_workspace_files", {
      request: {
        localPath: input.localPath,
        project: input.project,
        template: input.template,
        overwrite: Boolean(input.overwrite),
      },
    });
  }

  runTests(
    input: {
      localPath: string;
      runner: AllowlistedTestRunner;
      testFilter?: string;
    },
    onEvent: (event: ProjectTestEvent) => void,
  ): RunTestsHandle {
    let cancelled = false;
    const channel = this.createChannel<ProjectTestEvent>();
    channel.onmessage = (event) => {
      if (!cancelled) onEvent(event);
    };

    const done = this.invokeFn<ProjectTestRunRecord>("run_project_workspace_tests", {
      request: {
        localPath: input.localPath,
        runner: input.runner,
        testFilter: input.testFilter,
      },
      onEvent: channel,
    }).catch((err) => {
      if (!cancelled) {
        onEvent({
          kind: "failed",
          error: err instanceof Error ? err.message : String(err),
          timestamp: new Date().toISOString(),
        });
      }
      return null;
    });

    return {
      cancel: () => {
        cancelled = true;
      },
      done,
    };
  }

  collectDiff(localPath: string): Promise<WorkspaceDiffSnapshot> {
    return this.invokeFn<WorkspaceDiffSnapshot>("collect_project_workspace_diff", {
      localPath,
    });
  }

  async auditMilestone(
    input: ProjectAuditInput,
  ): Promise<{ diff: WorkspaceDiffSnapshot; audit: ProjectAuditRecord }> {
    const diff = await this.collectDiff(input.localPath);
    try {
      const audit = await this.invokeFn<ProjectAuditRecord>(
        "audit_project_milestone",
        {
          request: {
            slug: input.slug,
            projectId: input.project.id,
            projectTitle: input.project.title,
            projectBrief: input.project.brief,
            milestoneId: input.milestone.id,
            milestoneTitle: input.milestone.title,
            milestoneBrief: input.milestone.brief,
            acceptanceChecks: input.milestone.acceptanceChecks,
            rubric: input.milestone.rubric,
            localPath: input.localPath,
            testOutput: input.testOutput,
            testPassed: input.testPassed,
            notes: input.notes,
          },
        },
      );
      return { diff, audit };
    } catch {
      return { diff, audit: auditMilestoneLocally(input, diff) };
    }
  }
}

export class ViteDevProjectWorkspaceAdapter implements ProjectWorkspaceAdapter {
  readonly mode = "vite-dev" as const;
  readonly canUseLocalWorkspace = true;

  async pickWorkspaceDirectory(): Promise<string | null> {
    return null;
  }

  async inspectWorkspace(localPath: string): Promise<WorkspaceInspection> {
    const res = await fetch("/api/project-workspace/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localPath }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      inspection?: WorkspaceInspection;
      error?: string;
    };
    if (!res.ok || !body.inspection) {
      throw new Error(body.error ?? `Workspace inspect failed (HTTP ${res.status}).`);
    }
    return body.inspection;
  }

  async scaffoldWorkspace(input: {
    localPath: string;
    project: MilestoneProject;
    template: AllowlistedTestRunner;
    overwrite?: boolean;
  }): Promise<ScaffoldWorkspaceResult> {
    const res = await fetch("/api/project-workspace/scaffold", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const body = (await res.json().catch(() => ({}))) as Partial<ScaffoldWorkspaceResult> & {
      error?: string;
    };
    if (!res.ok || !body.workspacePath) {
      throw new Error(body.error ?? `Scaffold failed (HTTP ${res.status}).`);
    }
    return {
      workspacePath: body.workspacePath,
      createdFiles: body.createdFiles ?? [],
      skippedFiles: body.skippedFiles ?? [],
    };
  }

  runTests(
    input: {
      localPath: string;
      runner: AllowlistedTestRunner;
      testFilter?: string;
    },
    onEvent: (event: ProjectTestEvent) => void,
  ): RunTestsHandle {
    const controller = new AbortController();
    let finalRecord: ProjectTestRunRecord | null = null;

    const dispatch = (raw: string) => {
      try {
        const event = JSON.parse(raw) as ProjectTestEvent;
        if (event.kind === "completed") {
          finalRecord = {
            runner: event.runner,
            commandLabel: event.commandLabel,
            passed: event.passed,
            exitCode: event.exitCode,
            output: event.output,
            durationMs: event.durationMs,
            ranAt: event.timestamp,
          };
        }
        onEvent(event);
      } catch {
        // Ignore malformed SSE frame
      }
    };

    const done = (async (): Promise<ProjectTestRunRecord | null> => {
      try {
        const res = await fetch("/api/project-workspace/run-tests", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify(input),
          signal: controller.signal,
        });
        if (!res.ok) {
          onEvent({
            kind: "failed",
            error: `Test runner endpoint returned HTTP ${res.status}.`,
            timestamp: new Date().toISOString(),
          });
          return null;
        }
        if (res.body && typeof res.body.getReader === "function") {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (true) {
            const { value, done: streamDone } = await reader.read();
            if (streamDone) break;
            buffer += decoder.decode(value, { stream: true });
            buffer = parseSseFrames(buffer, dispatch);
          }
          if (buffer.trim().length > 0) {
            parseSseFrames(`${buffer}\n\n`, dispatch);
          }
        } else {
          parseSseFrames(`${await res.text()}\n\n`, dispatch);
        }
        return finalRecord;
      } catch (err) {
        if (!controller.signal.aborted) {
          onEvent({
            kind: "failed",
            error:
              err instanceof Error
                ? err.message
                : "Could not reach Vite dev project workspace bridge.",
            timestamp: new Date().toISOString(),
          });
        }
        return null;
      }
    })();

    return {
      cancel: () => controller.abort(),
      done,
    };
  }

  async collectDiff(localPath: string): Promise<WorkspaceDiffSnapshot> {
    const res = await fetch("/api/project-workspace/diff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ localPath }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      diff?: WorkspaceDiffSnapshot;
      error?: string;
    };
    if (!res.ok || !body.diff) {
      throw new Error(body.error ?? `Diff inspection failed (HTTP ${res.status}).`);
    }
    return body.diff;
  }

  async auditMilestone(
    input: ProjectAuditInput,
  ): Promise<{ diff: WorkspaceDiffSnapshot; audit: ProjectAuditRecord }> {
    const diff = await this.collectDiff(input.localPath);
    return { diff, audit: auditMilestoneLocally(input, diff) };
  }
}

export class DisabledProjectWorkspaceAdapter implements ProjectWorkspaceAdapter {
  readonly mode = "disabled" as const;
  readonly canUseLocalWorkspace = false;

  async pickWorkspaceDirectory(): Promise<string | null> {
    return null;
  }

  async inspectWorkspace(): Promise<WorkspaceInspection> {
    throw new Error("Local workspace binding is unavailable in static-site builds.");
  }

  async scaffoldWorkspace(): Promise<ScaffoldWorkspaceResult> {
    throw new Error("Local workspace scaffolding is unavailable in static-site builds.");
  }

  runTests(
    _input: { localPath: string; runner: AllowlistedTestRunner; testFilter?: string },
    onEvent: (event: ProjectTestEvent) => void,
  ): RunTestsHandle {
    onEvent({
      kind: "failed",
      error: "Local test execution is unavailable in read-only static-site builds.",
      timestamp: new Date().toISOString(),
    });
    return { cancel: () => undefined, done: Promise.resolve(null) };
  }

  async collectDiff(): Promise<WorkspaceDiffSnapshot> {
    throw new Error("Local git diff inspection is unavailable in static-site builds.");
  }

  async auditMilestone(): Promise<{
    diff: WorkspaceDiffSnapshot;
    audit: ProjectAuditRecord;
  }> {
    throw new Error("Local workspace audit is unavailable in static-site builds.");
  }
}

const tauriSingleton = new TauriProjectWorkspaceAdapter();
const viteSingleton = new ViteDevProjectWorkspaceAdapter();
const disabledSingleton = new DisabledProjectWorkspaceAdapter();
let testOverride: ProjectWorkspaceAdapter | null = null;

export function setProjectWorkspaceAdapterForTest(
  adapter: ProjectWorkspaceAdapter | null,
): void {
  testOverride = adapter;
}

export function getProjectWorkspaceAdapter(): ProjectWorkspaceAdapter {
  if (testOverride) return testOverride;
  if (isStaticSiteMode()) return disabledSingleton;
  if (isDesktopRuntime()) return tauriSingleton;
  return viteSingleton;
}
