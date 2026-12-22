import React, { useEffect, useMemo, useState } from "react";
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
  runAssertions?: (code: string) => FaultAssertionResult[];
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

  const executeAssertions = () => {
    const nextResults = runAssertions
      ? runAssertions(code)
      : defaultRunner(runtime, code, brokenCode);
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

  const handleReset = () => {
    updateState({
      code: brokenCode,
      revealedHints: 0,
      results: null,
      runCount: 0,
    });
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
      updateState({ ...currentState, code: updated });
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
            onClick={executeAssertions}
          >
            Run Assertions
          </button>
        </div>
      </div>

      <div className="al-sandbox__editor-wrap">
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
              updateState({ ...currentState, code: e.target.value });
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
              disabled={revealedHints >= clampedHints.length}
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
