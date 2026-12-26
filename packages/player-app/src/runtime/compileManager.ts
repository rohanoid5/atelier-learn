import { useSyncExternalStore } from "react";
import type { CourseRequest } from "@atelier/schema";
import { clearDraft, loadDraft } from "../intake/request";
import { completeOnboardingStep } from "../onboarding/onboardingState";
import type { LearnerContext } from "./bookRuntime";
import {
  getCompilerAdapter,
  type CompileEvent,
  type CompileHandle,
  type CompilePhase,
} from "../platform";

export type CompileJobStatus =
  | "running"
  | "completed"
  | "failed"
  | "cancelled";

/** What a job produces. Each course runs at most one job at a time. */
export type CompileTarget =
  | { kind: "course" }
  | { kind: "blueprint" }
  | { kind: "chapter"; chapterId: string; title: string; learnerContext: LearnerContext };

export interface CompileJob {
  slug: string;
  target: CompileTarget;
  request: CourseRequest;
  status: CompileJobStatus;
  phase: CompilePhase;
  percent: number;
  latestMessage: string;
  events: CompileEvent[];
  startedAt: number;
  finishedAt?: number;
  manifestPath?: string;
  error?: string;
}

export interface CompileManagerSnapshot {
  jobs: CompileJob[];
  jobsBySlug: Record<string, CompileJob>;
  completedVersion: number;
}

export const COMPILE_PHASE_LABELS: Record<CompilePhase, string> = {
  DiscoveringSources: "Discover",
  ReconcilingStaleness: "Reconcile",
  PlanningDAG: "DAG",
  SynthesizingWidgets: "Widgets",
  ValidatingArtifacts: "Validate",
  Completed: "Done",
};

const jobsMap = new Map<string, CompileJob>();
const handlesMap = new Map<string, CompileHandle>();
const listeners = new Set<() => void>();

let completedVersion = 0;
let cachedSnapshot: CompileManagerSnapshot = {
  jobs: [],
  jobsBySlug: {},
  completedVersion: 0,
};

function rebuildSnapshot(): void {
  const jobs = [...jobsMap.values()].sort((a, b) => {
    if (a.status === "running" && b.status !== "running") return -1;
    if (a.status !== "running" && b.status === "running") return 1;
    return b.startedAt - a.startedAt;
  });
  const jobsBySlug: Record<string, CompileJob> = {};
  for (const job of jobs) {
    jobsBySlug[job.slug] = job;
  }
  cachedSnapshot = {
    jobs,
    jobsBySlug,
    completedVersion,
  };
}

function emitChange(): void {
  rebuildSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCompileManagerSnapshot(): CompileManagerSnapshot {
  return cachedSnapshot;
}

export function getCompileJob(slug: string): CompileJob | undefined {
  return jobsMap.get(slug);
}

function applyCompileEvent(job: CompileJob, event: CompileEvent): CompileJob {
  const nextEvents = [...job.events, event];

  switch (event.kind) {
    case "started":
      return {
        ...job,
        status: "running",
        percent: Math.max(job.percent, 8),
        latestMessage: event.message,
        events: nextEvents,
      };
    case "progress":
      return {
        ...job,
        phase: event.phase ?? job.phase,
        percent: Math.max(job.percent, Math.min(100, event.percent)),
        latestMessage: event.message,
        events: nextEvents,
      };
    case "log":
      return {
        ...job,
        latestMessage: event.message,
        events: nextEvents,
      };
    case "self-healing-attempt":
      return {
        ...job,
        phase: "ValidatingArtifacts",
        latestMessage: event.message,
        events: nextEvents,
      };
    case "completed":
      return {
        ...job,
        status: "completed",
        phase: "Completed",
        percent: 100,
        latestMessage: event.message,
        manifestPath: event.manifestPath,
        finishedAt: Date.now(),
        events: nextEvents,
      };
    case "cancelled":
      return {
        ...job,
        status: "cancelled",
        latestMessage: event.message,
        finishedAt: Date.now(),
        events: nextEvents,
      };
    case "failed":
      return {
        ...job,
        status: "failed",
        latestMessage: event.error,
        error: event.error,
        finishedAt: Date.now(),
        events: nextEvents,
      };
  }
}

/**
 * The dev server only stages inputs for a coding agent, so a "completed" job
 * there has not built anything yet.
 */
export function isHandoffCompile(): boolean {
  return getCompilerAdapter().mode === "vite-dev-sse";
}

/** Human-readable name of what a job is compiling. */
export function describeCompileTarget(
  request: CourseRequest,
  target: CompileTarget,
): string {
  if (target.kind === "blueprint") return `${request.topic} syllabus`;
  if (target.kind === "chapter") return `${request.topic}: ${target.title}`;
  return request.topic;
}

/**
 * Starts a course compilation in the background so navigating away from `/new`
 * never interrupts it. If the same slug is already compiling, attaches to the
 * running job instead of restarting from scratch.
 */
export function startBackgroundCompile(
  request: CourseRequest,
  target: CompileTarget = { kind: "course" },
): CompileJob {
  const existing = jobsMap.get(request.slug);
  if (existing && existing.status === "running") {
    return existing;
  }

  const initialJob: CompileJob = {
    slug: request.slug,
    target,
    request,
    status: "running",
    phase: "DiscoveringSources",
    percent: 5,
    latestMessage: `Starting background compile for "${describeCompileTarget(request, target)}"…`,
    events: [],
    startedAt: Date.now(),
  };

  jobsMap.set(request.slug, initialJob);
  emitChange();
  completeOnboardingStep("create");

  const onEvent = (event: CompileEvent) => {
    const current = jobsMap.get(request.slug);
    if (!current) return;
    // Ignore trailing non-terminal events if the user already cancelled this run.
    if (
      current.status === "cancelled" &&
      event.kind !== "cancelled" &&
      event.kind !== "completed"
    ) {
      return;
    }

    const updated = applyCompileEvent(current, event);
    jobsMap.set(request.slug, updated);

    if (event.kind === "completed") {
      completedVersion += 1;
      try {
        if (target.kind !== "blueprint" && loadDraft().slug === request.slug) {
          clearDraft();
        }
      } catch {
        // Ignore storage errors when clearing completed draft
      }
    }

    emitChange();
  };

  const adapter = getCompilerAdapter();
  const handle =
    target.kind === "blueprint"
      ? adapter.startBlueprintCompile(request, onEvent)
      : target.kind === "chapter"
        ? adapter.startChapterCompile(
            {
              slug: request.slug,
              chapterId: target.chapterId,
              learnerContext: target.learnerContext,
            },
            onEvent,
          )
        : adapter.startCourseCompile(request, onEvent);

  handlesMap.set(request.slug, handle);

  void handle.done.finally(() => {
    if (handlesMap.get(request.slug) === handle) {
      handlesMap.delete(request.slug);
    }
    const current = jobsMap.get(request.slug);
    if (current && current.status === "running") {
      const hadCompleted = current.events.some((e) => e.kind === "completed");
      const finishedAt = Date.now();
      if (hadCompleted) {
        completedVersion += 1;
        jobsMap.set(request.slug, {
          ...current,
          status: "completed",
          phase: "Completed",
          percent: 100,
          finishedAt,
        });
      } else {
        const errorMsg = "Compiler stream ended before producing a manifest.";
        jobsMap.set(request.slug, {
          ...current,
          status: "failed",
          error: errorMsg,
          latestMessage: errorMsg,
          finishedAt,
          events: [
            ...current.events,
            {
              kind: "failed",
              slug: request.slug,
              error: errorMsg,
              timestamp: new Date().toISOString(),
            },
          ],
        });
      }
      emitChange();
    }
  });

  return jobsMap.get(request.slug) ?? initialJob;
}

export function cancelBackgroundCompile(slug: string): void {
  const handle = handlesMap.get(slug);
  if (handle) {
    handlesMap.delete(slug);
    handle.cancel();
  }

  const current = jobsMap.get(slug);
  if (!current || current.status !== "running") return;

  const alreadyHasCancelled =
    current.events[current.events.length - 1]?.kind === "cancelled";
  const cancelMessage = "Compilation cancelled by user.";
  const nextEvents: CompileEvent[] = alreadyHasCancelled
    ? current.events
    : [
        ...current.events,
        {
          kind: "cancelled",
          slug,
          message: cancelMessage,
          timestamp: new Date().toISOString(),
        },
      ];

  jobsMap.set(slug, {
    ...current,
    status: "cancelled",
    latestMessage: cancelMessage,
    finishedAt: Date.now(),
    events: nextEvents,
  });
  emitChange();
}

export function dismissCompileJob(slug: string): void {
  const current = jobsMap.get(slug);
  if (!current || current.status === "running") return;
  jobsMap.delete(slug);
  emitChange();
}

export function resetCompileManagerForTest(): void {
  for (const handle of handlesMap.values()) {
    try {
      handle.cancel();
    } catch {
      // Ignore test cleanup errors
    }
  }
  handlesMap.clear();
  jobsMap.clear();
  completedVersion = 0;
  emitChange();
}

export function useCompileManager(): CompileManagerSnapshot {
  return useSyncExternalStore(
    subscribe,
    getCompileManagerSnapshot,
    getCompileManagerSnapshot,
  );
}

export function useCompileJob(slug: string): CompileJob | undefined {
  const snapshot = useCompileManager();
  return snapshot.jobsBySlug[slug];
}

export function formatCompileElapsed(
  startedAt: number,
  endOrNowMs: number,
): string {
  const seconds = Math.max(0, Math.floor((endOrNowMs - startedAt) / 1000));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
