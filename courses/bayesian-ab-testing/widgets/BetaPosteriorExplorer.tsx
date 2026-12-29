import React, { useMemo } from "react";
import {
  ParameterBar,
  SimulationFrame,
  type ParameterItem,
} from "@atelier/ui-primitives";

export interface BetaPosteriorExplorerProps {
  params: Record<string, number>;
  setParam: (name: string, value: number) => void;
  resetParams: () => void;
  initialParams: Record<string, number>;
  caption: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

// 9-term Lanczos approximation for ln(Gamma(z)), z > 0
const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = LANCZOS_COEFFS[0] ?? 1;
  for (let i = 1; i < LANCZOS_COEFFS.length; i += 1) {
    x += (LANCZOS_COEFFS[i] ?? 0) / (zm + i);
  }
  const t = zm + 7.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    (zm + 0.5) * Math.log(t) -
    t +
    Math.log(x)
  );
}

function logBeta(a: number, b: number): number {
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

export function betaPdf(x: number, a: number, b: number): number {
  if (x <= 0 || x >= 1) return 0;
  const logVal = (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x) - logBeta(a, b);
  return Math.exp(logVal);
}

// Continued fraction for regularized incomplete beta I_x(a, b) via modified Lentz
function betacf(x: number, a: number, b: number): number {
  const MAXIT = 140;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;

  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

export function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    a * Math.log(x) + b * Math.log(1 - x) - logBeta(a, b),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(x, a, b)) / a;
  }
  return 1 - (bt * betacf(1 - x, b, a)) / b;
}

export function betaQuantile(q: number, a: number, b: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 48; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (regularizedBeta(mid, a, b) < q) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Computes exact P(pB > pA), Expected Loss of shipping B E[max(pA - pB, 0)],
 * and Expected Loss of keeping A E[max(pB - pA, 0)] via adaptive 1D Simpson quadrature.
 */
export function computeBayesianDecisionMetrics(
  aA: number,
  bA: number,
  aB: number,
  bB: number,
): {
  probBBeatsA: number;
  expectedLossB: number;
  expectedLossA: number;
} {
  const meanA = aA / (aA + bA);
  const meanB = aB / (aB + bB);
  const sdA = Math.sqrt((aA * bA) / ((aA + bA) ** 2 * (aA + bA + 1)));
  const sdB = Math.sqrt((aB * bB) / ((aB + bB) ** 2 * (aB + bB + 1)));

  const lo = clamp(Math.min(meanA - 6 * sdA, meanB - 6 * sdB), 1e-6, 0.99);
  const hi = clamp(Math.max(meanA + 6 * sdA, meanB + 6 * sdB), lo + 0.01, 1 - 1e-6);

  const steps = 120; // even for Simpson's rule
  const h = (hi - lo) / steps;

  let probSum = 0;
  let lossBSum = 0;
  let lossASum = 0;

  for (let i = 0; i <= steps; i += 1) {
    const x = lo + i * h;
    const w = i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2;
    const pdfB = betaPdf(x, aB, bB);
    const pdfA = betaPdf(x, aA, bA);
    const cdfA = regularizedBeta(x, aA, bA);
    const cdfB = regularizedBeta(x, aB, bB);
    const cdfAPlus = regularizedBeta(x, aA + 1, bA);
    const cdfBPlus = regularizedBeta(x, aB + 1, bB);

    probSum += w * pdfB * cdfA;
    // E[max(pA - x, 0)] = meanA * (1 - I_x(aA+1, bA)) - x * (1 - I_x(aA, bA))
    const tailRegretB = Math.max(0, meanA * (1 - cdfAPlus) - x * (1 - cdfA));
    lossBSum += w * pdfB * tailRegretB;

    const tailRegretA = Math.max(0, meanB * (1 - cdfBPlus) - x * (1 - cdfB));
    lossASum += w * pdfA * tailRegretA;
  }

  const factor = h / 3;
  return {
    probBBeatsA: clamp(probSum * factor, 0, 1),
    expectedLossB: Math.max(0, lossBSum * factor),
    expectedLossA: Math.max(0, lossASum * factor),
  };
}

export function BetaPosteriorExplorer({
  params,
  setParam,
  resetParams,
  initialParams,
  caption,
}: BetaPosteriorExplorerProps) {
  // Guard lower bounds smoothly so inline {{scrub:alpha}} / {{scrub:beta}} down to 0 never produces NaN
  const rawAlpha = params.alpha ?? initialParams.alpha ?? 2;
  const rawBeta = params.beta ?? initialParams.beta ?? 18;
  const alpha = clamp(rawAlpha, 0.5, 100);
  const beta = clamp(rawBeta, 0.5, 200);

  const trialsA = clamp(
    Math.round(params.trialsA ?? initialParams.trialsA ?? 400),
    10,
    5000,
  );
  const conversionsA = clamp(
    Math.round(params.conversionsA ?? initialParams.conversionsA ?? 40),
    0,
    trialsA,
  );
  const trialsB = clamp(
    Math.round(params.trialsB ?? initialParams.trialsB ?? 400),
    10,
    5000,
  );
  const conversionsB = clamp(
    Math.round(params.conversionsB ?? initialParams.conversionsB ?? 52),
    0,
    trialsB,
  );
  const lossThresholdBps = clamp(
    Math.round(params.lossThresholdBps ?? initialParams.lossThresholdBps ?? 25),
    2,
    200,
  );

  const model = useMemo(() => {
    const postAlphaA = alpha + conversionsA;
    const postBetaA = beta + (trialsA - conversionsA);
    const postAlphaB = alpha + conversionsB;
    const postBetaB = beta + (trialsB - conversionsB);

    const priorMean = alpha / (alpha + beta);
    const meanA = postAlphaA / (postAlphaA + postBetaA);
    const meanB = postAlphaB / (postAlphaB + postBetaB);

    const ciA: [number, number] = [
      betaQuantile(0.025, postAlphaA, postBetaA),
      betaQuantile(0.975, postAlphaA, postBetaA),
    ];
    const ciB: [number, number] = [
      betaQuantile(0.025, postAlphaB, postBetaB),
      betaQuantile(0.975, postAlphaB, postBetaB),
    ];

    const decision = computeBayesianDecisionMetrics(
      postAlphaA,
      postBetaA,
      postAlphaB,
      postBetaB,
    );

    // Focused x-domain around the two posteriors and prior mean
    const xMin = clamp(
      Math.min(ciA[0], ciB[0], priorMean * 0.5) - 0.03,
      0,
      0.85,
    );
    const xMax = clamp(
      Math.max(ciA[1], ciB[1], priorMean * 1.45) + 0.04,
      xMin + 0.08,
      1,
    );

    const sampleCount = 120;
    const curvePoints = Array.from({ length: sampleCount + 1 }, (_, i) => {
      const p = xMin + (i / sampleCount) * (xMax - xMin);
      return {
        p,
        prior: betaPdf(p, alpha, beta),
        postA: betaPdf(p, postAlphaA, postBetaA),
        postB: betaPdf(p, postAlphaB, postBetaB),
      };
    });

    const maxDensity = Math.max(
      ...curvePoints.map((pt) => Math.max(pt.postA, pt.postB, pt.prior * 0.85)),
      1,
    );

    // Expected Loss trajectory across traffic scale multipliers 0.25x .. 3.0x
    const rateA = conversionsA / trialsA;
    const rateB = conversionsB / trialsB;
    const scaleMultipliers = [0.25, 0.5, 0.75, 1.0, 1.35, 1.75, 2.25, 3.0];
    const lossSeries = scaleMultipliers.map((mult) => {
      const nA = Math.max(10, Math.round(trialsA * mult));
      const kA = Math.round(nA * rateA);
      const nB = Math.max(10, Math.round(trialsB * mult));
      const kB = Math.round(nB * rateB);
      const metrics = computeBayesianDecisionMetrics(
        alpha + kA,
        beta + (nA - kA),
        alpha + kB,
        beta + (nB - kB),
      );
      return {
        mult,
        lossBBps: metrics.expectedLossB * 10000,
        lossABps: metrics.expectedLossA * 10000,
      };
    });

    const lossBBps = decision.expectedLossB * 10000;
    const lossABps = decision.expectedLossA * 10000;
    const maxLossBps = Math.max(
      lossThresholdBps * 1.4,
      ...lossSeries.map((pt) => Math.max(pt.lossBBps, pt.lossABps)),
      20,
    );

    const relativeLiftPct = meanA > 0 ? ((meanB - meanA) / meanA) * 100 : 0;

    const recommendation =
      lossBBps <= lossThresholdBps && lossBBps <= lossABps
        ? { label: "SHIP B", tone: "pass" as const }
        : lossABps <= lossThresholdBps && lossABps < lossBBps
          ? { label: "KEEP A", tone: "accent" as const }
          : { label: "COLLECT DATA", tone: "conflict" as const };

    return {
      postAlphaA,
      postBetaA,
      postAlphaB,
      postBetaB,
      priorMean,
      meanA,
      meanB,
      ciA,
      ciB,
      probBBeatsA: decision.probBBeatsA,
      lossBBps,
      lossABps,
      xMin,
      xMax,
      curvePoints,
      maxDensity,
      lossSeries,
      maxLossBps,
      relativeLiftPct,
      recommendation,
    };
  }, [alpha, beta, conversionsA, trialsA, conversionsB, trialsB, lossThresholdBps]);

  const parameterItems: ParameterItem[] = [
    {
      id: "alpha",
      label: "Prior α",
      value: Number(alpha.toFixed(1)),
      min: 0.5,
      max: 60,
      step: 0.5,
      precision: 1,
      showSlider: true,
      onChange: (v) => setParam("alpha", v),
    },
    {
      id: "beta",
      label: "Prior β",
      value: Number(beta.toFixed(1)),
      min: 0.5,
      max: 150,
      step: 1,
      precision: 1,
      showSlider: true,
      onChange: (v) => setParam("beta", v),
    },
    {
      id: "conversionsB",
      label: "B Conv",
      value: conversionsB,
      min: 0,
      max: trialsB,
      step: 1,
      showSlider: true,
      onChange: (v) => setParam("conversionsB", v),
    },
    {
      id: "trialsB",
      label: "B Trials",
      value: trialsB,
      min: 20,
      max: 2500,
      step: 20,
      showSlider: true,
      onChange: (v) => {
        setParam("trialsB", v);
        if (conversionsB > v) setParam("conversionsB", v);
      },
    },
    {
      id: "lossThresholdBps",
      label: "Loss ε",
      value: lossThresholdBps,
      min: 5,
      max: 120,
      step: 5,
      unit: "bps",
      showSlider: true,
      onChange: (v) => setParam("lossThresholdBps", v),
    },
  ];

  // SVG Layout geometry (fluid 880x380 viewBox)
  const plotLeft = 66;
  const plotRight = 664;
  const plotW = plotRight - plotLeft;

  const pdfTop = 38;
  const pdfBottom = 178;
  const pdfH = pdfBottom - pdfTop;

  const lossTop = 246;
  const lossBottom = 342;
  const lossH = lossBottom - lossTop;

  const cardLeft = 688;
  const cardW = 174;

  const xForP = (p: number) =>
    plotLeft + ((p - model.xMin) / Math.max(1e-6, model.xMax - model.xMin)) * plotW;
  const yForDensity = (d: number) =>
    pdfBottom - (Math.min(d, model.maxDensity) / model.maxDensity) * pdfH;

  const buildPath = (key: "prior" | "postA" | "postB") =>
    model.curvePoints
      .map((pt, i) => {
        const x = xForP(pt.p);
        const y = yForDensity(pt[key]);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");

  const ciBPoints = model.curvePoints.filter(
    (pt) => pt.p >= model.ciB[0] && pt.p <= model.ciB[1],
  );
  const ciBAreaPath =
    ciBPoints.length >= 2
      ? [
          `M ${xForP(ciBPoints[0]!.p).toFixed(1)} ${pdfBottom}`,
          ...ciBPoints.map(
            (pt) => `L ${xForP(pt.p).toFixed(1)} ${yForDensity(pt.postB).toFixed(1)}`,
          ),
          `L ${xForP(ciBPoints[ciBPoints.length - 1]!.p).toFixed(1)} ${pdfBottom} Z`,
        ].join(" ")
      : "";

  const xForMult = (mult: number) =>
    plotLeft + ((mult - 0.25) / (3.0 - 0.25)) * plotW;
  const yForLoss = (bps: number) =>
    lossBottom - (Math.min(bps, model.maxLossBps) / model.maxLossBps) * lossH;

  const lossBPath = model.lossSeries
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${xForMult(pt.mult).toFixed(1)} ${yForLoss(pt.lossBBps).toFixed(1)}`,
    )
    .join(" ");
  const lossAPath = model.lossSeries
    .map(
      (pt, i) =>
        `${i === 0 ? "M" : "L"} ${xForMult(pt.mult).toFixed(1)} ${yForLoss(pt.lossABps).toFixed(1)}`,
    )
    .join(" ");

  const thresholdY = yForLoss(lossThresholdBps);
  const currentMultX = xForMult(1.0);

  const monoStyle: React.CSSProperties = {
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
  };

  return (
    <SimulationFrame
      title="Beta-Binomial Posterior & Expected Loss Explorer"
      subtitle={`Prior Beta(${alpha.toFixed(1)}, ${beta.toFixed(1)}) → Control A (${conversionsA}/${trialsA}) vs. Treatment B (${conversionsB}/${trialsB})`}
      caption={caption}
      onReset={resetParams}
      controls={
        <ParameterBar
          parameters={parameterItems}
          experiment={{
            goal: "Find a treatment conversion count that puts the chance of B beating A above 95%.",
            reached: model.probBBeatsA > 0.95,
            explanation: "With trials and prior fixed, each additional conversion moves probability mass toward higher rates for B. The loss threshold affects the decision, not the probability.",
          }}
          readouts={[
            {
              label: "P(B > A)",
              value: `${(model.probBBeatsA * 100).toFixed(1)}%`,
              tone: model.probBBeatsA >= 0.9 ? "pass" : "accent",
            },
            {
              label: "Loss(Ship B)",
              value: `${model.lossBBps.toFixed(1)} bps`,
              tone: model.lossBBps <= lossThresholdBps ? "pass" : "conflict",
            },
            {
              label: "Rel Lift",
              value: `${model.relativeLiftPct >= 0 ? "+" : ""}${model.relativeLiftPct.toFixed(1)}%`,
              tone: model.relativeLiftPct >= 0 ? "pass" : "fail",
            },
            {
              label: "Decision",
              value: model.recommendation.label,
              tone: model.recommendation.tone,
            },
          ]}
        />
      }
    >
      <svg
        viewBox="0 0 880 380"
        role="img"
        aria-label="Beta prior to posterior density curves with 95% credible intervals and expected loss decision curves"
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <rect x="0" y="0" width="880" height="380" fill="var(--surface-stage)" />

        {/* TOP PANEL: Prior & Posterior Densities + 95% Credible Intervals */}
        <text
          x={plotLeft}
          y="22"
          fill="var(--ink-primary)"
          fontSize="12"
          fontWeight="600"
          style={{ fontFamily: "var(--font-ui)" }}
        >
          CONJUGATE POSTERIOR DENSITY &amp; 95% CREDIBLE INTERVALS
        </text>
        <text
          x={plotRight}
          y="22"
          textAnchor="end"
          fill="var(--ink-secondary)"
          fontSize="10.5"
          style={monoStyle}
        >
          Prior μ={(model.priorMean * 100).toFixed(1)}% · n_eff={(alpha + beta).toFixed(1)}
        </text>

        {/* Horizontal gridlines */}
        {[0, 0.5, 1].map((frac) => {
          const y = pdfBottom - frac * pdfH;
          return (
            <line
              key={`pdf-grid-${frac}`}
              x1={plotLeft}
              y1={y}
              x2={plotRight}
              y2={y}
              stroke="var(--border-hairline)"
              strokeWidth="1"
            />
          );
        })}

        {/* Shaded 95% Credible Interval under Treatment B */}
        {ciBAreaPath ? (
          <path d={ciBAreaPath} fill="var(--accent-subtle)" />
        ) : null}

        {/* Prior dashed curve */}
        <path
          d={buildPath("prior")}
          fill="none"
          stroke="var(--ink-muted)"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />

        {/* Control A posterior curve */}
        <path
          d={buildPath("postA")}
          fill="none"
          stroke="var(--ink-secondary)"
          strokeWidth="2"
        />

        {/* Treatment B posterior curve */}
        <path
          d={buildPath("postB")}
          fill="none"
          stroke="var(--accent-interactive)"
          strokeWidth="2.4"
        />

        {/* 95% CI Whisker Bars beneath x-axis */}
        {/* Control A 95% CI */}
        <line
          x1={xForP(model.ciA[0])}
          y1={pdfBottom + 10}
          x2={xForP(model.ciA[1])}
          y2={pdfBottom + 10}
          stroke="var(--ink-secondary)"
          strokeWidth="2"
        />
        <circle
          cx={xForP(model.meanA)}
          cy={pdfBottom + 10}
          r="3"
          fill="var(--ink-secondary)"
        />
        {/* Treatment B 95% CI */}
        <line
          x1={xForP(model.ciB[0])}
          y1={pdfBottom + 20}
          x2={xForP(model.ciB[1])}
          y2={pdfBottom + 20}
          stroke="var(--accent-interactive)"
          strokeWidth="2.5"
        />
        <circle
          cx={xForP(model.meanB)}
          cy={pdfBottom + 20}
          r="3.2"
          fill="var(--accent-interactive)"
        />

        {/* X-axis tick labels */}
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const p = model.xMin + frac * (model.xMax - model.xMin);
          const x = xForP(p);
          return (
            <text
              key={`x-tick-${frac}`}
              x={x}
              y={pdfBottom + 36}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize="10"
              style={monoStyle}
            >
              {(p * 100).toFixed(1)}%
            </text>
          );
        })}

        {/* Right-Side Posterior Summary Card */}
        <g>
          <rect
            x={cardLeft}
            y={pdfTop}
            width={cardW}
            height={pdfH + 14}
            rx="4"
            fill="var(--surface-elevated)"
            stroke="var(--border-hairline)"
            strokeWidth="1"
          />
          <text
            x={cardLeft + 10}
            y={pdfTop + 18}
            fill="var(--ink-muted)"
            fontSize="9.5"
            fontWeight="600"
            style={monoStyle}
          >
            95% CREDIBLE INTERVALS
          </text>

          {/* Treatment B readout */}
          <text
            x={cardLeft + 10}
            y={pdfTop + 40}
            fill="var(--accent-interactive)"
            fontSize="10"
            fontWeight="600"
            style={monoStyle}
          >
            B: Beta({model.postAlphaB.toFixed(0)}, {model.postBetaB.toFixed(0)})
          </text>
          <text
            x={cardLeft + 10}
            y={pdfTop + 56}
            fill="var(--ink-primary)"
            fontSize="11.5"
            fontWeight="600"
            style={monoStyle}
          >
            [{(model.ciB[0] * 100).toFixed(2)}%, {(model.ciB[1] * 100).toFixed(2)}%]
          </text>
          <text
            x={cardLeft + 10}
            y={pdfTop + 70}
            fill="var(--ink-secondary)"
            fontSize="9.5"
            style={monoStyle}
          >
            μB = {(model.meanB * 100).toFixed(2)}%
          </text>

          {/* Control A readout */}
          <line
            x1={cardLeft + 10}
            y1={pdfTop + 82}
            x2={cardLeft + cardW - 10}
            y2={pdfTop + 82}
            stroke="var(--border-hairline)"
          />
          <text
            x={cardLeft + 10}
            y={pdfTop + 98}
            fill="var(--ink-secondary)"
            fontSize="10"
            fontWeight="600"
            style={monoStyle}
          >
            A: Beta({model.postAlphaA.toFixed(0)}, {model.postBetaA.toFixed(0)})
          </text>
          <text
            x={cardLeft + 10}
            y={pdfTop + 114}
            fill="var(--ink-primary)"
            fontSize="11.5"
            fontWeight="600"
            style={monoStyle}
          >
            [{(model.ciA[0] * 100).toFixed(2)}%, {(model.ciA[1] * 100).toFixed(2)}%]
          </text>
          <text
            x={cardLeft + 10}
            y={pdfTop + 128}
            fill="var(--ink-secondary)"
            fontSize="9.5"
            style={monoStyle}
          >
            μA = {(model.meanA * 100).toFixed(2)}%
          </text>

          {/* P(B > A) badge */}
          <text
            x={cardLeft + 10}
            y={pdfTop + 148}
            fill="var(--ink-primary)"
            fontSize="10.5"
            fontWeight="600"
            style={monoStyle}
          >
            P(B &gt; A) = {(model.probBBeatsA * 100).toFixed(1)}%
          </text>
        </g>

        {/* BOTTOM PANEL: Expected Loss Curves vs Decision Threshold epsilon */}
        <text
          x={plotLeft}
          y="234"
          fill="var(--ink-primary)"
          fontSize="12"
          fontWeight="600"
          style={{ fontFamily: "var(--font-ui)" }}
        >
          EXPECTED LOSS CURVES · E[max(pA − pB, 0)] ACROSS TRAFFIC HORIZON
        </text>
        <text
          x={plotRight}
          y="234"
          textAnchor="end"
          fill="var(--provenance-conflict)"
          fontSize="10.5"
          style={monoStyle}
        >
          threshold ε = {lossThresholdBps} bps
        </text>

        {/* Loss panel gridlines */}
        {[0, 0.5, 1].map((frac) => {
          const y = lossBottom - frac * lossH;
          const bpsLabel = Math.round(frac * model.maxLossBps);
          return (
            <g key={`loss-grid-${frac}`}>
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
                fontSize="9.5"
                style={monoStyle}
              >
                {bpsLabel}
              </text>
            </g>
          );
        })}

        {/* Decision threshold band (below epsilon = safe zone) */}
        <rect
          x={plotLeft}
          y={thresholdY}
          width={plotW}
          height={Math.max(0, lossBottom - thresholdY)}
          fill="var(--provenance-bg)"
          opacity="0.45"
        />
        <line
          x1={plotLeft}
          y1={thresholdY}
          x2={plotRight}
          y2={thresholdY}
          stroke="var(--provenance-conflict)"
          strokeWidth="1.5"
          strokeDasharray="5 3"
        />

        {/* Current 1.0x sample-size vertical line */}
        <line
          x1={currentMultX}
          y1={lossTop}
          x2={currentMultX}
          y2={lossBottom}
          stroke="var(--border-strong)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />

        {/* Expected Loss of keeping A vs shipping B */}
        <path
          d={lossAPath}
          fill="none"
          stroke="var(--ink-secondary)"
          strokeWidth="1.75"
          strokeDasharray="3 3"
        />
        <path
          d={lossBPath}
          fill="none"
          stroke="var(--accent-interactive)"
          strokeWidth="2.4"
        />

        {/* Current operating point dots at 1.0x */}
        <circle
          cx={currentMultX}
          cy={yForLoss(model.lossABps)}
          r="3.5"
          fill="var(--surface-canvas)"
          stroke="var(--ink-secondary)"
          strokeWidth="1.8"
        />
        <circle
          cx={currentMultX}
          cy={yForLoss(model.lossBBps)}
          r="4.2"
          fill="var(--surface-canvas)"
          stroke="var(--accent-interactive)"
          strokeWidth="2.2"
        />

        {/* Horizon x-axis ticks */}
        {[0.25, 1.0, 1.75, 2.5, 3.0].map((m) => (
          <text
            key={`m-tick-${m}`}
            x={xForMult(m)}
            y={lossBottom + 16}
            textAnchor="middle"
            fill={m === 1.0 ? "var(--ink-primary)" : "var(--ink-muted)"}
            fontSize="9.5"
            fontWeight={m === 1.0 ? "600" : "400"}
            style={monoStyle}
          >
            {m === 1.0 ? "1.0x (now)" : `${m.toFixed(2).replace(/\.00$/, "")}x`}
          </text>
        ))}

        {/* Right-Side Decision Rule Card */}
        <g>
          <rect
            x={cardLeft}
            y={lossTop}
            width={cardW}
            height={lossH}
            rx="4"
            fill="var(--surface-elevated)"
            stroke={
              model.recommendation.tone === "pass"
                ? "var(--status-pass)"
                : model.recommendation.tone === "conflict"
                  ? "var(--provenance-conflict)"
                  : "var(--accent-interactive)"
            }
            strokeWidth="1.2"
          />
          <text
            x={cardLeft + 10}
            y={lossTop + 18}
            fill="var(--ink-muted)"
            fontSize="9.5"
            fontWeight="600"
            style={monoStyle}
          >
            DECISION CALL
          </text>
          <text
            x={cardLeft + 10}
            y={lossTop + 40}
            fill={
              model.recommendation.tone === "pass"
                ? "var(--status-pass)"
                : model.recommendation.tone === "conflict"
                  ? "var(--provenance-conflict)"
                  : "var(--accent-interactive)"
            }
            fontSize="15"
            fontWeight="600"
            style={monoStyle}
          >
            {model.recommendation.label}
          </text>
          <text
            x={cardLeft + 10}
            y={lossTop + 62}
            fill="var(--ink-primary)"
            fontSize="10"
            style={monoStyle}
          >
            L(B) = {model.lossBBps.toFixed(1)} bps
          </text>
          <text
            x={cardLeft + 10}
            y={lossTop + 78}
            fill="var(--ink-secondary)"
            fontSize="10"
            style={monoStyle}
          >
            L(A) = {model.lossABps.toFixed(1)} bps
          </text>
        </g>

        {/* Legend Footer */}
        <g transform={`translate(${plotLeft}, 372)`}>
          <line x1="0" y1="-4" x2="16" y2="-4" stroke="var(--ink-muted)" strokeWidth="1.5" strokeDasharray="4 3" />
          <text x="21" y="-1" fill="var(--ink-secondary)" fontSize="9.5" style={monoStyle}>
            Prior Beta(α,β)
          </text>

          <line x1="130" y1="-4" x2="146" y2="-4" stroke="var(--ink-secondary)" strokeWidth="2" />
          <text x="151" y="-1" fill="var(--ink-secondary)" fontSize="9.5" style={monoStyle}>
            Control A / L(A)
          </text>

          <line x1="268" y1="-4" x2="284" y2="-4" stroke="var(--accent-interactive)" strokeWidth="2.4" />
          <text x="289" y="-1" fill="var(--ink-secondary)" fontSize="9.5" style={monoStyle}>
            Treatment B / L(B) + 95% CI
          </text>

          <line x1="472" y1="-4" x2="488" y2="-4" stroke="var(--provenance-conflict)" strokeWidth="1.5" strokeDasharray="4 2" />
          <text x="493" y="-1" fill="var(--ink-secondary)" fontSize="9.5" style={monoStyle}>
            Loss threshold ε
          </text>
        </g>
      </svg>
    </SimulationFrame>
  );
}
