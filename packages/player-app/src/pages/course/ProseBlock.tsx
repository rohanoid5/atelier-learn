import React, { useMemo } from "react";
import type { CourseManifest, WidgetParamSpec } from "@atelier/schema";
import {
  CodeSnippet,
  InlineCode,
  ProvenancePopover,
  ScrubbableNumber,
  renderSyntaxTokens,
  tokenizeCode,
  type ProvenanceCitation,
} from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

type ProseBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "prose" }
>;

interface ScrubMeta {
  min: number;
  max: number;
  step: number;
  unit?: string;
  label?: string;
  precision?: number;
}

function inferScrubMeta(initialValue: number): ScrubMeta {
  if (!Number.isFinite(initialValue)) {
    return { min: 0, max: 100, step: 1 };
  }
  const isFloat = !Number.isInteger(initialValue);
  if (isFloat) {
    const abs = Math.abs(initialValue);
    const step = abs < 1 ? 0.05 : 0.1;
    const min = initialValue < 0 ? initialValue * 3 : 0;
    const max = Math.max(1, abs * 4);
    return { min, max, step, precision: step < 0.1 ? 2 : 1 };
  }
  if (initialValue === 0) {
    return { min: 0, max: 100, step: 1 };
  }
  if (initialValue < 0) {
    return { min: initialValue * 4, max: Math.abs(initialValue) * 4, step: 1 };
  }
  const step = initialValue >= 1000 ? 50 : initialValue >= 100 ? 10 : 1;
  return {
    min: 0,
    max: Math.max(10, initialValue * 4),
    step,
  };
}

function humanizeParam(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
}

const INLINE_TOKEN_RE =
  /(\{\{scrub:([a-zA-Z0-9_.-]+)\}\}|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;

const SCRUB_ONLY_RE = /\{\{scrub:([a-zA-Z0-9_.-]+)\}\}/g;

function renderScrubToken(
  scrubParam: string,
  nodeId: string,
  params: Record<string, number>,
  initialParams: Record<string, number>,
  paramSpecs: Record<string, WidgetParamSpec>,
  setNodeParam: (nodeId: string, name: string, value: number) => void,
  tokenKey: string,
): React.ReactNode {
  const initialVal = initialParams[scrubParam] ?? params[scrubParam] ?? 10;
  const currentVal = params[scrubParam] ?? initialVal;
  const spec = paramSpecs[scrubParam];
  const meta: ScrubMeta = spec
    ? {
        min: spec.min,
        max: spec.max,
        step: spec.step,
        unit: spec.unit,
        label: spec.label,
        precision: spec.precision,
      }
    : inferScrubMeta(initialVal);
  return (
    <ScrubbableNumber
      key={tokenKey}
      label={meta.label ?? humanizeParam(scrubParam)}
      value={currentVal}
      min={meta.min}
      max={meta.max}
      step={meta.step}
      unit={meta.unit}
      precision={meta.precision}
      onChange={(next) => setNodeParam(nodeId, scrubParam, next)}
    />
  );
}

function renderInlineCodeWithScrubs(
  codeText: string,
  nodeId: string,
  params: Record<string, number>,
  initialParams: Record<string, number>,
  paramSpecs: Record<string, WidgetParamSpec>,
  setNodeParam: (nodeId: string, name: string, value: number) => void,
  tokenKey: string,
): React.ReactNode {
  if (!codeText.includes("{{scrub:")) {
    return <InlineCode key={tokenKey} code={codeText} />;
  }

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(SCRUB_ONLY_RE.source, "g");

  while ((match = regex.exec(codeText)) !== null) {
    if (match.index > lastIndex) {
      const slice = codeText.slice(lastIndex, match.index);
      parts.push(
        ...renderSyntaxTokens(
          tokenizeCode(slice),
          `${tokenKey}-seg-${match.index}`,
        ),
      );
    }
    const scrubParam = match[1]!;
    parts.push(
      renderScrubToken(
        scrubParam,
        nodeId,
        params,
        initialParams,
        paramSpecs,
        setNodeParam,
        `${tokenKey}-scrub-${match.index}`,
      ),
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < codeText.length) {
    const tail = codeText.slice(lastIndex);
    parts.push(...renderSyntaxTokens(tokenizeCode(tail), `${tokenKey}-tail`));
  }

  return (
    <InlineCode
      key={tokenKey}
      code={codeText}
      className="al-inline-code--scrub"
    >
      {parts}
    </InlineCode>
  );
}

function renderInlineTokens(
  text: string,
  nodeId: string,
  params: Record<string, number>,
  initialParams: Record<string, number>,
  paramSpecs: Record<string, WidgetParamSpec>,
  setNodeParam: (nodeId: string, name: string, value: number) => void,
  keyPrefix: string,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(INLINE_TOKEN_RE.source, "g");

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const scrubParam = match[2];
    const codeText = match[3];
    const boldText = match[4];
    const italicText = match[5];
    const tokenKey = `${keyPrefix}-${match.index}`;

    if (scrubParam !== undefined) {
      nodes.push(
        renderScrubToken(
          scrubParam,
          nodeId,
          params,
          initialParams,
          paramSpecs,
          setNodeParam,
          tokenKey,
        ),
      );
    } else if (codeText !== undefined) {
      nodes.push(
        renderInlineCodeWithScrubs(
          codeText,
          nodeId,
          params,
          initialParams,
          paramSpecs,
          setNodeParam,
          tokenKey,
        ),
      );
    } else if (boldText !== undefined) {
      nodes.push(<strong key={tokenKey}>{boldText}</strong>);
    } else if (italicText !== undefined) {
      nodes.push(<em key={tokenKey}>{italicText}</em>);
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

type MarkdownSegment =
  | { type: "heading"; level: 3 | 4; text: string }
  | { type: "paragraph"; text: string }
  | { type: "code"; lang: string; code: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "blockquote"; text: string };

function parseMarkdownSegments(markdown: string): MarkdownSegment[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const segments: MarkdownSegment[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1; // skip closing fence
      segments.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch?.[2]) {
      const level = headingMatch[1]!.length <= 2 ? 3 : 4;
      segments.push({ type: "heading", level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("> ")) {
        quoteLines.push((lines[i] ?? "").trim().slice(2));
        i += 1;
      }
      segments.push({ type: "blockquote", text: quoteLines.join(" ") });
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^[-*]\s+/, ""));
        i += 1;
      }
      segments.push({ type: "ul", items });
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? "").trim())) {
        items.push((lines[i] ?? "").trim().replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      segments.push({ type: "ol", items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const candidate = (lines[i] ?? "").trim();
      if (
        !candidate ||
        candidate.startsWith("```") ||
        /^#{1,4}\s+/.test(candidate) ||
        candidate.startsWith("> ") ||
        /^[-*]\s+/.test(candidate) ||
        /^\d+\.\s+/.test(candidate)
      ) {
        break;
      }
      paraLines.push(candidate);
      i += 1;
    }
    if (paraLines.length > 0) {
      segments.push({ type: "paragraph", text: paraLines.join(" ") });
    }
  }

  return segments;
}

export function ProseBlock({
  nodeId,
  block,
  citationNumberById,
}: {
  nodeId: string;
  block: ProseBlockData;
  citationNumberById: Map<string, number>;
}) {
  const {
    manifest,
    getNodeParams,
    getNodeInitialParams,
    getNodeParamSpecs,
    setNodeParam,
  } = useCourseRuntime();

  const params = getNodeParams(nodeId);
  const initialParams = getNodeInitialParams(nodeId);
  const paramSpecs = getNodeParamSpecs(nodeId);

  const segments = useMemo(
    () => parseMarkdownSegments(block.markdown),
    [block.markdown],
  );

  const citations = useMemo(() => {
    const byId = new Map<string, ProvenanceCitation>(
      manifest.citations.map((c) => [c.id, c]),
    );
    return block.citationIds
      .map((id) => byId.get(id))
      .filter((c): c is ProvenanceCitation => c !== undefined);
  }, [block.citationIds, manifest.citations]);

  const supersededCandidate = useMemo(
    () =>
      citations.find((c) => c.status === "superseded-by-newer") ??
      manifest.citations.find((c) => c.status === "superseded-by-newer"),
    [citations, manifest.citations],
  );

  const citationNodes =
    citations.length > 0 ? (
      <span className="al-prose-citations">
        {citations.map((citation) => (
          <ProvenancePopover
            key={citation.id}
            citation={citation}
            marker={citationNumberById.get(citation.id) ?? 1}
            supersedes={
              citation.status === "tribal-override"
                ? supersededCandidate
                : undefined
            }
          />
        ))}
      </span>
    ) : null;

  const lastParagraphIndex = useMemo(() => {
    for (let idx = segments.length - 1; idx >= 0; idx -= 1) {
      if (segments[idx]?.type === "paragraph") return idx;
    }
    return -1;
  }, [segments]);

  return (
    <div className="al-course-prose">
      {segments.map((seg, idx) => {
        const key = `${nodeId}-seg-${idx}`;
        const attachCitations = idx === lastParagraphIndex ? citationNodes : null;

        if (seg.type === "heading") {
          const content = renderInlineTokens(
            seg.text,
            nodeId,
            params,
            initialParams,
            paramSpecs,
            setNodeParam,
            key,
          );
          return seg.level === 3 ? (
            <h3 key={key} className="al-course-prose__h3">
              {content}
            </h3>
          ) : (
            <h4 key={key} className="al-course-prose__h4">
              {content}
            </h4>
          );
        }

        if (seg.type === "code") {
          return (
            <CodeSnippet
              key={key}
              code={seg.code}
              language={seg.lang || undefined}
            />
          );
        }

        if (seg.type === "blockquote") {
          return (
            <blockquote key={key} className="al-course-prose__quote">
              {renderInlineTokens(
                seg.text,
                nodeId,
                params,
                initialParams,
                paramSpecs,
                setNodeParam,
                key,
              )}
            </blockquote>
          );
        }

        if (seg.type === "ul") {
          return (
            <ul key={key} className="al-course-prose__list">
              {seg.items.map((item, itemIdx) => (
                <li key={`${key}-li-${itemIdx}`}>
                  {renderInlineTokens(
                    item,
                    nodeId,
                    params,
                    initialParams,
                    paramSpecs,
                    setNodeParam,
                    `${key}-li-${itemIdx}`,
                  )}
                </li>
              ))}
            </ul>
          );
        }

        if (seg.type === "ol") {
          return (
            <ol key={key} className="al-course-prose__list">
              {seg.items.map((item, itemIdx) => (
                <li key={`${key}-li-${itemIdx}`}>
                  {renderInlineTokens(
                    item,
                    nodeId,
                    params,
                    initialParams,
                    paramSpecs,
                    setNodeParam,
                    `${key}-li-${itemIdx}`,
                  )}
                </li>
              ))}
            </ol>
          );
        }

        return (
          <p key={key}>
            {renderInlineTokens(
              seg.text,
              nodeId,
              params,
              initialParams,
              paramSpecs,
              setNodeParam,
              key,
            )}
            {attachCitations ? <> {attachCitations}</> : null}
          </p>
        );
      })}
      {lastParagraphIndex === -1 && citationNodes ? (
        <p>{citationNodes}</p>
      ) : null}
    </div>
  );
}
