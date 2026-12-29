import { useId, useState } from "react";
import type { CourseManifest } from "@atelier/schema";
import { InlineFormattedText, RetrievalGate } from "@atelier/ui-primitives";
import { makeBlockKey, useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { extractRecallChallenge } from "../../runtime/spacedReview";

type Node = CourseManifest["nodes"][number];

export interface GuideStep {
  key: string;
  label: string;
  prompt: string;
}

export function lessonSteps(node: Node): GuideStep[] {
  const task = node.blocks.find((block) => block.kind === "fault-sandbox" ||
    block.kind === "exercise-set" || block.kind === "design-drill" || block.kind === "teach-back-challenge");
  const purpose = task?.kind === "fault-sandbox" ? task.scenarioTitle
    : task?.kind === "teach-back-challenge" ? task.openingChallenge : task?.title;
  const steps = node.blocks.map((block, index) => {
    const key = makeBlockKey(node.id, index);
    switch (block.kind) {
      case "retrieval-gate":
        return { key, label: "Challenge", prompt: "Commit to an answer before reading the explanation." };
      case "prose":
        if (index === 0 && purpose) {
          return { key, label: "Challenge", prompt: `Before reading, think about how you would approach this: ${purpose}` };
        }
        if (node.blocks[index - 1]?.kind === "prose") {
          return { key, label: "Explain", prompt: "Which assumption does this explanation rely on? Think of a case where it breaks." };
        }
        return { key, label: "Intuition", prompt: "Look for the rule that makes this work. When might it fail?" };
      case "interactive-widget":
        return { key, label: "Experiment", prompt: "Predict a result below the simulation, then change one control at a time." };
      case "worked-example":
        return { key, label: "Walkthrough", prompt: "Predict the next state before advancing the trace." };
      case "fault-sandbox":
        return { key, label: "Debug", prompt: `Run the broken version first. What needs to change? ${block.assertionsDescription}` };
      case "exercise-set":
        return { key, label: "Practice", prompt: "Solve the first problem without hints, then test a boundary case." };
      case "design-drill":
        return { key, label: "Decide", prompt: "Estimate the cost first. Which trade-off would change your decision?" };
      case "teach-back-challenge":
        return { key, label: "Explain", prompt: "Explain the mechanism in your own words, using a concrete example." };
    }
  });
  return [
    ...steps,
    { key: `${node.id}::reflect`, label: "Reflect", prompt: purpose
      ? `What rule would you use next time? Apply it to this task: ${purpose}`
      : `What changed your mind about ${node.title}? Write down the rule you would use next time.` },
    { key: `${node.id}::recall`, label: "Recall", prompt: "Try this from memory. This check does not change mastery or scheduled reviews." },
  ];
}

function jumpTo(key: string) {
  requestAnimationFrame(() => {
    const target = document.getElementById(`guide-${key}`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "start" });
  });
}

export function GuideStart({ node, steps }: { node: Node; steps: GuideStep[] }) {
  const { state, updateLessonNotes } = useCourseRuntime();
  const current = steps.find((step) => step.key === state.lessonNotes[node.id]?.step);
  const select = (key: string) => {
    updateLessonNotes(node.id, { step: key });
    jumpTo(key);
  };
  return (
    <div className="al-lesson-guide" id={`guide-${node.id}`} tabIndex={-1}>
      {current ? (
        <div className="al-course-bar__group">
          <select aria-label="Lesson step" value={current.key} onChange={(e) => select(e.target.value)}>
            {steps.map((step, i) => <option key={step.key} value={step.key}>{i + 1}. {step.label}</option>)}
          </select>
          <button type="button" className="al-course-btn" onClick={() => jumpTo(current.key)}>Go to step</button>
          <button type="button" className="al-link-btn" onClick={() => updateLessonNotes(node.id, { step: undefined })}>
            Explore freely
          </button>
        </div>
      ) : (
        <div className="al-course-bar__group">
          <button type="button" className="al-course-btn" onClick={() => select(steps[0]!.key)}>
            Guide me
          </button>
          <span>{steps.length} steps · Explore in any order</span>
        </div>
      )}
    </div>
  );
}

interface GuidePosition {
  nodeId: string;
  steps: GuideStep[];
  index: number;
}

export function GuideMarker({ nodeId, steps, index }: GuidePosition) {
  const { updateLessonNotes } = useCourseRuntime();
  const gradientId = useId();
  const step = steps[index]!;
  const previous = steps[index - 1];
  return (
    <div className="al-lesson-guide al-lesson-guide--active" id={`guide-${step.key}`} tabIndex={-1}>
      <span className="al-intake__kicker">{index + 1} / {steps.length} · {step.label}</span>
      <svg key={step.key} className="al-guide-progress" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId}>
            <stop stopColor="var(--accent-interactive)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--accent-interactive)" />
          </linearGradient>
        </defs>
        <rect width={`${100 * (index + 1) / steps.length}%`} height="100%" fill={`url(#${gradientId})`} />
      </svg>
      <div><InlineFormattedText text={step.prompt} /></div>
      <div className="al-course-bar__group">
        {previous && <button type="button" className="al-course-btn" onClick={() => {
          updateLessonNotes(nodeId, { step: previous.key });
          jumpTo(previous.key);
        }}>Back</button>}
        <button type="button" className="al-link-btn" onClick={() => jumpTo(nodeId)}>All steps</button>
      </div>
    </div>
  );
}

export function GuideNext({ nodeId, steps, index }: GuidePosition) {
  const { updateLessonNotes } = useCourseRuntime();
  const next = steps[index + 1];
  return (
    <div className="al-guide-next">
      <button type="button" className="al-course-btn al-course-btn--primary" onClick={() => {
        updateLessonNotes(nodeId, { step: next?.key });
        jumpTo(next?.key ?? nodeId);
      }}>
        {next ? `Next: ${next.label}` : "Finish guide"}
      </button>
    </div>
  );
}

export function GuideWrapUp({ node, steps, index }: { node: Node; steps: GuideStep[]; index: number }) {
  const { manifest, state, updateLessonNotes } = useCourseRuntime();
  const [reveal, setReveal] = useState(false);
  const recall = extractRecallChallenge(manifest, node.id);
  const reflection = state.lessonNotes[node.id]?.reflection ?? "";
  const reflecting = index === steps.length - 2;
  const recalling = index === steps.length - 1;
  if (!reflecting && !recalling && !reflection) return null;
  return (
    <div className="al-guide-wrap">
      {(reflecting || recalling) && <GuideMarker nodeId={node.id} steps={steps} index={index} />}
      {!recalling && (
        <details open={reflecting}>
          <summary>My reflection</summary>
          <textarea
            aria-label="My reflection" className="al-intake-input" rows={3}
            value={reflection}
            onChange={(event) => updateLessonNotes(node.id, { reflection: event.target.value })}
          />
        </details>
      )}
      {recalling && (recall?.kind === "choice" ? (
        <RetrievalGate timing="interleaved-check" prompt={recall.prompt}
          options={recall.options} correctOptionId={recall.correctOptionId} />
      ) : (
        <>
          <InlineFormattedText text={recall?.prompt ?? `Explain ${node.title} without looking back.`} />
          <button type="button" className="al-course-btn" aria-expanded={reveal}
            onClick={() => setReveal(!reveal)}>
            {reveal ? "Hide checkpoints" : "Check your explanation"}
          </button>
          {reveal && <ul>
            {(recall?.checkpoints ?? ["Name the main rule.", "Give one example and one exception."]).map((item, i) =>
              <li key={i}><InlineFormattedText text={item} /></li>)}
          </ul>}
        </>
      ))}
      {(reflecting || recalling) && <GuideNext nodeId={node.id} steps={steps} index={index} />}
    </div>
  );
}
