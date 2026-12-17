import React from "react";
import type { CourseManifest } from "@atelier/schema";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

type FeynmanBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "feynman-challenger" }
>;

export function FeynmanChallengerBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: FeynmanBlockData;
}) {
  const { getFeynmanState, setFeynmanState } = useCourseRuntime();
  const state = getFeynmanState(blockKey);

  const checkedSet = new Set(state.checkedRubricIndices);
  const rubricTotal = block.rubricKeyPoints.length;
  const rubricChecked = checkedSet.size;
  const explanationReady = state.explanation.trim().length > 0;
  const isComplete = explanationReady && rubricChecked >= rubricTotal;

  const toggleRubricPoint = (idx: number) => {
    const next = new Set(state.checkedRubricIndices);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setFeynmanState(nodeId, blockKey, {
      ...state,
      checkedRubricIndices: [...next].sort((a, b) => a - b),
    });
  };

  const revealNextProbe = () => {
    setFeynmanState(nodeId, blockKey, {
      ...state,
      revealedProbes: Math.min(block.edgeCaseProbes.length, state.revealedProbes + 1),
    });
  };

  const visibleProbes = block.edgeCaseProbes.slice(
    0,
    Math.max(1, state.revealedProbes),
  );

  return (
    <section
      className="al-feynman"
      aria-label={`Feynman Teach-Back Challenger: ${block.persona}`}
    >
      <div className="al-feynman__head">
        <div>
          <span className="al-feynman__eyebrow">TEACH-BACK · FEYNMAN CHALLENGER</span>
          <h3 className="al-feynman__persona">{block.persona}</h3>
        </div>
        <span
          className="al-feynman__status"
          data-complete={isComplete ? "true" : "false"}
        >
          RUBRIC {String(rubricChecked).padStart(2, "0")}/
          {String(rubricTotal).padStart(2, "0")}
          {isComplete ? " · VERIFIED" : ""}
        </span>
      </div>

      <blockquote className="al-feynman__challenge">
        “{block.openingChallenge}”
      </blockquote>

      <div className="al-feynman__field">
        <label htmlFor={`feynman-${blockKey}`} className="al-feynman__label">
          Your plain-language explanation
        </label>
        <textarea
          id={`feynman-${blockKey}`}
          className="al-feynman__textarea"
          rows={4}
          placeholder="Explain the mechanism in your own words without hiding behind jargon…"
          value={state.explanation}
          onChange={(e) =>
            setFeynmanState(nodeId, blockKey, {
              ...state,
              explanation: e.target.value,
            })
          }
        />
      </div>

      <div className="al-feynman__probes">
        <div className="al-feynman__subhead">
          <span>
            EDGE-CASE PROBES ({visibleProbes.length}/{block.edgeCaseProbes.length})
          </span>
          {visibleProbes.length < block.edgeCaseProbes.length ? (
            <button
              type="button"
              className="al-course-btn"
              onClick={revealNextProbe}
            >
              Next Probe ({visibleProbes.length + 1}/{block.edgeCaseProbes.length})
            </button>
          ) : null}
        </div>

        <ol className="al-feynman__probe-list">
          {visibleProbes.map((probe, idx) => (
            <li key={probe} className="al-feynman__probe-item">
              <div className="al-feynman__probe-q">
                <span className="al-feynman__probe-num">
                  P{String(idx + 1).padStart(2, "0")}
                </span>
                <span>{probe}</span>
              </div>
              <textarea
                aria-label={`Response to probe ${idx + 1}`}
                className="al-feynman__probe-input"
                rows={2}
                placeholder="Address this edge case…"
                value={state.probeResponses[idx] ?? ""}
                onChange={(e) =>
                  setFeynmanState(nodeId, blockKey, {
                    ...state,
                    probeResponses: {
                      ...state.probeResponses,
                      [idx]: e.target.value,
                    },
                  })
                }
              />
            </li>
          ))}
        </ol>
      </div>

      <div className="al-feynman__rubric">
        <div className="al-feynman__subhead">
          <span>SELF-AUDIT RUBRIC</span>
          <span>Check each key point covered in your response</span>
        </div>
        <ul className="al-feynman__rubric-list">
          {block.rubricKeyPoints.map((point, idx) => {
            const checked = checkedSet.has(idx);
            return (
              <li key={point} className="al-feynman__rubric-item">
                <label className="al-feynman__rubric-label">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRubricPoint(idx)}
                  />
                  <span>{point}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
