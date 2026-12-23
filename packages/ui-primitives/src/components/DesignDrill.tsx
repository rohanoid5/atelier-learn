import React, { useMemo, useState } from "react";
import {
  evaluateEstimatorExpression,
  formatEstimatorValue,
} from "../estimatorMath";
import { InlineFormattedText } from "./InlineFormattedText";
import { ScrubbableNumber } from "./ScrubbableNumber";

export interface DesignEstimatorInputDef {
  id: string;
  label: string;
  default: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  precision?: number;
}

export interface DesignEstimatorFormulaDef {
  id: string;
  label: string;
  expression: string;
  unit?: string;
  precision?: number;
  minExpected?: number;
  maxExpected?: number;
  note?: string;
}

export interface DesignDecisionOptionDef {
  id: string;
  label: string;
  tradeOffs: string;
  failureModes: string;
  latencyImpact: string;
  costImpact: string;
  recommended: boolean;
  rationale?: string;
}

export interface DesignDecisionCardDef {
  id: string;
  prompt: string;
  options: DesignDecisionOptionDef[];
}

export interface DesignDrillState {
  inputValues: Record<string, number>;
  selectedOptions: Record<string, string>;
  comparedCards: Record<string, boolean>;
}

export interface DesignDrillProps {
  title: string;
  scenario: string;
  estimator?: {
    inputs: DesignEstimatorInputDef[];
    formulas: DesignEstimatorFormulaDef[];
  };
  decisionCards: DesignDecisionCardDef[];
  state?: DesignDrillState;
  onStateChange?: (next: DesignDrillState) => void;
  className?: string;
}

export function createDefaultDesignDrillState(
  inputs: DesignEstimatorInputDef[] = [],
): DesignDrillState {
  const inputValues: Record<string, number> = {};
  for (const inp of inputs) {
    inputValues[inp.id] = inp.default;
  }
  return {
    inputValues,
    selectedOptions: {},
    comparedCards: {},
  };
}

type SanityStatus = "ok" | "low" | "high" | "neutral" | "error";

function computeSanityStatus(
  value: number | null,
  minExpected?: number,
  maxExpected?: number,
): SanityStatus {
  if (value === null) return "error";
  if (minExpected === undefined && maxExpected === undefined) return "neutral";
  if (minExpected !== undefined && value < minExpected) return "low";
  if (maxExpected !== undefined && value > maxExpected) return "high";
  return "ok";
}

function formatExpectedBand(
  minExpected?: number,
  maxExpected?: number,
  unit?: string,
  precision?: number,
): string | null {
  if (minExpected === undefined && maxExpected === undefined) return null;
  const suffix = unit ? ` ${unit}` : "";
  if (minExpected !== undefined && maxExpected !== undefined) {
    return `${formatEstimatorValue(minExpected, precision)} – ${formatEstimatorValue(maxExpected, precision)}${suffix}`;
  }
  if (minExpected !== undefined) {
    return `≥ ${formatEstimatorValue(minExpected, precision)}${suffix}`;
  }
  return `≤ ${formatEstimatorValue(maxExpected!, precision)}${suffix}`;
}

export function DesignDrill({
  title,
  scenario,
  estimator,
  decisionCards,
  state,
  onStateChange,
  className,
}: DesignDrillProps) {
  const [uncontrolled, setUncontrolled] = useState<DesignDrillState>(() =>
    createDefaultDesignDrillState(estimator?.inputs),
  );

  const current = state ?? uncontrolled;

  const commit = (next: DesignDrillState) => {
    if (!state) {
      setUncontrolled(next);
    }
    onStateChange?.(next);
  };

  const resolvedInputs = useMemo(() => {
    const out: Record<string, number> = {};
    for (const inp of estimator?.inputs ?? []) {
      out[inp.id] = current.inputValues[inp.id] ?? inp.default;
    }
    return out;
  }, [current.inputValues, estimator?.inputs]);

  const evaluatedFormulas = useMemo(() => {
    if (!estimator) return [];
    const scope: Record<string, number> = { ...resolvedInputs };
    return estimator.formulas.map((formula) => {
      const value = evaluateEstimatorExpression(formula.expression, scope);
      if (value !== null) {
        scope[formula.id] = value;
      }
      const status = computeSanityStatus(
        value,
        formula.minExpected,
        formula.maxExpected,
      );
      return {
        formula,
        value,
        status,
        band: formatExpectedBand(
          formula.minExpected,
          formula.maxExpected,
          formula.unit,
          formula.precision,
        ),
      };
    });
  }, [estimator, resolvedInputs]);

  const answeredCardCount = decisionCards.filter((card) =>
    Boolean(current.selectedOptions[card.id]),
  ).length;

  const inputsModified = Boolean(
    estimator?.inputs.some(
      (inp) => (current.inputValues[inp.id] ?? inp.default) !== inp.default,
    ),
  );

  const handleResetEstimator = () => {
    if (!estimator) return;
    const defaults: Record<string, number> = {};
    for (const inp of estimator.inputs) {
      defaults[inp.id] = inp.default;
    }
    commit({
      ...current,
      inputValues: defaults,
    });
  };

  return (
    <section
      className={`al-design-drill${className ? ` ${className}` : ""}`}
      aria-label={`Design drill: ${title}`}
    >
      <header className="al-design-drill__header">
        <div className="al-design-drill__heading">
          <span className="al-worked__kicker">DESIGN DRILL</span>
          <h3 className="al-design-drill__title">{title}</h3>
        </div>
        {decisionCards.length > 0 && (
          <span
            className="al-sandbox__score al-tabular"
            data-state={
              answeredCardCount === decisionCards.length ? "pass" : "idle"
            }
          >
            {answeredCardCount} / {decisionCards.length} DECISIONS
          </span>
        )}
      </header>

      <div className="al-design-drill__scenario">
        <InlineFormattedText text={scenario} />
      </div>

      {estimator && (
        <div className="al-design-drill__estimator">
          <div className="al-design-drill__section-head">
            <div>
              <span className="al-worked__kicker">CAPACITY ESTIMATOR</span>
              <span className="al-design-drill__section-sub">
                Drag or click any parameter to test envelope bounds
              </span>
            </div>
            <button
              type="button"
              className="al-sandbox__btn"
              disabled={!inputsModified}
              onClick={handleResetEstimator}
            >
              Reset Defaults
            </button>
          </div>

          <div className="al-design-drill__inputs">
            {estimator.inputs.map((inp) => {
              const val = resolvedInputs[inp.id] ?? inp.default;
              return (
                <div key={inp.id} className="al-design-drill__input-cell">
                  <span className="al-design-drill__input-label">
                    {inp.label}
                  </span>
                  <div className="al-design-drill__input-control">
                    <ScrubbableNumber
                      value={val}
                      min={inp.min}
                      max={inp.max}
                      step={inp.step}
                      unit={inp.unit}
                      precision={inp.precision}
                      label={inp.label}
                      onChange={(nextVal) =>
                        commit({
                          ...current,
                          inputValues: {
                            ...resolvedInputs,
                            [inp.id]: nextVal,
                          },
                        })
                      }
                    />
                    <span className="al-design-drill__input-range al-tabular">
                      [{formatEstimatorValue(inp.min, inp.precision)}–
                      {formatEstimatorValue(inp.max, inp.precision)}]
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="al-worked__table-scroll">
            <table className="al-design-drill__table">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  <th scope="col">Formula</th>
                  <th scope="col" className="al-design-drill__num-col">
                    Estimate
                  </th>
                  <th scope="col">Sanity Bound</th>
                </tr>
              </thead>
              <tbody>
                {evaluatedFormulas.map(({ formula, value, status, band }) => (
                  <tr key={formula.id} data-status={status}>
                    <td>
                      <div className="al-design-drill__metric-name">
                        {formula.label}
                      </div>
                      {formula.note && (
                        <div className="al-design-drill__metric-note">
                          {formula.note}
                        </div>
                      )}
                    </td>
                    <td>
                      <code className="al-design-drill__expr">
                        {formula.expression}
                      </code>
                    </td>
                    <td className="al-design-drill__num-col al-tabular">
                      <span className="al-design-drill__val">
                        {value === null
                          ? "ERR"
                          : formatEstimatorValue(value, formula.precision)}
                      </span>
                      {formula.unit && value !== null && (
                        <span className="al-design-drill__unit">
                          {" "}
                          {formula.unit}
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="al-design-drill__sanity">
                        {status !== "neutral" && (
                          <span
                            className="al-design-drill__bound-badge"
                            data-status={status}
                          >
                            {status === "ok"
                              ? "IN RANGE"
                              : status === "low"
                                ? "LOW"
                                : status === "high"
                                  ? "OVER BOUND"
                                  : "INVALID"}
                          </span>
                        )}
                        {band && (
                          <span className="al-design-drill__band al-tabular">
                            {band}
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {decisionCards.length > 0 && (
        <div className="al-design-drill__decisions">
          <div className="al-design-drill__section-head">
            <span className="al-worked__kicker">
              ARCHITECTURE DECISION MATRIX
            </span>
          </div>

          {decisionCards.map((card, cardIdx) => {
            const selectedId = current.selectedOptions[card.id];
            const selectedOption = card.options.find(
              (opt) => opt.id === selectedId,
            );
            const comparingAll = Boolean(current.comparedCards[card.id]);

            return (
              <article key={card.id} className="al-design-drill__card">
                <div className="al-design-drill__card-head">
                  <span className="al-worked__step-index al-tabular">
                    D{String(cardIdx + 1).padStart(2, "0")}
                  </span>
                  <h4 className="al-design-drill__card-prompt">
                    <InlineFormattedText text={card.prompt} />
                  </h4>
                </div>

                <div className="al-design-drill__options">
                  {card.options.map((opt, optIdx) => {
                    const isSelected = selectedId === opt.id;
                    const optState = !isSelected
                      ? "idle"
                      : opt.recommended
                        ? "recommended"
                        : "tradeoff";
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className="al-design-drill__option"
                        data-selected={isSelected ? "true" : "false"}
                        data-state={optState}
                        aria-pressed={isSelected}
                        onClick={() =>
                          commit({
                            ...current,
                            selectedOptions: {
                              ...current.selectedOptions,
                              [card.id]: opt.id,
                            },
                          })
                        }
                      >
                        <span className="al-gate__option-key">
                          {String.fromCharCode(65 + optIdx)}
                        </span>
                        <span className="al-design-drill__option-label">
                          {opt.label}
                        </span>
                        {selectedId && opt.recommended && (
                          <span className="al-design-drill__rec-pill">
                            RECOMMENDED
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {selectedOption && (
                  <div
                    className="al-design-drill__feedback"
                    data-recommended={selectedOption.recommended ? "true" : "false"}
                  >
                    <div className="al-design-drill__feedback-head">
                      <span className="al-design-drill__feedback-kicker">
                        {selectedOption.recommended
                          ? "RECOMMENDED ARCHITECTURE"
                          : "VIABLE TRADE-OFF · COMPARE RECOMMENDED"}
                      </span>
                      <button
                        type="button"
                        className="al-sandbox__btn"
                        data-active={comparingAll ? "true" : "false"}
                        onClick={() =>
                          commit({
                            ...current,
                            comparedCards: {
                              ...current.comparedCards,
                              [card.id]: !comparingAll,
                            },
                          })
                        }
                      >
                        {comparingAll ? "Hide Full Matrix" : "Compare All Options"}
                      </button>
                    </div>

                    {selectedOption.rationale && (
                      <p className="al-design-drill__rationale">
                        <InlineFormattedText text={selectedOption.rationale} />
                      </p>
                    )}

                    <dl className="al-design-drill__rubric">
                      <div>
                        <dt>Trade-offs</dt>
                        <dd>
                          <InlineFormattedText text={selectedOption.tradeOffs} />
                        </dd>
                      </div>
                      <div>
                        <dt>Failure Modes</dt>
                        <dd>
                          <InlineFormattedText text={selectedOption.failureModes} />
                        </dd>
                      </div>
                      <div>
                        <dt>Latency Impact</dt>
                        <dd className="al-tabular">
                          {selectedOption.latencyImpact}
                        </dd>
                      </div>
                      <div>
                        <dt>Cost Impact</dt>
                        <dd className="al-tabular">{selectedOption.costImpact}</dd>
                      </div>
                    </dl>

                    {comparingAll && (
                      <div className="al-worked__table-scroll">
                        <table className="al-design-drill__compare-table">
                          <thead>
                            <tr>
                              <th scope="col">Option</th>
                              <th scope="col">Latency</th>
                              <th scope="col">Cost</th>
                              <th scope="col">Failure Modes</th>
                            </tr>
                          </thead>
                          <tbody>
                            {card.options.map((opt) => (
                              <tr
                                key={opt.id}
                                data-recommended={opt.recommended ? "true" : "false"}
                                data-selected={opt.id === selectedId ? "true" : "false"}
                              >
                                <td>
                                  <strong>{opt.label}</strong>
                                  {opt.recommended && (
                                    <span className="al-design-drill__rec-pill">
                                      REC
                                    </span>
                                  )}
                                </td>
                                <td className="al-tabular">{opt.latencyImpact}</td>
                                <td className="al-tabular">{opt.costImpact}</td>
                                <td>{opt.failureModes}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
