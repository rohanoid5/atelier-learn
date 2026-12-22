import React from "react";
import { InlineFormattedText } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

export function CapstoneView() {
  const {
    manifest,
    state,
    visibleNodes,
    getNodeMastery,
    setActiveView,
    toggleCapstoneRubric,
    setCapstoneNotes,
  } = useCourseRuntime();

  const { capstone } = manifest;
  const checkedSet = new Set(state.capstone.checkedRubricIndices);
  const rubricTotal = capstone.evaluationRubric.length;
  const rubricChecked = checkedSet.size;

  const masteredNodes = visibleNodes.filter((n) => {
    const status = getNodeMastery(n.id);
    return status === "mastered" || status === "pre-mastered";
  }).length;

  return (
    <main className="al-capstone" aria-label="Course Capstone">
      <div className="al-capstone__inner">
        <div className="al-capstone__kicker">
          <span>CAPSTONE SYNTHESIS &amp; EVALUATION RUBRIC</span>
          <span className="al-tabular">
            {capstone.estimatedMinutes} MIN · NODES READY{" "}
            {String(masteredNodes).padStart(2, "0")}/
            {String(visibleNodes.length).padStart(2, "0")}
          </span>
        </div>

        <h1 className="al-capstone__title">{capstone.title}</h1>
        <div className="al-capstone__brief">
          <InlineFormattedText text={capstone.brief} blockifyCode />
        </div>

        <section className="al-capstone__section" aria-labelledby="capstone-rubric-h">
          <div className="al-capstone__section-head">
            <h2 id="capstone-rubric-h" className="al-capstone__h2">
              Evaluation Rubric
            </h2>
            <span
              className="al-capstone__score"
              data-complete={
                rubricTotal > 0 && rubricChecked === rubricTotal ? "true" : "false"
              }
            >
              {String(rubricChecked).padStart(2, "0")}/
              {String(rubricTotal).padStart(2, "0")} CRITERIA MET
            </span>
          </div>

          <ul className="al-capstone__rubric">
            {capstone.evaluationRubric.map((criterion, idx) => {
              const checked = checkedSet.has(idx);
              return (
                <li
                  key={criterion}
                  className="al-capstone__criterion"
                  data-checked={checked ? "true" : "false"}
                >
                  <label className="al-capstone__criterion-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCapstoneRubric(idx)}
                    />
                    <span className="al-capstone__criterion-idx">
                      R{String(idx + 1).padStart(2, "0")}
                    </span>
                    <span>
                      <InlineFormattedText text={criterion} />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="al-capstone__section" aria-labelledby="capstone-notes-h">
          <label
            id="capstone-notes-h"
            htmlFor="capstone-notes-textarea"
            className="al-capstone__h2"
          >
            Architecture Notes &amp; Self-Review Evidence
          </label>
          <textarea
            id="capstone-notes-textarea"
            className="al-capstone__notes"
            rows={6}
            placeholder="Record links to your implementation, benchmark measurements, or trade-off notes…"
            value={state.capstone.notes}
            onChange={(e) => setCapstoneNotes(e.target.value)}
          />
        </section>

        <div className="al-capstone__actions">
          <button
            type="button"
            className="al-course-btn"
            onClick={() => setActiveView("nodes")}
          >
            ← Return to Concept Nodes
          </button>
        </div>
      </div>
    </main>
  );
}
