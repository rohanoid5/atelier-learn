import React from "react";
import { ParameterBar, SimulationFrame } from "@atelier/ui-primitives";

const WIDTH = 560;
const HEIGHT = 220;
const PAD = 32;
const MAX_TF = 12;

export function TermSaturationCurve({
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
  const k1 = params.k1 ?? 1.2;
  const ceiling = k1 + 1;
  const score = (tf: number) => (tf * (k1 + 1)) / (tf + k1);
  const x = (tf: number) => PAD + (tf / MAX_TF) * (WIDTH - PAD * 2);
  const y = (value: number) => HEIGHT - PAD - (value / 4) * (HEIGHT - PAD * 2);
  const path = Array.from({ length: MAX_TF * 4 + 1 }, (_, i) => {
    const tf = i / 4;
    return `${i === 0 ? "M" : "L"} ${x(tf).toFixed(1)} ${y(score(tf)).toFixed(1)}`;
  }).join(" ");

  return (
    <SimulationFrame
      title="Term saturation"
      caption={caption}
      onReset={resetParams}
      controls={
        <ParameterBar
          parameters={[
            {
              id: "k1",
              label: "k1",
              value: k1,
              min: 0.1,
              max: 3,
              step: 0.1,
              precision: 1,
              showSlider: true,
              onChange: (value) => setParam("k1", value),
            },
          ]}
          readouts={[
            { label: "Score at tf 2", value: score(2).toFixed(2), tone: "accent" },
            { label: "Score at tf 10", value: score(10).toFixed(2) },
            { label: "Ceiling", value: ceiling.toFixed(2) },
          ]}
        />
      }
    >
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        role="img"
        aria-label={`BM25 term frequency curve for k1 ${k1.toFixed(1)}`}
      >
        <line x1={PAD} y1={y(0)} x2={WIDTH - PAD} y2={y(0)} stroke="var(--border-strong)" />
        <line
          x1={PAD}
          y1={y(ceiling)}
          x2={WIDTH - PAD}
          y2={y(ceiling)}
          stroke="var(--border-strong)"
          strokeDasharray="4 4"
        />
        <path d={path} fill="none" stroke="var(--accent-interactive)" strokeWidth={2} />
      </svg>
    </SimulationFrame>
  );
}
