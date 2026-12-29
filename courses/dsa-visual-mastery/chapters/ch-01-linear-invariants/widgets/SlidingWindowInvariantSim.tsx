import React from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";

const SERIES = [3, 1, 4, 2, 5, 1, 1, 3, 2, 4];

interface WindowFrame {
  left: number;
  right: number;
  sum: number;
  bestLen: number;
  bestLeft: number;
  bestRight: number;
  action: "expand" | "shrink";
  pointerMoves: number;
}

function buildTrace(budget: number): WindowFrame[] {
  const frames: WindowFrame[] = [];
  let left = 0;
  let sum = 0;
  let bestLen = 0;
  let bestLeft = 0;
  let bestRight = -1;
  let moves = 0;

  for (let right = 0; right < SERIES.length; right += 1) {
    sum += SERIES[right]!;
    moves += 1;
    if (sum <= budget && right - left + 1 > bestLen) {
      bestLen = right - left + 1;
      bestLeft = left;
      bestRight = right;
    }
    frames.push({
      left,
      right,
      sum,
      bestLen,
      bestLeft,
      bestRight,
      action: "expand",
      pointerMoves: moves,
    });

    while (sum > budget && left <= right) {
      sum -= SERIES[left]!;
      left += 1;
      moves += 1;
      if (sum <= budget && right - left + 1 > bestLen) {
        bestLen = right - left + 1;
        bestLeft = left;
        bestRight = right;
      }
      frames.push({
        left,
        right,
        sum,
        bestLen,
        bestLeft,
        bestRight,
        action: "shrink",
        pointerMoves: moves,
      });
    }
  }
  return frames;
}

const WIDTH = 620;
const HEIGHT = 236;
const CELL_W = 50;
const CELL_GAP = 6;
const START_X = 33;
const BAR_BASE_Y = 148;
const MAX_VAL = 5;

export function SlidingWindowInvariantSim({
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
  const budget = Math.max(3, Math.min(14, Math.round(params.budget ?? 8)));
  const trace = buildTrace(budget);
  const maxStep = Math.max(0, trace.length - 1);
  const step = Math.max(0, Math.min(maxStep, Math.round(params.step ?? 4)));
  const frame = trace[step] ?? trace[0]!;
  const isViolated = frame.sum > budget;
  const activeLen = frame.left <= frame.right ? frame.right - frame.left + 1 : 0;
  const bruteForceOps = (SERIES.length * (SERIES.length + 1)) / 2;

  const winX =
    frame.left <= frame.right
      ? START_X + frame.left * (CELL_W + CELL_GAP) - 4
      : START_X + frame.right * (CELL_W + CELL_GAP);
  const winW =
    frame.left <= frame.right
      ? activeLen * CELL_W + (activeLen - 1) * CELL_GAP + 8
      : 0;

  return (
    <SimulationFrame
      title="Variable Sliding Window Invariant"
      subtitle="Expand R right, then shrink L until sum <= budget"
      caption={caption}
      stepIndex={step}
      stepLabel="MOVE"
      onStepBack={() => setParam("step", Math.max(0, step - 1))}
      onStep={() => setParam("step", Math.min(maxStep, step + 1))}
      onReset={resetParams}
      controls={
        <ParameterBar
          experiment={{
            goal: "Find a valid window of at least five cells. Change the budget and step through the trace.",
            reached: activeLen >= 5 && !isViolated,
            explanation: "Expanding adds a positive value. Shrinking removes one, so it can only reduce the sum. A larger budget lets more cells stay in the window before it has to shrink.",
          }}
          parameters={[
            {
              id: "budget",
              label: "Budget",
              value: budget,
              min: 3,
              max: 14,
              step: 1,
              showSlider: true,
              onChange: (value) => {
                const nextTrace = buildTrace(value);
                setParam("budget", value);
                if (step >= nextTrace.length) {
                  setParam("step", nextTrace.length - 1);
                }
              },
            },
            {
              id: "step",
              label: "Trace move",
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
              label: "Window sum",
              value: `${frame.sum} / ${budget}`,
              tone: isViolated ? "fail" : "pass",
            },
            {
              label: "Best length",
              value: `${frame.bestLen} cells`,
              tone: "accent",
            },
            {
              label: "Pointer moves",
              value: `${frame.pointerMoves} vs ${bruteForceOps} O(n^2)`,
            },
          ]}
        />
      }
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`Sliding window trace at move ${step} with budget ${budget}, sum ${frame.sum}, best length ${frame.bestLen}`}
      >
        <rect
          x={14}
          y={12}
          width={WIDTH - 28}
          height={HEIGHT - 24}
          rx={6}
          fill="var(--surface-stage)"
          stroke="var(--border-hairline)"
        />

        <text
          x={33}
          y={34}
          fill="var(--ink-muted)"
          fontSize={10}
          style={{
            fontFamily: "var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
            letterSpacing: "0.06em",
          }}
        >
          {`ACTION: ${frame.action.toUpperCase()}  |  INVARIANT: ${
            isViolated ? "VIOLATED (SHRINK L)" : "VALID (sum <= budget)"
          }`}
        </text>

        {winW > 0 ? (
          <rect
            x={winX}
            y={48}
            width={winW}
            height={118}
            rx={5}
            fill={isViolated ? "var(--provenance-bg)" : "var(--accent-subtle)"}
            stroke={
              isViolated ? "var(--status-fail)" : "var(--accent-interactive)"
            }
            strokeWidth={1.6}
            strokeDasharray={isViolated ? "5 3" : undefined}
          />
        ) : null}

        {SERIES.map((val, idx) => {
          const x = START_X + idx * (CELL_W + CELL_GAP);
          const barH = Math.round((val / MAX_VAL) * 76);
          const inWindow = idx >= frame.left && idx <= frame.right;
          const inBest =
            frame.bestRight >= frame.bestLeft &&
            idx >= frame.bestLeft &&
            idx <= frame.bestRight;

          return (
            <g key={idx}>
              <rect
                x={x + 6}
                y={BAR_BASE_Y - barH}
                width={CELL_W - 12}
                height={barH}
                rx={3}
                fill={
                  inWindow
                    ? isViolated
                      ? "var(--status-fail)"
                      : "var(--accent-interactive)"
                    : "var(--border-strong)"
                }
                opacity={inWindow ? 0.9 : 0.45}
              />
              <text
                x={x + CELL_W / 2}
                y={BAR_BASE_Y - barH - 6}
                textAnchor="middle"
                fill={inWindow ? "var(--ink-primary)" : "var(--ink-secondary)"}
                fontSize={12}
                fontWeight={600}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {val}
              </text>
              <text
                x={x + CELL_W / 2}
                y={BAR_BASE_Y + 15}
                textAnchor="middle"
                fill="var(--ink-muted)"
                fontSize={10}
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                [{idx}]
              </text>
              {inBest ? (
                <line
                  x1={x + 4}
                  y1={174}
                  x2={x + CELL_W - 4}
                  y2={174}
                  stroke="var(--status-pass)"
                  strokeWidth={2.5}
                />
              ) : null}
            </g>
          );
        })}

        {frame.left < SERIES.length ? (
          <g>
            <text
              x={START_X + frame.left * (CELL_W + CELL_GAP) + CELL_W / 2}
              y={196}
              textAnchor="middle"
              fill="var(--accent-interactive)"
              fontSize={11}
              fontWeight={700}
              style={{
                fontFamily: "var(--font-mono)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {frame.left === frame.right ? "L,R" : `L=${frame.left}`}
            </text>
          </g>
        ) : null}

        {frame.right !== frame.left ? (
          <text
            x={START_X + frame.right * (CELL_W + CELL_GAP) + CELL_W / 2}
            y={196}
            textAnchor="middle"
            fill="var(--ink-primary)"
            fontSize={11}
            fontWeight={700}
            style={{
              fontFamily: "var(--font-mono)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {`R=${frame.right}`}
          </text>
        ) : null}

        <text
          x={33}
          y={214}
          fill="var(--status-pass)"
          fontSize={10}
          style={{
            fontFamily: "var(--font-mono)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {frame.bestLen > 0
            ? `Green underline: best valid subarray [${frame.bestLeft}..${frame.bestRight}] (len ${frame.bestLen})`
            : "No valid subarray yet at this step"}
        </text>
      </svg>
    </SimulationFrame>
  );
}
