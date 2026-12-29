import React from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";

interface CandidateDoc {
  id: string;
  title: string;
  tag: string;
  bm25Rank: number;
  denseRank: number;
}

const CANDIDATES: CandidateDoc[] = [
  {
    id: "doc-a",
    title: "Runbook: ERR_429_QUOTA Backoff",
    tag: "EXACT ID",
    bm25Rank: 1,
    denseRank: 6,
  },
  {
    id: "doc-b",
    title: "Gateway Rate-Limit Architecture",
    tag: "PARAPHRASE",
    bm25Rank: 5,
    denseRank: 1,
  },
  {
    id: "doc-c",
    title: "Incident #402: Throttling & Retry Cap",
    tag: "HYBRID MATCH",
    bm25Rank: 2,
    denseRank: 2,
  },
  {
    id: "doc-d",
    title: "SDK Client Retry Configuration",
    tag: "LEXICAL",
    bm25Rank: 3,
    denseRank: 5,
  },
  {
    id: "doc-e",
    title: "Distributed Token-Bucket Design",
    tag: "SEMANTIC",
    bm25Rank: 8,
    denseRank: 3,
  },
];

const WIDTH = 620;
const HEIGHT = 260;

export function HybridRrfFusionSim({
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
  const rrfK = Math.max(5, Math.min(120, Math.round(params.rrfK ?? 60)));
  const denseWeight = Math.max(
    0,
    Math.min(1, Number((params.denseWeight ?? 0.5).toFixed(2))),
  );
  const bm25Weight = Number((1 - denseWeight).toFixed(2));

  const scored = CANDIDATES.map((doc) => {
    const bm25Part = bm25Weight / (rrfK + doc.bm25Rank);
    const densePart = denseWeight / (rrfK + doc.denseRank);
    const total = bm25Part + densePart;
    return { ...doc, bm25Part, densePart, total };
  }).sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));

  const maxScore = Math.max(...scored.map((s) => s.total), 0.001);
  const topDoc = scored[0]!;

  return (
    <SimulationFrame
      title="Hybrid BM25 + Dense Reciprocal Rank Fusion"
      subtitle="Formula: w_lex / (k + r_lex) + w_dense / (k + r_dense)"
      caption={caption}
      onReset={resetParams}
      controls={
        <ParameterBar
          experiment={{
            goal: "Put the exact-ID runbook first without turning off dense retrieval.",
            reached: topDoc.id === "doc-a" && denseWeight > 0,
            explanation: "The runbook ranks first for keywords but sixth for dense retrieval. Lower dense weight gives its keyword rank more influence. Larger k narrows the gap between adjacent ranks.",
          }}
          parameters={[
            {
              id: "rrfK",
              label: "RRF constant k",
              value: rrfK,
              min: 5,
              max: 120,
              step: 5,
              showSlider: true,
              onChange: (value) => setParam("rrfK", value),
            },
            {
              id: "denseWeight",
              label: "Dense weight",
              value: denseWeight,
              min: 0,
              max: 1,
              step: 0.05,
              precision: 2,
              showSlider: true,
              onChange: (value) => setParam("denseWeight", value),
            },
          ]}
          readouts={[
            {
              label: "#1 Fused doc",
              value: topDoc.tag,
              tone: "accent",
            },
            {
              label: "Weights (BM25 / Dense)",
              value: `${bm25Weight.toFixed(2)} / ${denseWeight.toFixed(2)}`,
            },
          ]}
        />
      }
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`Weighted RRF leaderboard with k=${rrfK} and dense weight ${denseWeight.toFixed(2)}; top document is ${topDoc.title}`}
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
          x={26}
          y={32}
          fill="var(--ink-muted)"
          fontSize={9.5}
          style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}
        >
          FUSED RANK · DOCUMENT (BM25 RANK / DENSE RANK)
        </text>
        <text
          x={420}
          y={32}
          fill="var(--ink-muted)"
          fontSize={9.5}
          style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.06em" }}
        >
          BM25 + DENSE RRF SCORE
        </text>

        {scored.map((item, idx) => {
          const y = 44 + idx * 38;
          const barX = 372;
          const barMaxW = 164;
          const bm25W = (item.bm25Part / maxScore) * barMaxW;
          const denseW = (item.densePart / maxScore) * barMaxW;
          const isWinner = idx === 0;

          return (
            <g key={item.id}>
              <rect
                x={24}
                y={y}
                width={WIDTH - 48}
                height={32}
                rx={4}
                fill={isWinner ? "var(--accent-subtle)" : "var(--surface-canvas)"}
                stroke={
                  isWinner
                    ? "var(--accent-interactive)"
                    : "var(--border-hairline)"
                }
                strokeWidth={isWinner ? 1.4 : 1}
              />
              <text
                x={36}
                y={y + 20}
                fill={
                  isWinner
                    ? "var(--accent-interactive)"
                    : "var(--ink-secondary)"
                }
                fontSize={11}
                fontWeight={700}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {`#${idx + 1}`}
              </text>
              <text
                x={62}
                y={y + 15}
                fill="var(--ink-primary)"
                fontSize={10.5}
                fontWeight={600}
                style={{ fontFamily: "var(--font-ui)" }}
              >
                {item.title}
              </text>
              <text
                x={62}
                y={y + 27}
                fill="var(--ink-muted)"
                fontSize={9}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {`${item.tag}  ·  BM25 #${item.bm25Rank}  ·  Dense #${item.denseRank}`}
              </text>

              <rect
                x={barX}
                y={y + 9}
                width={Math.max(0, bm25W)}
                height={14}
                rx={2}
                fill="var(--provenance-conflict)"
              />
              <rect
                x={barX + bm25W}
                y={y + 9}
                width={Math.max(0, denseW)}
                height={14}
                rx={2}
                fill="var(--accent-interactive)"
              />

              <text
                x={588}
                y={y + 20}
                textAnchor="end"
                fill="var(--ink-primary)"
                fontSize={10}
                fontWeight={600}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {item.total.toFixed(4)}
              </text>
            </g>
          );
        })}

        <rect
          x={26}
          y={236}
          width={10}
          height={8}
          rx={2}
          fill="var(--provenance-conflict)"
        />
        <text
          x={42}
          y={243}
          fill="var(--ink-secondary)"
          fontSize={9.5}
          style={{ fontFamily: "var(--font-mono)" }}
        >
          BM25 lexical contribution
        </text>
        <rect
          x={210}
          y={236}
          width={10}
          height={8}
          rx={2}
          fill="var(--accent-interactive)"
        />
        <text
          x={226}
          y={243}
          fill="var(--ink-secondary)"
          fontSize={9.5}
          style={{ fontFamily: "var(--font-mono)" }}
        >
          Dense vector contribution
        </text>
      </svg>
    </SimulationFrame>
  );
}
