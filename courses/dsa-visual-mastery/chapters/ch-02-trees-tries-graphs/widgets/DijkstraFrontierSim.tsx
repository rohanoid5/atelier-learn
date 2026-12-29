import React from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";

interface GraphNode {
  id: string;
  x: number;
  y: number;
}

interface GraphEdge {
  from: string;
  to: string;
  weight: number;
  tunable?: boolean;
}

const NODES: GraphNode[] = [
  { id: "S", x: 74, y: 122 },
  { id: "A", x: 205, y: 54 },
  { id: "B", x: 205, y: 190 },
  { id: "C", x: 365, y: 54 },
  { id: "D", x: 365, y: 190 },
  { id: "T", x: 515, y: 122 },
];

const NODE_POS = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<
  string,
  GraphNode
>;

interface DijkstraSnapshot {
  settled: string[];
  current: string | null;
  dist: Record<string, number>;
  prev: Record<string, string | null>;
  heap: Array<{ node: string; d: number; stale?: boolean }>;
  note: string;
}

function makeEdges(edgeWeight: number): GraphEdge[] {
  return [
    { from: "S", to: "A", weight: 2 },
    { from: "S", to: "B", weight: 5 },
    { from: "A", to: "B", weight: 2 },
    { from: "A", to: "C", weight: edgeWeight, tunable: true },
    { from: "B", to: "D", weight: 3 },
    { from: "C", to: "T", weight: 2 },
    { from: "D", to: "C", weight: 2 },
    { from: "D", to: "T", weight: 4 },
  ];
}

function computeSnapshots(edges: GraphEdge[]): DijkstraSnapshot[] {
  const dist: Record<string, number> = {
    S: 0,
    A: Infinity,
    B: Infinity,
    C: Infinity,
    D: Infinity,
    T: Infinity,
  };
  const prev: Record<string, string | null> = {
    S: null,
    A: null,
    B: null,
    C: null,
    D: null,
    T: null,
  };
  const settled: string[] = [];
  const settledSet = new Set<string>();
  const heap: Array<{ node: string; d: number }> = [{ node: "S", d: 0 }];
  const snapshots: DijkstraSnapshot[] = [
    {
      settled: [],
      current: null,
      dist: { ...dist },
      prev: { ...prev },
      heap: [{ node: "S", d: 0 }],
      note: "Init: dist[S] = 0; push (0, S) to min-heap.",
    },
  ];

  while (heap.length > 0) {
    heap.sort((a, b) => a.d - b.d || a.node.localeCompare(b.node));
    const top = heap.shift()!;
    if (top.d > (dist[top.node] ?? Infinity)) {
      snapshots.push({
        settled: [...settled],
        current: top.node,
        dist: { ...dist },
        prev: { ...prev },
        heap: heap.map((h) => ({
          ...h,
          stale: h.d > (dist[h.node] ?? Infinity),
        })),
        note: `Skip stale entry (${top.d}, ${top.node}) > dist[${top.node}]=${dist[top.node]}.`,
      });
      continue;
    }

    settledSet.add(top.node);
    settled.push(top.node);
    const relaxed: string[] = [];

    for (const e of edges) {
      if (e.from !== top.node || settledSet.has(e.to)) continue;
      const cand = top.d + e.weight;
      if (cand < (dist[e.to] ?? Infinity)) {
        dist[e.to] = cand;
        prev[e.to] = top.node;
        heap.push({ node: e.to, d: cand });
        relaxed.push(`${e.to}->${cand}`);
      }
    }

    snapshots.push({
      settled: [...settled],
      current: top.node,
      dist: { ...dist },
      prev: { ...prev },
      heap: [...heap]
        .sort((a, b) => a.d - b.d || a.node.localeCompare(b.node))
        .map((h) => ({
          ...h,
          stale: h.d > (dist[h.node] ?? Infinity),
        })),
      note:
        relaxed.length > 0
          ? `Settle ${top.node} (${top.d}); relax ${relaxed.join(", ")}.`
          : `Settle ${top.node} (${top.d}); no shorter neighbors.`,
    });
  }

  return snapshots;
}

function reconstructPath(prev: Record<string, string | null>, target: string): string[] {
  const path: string[] = [];
  let cur: string | null = target;
  let guard = 0;
  while (cur && guard < 12) {
    path.unshift(cur);
    cur = prev[cur] ?? null;
    guard += 1;
  }
  return path[0] === "S" ? path : [];
}

const WIDTH = 600;
const HEIGHT = 266;

export function DijkstraFrontierSim({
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
  const edgeWeight = Math.max(1, Math.min(12, Math.round(params.edgeWeight ?? 7)));
  const edges = makeEdges(edgeWeight);
  const snapshots = computeSnapshots(edges);
  const maxStep = Math.max(0, snapshots.length - 1);
  const step = Math.max(0, Math.min(maxStep, Math.round(params.step ?? maxStep)));
  const snap = snapshots[step] ?? snapshots[0]!;
  const finalSnap = snapshots[maxStep]!;
  const optimalPath = reconstructPath(finalSnap.prev, "T");
  const optimalEdgeSet = new Set<string>();
  for (let i = 0; i < optimalPath.length - 1; i += 1) {
    optimalEdgeSet.add(`${optimalPath[i]}->${optimalPath[i + 1]}`);
  }
  const settledSet = new Set(snap.settled);

  return (
    <SimulationFrame
      title="Dijkstra Priority-Queue Frontier"
      subtitle="Tune bottleneck edge A -> C to watch the shortest S -> T route flip"
      caption={caption}
      stepIndex={step}
      stepLabel="POP"
      onStepBack={() => setParam("step", Math.max(0, step - 1))}
      onStep={() => setParam("step", Math.min(maxStep, step + 1))}
      onReset={resetParams}
      controls={
        <ParameterBar
          experiment={{
            goal: "Find an optimal route from S to T that costs less than 8.",
            reached: finalSnap.dist.T! < 8,
            explanation: "The route through A and C costs 2 plus the adjustable edge plus 2. Moving the heap cursor changes which nodes you see settled, not the final route.",
          }}
          parameters={[
            {
              id: "edgeWeight",
              label: "Weight(A->C)",
              value: edgeWeight,
              min: 1,
              max: 12,
              step: 1,
              showSlider: true,
              onChange: (value) => {
                const nextSnaps = computeSnapshots(makeEdges(value));
                setParam("edgeWeight", value);
                if (step >= nextSnaps.length) {
                  setParam("step", nextSnaps.length - 1);
                }
              },
            },
            {
              id: "step",
              label: "Heap pop",
              value: step,
              min: 0,
              max: maxStep,
              step: 1,
              showSlider: true,
              onChange: (value) => setParam("step", value),
            },
          ]}
          readouts={[
            {
              label: "Optimal S->T",
              value: `${optimalPath.join("->")} (${finalSnap.dist.T})`,
              tone: "accent",
            },
            {
              label: "Settled",
              value: `${snap.settled.length} / ${NODES.length}`,
              tone: snap.settled.length === NODES.length ? "pass" : "default",
            },
          ]}
        />
      }
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`Dijkstra graph with edge A to C weight ${edgeWeight}, optimal path ${optimalPath.join(" to ")} cost ${finalSnap.dist.T}`}
      >
        <defs>
          <marker
            id="dijkstra-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--ink-muted)" />
          </marker>
          <marker
            id="dijkstra-arrow-active"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent-interactive)" />
          </marker>
        </defs>

        <rect
          x={12}
          y={10}
          width={WIDTH - 24}
          height={HEIGHT - 20}
          rx={6}
          fill="var(--surface-stage)"
          stroke="var(--border-hairline)"
        />

        {edges.map((edge) => {
          const from = NODE_POS[edge.from]!;
          const to = NODE_POS[edge.to]!;
          const dx = to.x - from.x;
          const dy = to.y - from.y;
          const len = Math.hypot(dx, dy) || 1;
          const ux = dx / len;
          const uy = dy / len;
          const x1 = from.x + ux * 24;
          const y1 = from.y + uy * 24;
          const x2 = to.x - ux * 26;
          const y2 = to.y - uy * 26;
          const mx = (x1 + x2) / 2 - uy * 12;
          const my = (y1 + y2) / 2 + ux * 12;
          const isOpt = optimalEdgeSet.has(`${edge.from}->${edge.to}`);

          return (
            <g key={`${edge.from}-${edge.to}`}>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={
                  isOpt
                    ? "var(--accent-interactive)"
                    : edge.tunable
                      ? "var(--provenance-conflict)"
                      : "var(--border-strong)"
                }
                strokeWidth={isOpt ? 2.4 : edge.tunable ? 1.8 : 1.3}
                strokeDasharray={edge.tunable && !isOpt ? "5 3" : undefined}
                markerEnd={
                  isOpt ? "url(#dijkstra-arrow-active)" : "url(#dijkstra-arrow)"
                }
              />
              <rect
                x={mx - 12}
                y={my - 9}
                width={24}
                height={18}
                rx={4}
                fill={edge.tunable ? "var(--provenance-bg)" : "var(--surface-canvas)"}
                stroke={
                  edge.tunable
                    ? "var(--provenance-conflict)"
                    : "var(--border-hairline)"
                }
              />
              <text
                x={mx}
                y={my + 4}
                textAnchor="middle"
                fill={
                  isOpt
                    ? "var(--accent-interactive)"
                    : edge.tunable
                      ? "var(--provenance-conflict)"
                      : "var(--ink-secondary)"
                }
                fontSize={11}
                fontWeight={600}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {edge.weight}
              </text>
            </g>
          );
        })}

        {NODES.map((node) => {
          const isSettled = settledSet.has(node.id);
          const isCurrent = snap.current === node.id;
          const d = snap.dist[node.id] ?? Infinity;
          const distLabel = Number.isFinite(d) ? String(d) : "inf";

          return (
            <g key={node.id}>
              <circle
                cx={node.x}
                cy={node.y}
                r={21}
                fill={
                  isCurrent
                    ? "var(--accent-interactive)"
                    : isSettled
                      ? "var(--accent-subtle)"
                      : "var(--surface-canvas)"
                }
                stroke={
                  isCurrent || isSettled
                    ? "var(--accent-interactive)"
                    : "var(--border-strong)"
                }
                strokeWidth={isCurrent ? 2.4 : 1.5}
              />
              <text
                x={node.x}
                y={node.y - 1}
                textAnchor="middle"
                fill={isCurrent ? "var(--surface-canvas)" : "var(--ink-primary)"}
                fontSize={12}
                fontWeight={700}
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {node.id}
              </text>
              <text
                x={node.x}
                y={node.y + 12}
                textAnchor="middle"
                fill={isCurrent ? "var(--surface-canvas)" : "var(--ink-secondary)"}
                fontSize={10}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {`d=${distLabel}`}
              </text>
            </g>
          );
        })}

        <line
          x1={24}
          y1={222}
          x2={WIDTH - 24}
          y2={222}
          stroke="var(--border-hairline)"
        />
        <text
          x={26}
          y={238}
          fill="var(--ink-primary)"
          fontSize={10.5}
          style={{
            fontFamily: "var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {snap.note}
        </text>
        <text
          x={26}
          y={252}
          fill="var(--ink-muted)"
          fontSize={9.5}
          style={{
            fontFamily: "var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {`MIN-HEAP: ${
            snap.heap.length > 0
              ? snap.heap
                  .slice(0, 6)
                  .map((h) => `(${h.d},${h.node}${h.stale ? " stale" : ""})`)
                  .join(" ")
              : "empty"
          }`}
        </text>
      </svg>
    </SimulationFrame>
  );
}
