import React, { useEffect, useMemo, useState } from "react";
import { computeLineDiff } from "../diff";
import { formatLanguageLabel, tokenizeCodeLines } from "../syntax";
import { renderSyntaxTokens } from "./CodeSnippet";
import type {
  FaultAssertionResult,
  FaultSandboxRuntime,
} from "./FaultSandbox";
import { InlineFormattedText } from "./InlineFormattedText";

export type ExerciseDifficultyKind =
  | "warmup"
  | "core"
  | "edge-case"
  | "interview-twist";

export interface ExerciseSetProblem {
  id: string;
  title?: string;
  difficulty: ExerciseDifficultyKind;
  runtime: FaultSandboxRuntime;
  prompt: string;
  starterCode: string;
  visibleTestCount: number;
  hiddenTestCount: number;
  complexityHint?: string;
  hintLadder: string[];
  referenceSolution?: string;
}

export interface ExerciseRunOutcome {
  visible: FaultAssertionResult[];
  hidden: FaultAssertionResult[];
}

export interface ExerciseItemState {
  code: string;
  revealedHints: number;
  visibleResults: FaultAssertionResult[] | null;
  hiddenResults: FaultAssertionResult[] | null;
  runCount: number;
}

export interface ExerciseSetState {
  activeExerciseId: string;
  items: Record<string, ExerciseItemState>;
}

export interface ExerciseSetProps {
  title: string;
  exercises: ExerciseSetProblem[];
  runExercise: (
    exerciseId: string,
    code: string,
  ) => ExerciseRunOutcome | Promise<ExerciseRunOutcome>;
  state?: ExerciseSetState;
  onStateChange?: (next: ExerciseSetState) => void;
  onRequestVariation?: (exercise: ExerciseSetProblem) => void;
  onEditorFocus?: () => void;
  className?: string;
}

const DIFFICULTY_LABEL: Record<ExerciseDifficultyKind, string> = {
  warmup: "Warmup",
  core: "Core",
  "edge-case": "Edge Case",
  "interview-twist": "Interview Twist",
};

const RUNG_NAMES = ["01 APPROACH", "02 INVARIANT", "03 SOLUTION"];

export function createDefaultExerciseItemState(
  starterCode: string,
): ExerciseItemState {
  return {
    code: starterCode,
    revealedHints: 0,
    visibleResults: null,
    hiddenResults: null,
    runCount: 0,
  };
}

export function isExerciseItemSolved(item?: ExerciseItemState): boolean {
  if (!item || !item.visibleResults || item.visibleResults.length === 0) {
    return false;
  }
  const visibleOk = item.visibleResults.every((r) => r.passed);
  const hiddenOk = (item.hiddenResults ?? []).every((r) => r.passed);
  return visibleOk && hiddenOk;
}

function runtimeBadge(runtime: FaultSandboxRuntime): string {
  switch (runtime) {
    case "python-pyodide":
      return "PYTHON · PYODIDE";
    case "json-payload":
      return "JSON";
    case "sql":
      return "SQL";
    default:
      return formatLanguageLabel(runtime);
  }
}

export function ExerciseSet({
  title,
  exercises,
  runExercise,
  state,
  onStateChange,
  onRequestVariation,
  onEditorFocus,
  className,
}: ExerciseSetProps) {
  const firstId = exercises[0]?.id ?? "";

  const [uncontrolled, setUncontrolled] = useState<ExerciseSetState>(() => ({
    activeExerciseId: firstId,
    items: Object.fromEntries(
      exercises.map((ex) => [ex.id, createDefaultExerciseItemState(ex.starterCode)]),
    ),
  }));

  const current = state ?? uncontrolled;
  const activeExercise =
    exercises.find((ex) => ex.id === current.activeExerciseId) ?? exercises[0];

  const [runningId, setRunningId] = useState<string | null>(null);
  const [runError, setRunError] = useState("");
  const runVersion = React.useRef(0);
  const [wrapLines, setWrapLines] = useState(false);
  const [activeLine, setActiveLine] = useState(1);
  const [showDiff, setShowDiff] = useState(false);
  const [showHiddenDetails, setShowHiddenDetails] = useState(false);

  const commit = (next: ExerciseSetState) => {
    if (!state) {
      setUncontrolled(next);
    }
    onStateChange?.(next);
  };

  useEffect(() => {
    setRunError("");
    setShowDiff(false);
    setShowHiddenDetails(false);
    setActiveLine(1);
  }, [activeExercise?.id]);

  useEffect(() => () => { runVersion.current++; }, []);

  if (!activeExercise) return null;

  const activeItem: ExerciseItemState =
    current.items[activeExercise.id] ??
    createDefaultExerciseItemState(activeExercise.starterCode);

  const updateActiveItem = (updater: (prev: ExerciseItemState) => ExerciseItemState) => {
    const nextItem = updater(activeItem);
    commit({
      activeExerciseId: activeExercise.id,
      items: {
        ...current.items,
        [activeExercise.id]: nextItem,
      },
    });
  };

  const solvedCount = exercises.filter((ex) =>
    isExerciseItemSolved(current.items[ex.id]),
  ).length;

  const activeSolved = isExerciseItemSolved(activeItem);
  const isRunning = runningId === activeExercise.id;

  const normalizedCode = useMemo(
    () => activeItem.code.replace(/\r\n/g, "\n"),
    [activeItem.code],
  );
  const syntaxLines = useMemo(
    () => tokenizeCodeLines(normalizedCode, activeExercise.runtime),
    [activeExercise.runtime, normalizedCode],
  );

  const canCompareRef =
    Boolean(activeExercise.referenceSolution) &&
    (activeSolved || activeItem.revealedHints >= activeExercise.hintLadder.length);

  const diffLines = useMemo(() => {
    if (!showDiff || !activeExercise.referenceSolution) return [];
    return computeLineDiff(activeItem.code, activeExercise.referenceSolution);
  }, [activeExercise.referenceSolution, activeItem.code, showDiff]);

  const handleRun = async () => {
    if (isRunning) return;
    const version = ++runVersion.current;
    setRunError("");
    setRunningId(activeExercise.id);
    try {
      const outcome = await runExercise(activeExercise.id, activeItem.code);
      if (version !== runVersion.current) return;
      const anyHiddenFailed = outcome.hidden.some((r) => !r.passed);
      if (anyHiddenFailed) setShowHiddenDetails(true);
      updateActiveItem((prev) => ({
        ...prev,
        visibleResults: outcome.visible,
        hiddenResults: outcome.hidden,
        runCount: prev.runCount + 1,
      }));
    } catch (err) {
      if (version === runVersion.current) {
        setRunError(err instanceof Error ? err.message : "Unexpected test execution error.");
      }
    } finally {
      setRunningId(null);
    }
  };

  const handleReset = () => {
    setRunError("");
    setShowDiff(false);
    setShowHiddenDetails(false);
    setActiveLine(1);
    updateActiveItem(() => createDefaultExerciseItemState(activeExercise.starterCode));
  };

  const editCode = (code: string) => {
    runVersion.current++;
    setRunError("");
    updateActiveItem((prev) => ({ ...prev, code, visibleResults: null, hiddenResults: null }));
  };

  const updateActiveLineFromCursor = (el: HTMLTextAreaElement) => {
    const upto = el.value.slice(0, el.selectionStart ?? 0);
    setActiveLine(upto.split("\n").length);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void handleRun();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const target = event.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const nextCode =
        activeItem.code.slice(0, start) + "  " + activeItem.code.slice(end);
      editCode(nextCode);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  const visiblePassed = activeItem.visibleResults
    ? activeItem.visibleResults.filter((r) => r.passed).length
    : 0;
  const visibleTotal = activeItem.visibleResults
    ? activeItem.visibleResults.length
    : activeExercise.visibleTestCount;

  const hiddenPassed = activeItem.hiddenResults
    ? activeItem.hiddenResults.filter((r) => r.passed).length
    : 0;
  const hiddenTotal = activeItem.hiddenResults
    ? activeItem.hiddenResults.length
    : activeExercise.hiddenTestCount;

  const totalPassed = visiblePassed + hiddenPassed;
  const totalTests = visibleTotal + hiddenTotal;

  const scoreState =
    activeItem.visibleResults === null
      ? "idle"
      : activeSolved
        ? "pass"
        : "fail";

  return (
    <section
      className={`al-exercise-set${className ? ` ${className}` : ""}`}
      aria-label={`Exercise bank: ${title}`}
    >
      <header className="al-exercise-set__header">
        <div className="al-exercise-set__heading">
          <span className="al-worked__kicker">EXERCISE BANK</span>
          <h3 className="al-exercise-set__title">{title}</h3>
        </div>
        <div className="al-exercise-set__header-actions">
          <span
            className="al-sandbox__score al-tabular"
            data-state={
              solvedCount === exercises.length && exercises.length > 0
                ? "pass"
                : "idle"
            }
          >
            {solvedCount} / {exercises.length} SOLVED
          </span>
          {onRequestVariation && (
            <button
              type="button"
              className="al-sandbox__btn"
              onClick={() => onRequestVariation(activeExercise)}
            >
              Generate 1 more variation
            </button>
          )}
        </div>
      </header>

      <div
        className="al-exercise-set__tabs"
        role="tablist"
        aria-label="Practice problems"
      >
        {exercises.map((ex, idx) => {
          const item = current.items[ex.id];
          const solved = isExerciseItemSolved(item);
          const attempted = Boolean(item && item.runCount > 0 && !solved);
          const isActive = ex.id === activeExercise.id;
          return (
            <button
              key={ex.id}
              type="button"
              role="tab"
              disabled={isRunning}
              aria-selected={isActive}
              className="al-exercise-set__tab"
              data-active={isActive ? "true" : "false"}
              data-solved={solved ? "true" : "false"}
              data-attempted={attempted ? "true" : "false"}
              onClick={() =>
                commit({
                  ...current,
                  activeExerciseId: ex.id,
                })
              }
            >
              <span className="al-exercise-set__tab-status" aria-hidden="true">
                {solved ? "✓" : String(idx + 1).padStart(2, "0")}
              </span>
              <span className="al-exercise-set__tab-copy">
                <span className="al-exercise-set__tab-title">
                  {ex.title ?? `Problem ${idx + 1}`}
                </span>
                <span
                  className="al-exercise-set__diff"
                  data-difficulty={ex.difficulty}
                >
                  {DIFFICULTY_LABEL[ex.difficulty]}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="al-exercise-set__prompt-pane" role="tabpanel">
        <div className="al-exercise-set__prompt-meta">
          <span
            className="al-exercise-set__diff"
            data-difficulty={activeExercise.difficulty}
          >
            {DIFFICULTY_LABEL[activeExercise.difficulty]}
          </span>
          <span className="al-sandbox__runtime">
            {runtimeBadge(activeExercise.runtime)}
          </span>
          {activeExercise.complexityHint && (
            <span className="al-exercise-set__complexity al-tabular">
              {activeExercise.complexityHint}
            </span>
          )}
        </div>
        <div className="al-exercise-set__prompt">
          <InlineFormattedText text={activeExercise.prompt} />
        </div>
      </div>

      <div className="al-sandbox__header">
        <div className="al-sandbox__title-wrap">
          <span className="al-sandbox__hints-label">SOLUTION BUFFER</span>
          <span className="al-exercise-set__shortcut">⌘/Ctrl + Enter to run</span>
        </div>
        <div className="al-sandbox__controls">
          <span className="al-sandbox__score al-tabular" data-state={scoreState}>
            {activeItem.visibleResults
              ? `${totalPassed} / ${totalTests} PASSED`
              : `${activeExercise.visibleTestCount} visible · ${activeExercise.hiddenTestCount} hidden`}
          </span>
          <button
            type="button"
            className="al-sandbox__btn"
            data-active={wrapLines ? "true" : "false"}
            aria-pressed={wrapLines}
            onClick={() => setWrapLines((v) => !v)}
          >
            {wrapLines ? "Wrap: On" : "Wrap"}
          </button>
          <button
            type="button"
            className="al-sandbox__btn"
            onClick={handleReset}
            disabled={isRunning}
          >
            Reset
          </button>
          <button
            type="button"
            className="al-sandbox__btn al-sandbox__btn--primary"
            onClick={() => void handleRun()}
            disabled={isRunning}
          >
            {isRunning
              ? activeExercise.runtime === "python-pyodide"
                ? "Running Python…"
                : "Running…"
              : "Run Tests"}
          </button>
        </div>
      </div>

      {runError && <p className="al-sandbox__error" role="alert">Run not scored. {runError}</p>}
      <div
        className="al-sandbox__editor-wrap"
        data-wrap={wrapLines ? "true" : "false"}
      >
        <div className="al-sandbox__gutter" aria-hidden="true">
          {syntaxLines.map((_, idx) => (
            <div
              key={idx}
              className="al-sandbox__gutter-line"
              data-active={idx + 1 === activeLine ? "true" : "false"}
            >
              {idx + 1}
            </div>
          ))}
        </div>

        <div className="al-sandbox__code-stage">
          <pre className="al-sandbox__highlight" aria-hidden="true">
            <code>
              {syntaxLines.map((tokens, idx) => (
                <div
                  key={idx}
                  className="al-sandbox__highlight-line"
                  data-active={idx + 1 === activeLine ? "true" : "false"}
                >
                  {tokens.length > 0
                    ? renderSyntaxTokens(tokens, `ex-${activeExercise.id}-${idx}`)
                    : "\u200B"}
                </div>
              ))}
            </code>
          </pre>

          <textarea
            className="al-sandbox__textarea"
            aria-label={`Code editor for ${activeExercise.title ?? activeExercise.id}`}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            value={activeItem.code}
            onFocus={(e) => {
              updateActiveLineFromCursor(e.currentTarget);
              onEditorFocus?.();
            }}
            onClick={(e) => updateActiveLineFromCursor(e.currentTarget)}
            onKeyUp={(e) => updateActiveLineFromCursor(e.currentTarget)}
            onKeyDown={handleKeyDown}
            onChange={(e) => {
              const nextCode = e.target.value;
              editCode(nextCode);
              updateActiveLineFromCursor(e.currentTarget);
            }}
          />
        </div>
      </div>

      <div className="al-sandbox__hints">
        <div className="al-sandbox__hints-bar">
          <span className="al-sandbox__hints-label">
            Hint Ladder ({activeItem.revealedHints} / {activeExercise.hintLadder.length})
          </span>
          <div className="al-sandbox__controls">
            {canCompareRef && (
              <button
                type="button"
                className="al-sandbox__btn"
                data-active={showDiff ? "true" : "false"}
                onClick={() => setShowDiff((v) => !v)}
              >
                {showDiff ? "Hide Reference Diff" : "Compare Reference"}
              </button>
            )}
            <button
              type="button"
              className="al-sandbox__btn"
              disabled={isRunning || activeItem.revealedHints >= activeExercise.hintLadder.length}
              onClick={() =>
                updateActiveItem((prev) => ({
                  ...prev,
                  revealedHints: Math.min(
                    activeExercise.hintLadder.length,
                    prev.revealedHints + 1,
                  ),
                }))
              }
            >
              {activeItem.revealedHints >= activeExercise.hintLadder.length
                ? "All Hints Revealed"
                : `Reveal Hint ${activeItem.revealedHints + 1}`}
            </button>
          </div>
        </div>

        {activeItem.revealedHints > 0 && (
          <ol className="al-sandbox__hint-list">
            {activeExercise.hintLadder
              .slice(0, activeItem.revealedHints)
              .map((hint, idx) => (
                <li key={idx} className="al-sandbox__hint-item">
                  <span className="al-sandbox__hint-rung">
                    {RUNG_NAMES[idx] ?? `0${idx + 1} HINT`}
                  </span>
                  <span>
                    <InlineFormattedText text={hint} />
                  </span>
                </li>
              ))}
          </ol>
        )}

        {showDiff && activeExercise.referenceSolution && (
          <div className="al-sandbox__diff">
            <div className="al-sandbox__diff-head">
              <span className="al-sandbox__hints-label">
                Reference Solution Diff (Your code vs. Reference)
              </span>
              <button
                type="button"
                className="al-sandbox__btn"
                onClick={() => {
                  const ref = activeExercise.referenceSolution;
                  if (!ref) return;
                  editCode(ref);
                }}
              >
                Apply Reference
              </button>
            </div>
            <pre className="al-sandbox__diff-body">
              <code>
                {diffLines.map((line, idx) => (
                  <div
                    key={idx}
                    className="al-sandbox__diff-line"
                    data-kind={line.kind}
                  >
                    <span className="al-sandbox__diff-num">
                      {line.leftNum ?? ""}
                    </span>
                    <span className="al-sandbox__diff-num">
                      {line.rightNum ?? ""}
                    </span>
                    <span className="al-sandbox__diff-sign">
                      {line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}
                    </span>
                    <span>{line.text || " "}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        )}
      </div>

      <div className="al-sandbox__assertions">
        {activeItem.visibleResults ? (
          <>
            <div className="al-exercise-set__suite-head">
              <span className="al-sandbox__hints-label">
                Visible Tests ({visiblePassed} / {visibleTotal})
              </span>
            </div>
            <ul className="al-sandbox__results">
              {activeItem.visibleResults.map((res) => (
                <li
                  key={res.id}
                  className="al-sandbox__result"
                  data-passed={res.passed ? "true" : "false"}
                >
                  <div className="al-sandbox__result-main">
                    <span className="al-sandbox__result-badge">
                      {res.passed ? "PASS" : "FAIL"}
                    </span>
                    <span className="al-sandbox__result-label">{res.label}</span>
                  </div>
                  {res.durationMs !== undefined && (
                    <span className="al-sandbox__result-time">
                      {res.durationMs}ms
                    </span>
                  )}
                  <div className="al-sandbox__result-msg">{res.message}</div>
                </li>
              ))}
            </ul>

            {activeItem.hiddenResults && activeItem.hiddenResults.length > 0 && (
              <div className="al-exercise-set__hidden">
                <div className="al-exercise-set__suite-head">
                  <span className="al-sandbox__hints-label">
                    Hidden Edge Cases ({hiddenPassed} / {hiddenTotal})
                  </span>
                  <button
                    type="button"
                    className="al-sandbox__btn"
                    onClick={() => setShowHiddenDetails((v) => !v)}
                  >
                    {showHiddenDetails ? "Hide Details" : "Inspect Cases"}
                  </button>
                </div>
                {showHiddenDetails && (
                  <ul className="al-sandbox__results">
                    {activeItem.hiddenResults.map((res) => (
                      <li
                        key={res.id}
                        className="al-sandbox__result"
                        data-passed={res.passed ? "true" : "false"}
                      >
                        <div className="al-sandbox__result-main">
                          <span className="al-sandbox__result-badge">
                            {res.passed ? "PASS" : "FAIL"}
                          </span>
                          <span className="al-sandbox__result-label">
                            {res.label}
                          </span>
                        </div>
                        {res.durationMs !== undefined && (
                          <span className="al-sandbox__result-time">
                            {res.durationMs}ms
                          </span>
                        )}
                        <div className="al-sandbox__result-msg">
                          {res.message}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="al-sandbox__spec">
            Run tests to evaluate {activeExercise.visibleTestCount} visible{" "}
            {activeExercise.visibleTestCount === 1 ? "assertion" : "assertions"}
            {activeExercise.hiddenTestCount > 0
              ? ` and ${activeExercise.hiddenTestCount} hidden edge ${
                  activeExercise.hiddenTestCount === 1 ? "case" : "cases"
                }`
              : ""}
            .
          </p>
        )}
      </div>
    </section>
  );
}
