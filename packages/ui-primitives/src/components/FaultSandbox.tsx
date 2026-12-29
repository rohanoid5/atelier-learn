import React, { useEffect, useMemo, useState } from "react";
import { computeLineDiff } from "../diff";
import { formatLanguageLabel, tokenizeCodeLines } from "../syntax";
import { renderSyntaxTokens } from "./CodeSnippet";
import { InlineFormattedText } from "./InlineFormattedText";

export type FaultSandboxRuntime =
  | "typescript"
  | "python-pyodide"
  | "sql"
  | "json-payload";

export interface FaultAssertionResult {
  id: string;
  label: string;
  passed: boolean;
  message: string;
  durationMs?: number;
}

export interface FaultSandboxState {
  code: string;
  revealedHints: number;
  results: FaultAssertionResult[] | null;
  runCount: number;
}

export interface FaultSandboxProps {
  runtime: FaultSandboxRuntime;
  scenarioTitle: string;
  brokenCode: string;
  hintLadder: string[];
  assertionsDescription: string;
  referenceSolution?: string;
  runAssertions?: (
    code: string,
  ) => FaultAssertionResult[] | Promise<FaultAssertionResult[]>;
  /** Optional controlled state (for hoisted persistence across layout switches) */
  state?: FaultSandboxState;
  onStateChange?: (state: FaultSandboxState) => void;
  onEditorFocus?: () => void;
  onPass?: (code: string) => void;
  className?: string;
}

const RUNG_NAMES = ["01 SYMPTOM", "02 INVARIANT", "03 FIX"];

function defaultRunner(
  runtime: FaultSandboxRuntime,
  code: string,
  brokenCode: string,
): FaultAssertionResult[] {
  const start = performance.now();
  if (runtime === "json-payload") {
    try {
      const parsed: unknown = JSON.parse(code);
      const elapsed = Math.max(0.1, Number((performance.now() - start).toFixed(1)));
      const changed = code.trim() !== brokenCode.trim();
      return [
        {
          id: "valid-json",
          label: "Payload parses as valid JSON",
          passed: parsed !== null && typeof parsed === "object",
          message: "JSON syntax valid.",
          durationMs: elapsed,
        },
        {
          id: "modified-fault",
          label: "Faulty configuration modified",
          passed: changed,
          message: changed
            ? "Payload diverges from broken baseline."
            : "Payload still matches the initial broken baseline.",
          durationMs: elapsed,
        },
      ];
    } catch (err) {
      const elapsed = Math.max(0.1, Number((performance.now() - start).toFixed(1)));
      return [
        {
          id: "valid-json",
          label: "Payload parses as valid JSON",
          passed: false,
          message: err instanceof Error ? err.message : "Invalid JSON syntax.",
          durationMs: elapsed,
        },
      ];
    }
  }

  const elapsed = Math.max(0.1, Number((performance.now() - start).toFixed(1)));
  const modified = code.trim() !== brokenCode.trim();
  return [
    {
      id: "syntax-nonempty",
      label: "Source buffer is non-empty",
      passed: code.trim().length > 0,
      message: code.trim().length > 0 ? "Buffer ready." : "Buffer is empty.",
      durationMs: elapsed,
    },
    {
      id: "diff-applied",
      label: "Patch applied to broken baseline",
      passed: modified,
      message: modified
        ? "Candidate fix recorded."
        : "Edit the faulted code before running assertions.",
      durationMs: elapsed,
    },
  ];
}

export function FaultSandbox({
  runtime,
  scenarioTitle,
  brokenCode,
  hintLadder,
  assertionsDescription,
  referenceSolution,
  runAssertions,
  state,
  onStateChange,
  onEditorFocus,
  onPass,
  className,
}: FaultSandboxProps) {
  const [internalState, setInternalState] = useState<FaultSandboxState>({
    code: brokenCode,
    revealedHints: 0,
    results: null,
    runCount: 0,
  });

  const currentState = state ?? internalState;
  const { code, revealedHints, results, runCount } = currentState;
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const runVersion = React.useRef(0);
  useEffect(() => () => { runVersion.current++; }, []);
  const [wrapLines, setWrapLines] = useState(false);
  const [showReferenceDiff, setShowReferenceDiff] = useState(false);

  const updateState = (next: FaultSandboxState) => {
    if (state === undefined) {
      setInternalState(next);
    }
    onStateChange?.(next);
  };

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const clampedHints = useMemo(() => hintLadder.slice(0, 3), [hintLadder]);
  const highlightedLines = useMemo(
    () => tokenizeCodeLines(code.replace(/\r\n/g, "\n"), runtime),
    [code, runtime],
  );
  const runtimeLabel = useMemo(() => formatLanguageLabel(runtime), [runtime]);
  const lineNumbers = useMemo(() => {
    const count = Math.max(1, highlightedLines.length);
    const pad = Math.max(2, String(count).length);
    return Array.from({ length: count }, (_, idx) => String(idx + 1).padStart(pad, "0"));
  }, [highlightedLines.length]);

  const syncActiveLine = (target: HTMLTextAreaElement) => {
    const caret = target.selectionStart ?? 0;
    const line = target.value.slice(0, caret).split("\n").length;
    setActiveLine(line);
  };

  const handleCopyCode = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).then(() => setCopied(true));
    } else {
      setCopied(true);
    }
  };

  const passedCount = results ? results.filter((r) => r.passed).length : 0;
  const totalCount = results ? results.length : 0;
  const allPassed = results !== null && totalCount > 0 && passedCount === totalCount;
  const canRevealReference = Boolean(
    referenceSolution &&
      (allPassed || revealedHints >= clampedHints.length),
  );
  const diffLines = useMemo(
    () =>
      showReferenceDiff && referenceSolution
        ? computeLineDiff(code, referenceSolution)
        : [],
    [code, referenceSolution, showReferenceDiff],
  );

  const commitResults = (nextResults: FaultAssertionResult[]) => {
    updateState({
      code,
      revealedHints,
      results: nextResults,
      runCount: runCount + 1,
    });
    if (nextResults.length > 0 && nextResults.every((r) => r.passed)) {
      onPass?.(code);
    }
  };

  const executeAssertions = () => {
    if (isRunning) return;
    const version = ++runVersion.current;
    setRunError("");
    const outcome = runAssertions
      ? runAssertions(code)
      : defaultRunner(runtime, code, brokenCode);
    if (outcome instanceof Promise) {
      setIsRunning(true);
      void outcome
        .then((resolved) => {
          if (version === runVersion.current) commitResults(resolved);
        })
        .catch((err) => {
          if (version === runVersion.current) {
            setRunError(err instanceof Error ? err.message : "Failed to run assertions.");
          }
        })
        .finally(() => {
          setIsRunning(false);
        });
      return;
    }
    commitResults(outcome);
  };

  const handleReset = () => {
    runVersion.current++;
    setRunError("");
    setShowReferenceDiff(false);
    updateState({
      code: brokenCode,
      revealedHints: 0,
      results: null,
      runCount: 0,
    });
  };

  const editCode = (next: string) => {
    runVersion.current++;
    setRunError("");
    updateState({ ...currentState, code: next, results: null });
  };

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      executeAssertions();
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const target = event.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = `${code.slice(0, start)}  ${code.slice(end)}`;
      editCode(updated);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  return (
    <section
      className={`al-sandbox${className ? ` ${className}` : ""}`}
      aria-label={`Fault sandbox: ${scenarioTitle}`}
    >
      <div className="al-sandbox__header">
        <div className="al-sandbox__title-wrap">
          <span className="al-sandbox__runtime" data-runtime={runtime}>
            {runtimeLabel}
          </span>
          <h3 className="al-sandbox__title">{scenarioTitle}</h3>
        </div>

        <div className="al-sandbox__controls">
          {results ? (
            <span
              className="al-sandbox__score"
              data-state={allPassed ? "pass" : "fail"}
              aria-live="polite"
            >
              {passedCount}/{totalCount} PASS · RUN {String(runCount).padStart(2, "0")}
            </span>
          ) : (
            <span className="al-sandbox__score">READY</span>
          )}
          <button
            type="button"
            className="al-sandbox__btn"
            aria-pressed={wrapLines}
            data-active={wrapLines ? "true" : undefined}
            onClick={() => setWrapLines((prev) => !prev)}
          >
            {wrapLines ? "Unwrap" : "Wrap"}
          </button>
          <button
            type="button"
            className="al-sandbox__btn"
            onClick={handleCopyCode}
          >
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            className="al-sandbox__btn"
            onClick={handleReset}
          >
            Reset
          </button>
          <button
            type="button"
            className="al-sandbox__btn al-sandbox__btn--primary"
            disabled={isRunning}
            onClick={executeAssertions}
          >
            {isRunning ? "Running…" : "Run Assertions"}
          </button>
        </div>
      </div>

      {runError && <p className="al-sandbox__error" role="alert">Run not scored. {runError}</p>}
      <div
        className="al-sandbox__editor-wrap"
        data-wrap={wrapLines ? "true" : "false"}
      >
        <div className="al-sandbox__gutter" aria-hidden="true">
          {lineNumbers.map((num, idx) => (
            <div
              key={num}
              className="al-sandbox__gutter-line"
              data-active={activeLine === idx + 1 ? "true" : undefined}
            >
              {num}
            </div>
          ))}
        </div>
        <div className="al-sandbox__code-stage">
          <pre className="al-sandbox__highlight" aria-hidden="true">
            <code>
              {highlightedLines.map((lineTokens, idx) => (
                <div
                  key={idx}
                  className="al-sandbox__highlight-line"
                  data-active={activeLine === idx + 1 ? "true" : undefined}
                >
                  {lineTokens.length > 0
                    ? renderSyntaxTokens(lineTokens, `sb-${idx}`)
                    : " "}
                </div>
              ))}
            </code>
          </pre>
          <textarea
            className="al-sandbox__textarea"
            aria-label={`${scenarioTitle} code editor`}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            value={code}
            rows={Math.max(6, lineNumbers.length)}
            onFocus={(e) => {
              syncActiveLine(e.currentTarget);
              onEditorFocus?.();
            }}
            onBlur={() => setActiveLine(null)}
            onClick={(e) => syncActiveLine(e.currentTarget)}
            onKeyUp={(e) => syncActiveLine(e.currentTarget)}
            onChange={(e) => {
              syncActiveLine(e.currentTarget);
              editCode(e.target.value);
            }}
            onKeyDown={handleEditorKeyDown}
          />
        </div>
      </div>

      <div className="al-sandbox__hints">
        <div className="al-sandbox__hints-bar">
          <span className="al-sandbox__hints-label">
            Hint Ladder · {revealedHints}/{clampedHints.length} Revealed
          </span>
          <div className="al-sandbox__controls">
            {canRevealReference ? (
              <button
                type="button"
                className="al-sandbox__btn"
                aria-expanded={showReferenceDiff}
                data-active={showReferenceDiff ? "true" : undefined}
                onClick={() => setShowReferenceDiff((prev) => !prev)}
              >
                {showReferenceDiff
                  ? "Hide Reference Diff"
                  : "Compare Reference Fix"}
              </button>
            ) : null}
            {revealedHints > 0 ? (
              <button
                type="button"
                className="al-sandbox__btn"
                onClick={() => updateState({ ...currentState, revealedHints: 0 })}
              >
                Hide Hints
              </button>
            ) : null}
            <button
              type="button"
              className="al-sandbox__btn"
              disabled={isRunning || revealedHints >= clampedHints.length}
              onClick={() =>
                updateState({
                  ...currentState,
                  revealedHints: Math.min(clampedHints.length, revealedHints + 1),
                })
              }
            >
              {revealedHints >= clampedHints.length
                ? "All Hints Revealed"
                : `Reveal Hint (${revealedHints + 1}/${clampedHints.length})`}
            </button>
          </div>
        </div>

        {revealedHints > 0 ? (
          <ol className="al-sandbox__hint-list">
            {clampedHints.slice(0, revealedHints).map((hint, idx) => (
              <li key={RUNG_NAMES[idx] ?? idx} className="al-sandbox__hint-item">
                <span className="al-sandbox__hint-rung">
                  {RUNG_NAMES[idx] ?? `0${idx + 1}`}
                </span>
                <span>
                  <InlineFormattedText text={hint} language={runtime} />
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        {showReferenceDiff && referenceSolution ? (
          <div
            className="al-sandbox__diff"
            role="region"
            aria-label="Reference solution diff"
          >
            <div className="al-sandbox__diff-head">
              <span className="al-sandbox__hints-label">
                Reference Fix Diff (Your Buffer vs. Reference)
              </span>
              <button
                type="button"
                className="al-sandbox__btn"
                onClick={() => editCode(referenceSolution)}
              >
                Apply Reference Fix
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
                    <span className="al-sandbox__diff-num" aria-hidden="true">
                      {line.leftNum !== null
                        ? String(line.leftNum).padStart(2, "0")
                        : "  "}
                    </span>
                    <span className="al-sandbox__diff-num" aria-hidden="true">
                      {line.rightNum !== null
                        ? String(line.rightNum).padStart(2, "0")
                        : "  "}
                    </span>
                    <span className="al-sandbox__diff-sign" aria-hidden="true">
                      {line.kind === "add"
                        ? "+"
                        : line.kind === "remove"
                          ? "−"
                          : " "}
                    </span>
                    <span className="al-sandbox__diff-text">
                      {line.text || " "}
                    </span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        ) : null}
      </div>

      <div className="al-sandbox__assertions">
        <div className="al-sandbox__spec">
          <InlineFormattedText text={assertionsDescription} language={runtime} />
        </div>
        {results ? (
          <ul className="al-sandbox__results" aria-live="polite">
            {results.map((item) => (
              <li
                key={item.id}
                className="al-sandbox__result"
                data-passed={item.passed ? "true" : "false"}
              >
                <div className="al-sandbox__result-main">
                  <span className="al-sandbox__result-badge">
                    {item.passed ? "PASS" : "FAIL"}
                  </span>
                  <span className="al-sandbox__result-label">{item.label}</span>
                </div>
                {item.durationMs !== undefined ? (
                  <span className="al-sandbox__result-time">
                    {item.durationMs.toFixed(1)} ms
                  </span>
                ) : null}
                <span className="al-sandbox__result-msg">{item.message}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
