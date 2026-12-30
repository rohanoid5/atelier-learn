import { useState } from "react";
import type { ParameterBarProps, ParameterItem } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import type { ExperimentSnapshot } from "../../runtime/persistence";
import { useFlag } from "../../flags";
import { MentorTip } from "./MentorCoaching";

function Comparison({ parameters, before, after }: {
  parameters: ParameterItem[];
  before: ExperimentSnapshot;
  after: ExperimentSnapshot;
}) {
  const inputs = parameters.map(({ id, label, unit }) => ({
    label,
    a: `${before.params[id] ?? "—"} ${unit ?? ""}`,
    b: `${after.params[id] ?? "—"} ${unit ?? ""}`,
  }));
  const outputs = Object.entries(before.readouts).map(([label, a]) => ({
    label, a, b: after.readouts[label] ?? "—",
  }));
  return (
    <table className="al-experiment__table" aria-label="Simulation comparison">
      <thead><tr><th>Setting or result</th><th>Before</th><th>After</th></tr></thead>
      <tbody>
        {[...inputs, ...outputs].map(({ label, a, b }, index) => (
          <tr key={index} data-changed={a !== b}>
            <th scope="row">{label}</th><td>{a}</td><td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ExperimentLab({ nodeId, blockKey, parameters = [], readouts = [], experiment }: {
  nodeId: string;
  blockKey: string;
} & Pick<ParameterBarProps, "parameters" | "readouts" | "experiment">) {
  const { state, updateLessonNotes, getNodeParams, restoreNodeParams } = useCourseRuntime();
  const [metric, setMetric] = useState(readouts[0]?.label);
  const coaching = useFlag("adaptive-mentor") === "on";
  const notes = state.lessonNotes[blockKey];
  const note = notes?.reflection ?? "";
  const prediction = notes?.prediction;
  const saved = notes?.comparisons ?? [];
  if (!parameters.length || !readouts.length) return null;
  const current: ExperimentSnapshot = {
    params: { ...getNodeParams(nodeId), ...Object.fromEntries(parameters.map((p) => [p.id, p.value])) },
    readouts: Object.fromEntries(readouts.map((r) => [r.label, String(r.value)])),
  };
  const changed = prediction && Object.entries(current.params).some(([id, value]) =>
    value !== prediction.baseline.params[id]);
  const matched = prediction && prediction.expectChange ===
    (current.readouts[prediction.metric] !== prediction.baseline.readouts[prediction.metric]);
  const changedControls = prediction ? parameters.filter((p) => p.value !== prediction.baseline.params[p.id]) : [];
  const predict = (expectChange: boolean) => {
    if (metric) updateLessonNotes(blockKey, { prediction: { baseline: current, metric, expectChange } });
  };
  return (
    <details className="al-experiment al-tabular" open={Boolean(prediction || state.lessonNotes[nodeId]?.step === blockKey)}>
      <summary>Try an experiment{saved.length ? ` · ${saved.length} saved` : ""}</summary>
      {experiment && <p><strong>Target:</strong> {experiment.goal}</p>}
      {!prediction ? (
        <>
          <label>Before changing a control, predict what happens to{" "}
            <select value={metric} onChange={(event) => setMetric(event.target.value)} aria-label="Result to predict">
              {readouts.map((r) => <option key={r.label}>{r.label}</option>)}
            </select>
          </label>
          <div className="al-course-bar__group">
            <button type="button" className="al-course-btn" onClick={() => predict(true)}>It will change</button>
            <button type="button" className="al-course-btn" onClick={() => predict(false)}>It will stay the same</button>
          </div>
        </>
      ) : (
        <>
          <p>You predicted <strong>{prediction.metric}</strong> would {prediction.expectChange ? "change" : "stay the same"}. Move one control above and compare.</p>
          <Comparison parameters={parameters} before={prediction.baseline} after={current} />
          {changed && (
            <>
              <p role="status">
                {matched ? "Your prediction matched." : "The result differed from your prediction."}
                {experiment && (experiment.reached ? " Target reached." : " Target not yet reached.")}
              </p>
              {experiment && <p>{experiment.explanation}</p>}
              {coaching && !matched && (
                <MentorTip nodeId={nodeId} id={`prediction:${blockKey}:${prediction.metric}`} title="Mentor · Test your prediction">
                  <p>{changedControls.length === 1
                    ? `Move ${changedControls[0]!.label} one step back. Does ${prediction.metric} respond gradually or only at a threshold?`
                    : `Restore the starting values. Change only ${parameters[0]!.label} and watch ${prediction.metric}.`}</p>
                  <button type="button" className="al-course-btn" onClick={() => restoreNodeParams(nodeId, prediction.baseline.params)}>
                    Restore starting values
                  </button>
                </MentorTip>
              )}
              <label>What explains the difference?
                <textarea className="al-intake-input" rows={2} value={note}
                  onChange={(event) => updateLessonNotes(blockKey, { reflection: event.target.value })} />
              </label>
            </>
          )}
          <div className="al-course-bar__group">
            {changed && (
              <button type="button" className="al-course-btn al-course-btn--primary" onClick={() => {
                updateLessonNotes(blockKey, {
                  comparisons: [...saved, { ...prediction, result: current, note: note.trim() }],
                  prediction: undefined,
                  reflection: undefined,
                });
              }}>Save comparison</button>
            )}
            <button type="button" className="al-course-btn" onClick={() => {
              updateLessonNotes(blockKey, { prediction: undefined, reflection: undefined });
            }}>Clear prediction</button>
          </div>
        </>
      )}
      {saved.map((entry, index) => (
        <details key={index}>
          <summary>Comparison {index + 1} · {entry.metric}</summary>
          <p>Prediction: {entry.expectChange ? "change" : "no change"}. {entry.note}</p>
          <Comparison parameters={parameters} before={entry.baseline} after={entry.result} />
          <div className="al-course-bar__group">
            <button type="button" className="al-course-btn" onClick={() => restoreNodeParams(nodeId, entry.baseline.params)}>Restore before</button>
            <button type="button" className="al-course-btn" onClick={() => restoreNodeParams(nodeId, entry.result.params)}>Restore after</button>
            <button type="button" className="al-course-btn" onClick={() => updateLessonNotes(blockKey, {
              comparisons: saved.filter((_, i) => i !== index),
            })}>Remove comparison</button>
          </div>
        </details>
      ))}
    </details>
  );
}
