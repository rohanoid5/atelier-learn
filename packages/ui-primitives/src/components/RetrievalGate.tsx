import React, { useState } from "react";
import { InlineFormattedText } from "./InlineFormattedText";

export interface RetrievalGateOption {
  id: string;
  label: string;
  diagnosticFeedback: string;
}

export interface RetrievalGateState {
  selectedId: string | null;
  attempts: number;
  revealed: boolean;
}

export interface RetrievalGateProps {
  timing: "pre-test" | "interleaved-check";
  prompt: string;
  options: RetrievalGateOption[];
  correctOptionId: string;
  /** Optional controlled state (for hoisted persistence across layout switches) */
  state?: RetrievalGateState;
  onStateChange?: (state: RetrievalGateState) => void;
  onAnswer?: (result: {
    selectedId: string;
    correct: boolean;
    attempts: number;
  }) => void;
  className?: string;
}

const OPTION_KEYS = ["A", "B", "C", "D", "E", "F"];

export function RetrievalGate({
  timing,
  prompt,
  options,
  correctOptionId,
  state,
  onStateChange,
  onAnswer,
  className,
}: RetrievalGateProps) {
  const [internalState, setInternalState] = useState<RetrievalGateState>({
    selectedId: null,
    attempts: 0,
    revealed: false,
  });

  const currentState = state ?? internalState;
  const { selectedId, attempts, revealed } = currentState;

  const updateState = (next: RetrievalGateState) => {
    if (state === undefined) {
      setInternalState(next);
    }
    onStateChange?.(next);
  };

  const selectedOption = options.find((opt) => opt.id === selectedId) ?? null;
  const correctOption = options.find((opt) => opt.id === correctOptionId) ?? null;
  const isCorrect = selectedId !== null && selectedId === correctOptionId;

  const handleSelect = (optionId: string) => {
    const nextAttempts = attempts + 1;
    updateState({
      selectedId: optionId,
      attempts: nextAttempts,
      revealed: false,
    });
    onAnswer?.({
      selectedId: optionId,
      correct: optionId === correctOptionId,
      attempts: nextAttempts,
    });
  };

  const handleReset = () => {
    updateState({
      selectedId: null,
      attempts: 0,
      revealed: false,
    });
  };

  const activeFeedback = revealed ? correctOption : selectedOption;
  const feedbackOutcome = revealed || isCorrect ? "pass" : "fail";

  return (
    <section
      className={`al-gate${className ? ` ${className}` : ""}`}
      aria-label={timing === "pre-test" ? "Pre-test retrieval check" : "Interleaved recall check"}
    >
      <div className="al-gate__header">
        <span className="al-gate__eyebrow">
          {timing === "pre-test"
            ? "Pre-Test · Retrieval Priming"
            : "Interleaved Check · Spaced Recall"}
        </span>
        <span className="al-gate__meta">
          <span>
            ATTEMPTS {String(attempts).padStart(2, "0")}
          </span>
          {selectedId !== null ? (
            <span>· {isCorrect ? "CALIBRATED" : "MISCONCEPTION"}</span>
          ) : null}
        </span>
      </div>

      <div className="al-gate__prompt">
        <InlineFormattedText text={prompt} blockifyCode />
      </div>

      <div className="al-gate__options" role="group" aria-label="Answer choices">
        {options.map((opt, index) => {
          const isSelected = selectedId === opt.id;
          const isRevealedCorrect = revealed && opt.id === correctOptionId;
          let state: "idle" | "correct" | "incorrect" = "idle";
          if (isSelected) {
            state = opt.id === correctOptionId ? "correct" : "incorrect";
          } else if (isRevealedCorrect) {
            state = "correct";
          }

          return (
            <button
              key={opt.id}
              type="button"
              className="al-gate__option"
              data-state={state}
              aria-pressed={isSelected}
              onClick={() => handleSelect(opt.id)}
            >
              <span className="al-gate__option-key">
                {OPTION_KEYS[index] ?? String(index + 1)}
              </span>
              <span className="al-gate__option-label">
                <InlineFormattedText text={opt.label} />
              </span>
            </button>
          );
        })}
      </div>

      {activeFeedback ? (
        <div
          className="al-gate__feedback"
          data-outcome={feedbackOutcome}
          role="status"
          aria-live="polite"
        >
          <div className="al-gate__feedback-title">
            <span>
              {revealed
                ? "Target Model Revealed"
                : isCorrect
                  ? "Verified Retrieval"
                  : "Diagnostic Feedback"}
            </span>
          </div>
          <div>
            <InlineFormattedText text={activeFeedback.diagnosticFeedback} />
          </div>

          <div className="al-gate__footer">
            {!isCorrect && !revealed ? (
              <button
                type="button"
                className="al-gate__action"
                onClick={() =>
                  updateState({ selectedId, attempts, revealed: true })
                }
              >
                Reveal rationale
              </button>
            ) : null}
            <button
              type="button"
              className="al-gate__action"
              onClick={handleReset}
            >
              Reset check
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
