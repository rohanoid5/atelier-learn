import React, { useMemo } from "react";
import {
  ProvenancePopover,
  ScrubbableNumber,
  SimulationFrame,
  type ProvenanceCitation,
} from "@atelier/ui-primitives";
import type { DesignStudio, LearningMode } from "@atelier/schema";
import { MODE_META, rankModes, type ModeWeights } from "../../intake/modes";
import { STUDIO_META } from "../../intake/studios";

export interface PreviewState {
  topic: string;
  weights: ModeWeights;
  baseDelayMs: number;
  maxRetries: number;
}

const SAMPLE_OVERRIDE: ProvenanceCitation = {
  id: "sample-slack-override",
  sourceType: "slack",
  title: "#inc-402 postmortem thread: cap retries at 3 with full jitter",
  timestamp: "2026-11-04T19:42:00Z",
  status: "tribal-override",
  conflictNote:
    "Sample conflict: a 2026 Slack postmortem overrides a 2024 Confluence spec. Your compiled course will cite your own sources.",
};

const SAMPLE_SUPERSEDED: ProvenanceCitation = {
  id: "sample-confluence-spec",
  sourceType: "confluence",
  title: "Retry Spec v2 (maxRetries: 6)",
  timestamp: "2024-03-18T10:00:00Z",
  status: "superseded-by-newer",
};

const BLOCK_LABEL: Record<LearningMode, string> = {
  "active-recall": "Pre-test gate",
  explorable: "Scrubbable simulation",
  "real-world-practice": "Direct-transfer drill",
  "deliberate-practice": "Fault sandbox",
  "teach-back": "Teach-back challenge",
  "skip-what-you-know": "Calibration skip",
};

const PLOT = { w: 320, h: 132, padL: 40, padR: 8, padT: 10, padB: 22 };
const MAX_ATTEMPTS = 8;

/** Log₂ y-axis: each doubling is one equal step, so capped early attempts stay legible. */
export function BackoffPlot({ baseDelayMs, maxRetries }: { baseDelayMs: number; maxRetries: number }) {
  const innerW = PLOT.w - PLOT.padL - PLOT.padR;
  const innerH = PLOT.h - PLOT.padT - PLOT.padB;
  const slot = innerW / MAX_ATTEMPTS;
  const barW = slot * 0.62;
  const heightFor = (attempt: number) => ((attempt + 1) / MAX_ATTEMPTS) * innerH;
  const tickAttempts = [0, 3, MAX_ATTEMPTS - 1];

  return (
    <svg
      className="al-intake-plot"
      viewBox={`0 0 ${PLOT.w} ${PLOT.h}`}
      role="img"
      aria-label={`Exponential backoff: ${maxRetries} retries starting at ${baseDelayMs} milliseconds`}
    >
      {tickAttempts.map((a) => {
        const y = PLOT.padT + innerH - heightFor(a);
        return (
          <g key={a}>
            <line className="al-intake-plot__grid" x1={PLOT.padL} x2={PLOT.w - PLOT.padR} y1={y} y2={y} />
            <text className="al-intake-plot__axis" x={PLOT.padL - 6} y={y + 3} textAnchor="end">
              {(baseDelayMs * 2 ** a).toLocaleString()}
            </text>
          </g>
        );
      })}
      {Array.from({ length: MAX_ATTEMPTS }, (_, i) => {
        const h = heightFor(i);
        const x = PLOT.padL + i * slot + (slot - barW) / 2;
        return (
          <g key={i}>
            <rect
              className="al-intake-plot__bar"
              data-active={i < maxRetries ? "true" : "false"}
              x={x}
              y={PLOT.padT + innerH - h}
              width={barW}
              height={Math.max(h, 1)}
            />
            <text className="al-intake-plot__axis" x={x + barW / 2} y={PLOT.h - 6} textAnchor="middle">
              {i + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function totalBackoffMs(baseDelayMs: number, maxRetries: number) {
  return baseDelayMs * (2 ** maxRetries - 1);
}

export interface SampleLessonCardProps {
  studio: DesignStudio;
  state: PreviewState;
  onChange: (patch: Partial<PreviewState>) => void;
  locked: boolean;
  onLock?: () => void;
}

export function SampleLessonCard({ studio, state, onChange, locked, onLock }: SampleLessonCardProps) {
  const ranked = useMemo(() => rankModes(state.weights), [state.weights]);
  const sequence = ranked.filter((m) => state.weights[m] > 0).slice(0, 4);
  const showPretest = state.weights["active-recall"] >= 15;
  const totalWaitMs = totalBackoffMs(state.baseDelayMs, state.maxRetries);
  const topic = state.topic.trim() || "Your topic";

  return (
    <article className="al-intake-sample" data-studio={studio} aria-label={`${STUDIO_META[studio].label} sample lesson`}>
      <header className="al-intake-sample__head">
        <span className="al-intake-sample__kicker">
          Sample node · {STUDIO_META[studio].label}
        </span>
        <h3 className="al-intake-sample__title">{topic}: retries under load</h3>
      </header>

      {showPretest ? (
        <p className="al-intake-sample__pretest">
          <span className="al-intake-sample__tag">Pre-test</span>
          Before reading: does doubling the delay on every retry make an outage shorter or longer?
        </p>
      ) : null}

      <p className="al-intake-sample__prose">
        With a base delay of{" "}
        <ScrubbableNumber
          label="Base delay"
          value={state.baseDelayMs}
          onChange={(v) => onChange({ baseDelayMs: v })}
          min={20}
          max={400}
          step={10}
          unit="ms"
        />{" "}
        and{" "}
        <ScrubbableNumber
          label="Max retries"
          value={state.maxRetries}
          onChange={(v) => onChange({ maxRetries: v })}
          min={1}
          max={MAX_ATTEMPTS}
          step={1}
        />{" "}
        retries, a failing client waits{" "}
        <strong className="al-intake-sample__readout">{totalWaitMs.toLocaleString()} ms</strong> before giving
        up. The current team guidance caps retries at 3
        <ProvenancePopover citation={SAMPLE_OVERRIDE} supersedes={SAMPLE_SUPERSEDED} marker={1} />.
      </p>

      <SimulationFrame
        breakout={false}
        title="Backoff schedule"
        subtitle="delay per attempt (ms, log₂ scale)"
        readout={
          <span className="al-intake-sample__readout">
            {state.maxRetries} × · {totalWaitMs.toLocaleString()} ms
          </span>
        }
        onReset={() => onChange({ baseDelayMs: 100, maxRetries: 3 })}
      >
        <BackoffPlot baseDelayMs={state.baseDelayMs} maxRetries={state.maxRetries} />
      </SimulationFrame>

      <footer className="al-intake-sample__foot">
        <ol className="al-intake-sample__sequence" aria-label="Block sequence from your mode mix">
          {sequence.map((m) => (
            <li key={m} title={MODE_META[m].mechanic}>
              <span>{BLOCK_LABEL[m]}</span>
              <span className="al-intake-sample__pct">{state.weights[m]}%</span>
            </li>
          ))}
        </ol>
        {onLock ? (
          <button
            type="button"
            className="al-intake-btn"
            data-variant={locked ? "primary" : "secondary"}
            aria-pressed={locked}
            onClick={onLock}
          >
            {locked ? `Locked: ${STUDIO_META[studio].label}` : `Lock in ${STUDIO_META[studio].label}`}
          </button>
        ) : null}
      </footer>
    </article>
  );
}
