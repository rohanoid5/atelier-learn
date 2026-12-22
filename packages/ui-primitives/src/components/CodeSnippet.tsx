import React, { useEffect, useMemo, useState } from "react";
import {
  formatLanguageLabel,
  tokenizeCode,
  tokenizeCodeLines,
  type CodeToken,
} from "../syntax";

export interface InlineCodeProps {
  code: string;
  language?: string;
  className?: string;
  /** Optional custom children (e.g., when interleaving ScrubbableNumber inside code) */
  children?: React.ReactNode;
}

export function renderSyntaxTokens(
  tokens: CodeToken[],
  keyPrefix: string,
): React.ReactNode[] {
  return tokens.map((tok, idx) =>
    tok.kind === "plain" ? (
      <React.Fragment key={`${keyPrefix}-${idx}`}>{tok.value}</React.Fragment>
    ) : (
      <span key={`${keyPrefix}-${idx}`} className={`al-tok al-tok--${tok.kind}`}>
        {tok.value}
      </span>
    ),
  );
}

export function InlineCode({
  code,
  language,
  className,
  children,
}: InlineCodeProps) {
  const tokens = useMemo(
    () => (children !== undefined ? [] : tokenizeCode(code, language)),
    [children, code, language],
  );

  return (
    <code className={`al-inline-code${className ? ` ${className}` : ""}`}>
      {children !== undefined ? children : renderSyntaxTokens(tokens, "ic")}
    </code>
  );
}

export interface CodeSnippetProps {
  code: string;
  language?: string;
  title?: string;
  /** Show tabular line numbers in a left gutter (defaults to true for multi-line blocks when not compact) */
  showLineNumbers?: boolean;
  /** First line number displayed in the gutter (default: 1; pass 0 for 0-indexed diagrams) */
  startLine?: number;
  /** Line numbers (matching gutter numbering) to emphasize with accent highlight */
  highlightLines?: number[];
  /** Line numbers (matching gutter numbering) to emphasize with error highlight */
  errorLines?: number[];
  /** Optional inline right-side callout annotations keyed by line number */
  annotations?: Record<number, string>;
  /** Show copy-to-clipboard button in header (defaults to !compact) */
  copyable?: boolean;
  /** Compact presentation suitable inside question prompts, cards, and simulations */
  compact?: boolean;
  className?: string;
}

export function CodeSnippet({
  code,
  language,
  title,
  showLineNumbers,
  startLine = 1,
  highlightLines,
  errorLines,
  annotations,
  copyable,
  compact = false,
  className,
}: CodeSnippetProps) {
  const [copied, setCopied] = useState(false);

  const normalizedCode = useMemo(() => code.replace(/\r\n/g, "\n"), [code]);
  const lines = useMemo(
    () => tokenizeCodeLines(normalizedCode, language),
    [normalizedCode, language],
  );

  const langLabel = useMemo(
    () => formatLanguageLabel(language, normalizedCode),
    [language, normalizedCode],
  );

  const resolvedShowLineNumbers = showLineNumbers ?? (lines.length > 1 && !compact);
  const resolvedCopyable = copyable ?? !compact;
  const showHeader = Boolean(title) || resolvedCopyable || (!compact && Boolean(langLabel));

  const highlightSet = useMemo(
    () => new Set(highlightLines ?? []),
    [highlightLines],
  );
  const errorSet = useMemo(() => new Set(errorLines ?? []), [errorLines]);

  const maxLineNum = startLine + Math.max(0, lines.length - 1);
  const gutterPad = Math.max(2, String(maxLineNum).length);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(normalizedCode).then(() => {
        setCopied(true);
      });
    } else {
      setCopied(true);
    }
  };

  return (
    <div
      className={`al-code${compact ? " al-code--compact" : ""}${className ? ` ${className}` : ""}`}
      data-lang={langLabel.toLowerCase()}
    >
      {showHeader ? (
        <div className="al-code__header">
          <div className="al-code__meta">
            <span className="al-code__lang">{langLabel}</span>
            {title ? <span className="al-code__title">{title}</span> : null}
          </div>
          {resolvedCopyable ? (
            <button
              type="button"
              className="al-code__copy"
              onClick={handleCopy}
              aria-label={copied ? "Copied code" : "Copy code"}
            >
              {copied ? "Copied" : "Copy"}
            </button>
          ) : null}
        </div>
      ) : null}

      <pre className="al-code__pre">
        <code className="al-code__body">
          {lines.map((lineTokens, idx) => {
            const lineNum = startLine + idx;
            const isHighlight = highlightSet.has(lineNum);
            const isError = errorSet.has(lineNum);
            const annotation = annotations?.[lineNum];
            return (
              <div
                key={lineNum}
                className="al-code__line"
                data-highlight={isHighlight ? "true" : undefined}
                data-error={isError ? "true" : undefined}
              >
                {resolvedShowLineNumbers ? (
                  <span className="al-code__gutter" aria-hidden="true">
                    {String(lineNum).padStart(gutterPad, "0")}
                  </span>
                ) : null}
                <span className="al-code__content">
                  {lineTokens.length > 0
                    ? renderSyntaxTokens(lineTokens, `l${lineNum}`)
                    : " "}
                </span>
                {annotation ? (
                  <span className="al-code__annotation">{annotation}</span>
                ) : null}
              </div>
            );
          })}
        </code>
      </pre>
    </div>
  );
}
