import React, { useEffect, useRef } from "react";
import { getCompilerAdapter, type CompilePhase } from "../../platform";
import { formatCompileElapsed, type CompileJob } from "../../runtime/compileManager";

const COMPILE_PHASES: ReadonlyArray<{ id: CompilePhase; short: string }> = [
  { id: "DiscoveringSources", short: "Discover" },
  { id: "ReconcilingStaleness", short: "Reconcile" },
  { id: "PlanningDAG", short: "DAG" },
  { id: "SynthesizingWidgets", short: "Widgets" },
  { id: "ValidatingArtifacts", short: "Validate" },
  { id: "Completed", short: "Done" },
];

/** Live progress, phase tracker, and event log for one background compile. */
export function CompileJobPanel({
  job,
  nowMs,
  doneAction,
}: {
  job: CompileJob;
  nowMs: number;
  doneAction?: React.ReactNode;
}) {
  const logRef = useRef<HTMLUListElement | null>(null);
  const { events } = job;

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [events.length]);

  const lastEvent = events[events.length - 1];
  const hasFailed = job.status === "failed";
  const hasCancelled = job.status === "cancelled";
  const hasCompleted = job.status === "completed";
  const pct = hasCompleted ? 100 : job.percent;
  const activePhase = hasCompleted ? "Completed" : job.phase;
  const activePhaseIdx = COMPILE_PHASES.findIndex((p) => p.id === activePhase);
  const panelState = hasFailed
    ? "error"
    : hasCancelled
      ? "cancelled"
      : hasCompleted
        ? "done"
        : "running";

  // The dev server only stages book inputs for a coding harness, so nothing is verified yet.
  const isHandoff =
    job.target.kind !== "course" && getCompilerAdapter().mode === "vite-dev-sse";

  return (
    <section
      className="al-compile-panel"
      data-state={panelState}
      aria-label="Compiler progress"
      aria-live="polite"
    >
      <div className="al-compile-panel__head">
        <div className="al-compile-panel__status">
          <span
            className="al-compile-panel__beacon"
            data-state={panelState}
            aria-hidden="true"
          />
          <span className="al-compile-panel__label">
            {panelState === "running"
              ? "LIVE · COMPILING IN BACKGROUND"
              : panelState === "done"
                ? isHandoff
                  ? "INPUTS STAGED"
                  : "VERIFIED · COMPILE COMPLETE"
                : panelState === "cancelled"
                  ? "CANCELLED"
                  : "COMPILE FAILED"}
          </span>
        </div>
        <div className="al-compile-panel__metrics">
          <span>
            {formatCompileElapsed(
              job.startedAt,
              job.finishedAt ?? nowMs,
            )}
          </span>
          <span>{String(pct).padStart(2, "0")}%</span>
        </div>
      </div>

      {panelState === "running" ? (
        <p className="al-intake-hint">
          Continues running in the background if you navigate back to Studio or open another course.
        </p>
      ) : null}

      <div
        className="al-compile-progress"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="al-compile-progress__fill"
          data-state={panelState}
          style={{ width: `${pct}%` }}
        />
        {panelState === "running" ? (
          <span className="al-compile-progress__shuttle" aria-hidden="true" />
        ) : null}
      </div>

      {isHandoff ? null : (
        <ol className="al-compile-phases" aria-label="Compilation phases">
          {COMPILE_PHASES.map((step, idx) => {
            const done =
              hasCompleted || (activePhaseIdx > idx && !hasFailed);
            const current =
              !hasCompleted && activePhaseIdx === idx && !hasFailed;
            const stepState = done
              ? "done"
              : current
                ? "active"
                : "pending";
            return (
              <li
                key={step.id}
                className="al-compile-phases__item"
                data-step-state={stepState}
              >
                <span className="al-compile-phases__dot" aria-hidden="true">
                  {done ? "✓" : String(idx + 1)}
                </span>
                <span>{step.short}</span>
              </li>
            );
          })}
        </ol>
      )}

      {panelState === "running" ? (
        <div className="al-compile-panel__current">
          {lastEvent
            ? "message" in lastEvent
              ? lastEvent.message
              : lastEvent.error
            : job.latestMessage}
        </div>
      ) : null}

      <ul
        ref={logRef}
        className="al-compile-log"
        aria-label="Compiler stream events"
        data-testid="compiler-stream-log"
      >
        {events.map((ev, idx) => {
          const tone =
            ev.kind === "failed"
              ? "fail"
              : ev.kind === "self-healing-attempt" || ev.kind === "cancelled"
                ? "warn"
                : ev.kind === "log"
                  ? "info"
                  : "pass";
          return (
            <li key={`${ev.kind}-${idx}`} className="al-compile-log__item" data-tone={tone}>
              <code className="al-compile-log__tag" data-tone={tone}>
                {ev.kind === "progress" && ev.phase
                  ? `${ev.phase} · ${String(ev.percent).padStart(2, "0")}%`
                  : ev.kind === "self-healing-attempt"
                    ? `SelfHealing ${ev.attempt}/${ev.maxAttempts}`
                    : ev.kind}
              </code>
              <span className="al-compile-log__msg">
                {"message" in ev ? ev.message : ev.error}
              </span>
              {ev.kind === "self-healing-attempt" && ev.diagnostics.length > 0 ? (
                <ul className="al-compile-diags">
                  {ev.diagnostics.map((d, dIdx) => (
                    <li key={`${idx}-d-${dIdx}`}>
                      <code>{d}</code>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {panelState === "done" && doneAction ? (
        <div className="al-intake-actions">{doneAction}</div>
      ) : null}
    </section>
  );
}
