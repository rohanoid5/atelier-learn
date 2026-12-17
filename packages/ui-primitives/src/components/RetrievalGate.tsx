import React, { useState } from "react";

export interface RetrievalGateOption {
  id: string;
  label: string;
  diagnosticFeedback: string;
}

export interface RetrievalGateProps {
  timing: "pre-test" | "interleaved-check";
  prompt: string;
  options: RetrievalGateOption[];
  correctOptionId: string;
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
  onAnswer,
  className,
}: RetrievalGateProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [revealed, setRevealed] = useState(false);

  const selectedOption = options.find((opt) => opt.id === selectedId) ?? null;
  const correctOption = options.find((opt) => opt.id === correctOptionId) ?? null;
  const isCorrect = selectedId !== null && selectedId === correctOptionId;

  const handleSelect = (optionId: string) => {
    const nextAttempts = attempts + 1;
    setSelectedId(optionId);
    setAttempts(nextAttempts);
    setRevealed(false);
    onAnswer?.({
      selectedId: optionId,
      correct: optionId === correctOptionId,
      attempts: nextAttempts,
    });
  };

  const handleReset = () => {
    setSelectedId(null);
    setAttempts(0);
    setRevealed(false);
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

      <p className="al-gate__prompt">{prompt}</p>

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
              <span>{opt.label}</span>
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
          <div>{activeFeedback.diagnosticFeedback}</div>

          <div className="al-gate__footer">
            {!isCorrect && !revealed ? (
              <button
                type="button"
                className="al-gate__action"
                onClick={() => setRevealed(true)}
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
