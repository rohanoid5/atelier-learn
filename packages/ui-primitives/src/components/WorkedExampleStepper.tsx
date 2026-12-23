import React, { useMemo, useState } from "react";
import { CodeSnippet } from "./CodeSnippet";
import { InlineFormattedText } from "./InlineFormattedText";

export interface WorkedExampleStepData {
  title: string;
  explanation: string;
  highlightLines?: number[];
  annotations?: Record<string, string>;
  stateRows?: Array<Record<string, string>>;
  callout?: string;
}

export interface WorkedExampleStepperProps {
  title: string;
  language?: string;
  code?: string;
  steps: WorkedExampleStepData[];
  /** Optional controlled 0-based step index (preserves step across layout switches) */
  stepIndex?: number;
  onStepChange?: (nextIndex: number) => void;
  className?: string;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

export function WorkedExampleStepper({
  title,
  language,
  code,
  steps,
  stepIndex,
  onStepChange,
  className,
}: WorkedExampleStepperProps) {
  const [uncontrolledStep, setUncontrolledStep] = useState(0);
  const totalSteps = steps.length;
  const rawIndex = stepIndex ?? uncontrolledStep;
  const currentIndex =
    totalSteps > 0 ? Math.min(Math.max(0, rawIndex), totalSteps - 1) : 0;

  const setIndex = (next: number) => {
    if (totalSteps === 0) return;
    const clamped = Math.min(Math.max(0, next), totalSteps - 1);
    if (stepIndex === undefined) {
      setUncontrolledStep(clamped);
    }
    onStepChange?.(clamped);
  };

  const activeStep = steps[currentIndex];
  const prevStep = currentIndex > 0 ? steps[currentIndex - 1] : undefined;

  const numericAnnotations = useMemo(() => {
    if (!activeStep?.annotations) return undefined;
    const mapped: Record<number, string> = {};
    for (const [key, note] of Object.entries(activeStep.annotations)) {
      const num = Number(key);
      if (Number.isInteger(num) && num >= 1) {
        mapped[num] = note;
      }
    }
    return Object.keys(mapped).length > 0 ? mapped : undefined;
  }, [activeStep?.annotations]);

  const stateColumns = useMemo(() => {
    const rows = activeStep?.stateRows ?? [];
    const cols: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!seen.has(key)) {
          seen.add(key);
          cols.push(key);
        }
      }
    }
    return cols;
  }, [activeStep?.stateRows]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (isEditableElement(event.target)) return;
    if (event.key === "ArrowLeft") {
      if (currentIndex > 0) {
        event.preventDefault();
        setIndex(currentIndex - 1);
      }
    } else if (event.key === "ArrowRight") {
      if (currentIndex < totalSteps - 1) {
        event.preventDefault();
        setIndex(currentIndex + 1);
      }
    } else if (event.key === "Home") {
      event.preventDefault();
      setIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setIndex(totalSteps - 1);
    }
  };

  if (!activeStep) return null;

  const hasCode = Boolean(code && code.trim().length > 0);
  const hasTrace = stateColumns.length > 0 && (activeStep.stateRows?.length ?? 0) > 0;
  const twoCol = hasCode && hasTrace;

  return (
    <section
      className={`al-worked${className ? ` ${className}` : ""}`}
      tabIndex={0}
      aria-label={`Worked example: ${title}`}
      onKeyDown={handleKeyDown}
    >
      <header className="al-worked__header">
        <div className="al-worked__heading">
          <span className="al-worked__kicker">WORKED EXAMPLE</span>
          <h3 className="al-worked__title">{title}</h3>
        </div>

        <div className="al-worked__nav">
          <span className="al-worked__counter al-tabular" aria-live="polite">
            Step {currentIndex + 1} / {totalSteps}
          </span>
          <button
            type="button"
            className="al-sandbox__btn"
            disabled={currentIndex === 0}
            onClick={() => setIndex(currentIndex - 1)}
            aria-label="Previous step"
          >
            ← Prev
          </button>
          <button
            type="button"
            className="al-sandbox__btn al-sandbox__btn--primary"
            disabled={currentIndex >= totalSteps - 1}
            onClick={() => setIndex(currentIndex + 1)}
            aria-label="Next step"
          >
            Next →
          </button>
        </div>
      </header>

      <nav className="al-worked__steps" aria-label="Worked example steps">
        {steps.map((step, idx) => (
          <button
            key={`${idx}-${step.title}`}
            type="button"
            className="al-worked__step-pill"
            data-active={idx === currentIndex ? "true" : "false"}
            data-visited={idx < currentIndex ? "true" : "false"}
            aria-current={idx === currentIndex ? "step" : undefined}
            onClick={() => setIndex(idx)}
          >
            <span className="al-worked__step-num al-tabular">
              {String(idx + 1).padStart(2, "0")}
            </span>
            <span className="al-worked__step-label">{step.title}</span>
          </button>
        ))}
      </nav>

      <div className="al-worked__explanation">
        <div className="al-worked__step-head">
          <span className="al-worked__step-index al-tabular">
            {String(currentIndex + 1).padStart(2, "0")}
          </span>
          <h4 className="al-worked__step-title">{activeStep.title}</h4>
          <span className="al-worked__key-hint">← / → keys</span>
        </div>
        <div className="al-worked__prose">
          <InlineFormattedText text={activeStep.explanation} />
        </div>
        {activeStep.callout && (
          <div className="al-worked__callout">
            <span className="al-worked__callout-tag">INVARIANT</span>
            <span>
              <InlineFormattedText text={activeStep.callout} />
            </span>
          </div>
        )}
      </div>

      {(hasCode || hasTrace) && (
        <div className="al-worked__stage" data-columns={twoCol ? "2" : "1"}>
          {hasCode && code && (
            <div className="al-worked__code">
              <CodeSnippet
                code={code}
                language={language}
                title="Execution trace"
                highlightLines={activeStep.highlightLines}
                annotations={numericAnnotations}
                showLineNumbers
              />
            </div>
          )}

          {hasTrace && activeStep.stateRows && (
            <div className="al-worked__trace">
              <div className="al-worked__trace-head">
                <span className="al-worked__trace-kicker">STATE TRACE</span>
                <span className="al-worked__trace-meta al-tabular">
                  {activeStep.stateRows.length}{" "}
                  {activeStep.stateRows.length === 1 ? "row" : "rows"}
                </span>
              </div>
              <div className="al-worked__table-scroll">
                <table className="al-worked__table">
                  <thead>
                    <tr>
                      {stateColumns.map((col) => (
                        <th key={col} scope="col">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeStep.stateRows.map((row, rowIdx) => {
                      const prevRow = prevStep?.stateRows?.[rowIdx];
                      return (
                        <tr key={rowIdx}>
                          {stateColumns.map((col) => {
                            const val = row[col] ?? "—";
                            const changed =
                              prevRow !== undefined &&
                              prevRow[col] !== undefined &&
                              prevRow[col] !== val;
                            return (
                              <td
                                key={col}
                                className="al-tabular"
                                data-changed={changed ? "true" : "false"}
                              >
                                {val}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
