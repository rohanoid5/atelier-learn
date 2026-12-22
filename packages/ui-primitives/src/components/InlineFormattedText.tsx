import React, { useMemo } from "react";
import { formatCompactCodeBlock } from "../syntax";
import { CodeSnippet, InlineCode } from "./CodeSnippet";

export interface InlineFormattedTextProps {
  text: string;
  /** Optional language hint for syntax highlighting */
  language?: string;
  /**
   * When true, long multi-statement code snippets (fenced blocks, backticked
   * multi-statement code, or leading declaration blocks in quiz prompts) are
   * rendered as compact syntax-highlighted CodeSnippet blocks above/between prose.
   */
  blockifyCode?: boolean;
  className?: string;
}

type Segment =
  | { kind: "fenced"; lang?: string; code: string }
  | { kind: "code-block"; code: string }
  | { kind: "inline-code"; code: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "text"; text: string };

const ENGLISH_STARTERS = new Set([
  "After", "All", "Also", "Although", "Any", "Assume", "Because", "Before",
  "Both", "Check", "During", "Each", "Ensure", "Every", "For", "From",
  "Given", "Here", "If", "In", "Just", "No", "Notice", "Now", "Only",
  "Past", "Set", "Since", "Some", "Still", "Suppose", "The", "Then",
  "There", "Thus", "Verify", "What", "When", "Where", "Which", "While",
  "With", "You",
]);

/**
 * Matches unmistakable inline code constructs in plain unbackticked text
 * (e.g. legacy/compiled manifests that placed Java/TS/Rust expressions directly
 * inside calibration questions, options, or assertion descriptions).
 *
 * Intentionally conservative to avoid false positives on regular English prose.
 */
const AUTO_CODE_PATTERNS: string[] = [
  // 1. Brace-delimited type/enum/class declarations (supports one level of nested braces like `{...}`)
  String.raw`(?:(?:public|private|protected)\s+)?(?:enum|class|interface|struct)\s+[A-Z_]\w*[^{.\n]*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}`,
  // 2. Object literals like `{ method: "GET", path: "/health" }`
  String.raw`\{\s*[a-zA-Z_]\w*\s*:\s*[^}\n]+\}`,
  // 3. Explicit keyword declarations: `let mut s = ...;`, `const x = ...;`, `var y = ...;`
  String.raw`(?:const|let(?:\s+mut)?|var)\s+[a-z_]\w*\s*=\s*[A-Za-z0-9_&"'(\[].+?(?=;|\.\s|\?\s|$);?`,
  // 4. Typed declarations like `Day d = Day.valueOf("FRIDAY");` or `int n = 4;`
  String.raw`(?:(?:int|long|double|float|boolean|char|byte|short|String|[A-Z][a-zA-Z0-9_]*)\s+[a-z_]\w*\s*=\s*[A-Za-z0-9_&"'(\[].+?(?:;|\([^)\n]*\)))`,
  // 5. Java/TS method signatures like `public boolean equals(Point o)`
  String.raw`(?:public|private|protected)\s+(?:static\s+)?(?:final\s+)?(?:void|boolean|int|long|double|float|byte|char|short|String|[A-Z]\w*)\s+[a-z_]\w*\([^)\n]*\)`,
  // 6. Constructor invocations like `new Planet(...)`
  String.raw`\bnew\s+[A-Z]\w*\([^)\n]*\)`,
  // 7. Simple `class Point` / `enum Day` / `interface Foo` references
  String.raw`\b(?:class|enum|interface|struct)\s+[A-Z]\w*\b`,
  // 8. Comparison expressions like `d == Day.FRIDAY`, `x != null`
  String.raw`\b[a-z_][\w.]*\s*(?:===|!==|==|!=)\s*[A-Za-z0-9_][\w.()]*`,
  // 9. Annotations / decorators like `@Override`, `@Deprecated`, `@FunctionalInterface`
  String.raw`@[A-Z][a-zA-Z0-9_]*\b`,
  // 10. Qualified static/enum members or method calls like `Planet.EARTH`, `EARTH.surfaceGravity()`, `Day.valueOf("FRIDAY")`
  String.raw`\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+\([^)\n]*\)`,
  String.raw`\b[A-Z][a-zA-Z0-9_]*\.[A-Z_][A-Z0-9_]+\b`,
  // 11. Direct function/method calls with no space before `(` like `equals()`, `parseRequestLine()`, `valueOf("friday")`
  String.raw`\b[a-z_][a-zA-Z0-9_]*\([^)\n]*\)`,
];

const AUTO_CODE_RE = new RegExp(`(${AUTO_CODE_PATTERNS.join("|")})`, "g");

function isRejectedAutoCode(snippet: string): boolean {
  // Exclude prose patterns like `node(s)`, `concept(s)`, `file(s)`
  if (/^[a-z]+\((?:s|es)\)$/i.test(snippet)) return true;
  // Exclude English sentence starters followed by `x = ...`
  const firstWord = /^([A-Z][a-z]+)\s+[a-z_]\w*\s*=/.exec(snippet)?.[1];
  if (firstWord && ENGLISH_STARTERS.has(firstWord)) return true;
  return false;
}

function shouldBlockifyInlineCode(code: string): boolean {
  const trimmed = code.trim();
  if (trimmed.includes("\n")) return true;
  if (
    /^(?:(?:public|private|protected)\s+)?(?:enum|class|interface|struct|fn|function)\b/.test(
      trimmed,
    ) &&
    trimmed.includes("{")
  ) {
    return true;
  }
  if (trimmed.length >= 36 && (trimmed.includes(";") || trimmed.includes("{"))) {
    return true;
  }
  return false;
}

function parseAutoCodeInPlainText(text: string): Segment[] {
  const out: Segment[] = [];
  let lastIndex = 0;
  const regex = new RegExp(AUTO_CODE_RE.source, "g");
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const candidate = match[0];
    if (isRejectedAutoCode(candidate)) {
      continue;
    }

    if (match.index > lastIndex) {
      out.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }
    out.push({ kind: "inline-code", code: candidate });
    lastIndex = match.index + candidate.length;
  }

  if (lastIndex < text.length) {
    out.push({ kind: "text", text: text.slice(lastIndex) });
  }
  return out;
}

/**
 * Merges consecutive leading code segments separated only by `. ` or `; ` into
 * a single coherent code block when `blockifyCode` is enabled (e.g.
 * `enum Day { MONDAY, ..., FRIDAY }. Day d = Day.valueOf("FRIDAY"); which statement is true?`).
 */
function promoteBlockCodeSegments(segments: Segment[]): Segment[] {
  const merged: Segment[] = [];
  let i = 0;

  while (i < segments.length) {
    const seg = segments[i]!;

    if (seg.kind === "inline-code" && shouldBlockifyInlineCode(seg.code)) {
      let combined = seg.code;
      let j = i + 1;

      // Merge immediately following code statement if separated only by `. ` or `; ` or whitespace
      while (j + 1 < segments.length) {
        const sep = segments[j]!;
        const next = segments[j + 1]!;
        if (
          sep.kind === "text" &&
          /^[.;]?\s+$/.test(sep.text) &&
          next.kind === "inline-code"
        ) {
          combined += `${sep.text}${next.code}`;
          j += 2;
        } else {
          break;
        }
      }

      // Consume trailing `. ` or leading spaces right after a promoted declaration block
      if (j < segments.length) {
        const trailing = segments[j]!;
        if (trailing.kind === "text") {
          const cleaned = trailing.text.replace(/^[.]?\s+/, "");
          segments[j] = { kind: "text", text: cleaned };
        }
      }

      merged.push({
        kind: "code-block",
        code: formatCompactCodeBlock(combined),
      });
      i = j;
      continue;
    }

    merged.push(seg);
    i += 1;
  }

  return merged;
}

const MARKDOWN_INLINE_RE =
  /(```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;

function parseFormattedSegments(text: string, blockifyCode: boolean): Segment[] {
  const raw: Segment[] = [];
  let lastIndex = 0;
  const regex = new RegExp(MARKDOWN_INLINE_RE.source, "g");
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      raw.push(...parseAutoCodeInPlainText(text.slice(lastIndex, match.index)));
    }

    const fencedLang = match[2];
    const fencedBody = match[3];
    const inlineCode = match[4];
    const boldText = match[5];
    const italicText = match[6];

    if (fencedBody !== undefined) {
      raw.push({
        kind: "fenced",
        lang: fencedLang || undefined,
        code: fencedBody.replace(/^\n+|\n+$/g, ""),
      });
    } else if (inlineCode !== undefined) {
      raw.push({ kind: "inline-code", code: inlineCode });
    } else if (boldText !== undefined) {
      raw.push({ kind: "bold", text: boldText });
    } else if (italicText !== undefined) {
      raw.push({ kind: "italic", text: italicText });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    raw.push(...parseAutoCodeInPlainText(text.slice(lastIndex)));
  }

  return blockifyCode ? promoteBlockCodeSegments(raw) : raw;
}

export function InlineFormattedText({
  text,
  language,
  blockifyCode = false,
  className,
}: InlineFormattedTextProps) {
  const segments = useMemo(
    () => parseFormattedSegments(text, blockifyCode),
    [text, blockifyCode],
  );

  const hasBlock = segments.some(
    (s) => s.kind === "fenced" || s.kind === "code-block",
  );

  const rendered = segments.map((seg, idx) => {
    const key = `ft-${idx}`;
    if (seg.kind === "fenced") {
      return (
        <CodeSnippet
          key={key}
          code={seg.code}
          language={seg.lang ?? language}
          compact
          copyable={false}
          showLineNumbers={seg.code.includes("\n")}
        />
      );
    }
    if (seg.kind === "code-block") {
      return (
        <CodeSnippet
          key={key}
          code={seg.code}
          language={language}
          compact
          copyable={false}
          showLineNumbers={false}
        />
      );
    }
    if (seg.kind === "inline-code") {
      return <InlineCode key={key} code={seg.code} language={language} />;
    }
    if (seg.kind === "bold") {
      return <strong key={key}>{seg.text}</strong>;
    }
    if (seg.kind === "italic") {
      return <em key={key}>{seg.text}</em>;
    }
    return <React.Fragment key={key}>{seg.text}</React.Fragment>;
  });

  if (hasBlock) {
    return (
      <div className={`al-rich-text${className ? ` ${className}` : ""}`}>
        {rendered}
      </div>
    );
  }

  if (className) {
    return <span className={className}>{rendered}</span>;
  }

  return <>{rendered}</>;
}
