import React, { useEffect, useMemo, useState } from "react";
import {
  ParameterBar,
  SimulationFrame,
  type ParameterItem,
} from "@atelier/ui-primitives";

export interface TokenBucketVsSlidingLogSimProps {
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  initialParams: Record<string, number>;
  caption: string;
}

interface TickResult {
  tick: number;
  timeSec: number;
  arrivals: number;
  tbAdmitted: number;
  tbRejected: number;
  tbTokensAfter: number;
  slAdmitted: number;
  slRejected: number;
  slWindowCount: number;
  slZsetBytes: number;
}

const TOTAL_TICKS = 24;
const DT_SEC = 0.5;
const BYTES_PER_ZSET_MEMBER = 72;
const TOKEN_BUCKET_HASH_BYTES = 128;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function buildArrivalSchedule(refillRate: number, spikeIntensity: number): number[] {
  const basePerTick = Math.max(1, Math.round(refillRate * DT_SEC * 0.65));
  const spikePerTick = Math.max(1, Math.round(spikeIntensity * DT_SEC));

  return Array.from({ length: TOTAL_TICKS }, (_, tick) => {
    // Synchronized burst wave around t = 2.5s..4.5s (ticks 5..8)
    if (tick >= 5 && tick <= 8) {
      return spikePerTick;
    }
    // Second boundary-stress pulse around t = 8.0s..9.0s (ticks 16..18)
    if (tick === 16 || tick === 17) {
      return Math.max(basePerTick, Math.round(spikePerTick * 0.85));
    }
    if (tick === 18) {
      return Math.max(basePerTick, Math.round(spikePerTick * 0.55));
    }
    // Quiet recovery window right before first spike so bucket fills
    if (tick <= 4) {
      return Math.max(0, Math.floor(basePerTick * 0.4));
    }
    return basePerTick;
  });
}

export function TokenBucketVsSlidingLogSim({
  params,
  setParam,
  resetParams,
  initialParams,
  caption,
}: TokenBucketVsSlidingLogSimProps) {
  const burstCapacity = clamp(
    Math.round(params.burstCapacity ?? initialParams.burstCapacity ?? 12),
    1,
    60,
  );
  const refillRate = clamp(
    Math.round(params.refillRate ?? initialParams.refillRate ?? 4),
    1,
    30,
  );
  const windowSec = clamp(
    Math.round(params.windowSec ?? initialParams.windowSec ?? 4),
    1,
    12,
  );
  const spikeIntensity = clamp(
    Math.round(params.spikeIntensity ?? initialParams.spikeIntensity ?? 14),
    1,
    50,
  );

  const [stepIndex, setStepIndex] = useState(11);
  const [isPlaying, setIsPlaying] = useState(false);

  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setStepIndex((prev) => (prev + 1) % TOTAL_TICKS);
    }, 420);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  const simulation = useMemo(() => {
    const arrivals = buildArrivalSchedule(refillRate, spikeIntensity);
    const windowLimit = Math.max(1, Math.round(refillRate * windowSec));

    let tokens = burstCapacity;
    const zsetTimestamps: number[] = [];
    const ticks: TickResult[] = [];

    for (let tick = 0; tick < TOTAL_TICKS; tick += 1) {
      const timeSec = Number(((tick + 1) * DT_SEC).toFixed(1));
      const count = arrivals[tick] ?? 0;

      // Token Bucket: refill continuously then admit up to floor(tokens)
      tokens = Math.min(burstCapacity, tokens + refillRate * DT_SEC);
      const tbAdmitted = Math.min(count, Math.floor(tokens));
      const tbRejected = count - tbAdmitted;
      tokens = Math.max(0, tokens - tbAdmitted);

      // Sliding Window Log: evict timestamps <= timeSec - windowSec, then admit up to windowLimit
      const cutoff = timeSec - windowSec;
      while (zsetTimestamps.length > 0 && (zsetTimestamps[0] ?? 0) <= cutoff) {
        zsetTimestamps.shift();
      }
      const slAvailable = Math.max(0, windowLimit - zsetTimestamps.length);
      const slAdmitted = Math.min(count, slAvailable);
      const slRejected = count - slAdmitted;
      for (let i = 0; i < slAdmitted; i += 1) {
        // Sub-millisecond offset preserves distinct ZSET members
        zsetTimestamps.push(timeSec - DT_SEC * 0.5 + (i / Math.max(1, count)) * DT_SEC * 0.4);
      }

      ticks.push({
        tick,
        timeSec,
        arrivals: count,
        tbAdmitted,
        tbRejected,
        tbTokensAfter: Number(tokens.toFixed(1)),
        slAdmitted,
        slRejected,
        slWindowCount: zsetTimestamps.length,
        slZsetBytes: zsetTimestamps.length * BYTES_PER_ZSET_MEMBER,
      });
    }

    const maxArrival = Math.max(...ticks.map((t) => t.arrivals), 4);
    const totalArrivals = ticks.reduce((sum, t) => sum + t.arrivals, 0);
    const totalTbAdmitted = ticks.reduce((sum, t) => sum + t.tbAdmitted, 0);
    const totalTbRejected = ticks.reduce((sum, t) => sum + t.tbRejected, 0);
    const totalSlAdmitted = ticks.reduce((sum, t) => sum + t.slAdmitted, 0);
    const totalSlRejected = ticks.reduce((sum, t) => sum + t.slRejected, 0);
    const peakZsetBytes = Math.max(...ticks.map((t) => t.slZsetBytes), 0);

    return {
      ticks,
      windowLimit,
      maxArrival,
      totalArrivals,
      totalTbAdmitted,
      totalTbRejected,
      totalSlAdmitted,
      totalSlRejected,
      peakZsetBytes,
    };
  }, [burstCapacity, refillRate, windowSec, spikeIntensity]);

  const activeTick = simulation.ticks[stepIndex] ?? simulation.ticks[0]!;

  const handleReset = () => {
    setIsPlaying(false);
    setStepIndex(11);
    resetParams();
  };

  const parameterItems: ParameterItem[] = [
    {
      id: "burstCapacity",
      label: "Burst Capacity",
      value: burstCapacity,
      min: 2,
      max: 50,
      step: 1,
      unit: "tok",
      showSlider: true,
      onChange: (v) => setParam("burstCapacity", v),
    },
    {
      id: "refillRate",
      label: "Refill Rate",
      value: refillRate,
      min: 1,
      max: 25,
      step: 1,
      unit: "req/s",
      showSlider: true,
      onChange: (v) => setParam("refillRate", v),
    },
    {
      id: "windowSec",
      label: "Sliding Window",
      value: windowSec,
      min: 1,
      max: 10,
      step: 1,
      unit: "s",
      showSlider: true,
      onChange: (v) => setParam("windowSec", v),
    },
    {
      id: "spikeIntensity",
      label: "Burst Wave",
      value: spikeIntensity,
      min: 2,
      max: 40,
      step: 1,
      unit: "req/s",
      showSlider: true,
      onChange: (v) => setParam("spikeIntensity", v),
    },
  ];

  // SVG Layout geometry (fluid 880x340 viewBox)
  const plotLeft = 64;
  const plotRight = 720;
  const plotWidth = plotRight - plotLeft;
  const slotW = plotWidth / TOTAL_TICKS;
  const barW = Math.max(8, slotW - 6);

  const tbTop = 44;
  const tbBottom = 148;
  const tbHeight = tbBottom - tbTop;

  const slTop = 200;
  const slBottom = 304;
  const slHeight = slBottom - slTop;

  const gaugeLeft = 744;
  const gaugeWidth = 118;

  // Token reservoir curve path across ticks
  const tokenLinePath = simulation.ticks
    .map((t, idx) => {
      const cx = plotLeft + idx * slotW + slotW / 2;
      const cy = tbBottom - (t.tbTokensAfter / Math.max(1, burstCapacity)) * tbHeight;
      return `${idx === 0 ? "M" : "L"} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
    })
    .join(" ");

  // Sliding window highlight bracket on bottom lane for activeTick
  const windowTicks = Math.min(TOTAL_TICKS, Math.max(1, Math.round(windowSec / DT_SEC)));
  const winStartIdx = Math.max(0, stepIndex - windowTicks + 1);
  const winBracketX = plotLeft + winStartIdx * slotW;
  const winBracketW = (stepIndex - winStartIdx + 1) * slotW;
  const activeCursorX = plotLeft + stepIndex * slotW + slotW / 2;

  const monoStyle: React.CSSProperties = {
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
  };

  return (
    <SimulationFrame
      title="Token Bucket (HASH) vs. Sliding Window Log (ZSET)"
      subtitle="Synchronized 12.0s arrival trace · Click any tick bar or scrub controls"
      caption={caption}
      stepIndex={stepIndex + 1}
      stepLabel="TICK"
      isPlaying={isPlaying}
      onTogglePlay={() => setIsPlaying((prev) => !prev)}
      onStep={() => setStepIndex((prev) => (prev + 1) % TOTAL_TICKS)}
      onStepBack={() => setStepIndex((prev) => Math.max(0, prev - 1))}
      onReset={handleReset}
      controls={
        <ParameterBar
          parameters={parameterItems}
          experiment={{
            goal: "Keep the burst wave at 14 req/s or higher and eliminate token bucket rejections.",
            reached: spikeIntensity >= 14 && simulation.totalTbRejected === 0,
            explanation: "Capacity banks tokens for the next spike. Once the reserve drains, only the refill rate can sustain new arrivals. The sliding log instead counts admissions in its rolling window.",
          }}
          readouts={[
            {
              label: "Token Bucket 200 / 429",
              value: `${simulation.totalTbAdmitted} / ${simulation.totalTbRejected}`,
              tone: simulation.totalTbRejected > 0 ? "accent" : "pass",
            },
            {
              label: "Sliding Log 200 / 429",
              value: `${simulation.totalSlAdmitted} / ${simulation.totalSlRejected}`,
              tone: simulation.totalSlRejected > 0 ? "conflict" : "pass",
            },
            {
              label: "HASH vs Peak ZSET",
              value: `${TOKEN_BUCKET_HASH_BYTES}B vs ${simulation.peakZsetBytes}B`,
              tone: simulation.peakZsetBytes > 1024 ? "fail" : "default",
            },
          ]}
        />
      }
    >
      <svg
        viewBox="0 0 880 340"
        role="img"
        aria-label="Synchronized comparison of Token Bucket and Sliding Window Log rate limiters over a 12 second arrival timeline"
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        {/* Background stage frame */}
        <rect
          x="0"
          y="0"
          width="880"
          height="340"
          fill="var(--surface-stage)"
        />

        {/* Lane 1 Header: Token Bucket */}
        <text
          x={plotLeft}
          y="24"
          fill="var(--ink-primary)"
          fontSize="12"
          fontWeight="600"
          style={{ fontFamily: "var(--font-ui)" }}
        >
          TOKEN BUCKET · REDIS HASH (2 FIELDS: tokens, ts)
        </text>
        <text
          x={plotRight}
          y="24"
          textAnchor="end"
          fill="var(--ink-secondary)"
          fontSize="11"
          style={monoStyle}
        >
          cap={burstCapacity} · refill={refillRate}/s · t={activeTick.timeSec.toFixed(1)}s
        </text>

        {/* Lane 1 Gridlines */}
        {[0, 0.5, 1].map((frac) => {
          const y = tbBottom - frac * tbHeight;
          const labelVal = Math.round(frac * simulation.maxArrival);
          return (
            <g key={`tb-grid-${frac}`}>
              <line
                x1={plotLeft}
                y1={y}
                x2={plotRight}
                y2={y}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={plotLeft - 8}
                y={y + 3}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="10"
                style={monoStyle}
              >
                {labelVal}
              </text>
            </g>
          );
        })}

        {/* Active tick vertical guide */}
        <line
          x1={activeCursorX}
          y1={tbTop - 6}
          x2={activeCursorX}
          y2={slBottom + 6}
          stroke="var(--accent-interactive)"
          strokeWidth="1"
          strokeDasharray="3 3"
          opacity="0.7"
        />

        {/* Lane 1 Bars: Admitted (accent) + Rejected 429 (fail) */}
        {simulation.ticks.map((t, idx) => {
          const x = plotLeft + idx * slotW + (slotW - barW) / 2;
          const admitH = (t.tbAdmitted / simulation.maxArrival) * tbHeight;
          const rejH = (t.tbRejected / simulation.maxArrival) * tbHeight;
          const isCurrent = idx === stepIndex;

          return (
            <g
              key={`tb-${t.tick}`}
              style={{ cursor: "pointer" }}
              onClick={() => setStepIndex(idx)}
            >
              {t.tbAdmitted > 0 ? (
                <rect
                  x={x}
                  y={tbBottom - admitH}
                  width={barW}
                  height={admitH}
                  rx="2"
                  fill="var(--accent-interactive)"
                  opacity={isCurrent ? 1 : 0.72}
                />
              ) : null}
              {t.tbRejected > 0 ? (
                <rect
                  x={x}
                  y={tbBottom - admitH - rejH}
                  width={barW}
                  height={rejH}
                  rx="2"
                  fill="var(--status-fail)"
                  opacity={isCurrent ? 0.95 : 0.55}
                />
              ) : null}
              {isCurrent ? (
                <rect
                  x={x - 1.5}
                  y={tbTop - 2}
                  width={barW + 3}
                  height={tbHeight + 4}
                  rx="2"
                  fill="none"
                  stroke="var(--ink-primary)"
                  strokeWidth="1"
                  opacity="0.5"
                />
              ) : null}
            </g>
          );
        })}

        {/* Token reservoir overlay curve */}
        <path
          d={tokenLinePath}
          fill="none"
          stroke="var(--ink-primary)"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <circle
          cx={activeCursorX}
          cy={
            tbBottom -
            (activeTick.tbTokensAfter / Math.max(1, burstCapacity)) * tbHeight
          }
          r="4"
          fill="var(--surface-canvas)"
          stroke="var(--ink-primary)"
          strokeWidth="2"
        />

        {/* Lane 1 Side Gauge: Token Reservoir */}
        <g>
          <rect
            x={gaugeLeft}
            y={tbTop}
            width={gaugeWidth}
            height={tbHeight}
            rx="4"
            fill="var(--surface-elevated)"
            stroke="var(--border-hairline)"
            strokeWidth="1"
          />
          <text
            x={gaugeLeft + 10}
            y={tbTop + 18}
            fill="var(--ink-muted)"
            fontSize="9.5"
            fontWeight="600"
            style={monoStyle}
          >
            RESERVOIR
          </text>
          <text
            x={gaugeLeft + 10}
            y={tbTop + 42}
            fill="var(--ink-primary)"
            fontSize="18"
            fontWeight="600"
            style={monoStyle}
          >
            {activeTick.tbTokensAfter.toFixed(1)}
          </text>
          <text
            x={gaugeLeft + 10}
            y={tbTop + 56}
            fill="var(--ink-secondary)"
            fontSize="10"
            style={monoStyle}
          >
            / {burstCapacity} tokens
          </text>
          {/* Reservoir level bar */}
          <rect
            x={gaugeLeft + 10}
            y={tbTop + 68}
            width={gaugeWidth - 20}
            height="8"
            rx="2"
            fill="var(--border-hairline)"
          />
          <rect
            x={gaugeLeft + 10}
            y={tbTop + 68}
            width={
              ((gaugeWidth - 20) * activeTick.tbTokensAfter) /
              Math.max(1, burstCapacity)
            }
            height="8"
            rx="2"
            fill="var(--accent-interactive)"
          />
          <text
            x={gaugeLeft + 10}
            y={tbTop + 94}
            fill="var(--ink-secondary)"
            fontSize="9.5"
            style={monoStyle}
          >
            MEM: {TOKEN_BUCKET_HASH_BYTES} B O(1)
          </text>
        </g>

        {/* Lane 2 Header: Sliding Window Log */}
        <text
          x={plotLeft}
          y="182"
          fill="var(--ink-primary)"
          fontSize="12"
          fontWeight="600"
          style={{ fontFamily: "var(--font-ui)" }}
        >
          SLIDING WINDOW LOG · REDIS ZSET (O(n) MEMBERS)
        </text>
        <text
          x={plotRight}
          y="182"
          textAnchor="end"
          fill="var(--ink-secondary)"
          fontSize="11"
          style={monoStyle}
        >
          window=[{Math.max(0, activeTick.timeSec - windowSec).toFixed(1)}s,{" "}
          {activeTick.timeSec.toFixed(1)}s] · max={simulation.windowLimit} req
        </text>

        {/* Sliding Window Active Span Bracket */}
        <rect
          x={winBracketX}
          y={slTop}
          width={winBracketW}
          height={slHeight}
          fill="var(--accent-subtle)"
          stroke="var(--accent-interactive)"
          strokeWidth="1"
          strokeDasharray="4 3"
        />

        {/* Lane 2 Gridlines */}
        {[0, 0.5, 1].map((frac) => {
          const y = slBottom - frac * slHeight;
          const labelVal = Math.round(frac * simulation.maxArrival);
          return (
            <g key={`sl-grid-${frac}`}>
              <line
                x1={plotLeft}
                y1={y}
                x2={plotRight}
                y2={y}
                stroke="var(--border-hairline)"
                strokeWidth="1"
              />
              <text
                x={plotLeft - 8}
                y={y + 3}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize="10"
                style={monoStyle}
              >
                {labelVal}
              </text>
            </g>
          );
        })}

        {/* Lane 2 Bars */}
        {simulation.ticks.map((t, idx) => {
          const x = plotLeft + idx * slotW + (slotW - barW) / 2;
          const admitH = (t.slAdmitted / simulation.maxArrival) * slHeight;
          const rejH = (t.slRejected / simulation.maxArrival) * slHeight;
          const isCurrent = idx === stepIndex;

          return (
            <g
              key={`sl-${t.tick}`}
              style={{ cursor: "pointer" }}
              onClick={() => setStepIndex(idx)}
            >
              {t.slAdmitted > 0 ? (
                <rect
                  x={x}
                  y={slBottom - admitH}
                  width={barW}
                  height={admitH}
                  rx="2"
                  fill="var(--status-pass)"
                  opacity={isCurrent ? 1 : 0.72}
                />
              ) : null}
              {t.slRejected > 0 ? (
                <rect
                  x={x}
                  y={slBottom - admitH - rejH}
                  width={barW}
                  height={rejH}
                  rx="2"
                  fill="var(--status-fail)"
                  opacity={isCurrent ? 0.95 : 0.55}
                />
              ) : null}
              {idx % 4 === 0 || idx === TOTAL_TICKS - 1 ? (
                <text
                  x={x + barW / 2}
                  y={slBottom + 16}
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize="9.5"
                  style={monoStyle}
                >
                  {t.timeSec.toFixed(0)}s
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Lane 2 Side Gauge: ZSET Occupancy & Memory */}
        <g>
          <rect
            x={gaugeLeft}
            y={slTop}
            width={gaugeWidth}
            height={slHeight}
            rx="4"
            fill="var(--surface-elevated)"
            stroke="var(--border-hairline)"
            strokeWidth="1"
          />
          <text
            x={gaugeLeft + 10}
            y={slTop + 18}
            fill="var(--ink-muted)"
            fontSize="9.5"
            fontWeight="600"
            style={monoStyle}
          >
            ZSET CARD
          </text>
          <text
            x={gaugeLeft + 10}
            y={slTop + 42}
            fill="var(--ink-primary)"
            fontSize="18"
            fontWeight="600"
            style={monoStyle}
          >
            {activeTick.slWindowCount}
          </text>
          <text
            x={gaugeLeft + 10}
            y={slTop + 56}
            fill="var(--ink-secondary)"
            fontSize="10"
            style={monoStyle}
          >
            / {simulation.windowLimit} cap
          </text>
          <rect
            x={gaugeLeft + 10}
            y={slTop + 68}
            width={gaugeWidth - 20}
            height="8"
            rx="2"
            fill="var(--border-hairline)"
          />
          <rect
            x={gaugeLeft + 10}
            y={slTop + 68}
            width={
              ((gaugeWidth - 20) * activeTick.slWindowCount) /
              Math.max(1, simulation.windowLimit)
            }
            height="8"
            rx="2"
            fill={
              activeTick.slWindowCount >= simulation.windowLimit
                ? "var(--provenance-conflict)"
                : "var(--status-pass)"
            }
          />
          <text
            x={gaugeLeft + 10}
            y={slTop + 94}
            fill="var(--ink-secondary)"
            fontSize="9.5"
            style={monoStyle}
          >
            MEM: {activeTick.slZsetBytes} B O(n)
          </text>
        </g>

        {/* Legend Footer */}
        <g transform={`translate(${plotLeft}, 330)`}>
          <rect x="0" y="-8" width="10" height="8" rx="1.5" fill="var(--accent-interactive)" />
          <text x="15" y="-1" fill="var(--ink-secondary)" fontSize="10" style={monoStyle}>
            Token Bucket 200
          </text>

          <rect x="140" y="-8" width="10" height="8" rx="1.5" fill="var(--status-pass)" />
          <text x="155" y="-1" fill="var(--ink-secondary)" fontSize="10" style={monoStyle}>
            Sliding Log 200
          </text>

          <rect x="275" y="-8" width="10" height="8" rx="1.5" fill="var(--status-fail)" />
          <text x="290" y="-1" fill="var(--ink-secondary)" fontSize="10" style={monoStyle}>
            Rejected (HTTP 429)
          </text>

          <line
            x1="435"
            y1="-4"
            x2="453"
            y2="-4"
            stroke="var(--ink-primary)"
            strokeWidth="2"
          />
          <text x="459" y="-1" fill="var(--ink-secondary)" fontSize="10" style={monoStyle}>
            Live token level
          </text>
        </g>
      </svg>
    </SimulationFrame>
  );
}
