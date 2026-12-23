import React, { useEffect, useMemo, useState } from "react";
import {
  DesignDrill,
  ExerciseSet,
  FaultSandbox,
  ParameterBar,
  ProvenancePopover,
  RetrievalGate,
  ScrubbableNumber,
  SimulationFrame,
  WorkedExampleStepper,
  type ExerciseSetProblem,
  type FaultAssertionResult,
  type ProvenanceCitation,
  type WorkedExampleStepData,
} from "@atelier/ui-primitives";
import type { FaultAssertionSpec } from "@atelier/schema";
import { evaluateExerciseAssertions } from "./course/sandboxRunner";
import { useDesignSystem } from "../design-system";
import {
  EditorialLayout,
  InstrumentLayout,
  SpatialLayout,
  type ShellNode,
} from "../layouts";

const CITATION_CONFLUENCE_OLD: ProvenanceCitation = {
  id: "cit-conf-2024",
  sourceType: "confluence",
  title: "Payments Gateway Retry Spec v2 (maxRetries: 6, fixed 500ms)",
  uri: "https://example.internal/wiki/spaces/PAY/pages/retry-spec-v2",
  timestamp: "2024-03-18T10:00:00Z",
  status: "superseded-by-newer",
  conflictNote: "Superseded after Nov 2026 retry storm incident (#inc-402).",
};

const CITATION_SLACK_OVERRIDE: ProvenanceCitation = {
  id: "cit-slack-402",
  sourceType: "slack",
  title: "Slack #inc-402 Postmortem: Cap retries at 3 with Full Jitter",
  uri: "https://example.internal/slack/archives/C04INC402",
  timestamp: "2026-11-04T19:42:00Z",
  status: "tribal-override",
  conflictNote:
    "Slack #inc-402 (2026-11) overrides the 2024 Confluence 6-retry limit: cap at <=3 attempts with full jitter to prevent synchronized thundering-herd recovery waves.",
};

const CITATION_GITHUB_PR: ProvenanceCitation = {
  id: "cit-gh-1892",
  sourceType: "github",
  title: "PR #1892: Enforce Little's Law queue shedding at 80% utilization",
  uri: "https://github.com/atelier-learn/payments-edge/pull/1892",
  timestamp: "2026-11-19T14:15:00Z",
  status: "authoritative",
};

const BROKEN_RETRY_JSON = `{
  "service": "payments-edge",
  "maxRetries": 6,
  "baseDelayMs": 40,
  "backoffFactor": 1,
  "jitter": "none"
}`;

function evaluateRetryPolicy(code: string): FaultAssertionResult[] {
  const start = performance.now();
  const elapsed = () => Math.max(0.1, Number((performance.now() - start).toFixed(1)));

  let parsed: Record<string, unknown>;
  try {
    const raw: unknown = JSON.parse(code);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("Root payload must be a JSON object.");
    }
    parsed = raw as Record<string, unknown>;
  } catch (err) {
    return [
      {
        id: "json-parse",
        label: "Valid JSON policy payload",
        passed: false,
        message: err instanceof Error ? err.message : "Failed to parse JSON.",
        durationMs: elapsed(),
      },
    ];
  }

  const maxRetries = typeof parsed.maxRetries === "number" ? parsed.maxRetries : NaN;
  const baseDelayMs = typeof parsed.baseDelayMs === "number" ? parsed.baseDelayMs : NaN;
  const backoffFactor =
    typeof parsed.backoffFactor === "number" ? parsed.backoffFactor : NaN;
  const jitter = parsed.jitter;

  return [
    {
      id: "json-parse",
      label: "Valid JSON policy payload",
      passed: true,
      message: "Policy document parsed cleanly.",
      durationMs: elapsed(),
    },
    {
      id: "retry-cap",
      label: "Retry amplification bounded (maxRetries <= 3)",
      passed: Number.isFinite(maxRetries) && maxRetries >= 1 && maxRetries <= 3,
      message:
        Number.isFinite(maxRetries) && maxRetries >= 1 && maxRetries <= 3
          ? `maxRetries=${maxRetries} complies with #inc-402 tribal override.`
          : `Expected 1 <= maxRetries <= 3, received ${String(parsed.maxRetries)}.`,
      durationMs: elapsed(),
    },
    {
      id: "exp-backoff",
      label: "Exponential backoff & sane base delay",
      passed:
        Number.isFinite(baseDelayMs) &&
        baseDelayMs >= 100 &&
        baseDelayMs <= 500 &&
        Number.isFinite(backoffFactor) &&
        backoffFactor >= 2,
      message:
        Number.isFinite(baseDelayMs) &&
        baseDelayMs >= 100 &&
        baseDelayMs <= 500 &&
        Number.isFinite(backoffFactor) &&
        backoffFactor >= 2
          ? `baseDelayMs=${baseDelayMs}ms with factor=${backoffFactor}x.`
          : `Require 100 <= baseDelayMs <= 500 and backoffFactor >= 2 (got ${String(parsed.baseDelayMs)}ms, ${String(parsed.backoffFactor)}x).`,
      durationMs: elapsed(),
    },
    {
      id: "jitter-enabled",
      label: "Desynchronization jitter enabled",
      passed: jitter === "full" || jitter === "equal",
      message:
        jitter === "full" || jitter === "equal"
          ? `jitter="${jitter}" breaks synchronized retry waves.`
          : `Expected jitter to be "full" or "equal", received ${JSON.stringify(jitter)}.`,
      durationMs: elapsed(),
    },
  ];
}

const WORKED_SLIDING_WINDOW_CODE = `function minSubarrayLen(target: number, nums: number[]): number {
  let left = 0;
  let sum = 0;
  let best = Infinity;
  for (let right = 0; right < nums.length; right++) {
    sum += nums[right];
    while (sum >= target) {
      best = Math.min(best, right - left + 1);
      sum -= nums[left++];
    }
  }
  return best === Infinity ? 0 : best;
}`;

const WORKED_SLIDING_WINDOW_STEPS: WorkedExampleStepData[] = [
  {
    title: "Expand right pointer until window reaches target",
    explanation:
      "Start with an empty window `[0, 0)` and advance `right` across `[2, 3, 1, 2, 4, 3]` with `target = 7`. At `right = 3`, the cumulative sum first crosses `7`.",
    highlightLines: [5, 6],
    annotations: { "6": "sum = 2 + 3 + 1 + 2 = 8" },
    stateRows: [
      { Pointer: "left", Value: "0", Window: "[2, 3, 1, 2]", Sum: "8", Best: "∞" },
      { Pointer: "right", Value: "3", Window: "len = 4", Sum: ">= 7", Best: "∞" },
    ],
    callout: "All values are positive, so expanding right monotonically increases sum.",
  },
  {
    title: "Shrink left pointer while invariant holds",
    explanation:
      "Record candidate length `4`, subtract `nums[0] = 2`, and increment `left` to `1`. Now `sum = 6 < 7`, so the inner `while` loop exits cleanly.",
    highlightLines: [7, 8, 9],
    annotations: { "8": "best = min(∞, 4) = 4", "9": "sum = 8 - 2 = 6" },
    stateRows: [
      { Pointer: "left", Value: "1", Window: "[3, 1, 2]", Sum: "6", Best: "4" },
      { Pointer: "right", Value: "3", Window: "len = 3", Sum: "< 7", Best: "4" },
    ],
  },
  {
    title: "Reach optimal 2-element window",
    explanation:
      "Advancing `right` to `5` pulls in `4` and `3`. Shrinking `left` up to `4` isolates `[4, 3]` with `sum = 7`, updating `best` to `2` in `O(n)` total pointer moves.",
    highlightLines: [8, 9, 12],
    annotations: { "8": "best = 2 ([4, 3])", "12": "returns 2" },
    stateRows: [
      { Pointer: "left", Value: "5", Window: "[3]", Sum: "3", Best: "2" },
      { Pointer: "right", Value: "5", Window: "best = [4, 3]", Sum: "done", Best: "2" },
    ],
    callout: "Each pointer advances at most n times -> strict O(n) amortized time.",
  },
];

const KS_EXERCISE_SPECS: Record<
  string,
  {
    problem: ExerciseSetProblem;
    visibleTests: FaultAssertionSpec[];
    hiddenTests: FaultAssertionSpec[];
  }
> = {
  "ts-clamp": {
    problem: {
      id: "ts-clamp",
      title: "Bounded Retry Delay",
      difficulty: "warmup",
      runtime: "typescript",
      prompt:
        "Implement `computeBackoff(attempt, baseMs, capMs)` returning `Math.min(capMs, baseMs * 2 ** attempt)` for non-negative integer attempts.",
      starterCode: `export function computeBackoff(attempt: number, baseMs: number, capMs: number): number {\n  // TODO: return exponential delay capped at capMs\n  return baseMs;\n}`,
      visibleTestCount: 2,
      hiddenTestCount: 1,
      complexityHint: "O(1) time · O(1) space",
      hintLadder: [
        "Multiply `baseMs` by `2 ** attempt` for exponential growth.",
        "Clamp the upper bound with `Math.min(capMs, ...)`.",
      ],
      referenceSolution: `export function computeBackoff(attempt: number, baseMs: number, capMs: number): number {\n  return Math.min(capMs, baseMs * 2 ** attempt);\n}`,
    },
    visibleTests: [
      {
        id: "exp-growth",
        label: "Doubles delay on each attempt",
        kind: "ts-eval",
        testCode: `assert(exports.computeBackoff(0, 100, 1000) === 100, "attempt 0 should be 100ms");\nassert(exports.computeBackoff(2, 100, 1000) === 400, "attempt 2 should be 400ms");`,
      },
      {
        id: "cap-enforced",
        label: "Caps delay at capMs",
        kind: "ts-eval",
        testCode: `assert(exports.computeBackoff(5, 100, 1000) === 1000, "attempt 5 should cap at 1000ms");`,
      },
    ],
    hiddenTests: [
      {
        id: "base-exceeds-cap",
        label: "Handles baseMs larger than capMs",
        kind: "ts-eval",
        testCode: `assert(exports.computeBackoff(0, 1500, 1000) === 1000, "attempt 0 must still obey capMs");`,
      },
    ],
  },
  "py-rrf": {
    problem: {
      id: "py-rrf",
      title: "Reciprocal Rank Fusion",
      difficulty: "core",
      runtime: "python-pyodide",
      prompt:
        "Implement `rrf_score(ranks, k=60)` in Python returning the sum of `1 / (k + r)` across a list of 1-based rank positions.",
      starterCode: `def rrf_score(ranks, k=60):\n    # TODO: sum 1 / (k + r) for r in ranks\n    return 0.0`,
      visibleTestCount: 1,
      hiddenTestCount: 1,
      complexityHint: "O(|ranks|) time · O(1) space",
      hintLadder: [
        "Use a generator expression: `sum(1.0 / (k + r) for r in ranks)`.",
      ],
      referenceSolution: `def rrf_score(ranks, k=60):\n    return sum(1.0 / (k + r) for r in ranks)`,
    },
    visibleTests: [
      {
        id: "py-rrf-basic",
        label: "Computes RRF score for ranks [1, 3]",
        kind: "py-eval",
        testCode: `got = rrf_score([1, 3], k=60)\nexpected = 1/61 + 1/63\nassert abs(got - expected) < 1e-9, f"expected {expected}, got {got}"`,
      },
    ],
    hiddenTests: [
      {
        id: "py-rrf-empty",
        label: "Returns 0.0 for empty ranks",
        kind: "py-eval",
        testCode: `assert rrf_score([]) == 0.0`,
      },
    ],
  },
};

function deterministicHash(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function KitchenSinkPage() {
  const { design } = useDesignSystem();
  const [activeNodeId, setActiveNodeId] = useState("backoff-wavefront");

  // Node 1 simulation state (synchronized inline prose ScrubbableNumbers + ParameterBar + SVG stage)
  const [baseDelayMs, setBaseDelayMs] = useState(200);
  const [maxRetries, setMaxRetries] = useState(3);
  const [jitterPct, setJitterPct] = useState(75);
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Node 4 simulation state (Little's Law latency & saturation curve)
  const [arrivalRate, setArrivalRate] = useState(140);
  const [serviceCapacity, setServiceCapacity] = useState(200);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % 24);
    }, 350);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  // Compute deterministic retry wavefront histogram across 24 time buckets (0..2400ms)
  const wavefront = useMemo(() => {
    const bucketCount = 24;
    const bucketMs = 100;
    const buckets = Array.from({ length: bucketCount }, () => 0);
    const clientCount = 24;

    for (let client = 0; client < clientCount; client++) {
      let t = 0;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        const b = Math.min(bucketCount - 1, Math.floor(t / bucketMs));
        buckets[b] = (buckets[b] ?? 0) + 1;
        const expDelay = baseDelayMs * 2 ** attempt;
        const jFrac = jitterPct / 100;
        const r = deterministicHash((client + 1) * 31 + (attempt + 1) * 17 + stepIndex * 7);
        const delay = expDelay * (1 - jFrac) + expDelay * jFrac * r;
        t += delay;
      }
    }

    const peak = Math.max(...buckets, 1);
    const amplification = Number(((maxRetries + 1) * (1 - (jitterPct / 100) * 0.42)).toFixed(2));
    return { buckets, peak, amplification, bucketMs };
  }, [baseDelayMs, maxRetries, jitterPct, stepIndex]);

  // Compute Little's Law M/M/1 queueing curve for Node 4
  const queueModel = useMemo(() => {
    const utilization = Math.min(0.98, arrivalRate / Math.max(1, serviceCapacity));
    const meanServiceMs = 1000 / Math.max(1, serviceCapacity);
    const p50LatencyMs = meanServiceMs / Math.max(0.02, 1 - utilization);
    const queueDepth = (utilization * utilization) / Math.max(0.02, 1 - utilization);

    const points: Array<{ rho: number; latency: number }> = [];
    for (let i = 1; i <= 19; i++) {
      const rho = i * 0.05;
      const lat = meanServiceMs / Math.max(0.03, 1 - rho);
      points.push({ rho, latency: Math.min(250, lat) });
    }
    return { utilization, p50LatencyMs, queueDepth, points };
  }, [arrivalRate, serviceCapacity]);

  const nodes: ShellNode[] = [
    {
      id: "backoff-wavefront",
      index: 1,
      code: "N-01",
      title: "Retry Amplification & Jitter Wavefronts",
      subtitle:
        "Dual-coded explorable model coupling inline scrubbable prose with a live token-driven SVG wavefront.",
      estimatedMinutes: 12,
      prerequisites: [],
      position: { x: 40, y: 120 },
      tags: ["explorable", "provenance", "tabular-nums"],
      narrative: (
        <>
          <p>
            When an upstream dependency stalls, naive clients re-issue requests in lockstep.
            With a base delay of{" "}
            <ScrubbableNumber
              label="Base delay"
              value={baseDelayMs}
              onChange={setBaseDelayMs}
              min={50}
              max={600}
              step={25}
              unit="ms"
            />
            , up to{" "}
            <ScrubbableNumber
              label="Max retries"
              value={maxRetries}
              onChange={setMaxRetries}
              min={0}
              max={6}
              step={1}
            />{" "}
            retry attempts, and{" "}
            <ScrubbableNumber
              label="Jitter ratio"
              value={jitterPct}
              onChange={setJitterPct}
              min={0}
              max={100}
              step={5}
              unit="%"
            />{" "}
            full jitter, the peak arrival burst flattens across time buckets rather than
            spiking on identical millisecond boundaries.
            <ProvenancePopover
              citation={CITATION_SLACK_OVERRIDE}
              supersedes={CITATION_CONFLUENCE_OLD}
              marker={1}
            />
          </p>
          <p>
            Drag any highlighted number horizontally—or focus it and press{" "}
            <code>ArrowUp</code> / <code>ArrowDown</code>—to observe the synchronized retry
            wavefront shift immediately. In Editorial Lab this citation floats in the right
            margin; in Instrument and Spatial modes it collapses into an inline monospace diff
            chip.
          </p>
        </>
      ),
      stage: (
        <SimulationFrame
          title="Retry Wavefront Arrival Histogram"
          subtitle="24 concurrent clients experiencing a transient 503 outage across 100ms time buckets"
          stepIndex={stepIndex}
          stepLabel="SEED"
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((prev) => !prev)}
          onStepBack={() => setStepIndex((prev) => Math.max(0, prev - 1))}
          onStep={() => setStepIndex((prev) => (prev + 1) % 24)}
          onReset={() => {
            setBaseDelayMs(200);
            setMaxRetries(3);
            setJitterPct(75);
            setStepIndex(0);
            setIsPlaying(false);
          }}
          caption="Dashed horizontal reference marks the 18 req/100ms safe recovery envelope. Notice how setting Jitter to 0% collapses traffic into tall, destructive spikes."
          controls={
            <ParameterBar
              parameters={[
                {
                  id: "base-delay",
                  label: "Base Delay",
                  value: baseDelayMs,
                  onChange: setBaseDelayMs,
                  min: 50,
                  max: 600,
                  step: 25,
                  unit: "ms",
                  showSlider: true,
                },
                {
                  id: "max-retries",
                  label: "Max Retries",
                  value: maxRetries,
                  onChange: setMaxRetries,
                  min: 0,
                  max: 6,
                  step: 1,
                },
                {
                  id: "jitter-pct",
                  label: "Jitter",
                  value: jitterPct,
                  onChange: setJitterPct,
                  min: 0,
                  max: 100,
                  step: 5,
                  unit: "%",
                  showSlider: true,
                },
              ]}
              readouts={[
                {
                  label: "Peak Bucket",
                  value: `${wavefront.peak} req`,
                  tone: wavefront.peak > 18 ? "fail" : "pass",
                },
                {
                  label: "Burst Factor",
                  value: `${wavefront.amplification}x`,
                  tone: wavefront.amplification > 3.2 ? "conflict" : "accent",
                },
              ]}
            />
          }
        >
          <svg
            viewBox="0 0 760 220"
            className="al-ks-svg"
            role="img"
            aria-label={`Retry arrival histogram with peak bucket of ${wavefront.peak} requests`}
          >
            {/* Calibration horizontal gridlines */}
            {[0, 10, 18, 28].map((tick) => {
              const y = 184 - (tick / 30) * 156;
              const isThreshold = tick === 18;
              return (
                <g key={tick}>
                  <line
                    x1={44}
                    x2={742}
                    y1={y}
                    y2={y}
                    stroke={
                      isThreshold
                        ? "var(--provenance-conflict)"
                        : "var(--border-hairline)"
                    }
                    strokeDasharray={isThreshold ? "5 4" : undefined}
                    strokeWidth={isThreshold ? 1.25 : 1}
                  />
                  <text
                    x={36}
                    y={y + 4}
                    textAnchor="end"
                    fill={
                      isThreshold
                        ? "var(--provenance-conflict)"
                        : "var(--ink-muted)"
                    }
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontSize: "10px",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Threshold annotation */}
            <text
              x={740}
              y={184 - (18 / 30) * 156 - 6}
              textAnchor="end"
              fill="var(--provenance-conflict)"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "10px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              SAFE ENVELOPE (18 req / 100ms)
            </text>

            {/* Arrival bars */}
            {wavefront.buckets.map((count, idx) => {
              const barW = 22;
              const gap = 7;
              const x = 50 + idx * (barW + gap);
              const clamped = Math.min(30, count);
              const h = (clamped / 30) * 156;
              const y = 184 - h;
              const overloaded = count > 18;
              return (
                <g key={idx}>
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(2, h)}
                    rx={2}
                    fill={
                      overloaded
                        ? "var(--status-fail)"
                        : "var(--accent-interactive)"
                    }
                    fillOpacity={overloaded ? 0.85 : 0.78}
                  />
                  {idx % 4 === 0 ? (
                    <text
                      x={x + barW / 2}
                      y={202}
                      textAnchor="middle"
                      fill="var(--ink-muted)"
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "10px",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {idx * wavefront.bucketMs}ms
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </SimulationFrame>
      ),
    },
    {
      id: "retrieval-gate-check",
      index: 2,
      code: "N-02",
      title: "Pre-Test & Interleaved Recall Gates",
      subtitle:
        "Make It Stick retrieval priming with misconception-targeted diagnostic feedback.",
      estimatedMinutes: 8,
      prerequisites: ["backoff-wavefront"],
      position: { x: 400, y: 40 },
      tags: ["make-it-stick", "retrieval-gate"],
      narrative: (
        <>
          <p>
            Before introducing a formal invariant, a low-stakes pre-test surfaces naive mental
            models and strengthens subsequent encoding. Try picking an incorrect option first
            to inspect the calibrated misconception diagnosis.
          </p>
          <RetrievalGate
            timing="pre-test"
            prompt="An upstream payment ledger recovers after a 400ms brownout while 2,000 clients use deterministic exponential backoff (base=200ms, factor=2, jitter=0%). What happens at t=600ms?"
            correctOptionId="opt-herd"
            options={[
              {
                id: "opt-smooth",
                label:
                  "Traffic drains smoothly because exponential growth doubles the spacing between attempts.",
                diagnosticFeedback:
                  "Exponential growth increases the gap between waves, but without jitter every client still computes the exact same wake-up timestamp—turning the gap into silence followed by a synchronous cliff.",
              },
              {
                id: "opt-herd",
                label:
                  "Clients align into synchronized retry spikes that can exceed the original failure load.",
                diagnosticFeedback:
                  "Correct. Deterministic backoff preserves phase alignment across callers that failed together. Adding Full Jitter uniformly spreads each retry across [0, base * 2^attempt], breaking phase lock.",
              },
              {
                id: "opt-drop",
                label:
                  "TCP congestion control automatically randomizes HTTP retry timers at the application layer.",
                diagnosticFeedback:
                  "TCP congestion control paces segments within a connection, not application-level HTTP retry schedulers opening fresh requests after a 503 response.",
              },
            ]}
          />
        </>
      ),
      stage: (
        <RetrievalGate
          timing="interleaved-check"
          prompt="Interleaved Check: Why did #inc-402 mandate BOTH capping maxRetries <= 3 AND enabling full jitter?"
          correctOptionId="opt-both"
          options={[
            {
              id: "opt-jitter-only",
              label:
                "Jitter alone bounds total work, so maxRetries only affects tail latency.",
              diagnosticFeedback:
                "Jitter spreads arrival times, but it does not reduce total retry volume. During a prolonged outage, 6 retries still multiply total load by 7x.",
            },
            {
              id: "opt-both",
              label:
                "maxRetries bounds total work amplification while full jitter bounds instantaneous peak arrival rate.",
              diagnosticFeedback:
                "Exact invariant: retry cap controls aggregate request volume (area under the curve), whereas jitter controls peak concurrency (height of the spike).",
            },
          ]}
        />
      ),
    },
    {
      id: "fault-injection-sandbox",
      index: 3,
      code: "N-03",
      title: "Fault-Injection Retry Policy Sandbox",
      subtitle:
        "Deliberate practice drill with a 3-rung hint ladder (Symptom -> Invariant -> Fix) and live assertion runner.",
      estimatedMinutes: 15,
      prerequisites: ["backoff-wavefront"],
      position: { x: 400, y: 240 },
      tags: ["deliberate-practice", "fault-sandbox"],
      narrative: (
        <>
          <p>
            The configuration in the sandbox was copied verbatim from the stale 2024
            Confluence spec. Run assertions immediately to observe all three violated
            invariants, step through the 3-rung hint ladder if needed, and patch the JSON
            payload until all 4 assertions pass.
          </p>
          <p>
            Tip: Press <code>⌘Enter</code> / <code>Ctrl+Enter</code> inside the editor to
            execute assertions without leaving the keyboard.
          </p>
        </>
      ),
      stage: (
        <FaultSandbox
          runtime="json-payload"
          scenarioTitle="Patch payments-edge retry policy for #inc-402 compliance"
          brokenCode={BROKEN_RETRY_JSON}
          hintLadder={[
            "Symptom: 3 assertions fail—retries amplify load 7x, backoffFactor=1 never backs off, and jitter is disabled.",
            "Invariant: Bound maxRetries between 1 and 3, use baseDelayMs in [100, 500] with backoffFactor >= 2, and set jitter to \"full\" or \"equal\".",
            "Fix: Set \"maxRetries\": 3, \"baseDelayMs\": 200, \"backoffFactor\": 2, and \"jitter\": \"full\".",
          ]}
          assertionsDescription="Assertions verify JSON validity, retry amplification cap (<=3), exponential backoff (baseDelayMs 100..500, factor >=2), and desynchronization jitter."
          runAssertions={evaluateRetryPolicy}
        />
      ),
    },
    {
      id: "littles-law-synthesis",
      index: 4,
      code: "N-04",
      title: "Queue Saturation & Little's Law Envelope",
      subtitle:
        "Synthesizing arrival rate and service capacity to identify the 80% utilization knee.",
      estimatedMinutes: 10,
      prerequisites: ["retrieval-gate-check", "fault-injection-sandbox"],
      position: { x: 760, y: 140 },
      tags: ["bloom-2sigma", "synthesis"],
      narrative: (
        <>
          <p>
            Once retries are bounded, steady-state queue depth obeys Little&apos;s Law. At an
            arrival rate of{" "}
            <ScrubbableNumber
              label="Arrival rate"
              value={arrivalRate}
              onChange={setArrivalRate}
              min={20}
              max={195}
              step={5}
              unit="rps"
            />{" "}
            against service capacity{" "}
            <ScrubbableNumber
              label="Service capacity"
              value={serviceCapacity}
              onChange={setServiceCapacity}
              min={100}
              max={300}
              step={10}
              unit="rps"
            />
            , utilization sits at{" "}
            <strong className="al-tabular">
              {(queueModel.utilization * 100).toFixed(1)}%
            </strong>
            . Past the 80% knee, queueing latency rises asymptotically.
            <ProvenancePopover citation={CITATION_GITHUB_PR} marker={2} />
          </p>
        </>
      ),
      stage: (
        <SimulationFrame
          title="M/M/1 Queue Latency Curve"
          subtitle="Mean response time vs. utilization ρ = λ / μ"
          onReset={() => {
            setArrivalRate(140);
            setServiceCapacity(200);
          }}
          controls={
            <ParameterBar
              parameters={[
                {
                  id: "arrival-rate",
                  label: "Arrival λ",
                  value: arrivalRate,
                  onChange: setArrivalRate,
                  min: 20,
                  max: 195,
                  step: 5,
                  unit: "rps",
                  showSlider: true,
                },
                {
                  id: "service-cap",
                  label: "Capacity μ",
                  value: serviceCapacity,
                  onChange: setServiceCapacity,
                  min: 100,
                  max: 300,
                  step: 10,
                  unit: "rps",
                  showSlider: true,
                },
              ]}
              readouts={[
                {
                  label: "Utilization ρ",
                  value: `${(queueModel.utilization * 100).toFixed(1)}%`,
                  tone: queueModel.utilization >= 0.8 ? "fail" : "pass",
                },
                {
                  label: "Mean Latency",
                  value: `${queueModel.p50LatencyMs.toFixed(1)} ms`,
                  tone: queueModel.p50LatencyMs > 30 ? "conflict" : "accent",
                },
                {
                  label: "Queue Depth",
                  value: queueModel.queueDepth.toFixed(2),
                },
              ]}
            />
          }
        >
          <svg
            viewBox="0 0 760 200"
            className="al-ks-svg"
            role="img"
            aria-label={`Queue latency curve at ${(queueModel.utilization * 100).toFixed(1)}% utilization`}
          >
            {/* 80% shedding threshold vertical band */}
            <rect
              x={54 + 0.8 * 680}
              y={18}
              width={0.2 * 680}
              height={150}
              fill="var(--provenance-bg)"
            />
            <line
              x1={54 + 0.8 * 680}
              x2={54 + 0.8 * 680}
              y1={18}
              y2={168}
              stroke="var(--provenance-conflict)"
              strokeDasharray="4 4"
            />
            <text
              x={54 + 0.8 * 680 + 6}
              y={32}
              fill="var(--provenance-conflict)"
              style={{
                fontFamily: "var(--font-mono)",
                fontSize: "10px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              SHED ZONE (&gt;= 80%)
            </text>

            {/* Axes */}
            <line x1={54} x2={734} y1={168} y2={168} stroke="var(--border-strong)" />
            <line x1={54} x2={54} y1={18} y2={168} stroke="var(--border-strong)" />

            {/* Latency curve */}
            <path
              d={queueModel.points
                .map((pt, i) => {
                  const x = 54 + pt.rho * 680;
                  const y = 168 - (Math.min(180, pt.latency) / 180) * 144;
                  return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(" ")}
              fill="none"
              stroke="var(--accent-interactive)"
              strokeWidth={2.25}
            />

            {/* Operating point marker */}
            {(() => {
              const ox = 54 + queueModel.utilization * 680;
              const oy =
                168 - (Math.min(180, queueModel.p50LatencyMs) / 180) * 144;
              return (
                <g>
                  <line
                    x1={ox}
                    x2={ox}
                    y1={oy}
                    y2={168}
                    stroke="var(--ink-muted)"
                    strokeDasharray="3 3"
                  />
                  <circle
                    cx={ox}
                    cy={oy}
                    r={5.5}
                    fill={
                      queueModel.utilization >= 0.8
                        ? "var(--status-fail)"
                        : "var(--accent-interactive)"
                    }
                    stroke="var(--surface-canvas)"
                    strokeWidth={2}
                  />
                </g>
              );
            })()}

            {[0, 0.2, 0.4, 0.6, 0.8, 1].map((rho) => (
              <text
                key={rho}
                x={54 + rho * 680}
                y={186}
                textAnchor="middle"
                fill="var(--ink-muted)"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontSize: "10px",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {Math.round(rho * 100)}%
              </text>
            ))}
          </svg>
        </SimulationFrame>
      ),
    },
    {
      id: "book-primitives-lab",
      index: 5,
      code: "N-05",
      title: "Book Primitives: Worked Example, Practice Bank & Design Drill",
      subtitle:
        "Phase B unified primitives supporting DSA traces, TypeScript/Python drills, and RAG capacity math.",
      estimatedMinutes: 15,
      prerequisites: ["littles-law-synthesis"],
      position: { x: 1020, y: 140 },
      tags: ["explorable", "deliberate-practice"],
      narrative: (
        <p>
          Interactive Books pair step-by-step code &amp; state traces with graduated
          visible/hidden test banks and back-of-the-envelope capacity estimators.
        </p>
      ),
      stage: (
        <>
          <WorkedExampleStepper
            title="Two-Pointer Sliding Window Trace"
            language="typescript"
            code={WORKED_SLIDING_WINDOW_CODE}
            steps={WORKED_SLIDING_WINDOW_STEPS}
          />
          <ExerciseSet
            title="Backoff & Hybrid Retrieval Practice Bank"
            exercises={Object.values(KS_EXERCISE_SPECS).map((s) => s.problem)}
            runExercise={(id, code) => {
              const entry = KS_EXERCISE_SPECS[id];
              if (!entry) return Promise.resolve({ visible: [], hidden: [] });
              return evaluateExerciseAssertions(
                entry.problem.runtime,
                code,
                entry.problem.starterCode,
                entry.visibleTests,
                entry.hiddenTests,
              );
            }}
          />
          <DesignDrill
            title="Production RAG Vector Index Sizing"
            scenario="Size an in-memory HNSW vector index serving 10M document chunks with a 64 GB RAM budget per shard and < 25 ms p99 retrieval."
            estimator={{
              inputs: [
                {
                  id: "chunks_m",
                  label: "Chunks (millions)",
                  default: 10,
                  min: 1,
                  max: 50,
                  step: 1,
                  unit: "M",
                },
                {
                  id: "dim",
                  label: "Embedding dim",
                  default: 1024,
                  min: 256,
                  max: 3072,
                  step: 128,
                },
                {
                  id: "bytes_per_val",
                  label: "Bytes / dim",
                  default: 2,
                  min: 1,
                  max: 4,
                  step: 1,
                  unit: "B",
                },
                {
                  id: "overhead",
                  label: "HNSW graph factor",
                  default: 1.5,
                  min: 1.1,
                  max: 2.5,
                  step: 0.1,
                  unit: "x",
                  precision: 1,
                },
              ],
              formulas: [
                {
                  id: "raw_gb",
                  label: "Raw Vector Footprint",
                  expression: "(chunks_m * 1e6 * dim * bytes_per_val) / (1024^3)",
                  unit: "GB",
                  precision: 1,
                },
                {
                  id: "index_ram_gb",
                  label: "Total HNSW RAM",
                  expression: "raw_gb * overhead",
                  unit: "GB",
                  precision: 1,
                  minExpected: 8,
                  maxExpected: 64,
                  note: "Must fit inside a single 64 GB memory-optimized node.",
                },
              ],
            }}
            decisionCards={[
              {
                id: "quantization-choice",
                prompt:
                  "Which storage strategy keeps p99 latency under 25 ms while fitting inside 64 GB RAM?",
                options: [
                  {
                    id: "fp16-hnsw",
                    label: "FP16 HNSW + Scalar Rescoring",
                    tradeOffs:
                      "Halves RAM vs FP32 with negligible (<0.5%) recall@10 loss.",
                    failureModes:
                      "Graph build stalls if efConstruction is too high during bulk backfill.",
                    latencyImpact: "8–15 ms p99",
                    costImpact: "1× 64 GB node (~$0.45/hr)",
                    recommended: true,
                    rationale:
                      "At 10M × 1024d FP16, total HNSW memory stays around ~28.6 GB — well inside one node with headroom for OS page cache.",
                  },
                  {
                    id: "fp32-flat",
                    label: "Unquantized FP32 Brute-Force Scan",
                    tradeOffs:
                      "Exact recall (100%) and zero index build cost, but O(N) scan latency.",
                    failureModes:
                      "CPU saturation and >200 ms tail latency once corpus passes 1M chunks.",
                    latencyImpact: "180–450 ms p99",
                    costImpact: "2× memory nodes (~$0.90/hr)",
                    recommended: false,
                  },
                ],
              },
            ]}
          />
        </>
      ),
    },
  ];

  const shellProps = {
    courseTitle: "Adaptive Retry Backoff & Queue Stability",
    courseSubtitle:
      "Kitchen Sink — All 6 @atelier/ui-primitives live across Editorial Lab, Precision Instrument, and Spatial Studio.",
    timeBudgetLabel: "45 MIN BUDGET",
    nodes,
    activeNodeId,
    onSelectNode: setActiveNodeId,
  };

  if (design === "instrument") {
    return <InstrumentLayout {...shellProps} />;
  }
  if (design === "spatial") {
    return <SpatialLayout {...shellProps} />;
  }
  return <EditorialLayout {...shellProps} />;
}
