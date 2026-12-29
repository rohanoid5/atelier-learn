import React from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";

const DOC_TOKENS = 1200;

interface FactSpan {
  id: string;
  label: string;
  start: number;
  end: number;
}

const FACT_SPANS: FactSpan[] = [
  { id: "f1", label: "Retry SLA", start: 90, end: 185 },
  { id: "f2", label: "ERR_429 table", start: 340, end: 495 },
  { id: "f3", label: "Auth code", start: 610, end: 735 },
  { id: "f4", label: "Failover SQL", start: 865, end: 995 },
  { id: "f5", label: "Escalation", start: 1055, end: 1150 },
];

interface ChunkSpan {
  index: number;
  start: number;
  end: number;
}

function buildChunks(chunkTokens: number, overlapTokens: number): ChunkSpan[] {
  const safeOverlap = Math.min(overlapTokens, Math.floor(chunkTokens * 0.5));
  const stride = Math.max(40, chunkTokens - safeOverlap);
  const chunks: ChunkSpan[] = [];
  let start = 0;
  let index = 0;
  while (start < DOC_TOKENS && index < 24) {
    const end = Math.min(DOC_TOKENS, start + chunkTokens);
    chunks.push({ index, start, end });
    if (end >= DOC_TOKENS) break;
    start += stride;
    index += 1;
  }
  return chunks;
}

const WIDTH = 620;
const HEIGHT = 250;
const PAD_L = 30;
const PAD_R = 26;
const TRACK_W = WIDTH - PAD_L - PAD_R;

export function ChunkBoundaryOverlapSim({
  params,
  setParam,
  resetParams,
  caption,
}: {
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  caption: string;
}) {
  const chunkTokens = Math.max(
    128,
    Math.min(640, Math.round(params.chunkTokens ?? 320)),
  );
  const maxOverlap = Math.min(160, Math.floor(chunkTokens * 0.5));
  const overlapTokens = Math.max(
    0,
    Math.min(maxOverlap, Math.round(params.overlapTokens ?? 64)),
  );

  const chunks = buildChunks(chunkTokens, overlapTokens);
  const intactSpans = FACT_SPANS.filter((span) =>
    chunks.some((c) => c.start <= span.start && c.end >= span.end),
  );
  const intactCount = intactSpans.length;
  const recallPct = Math.round((intactCount / FACT_SPANS.length) * 100);
  const indexedTokens = chunks.reduce((acc, c) => acc + (c.end - c.start), 0);
  const storageOverheadPct = Math.round(
    ((indexedTokens - DOC_TOKENS) / DOC_TOKENS) * 100,
  );

  const xOf = (tok: number) => PAD_L + (tok / DOC_TOKENS) * TRACK_W;

  return (
    <SimulationFrame
      title="Chunk Boundary & Overlap Recall"
      subtitle="Watch factual spans stay intact or get severed across chunk windows (1,200-token runbook)"
      caption={caption}
      onReset={resetParams}
      controls={
        <ParameterBar
          experiment={{
            goal: "Keep all five spans intact with less than 15% index overhead.",
            reached: intactCount === FACT_SPANS.length && storageOverheadPct < 15,
            explanation: "Overlap repeats tokens but also moves the next boundary. A span survives only when one window contains both ends. Larger windows can cover the same spans with fewer repeated tokens.",
          }}
          parameters={[
            {
              id: "chunkTokens",
              label: "Chunk size",
              value: chunkTokens,
              min: 128,
              max: 640,
              step: 32,
              unit: "tok",
              showSlider: true,
              onChange: (value) => {
                setParam("chunkTokens", value);
                const cap = Math.min(160, Math.floor(value * 0.5));
                if (overlapTokens > cap) setParam("overlapTokens", cap);
              },
            },
            {
              id: "overlapTokens",
              label: "Overlap",
              value: overlapTokens,
              min: 0,
              max: maxOverlap,
              step: 16,
              unit: "tok",
              showSlider: true,
              onChange: (value) => setParam("overlapTokens", value),
            },
          ]}
          readouts={[
            {
              label: "Intact spans",
              value: `${intactCount}/${FACT_SPANS.length} (${recallPct}%)`,
              tone:
                intactCount === FACT_SPANS.length
                  ? "pass"
                  : intactCount >= 3
                    ? "conflict"
                    : "fail",
            },
            {
              label: "Chunks",
              value: chunks.length,
              tone: "accent",
            },
            {
              label: "Index overhead",
              value: `+${Math.max(0, storageOverheadPct)}%`,
            },
          ]}
        />
      }
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`Chunk size ${chunkTokens} tokens with ${overlapTokens} overlap produces ${chunks.length} chunks and keeps ${intactCount} of ${FACT_SPANS.length} factual spans intact`}
      >
        <rect
          x={12}
          y={10}
          width={WIDTH - 24}
          height={HEIGHT - 20}
          rx={6}
          fill="var(--surface-stage)"
          stroke="var(--border-hairline)"
        />

        <text
          x={PAD_L}
          y={32}
          fill="var(--ink-muted)"
          fontSize={10}
          style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}
        >
          KEY FACTUAL SPANS IN SOURCE RUNBOOK (0..1200 TOKENS)
        </text>

        <rect
          x={PAD_L}
          y={42}
          width={TRACK_W}
          height={44}
          rx={4}
          fill="var(--surface-canvas)"
          stroke="var(--border-hairline)"
        />

        {FACT_SPANS.map((span) => {
          const isIntact = chunks.some(
            (c) => c.start <= span.start && c.end >= span.end,
          );
          const sx = xOf(span.start);
          const sw = Math.max(12, xOf(span.end) - sx);
          return (
            <g key={span.id}>
              <rect
                x={sx}
                y={48}
                width={sw}
                height={32}
                rx={3}
                fill={isIntact ? "var(--accent-subtle)" : "var(--provenance-bg)"}
                stroke={
                  isIntact ? "var(--status-pass)" : "var(--status-fail)"
                }
                strokeWidth={1.4}
                strokeDasharray={isIntact ? undefined : "4 2"}
              />
              <text
                x={sx + sw / 2}
                y={62}
                textAnchor="middle"
                fill="var(--ink-primary)"
                fontSize={9}
                fontWeight={600}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {span.label}
              </text>
              <text
                x={sx + sw / 2}
                y={74}
                textAnchor="middle"
                fill={isIntact ? "var(--status-pass)" : "var(--status-fail)"}
                fontSize={8.5}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {isIntact ? "INTACT" : "SPLIT"}
              </text>
            </g>
          );
        })}

        <text
          x={PAD_L}
          y={108}
          fill="var(--ink-muted)"
          fontSize={10}
          style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}
        >
          {`CHUNK WINDOWS (STRIDE = ${Math.max(40, chunkTokens - overlapTokens)} TOK, OVERLAP = ${overlapTokens} TOK)`}
        </text>

        {chunks.map((chunk) => {
          const cx = xOf(chunk.start);
          const cw = Math.max(14, xOf(chunk.end) - cx);
          const row = chunk.index % 2;
          const cy = 118 + row * 34;
          const overlapX =
            chunk.index > 0 && overlapTokens > 0
              ? xOf(chunk.start)
              : null;
          const overlapW =
            overlapX !== null
              ? Math.max(0, xOf(Math.min(chunk.end, chunk.start + overlapTokens)) - overlapX)
              : 0;

          return (
            <g key={chunk.index}>
              <rect
                x={cx}
                y={cy}
                width={cw}
                height={26}
                rx={4}
                fill="var(--surface-canvas)"
                stroke="var(--accent-interactive)"
                strokeWidth={1.3}
              />
              {overlapX !== null && overlapW > 2 ? (
                <rect
                  x={overlapX}
                  y={cy + 1}
                  width={overlapW}
                  height={24}
                  rx={3}
                  fill="var(--accent-subtle)"
                />
              ) : null}
              <text
                x={cx + cw / 2}
                y={cy + 16}
                textAnchor="middle"
                fill="var(--ink-primary)"
                fontSize={9.5}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {`C${chunk.index + 1} (${chunk.start}..${chunk.end})`}
              </text>
            </g>
          );
        })}

        {[0, 300, 600, 900, 1200].map((tick) => (
          <g key={tick}>
            <line
              x1={xOf(tick)}
              y1={194}
              x2={xOf(tick)}
              y2={200}
              stroke="var(--border-strong)"
            />
            <text
              x={xOf(tick)}
              y={213}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize={9.5}
              style={{
                fontFamily: "var(--font-mono)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {tick}
            </text>
          </g>
        ))}

        <text
          x={PAD_L}
          y={230}
          fill="var(--ink-secondary)"
          fontSize={9.5}
          style={{
            fontFamily: "var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {`Shaded left bands show overlap tokens. Indexed tokens: ${indexedTokens} vs ${DOC_TOKENS} source tokens.`}
        </text>
      </svg>
    </SimulationFrame>
  );
}
