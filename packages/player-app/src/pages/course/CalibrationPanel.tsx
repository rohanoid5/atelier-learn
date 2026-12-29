import React, { useMemo, useState } from "react";
import { InlineFormattedText } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

export function CalibrationPanel() {
  const {
    manifest,
    calibration,
    calibrationOpen,
    setCalibrationOpen,
    submitCalibration,
    skipCalibration,
  } = useCourseRuntime();

  const questions = manifest.calibrationQuestions;
  const [draftAnswers, setDraftAnswers] = useState<Record<string, number>>(
    () => ({ ...calibration.answers }),
  );
  const [lastResult, setLastResult] = useState<{
    correctCount: number;
    preMasteredIds: string[];
  } | null>(null);

  const nodeById = useMemo(
    () => new Map(manifest.nodes.map((n) => [n.id, n])),
    [manifest.nodes],
  );

  const totalBudgetMinutes =
    manifest.request.timeBudget.days * manifest.request.timeBudget.minutesPerDay;

  const potentialMinutesSaved = useMemo(() => {
    const uniqueNodeIds = new Set(questions.map((q) => q.unlocksNodeId));
    let sum = 0;
    for (const id of uniqueNodeIds) {
      sum += nodeById.get(id)?.estimatedMinutes ?? 0;
    }
    return sum;
  }, [nodeById, questions]);

  const savedMinutesFromLastResult = useMemo(() => {
    if (!lastResult) return 0;
    const uniqueIds = new Set(lastResult.preMasteredIds);
    let sum = 0;
    for (const id of uniqueIds) {
      sum += nodeById.get(id)?.estimatedMinutes ?? 0;
    }
    return sum;
  }, [lastResult, nodeById]);

  if (!calibrationOpen || questions.length === 0) return null;

  const answeredCount = questions.filter((q) => draftAnswers[q.id] !== undefined).length;
  const allAnswered = answeredCount === questions.length;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = submitCalibration(draftAnswers);
    setLastResult(result);
  };

  return (
    <section
      className="al-calibration"
      aria-label="Skip what you know: mastery calibration"
      data-testid="calibration-panel"
    >
      <div className="al-calibration__head">
        <div>
          <span className="al-calibration__eyebrow">
            SKIP WHAT YOU KNOW · MASTERY CALIBRATION
          </span>
          <h2 className="al-calibration__title">
            Pre-test {questions.length} foundational concept
            {questions.length === 1 ? "" : "s"}
            {potentialMinutesSaved > 0 ? (
              <span className="al-calibration__potential">
                {" "}
                · skip up to {potentialMinutesSaved}m
              </span>
            ) : null}
          </h2>
          <p className="al-calibration__sub">
            A correct answer gives you credit for the corresponding lesson. Use your
            {" "}{totalBudgetMinutes}m budget for the topics you still need to learn.
          </p>
        </div>
        <div className="al-calibration__actions">
          <span className="al-calibration__counter">
            {String(answeredCount).padStart(2, "0")}/
            {String(questions.length).padStart(2, "0")} ANSWERED
          </span>
          <button
            type="button"
            className="al-course-btn"
            onClick={skipCalibration}
          >
            Skip calibration
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="al-calibration__form">
        <ol className="al-calibration__list">
          {questions.map((q, idx) => {
            const selected = draftAnswers[q.id];
            const targetNode = nodeById.get(q.unlocksNodeId);
            const unlocksTitle = targetNode?.title ?? q.unlocksNodeId;
            return (
              <li key={q.id} className="al-calibration__question">
                <div className="al-calibration__q-meta">
                  <span className="al-calibration__q-num">
                    Q{String(idx + 1).padStart(2, "0")}
                  </span>
                  <span className="al-calibration__q-unlocks">
                    Unlocks: <InlineFormattedText text={unlocksTitle} />
                    {targetNode ? ` · ${targetNode.estimatedMinutes}m` : ""}
                  </span>
                </div>
                <div className="al-calibration__q-text">
                  <InlineFormattedText text={q.question} blockifyCode />
                </div>
                <div
                  className="al-calibration__options"
                  role="radiogroup"
                  aria-label={q.question}
                >
                  {q.options.map((opt, optIdx) => {
                    const isSelected = selected === optIdx;
                    const showOutcome = lastResult !== null;
                    const isCorrectOpt = optIdx === q.correctIndex;
                    let outcome: "idle" | "correct" | "incorrect" = "idle";
                    if (showOutcome && isSelected) {
                      outcome = isCorrectOpt ? "correct" : "incorrect";
                    } else if (showOutcome && isCorrectOpt) {
                      outcome = "correct";
                    }
                    return (
                      <label
                        key={`${q.id}-${optIdx}`}
                        className="al-calibration__option"
                        data-selected={isSelected ? "true" : "false"}
                        data-outcome={outcome}
                      >
                        <input
                          type="radio"
                          name={`cal-${q.id}`}
                          checked={isSelected}
                          onChange={() =>
                            setDraftAnswers((prev) => ({
                              ...prev,
                              [q.id]: optIdx,
                            }))
                          }
                        />
                        <span className="al-calibration__option-label">
                          <InlineFormattedText text={opt} />
                        </span>
                      </label>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>

        {lastResult ? (
          <div className="al-calibration__result" role="status" aria-live="polite">
            <strong>
              Calibration complete: {lastResult.correctCount}/{questions.length}{" "}
              verified.
            </strong>{" "}
            {lastResult.preMasteredIds.length > 0 ? (
              <span>
                Pre-mastered{" "}
                {lastResult.preMasteredIds
                  .map((id) => nodeById.get(id)?.title ?? id)
                  .join(", ")}
                {savedMinutesFromLastResult > 0
                  ? ` — ${savedMinutesFromLastResult} min saved from your ${totalBudgetMinutes}m budget.`
                  : "."}
              </span>
            ) : (
              <span>
                All foundational nodes remain in your active path.
              </span>
            )}
          </div>
        ) : null}

        <div className="al-calibration__foot">
          <button
            type="submit"
            className="al-course-btn al-course-btn--primary"
            disabled={!allAnswered}
          >
            Apply Calibration
          </button>
          {lastResult || calibration.completed ? (
            <button
              type="button"
              className="al-course-btn"
              onClick={() => setCalibrationOpen(false)}
            >
              Start Study Path
            </button>
          ) : null}
        </div>
      </form>
    </section>
  );
}
