import { useState, type ReactNode } from "react";
import type { CourseManifest, ExerciseItem } from "@atelier/schema";
import {
  InlineFormattedText,
  isExerciseItemSolved,
  type ExerciseSetState,
  type FaultSandboxState,
} from "@atelier/ui-primitives";
import { useFlag } from "../../flags";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { isMastered, weakSpotReason } from "../../runtime/bookRuntime";
import { coachingHint, lessonSignals, nextExercise, sourceConflict } from "../../runtime/coaching";
import { canBringReviewForward, formatReviewCountdown } from "../../runtime/spacedReview";

type Node = CourseManifest["nodes"][number];

export function MentorTip({ nodeId, id, title, children }: {
  nodeId: string;
  id: string;
  title: string;
  children: ReactNode;
}) {
  const { state, updateLessonNotes } = useCourseRuntime();
  const dismissed = state.lessonNotes[nodeId]?.dismissedTips ?? [];
  if (dismissed.includes(id)) return null;
  return (
    <aside className="al-coaching" aria-label={title}>
      <div className="al-coaching__head">
        <strong>{title}</strong>
        <button type="button" className="al-link-btn" aria-label={`Dismiss ${title}`}
          onClick={() => updateLessonNotes(nodeId, {
            dismissedTips: [...dismissed.filter((key) => !id.startsWith("return:") || !key.startsWith("return:")), id],
          })}>
          Dismiss
        </button>
      </div>
      {children}
    </aside>
  );
}

type PracticeProps = {
  nodeId: string;
  blockKey: string;
} & (
  | { exercises: ExerciseItem[]; set: ExerciseSetState }
  | { sandbox: FaultSandboxState; hints: string[]; title: string; runtime: string }
);

export function PracticeCoach(props: PracticeProps) {
  const { nodeId, blockKey } = props;
  const { state, manifest, setExerciseSetState, setSandboxState, requestTutorPrompt,
    activeNodeId, setActiveNodeId } = useCourseRuntime();
  const enabled = useFlag("adaptive-mentor") === "on";
  if (!enabled || blockKey.includes("::bonus::")) return null;
  const exercise = "set" in props
    ? props.exercises.find((ex) => ex.id === props.set.activeExerciseId) : undefined;
  const key = exercise ? `${blockKey}::${exercise.id}` : blockKey;
  const item = "set" in props ? props.set.items[props.set.activeExerciseId] : props.sandbox;
  if (!item?.runCount) return null;
  const results = "results" in item ? item.results :
    [...(item.visibleResults ?? []), ...(item.hiddenResults ?? [])];
  if (!results?.length) return null;
  const failed = results.find((result) => !result.passed);
  const title = "sandbox" in props ? props.title : exercise?.title ?? exercise?.id;
  if (failed) {
    if ((state.lessonNotes[key]?.failureStreak ?? 0) < 2) return null;
    const hints = "sandbox" in props ? props.hints : exercise?.hintLadder ?? [];
    const next = hints[item.revealedHints];
    const reveal = () => {
      if ("sandbox" in props) {
        setSandboxState(nodeId, blockKey, { ...props.sandbox, revealedHints: item.revealedHints + 1 });
      } else {
        const id = props.set.activeExerciseId;
        const active = props.set.items[id]!;
        setExerciseSetState(nodeId, blockKey, {
          ...props.set, items: { ...props.set.items, [id]: { ...active, revealedHints: active.revealedHints + 1 } },
        });
      }
    };
    return (
      <MentorTip nodeId={nodeId} id={`retry:${key}`} title="Mentor · Try a smaller case">
        <p><InlineFormattedText text={coachingHint(failed, hints[item.revealedHints - 1])} /></p>
        {next && <button type="button" className="al-course-btn" onClick={reveal}>
          Show next hint
        </button>}
      </MentorTip>
    );
  }
  if ("visibleResults" in item && !isExerciseItemSolved(item)) return null;
  const node = manifest.nodes.find((entry) => entry.id === nodeId);
  if (!node) return null;
  const reinforce = lessonSignals(node, state).recommendation === "reinforce";
  const next = "set" in props && nextExercise(props.exercises, props.set, reinforce);
  const runtime = "sandbox" in props ? props.runtime : exercise?.runtime;
  return (
    <MentorTip nodeId={nodeId} id={`passed:${key}`} title="Mentor · Checks passed">
      <p>{reinforce ? "Try another problem without hints before increasing difficulty."
        : "Test the same idea against a harder constraint."}</p>
      {next && "set" in props ? (
        <button type="button" className="al-course-btn" onClick={() =>
          setExerciseSetState(nodeId, blockKey, { ...props.set, activeExerciseId: next.id })}>
          Try {next.difficulty}: {next.title ?? next.id}
        </button>
      ) : (
        <button type="button" className="al-course-btn" onClick={() => {
          if (activeNodeId !== nodeId) setActiveNodeId(nodeId);
          requestTutorPrompt(`Create a ${reinforce ? "guided warmup" : "harder edge-case"} ${runtime} coding variation of “${title}” with a new input and boundary tests.`, "generate-exercise");
        }}>
          Draft a practice request
        </button>
      )}
    </MentorTip>
  );
}

export function LessonCoach({ node }: { node: Node }) {
  const { manifest, state, returnVisit, activeNodeId } = useCourseRuntime();
  const [showSources, setShowSources] = useState(false);
  if (activeNodeId !== node.id) return null;
  const returning = returnVisit?.nodeId === node.id ? returnVisit : undefined;
  const conflict = sourceConflict(manifest, node);
  const reflection = returning && state.lessonNotes[returning.previous.nodeId]?.reflection;
  const review = state.spacedReviews[node.id];
  return (
    <>
      {returning && (
        <MentorTip nodeId={node.id} id={`return:${returning.previous.savedAt}`} title={`Welcome back · ${returning.daysAway} days away`}>
          <p>{reflection ? `Your last reflection: ${reflection}` :
            `${manifest.nodes.filter((n) => isMastered(state.mastery[n.id])).length} of ${manifest.nodes.length} lessons mastered here. Recall the main idea behind ${node.title} before continuing.`}</p>
          {review && <p>Review: {formatReviewCountdown(review)}</p>}
        </MentorTip>
      )}
      {conflict && (
        <MentorTip nodeId={node.id} id="sources" title="Mentor · Sources disagree">
          <button type="button" className="al-link-btn" aria-expanded={showSources} onClick={() => setShowSources(!showSources)}>
            {showSources ? "Hide explanation" : "Which guidance should I follow?"}
          </button>
          {showSources && <p><InlineFormattedText text={conflict} /></p>}
        </MentorTip>
      )}
    </>
  );
}

export function MisconceptionTip({ nodeId, blockKey, label }: {
  nodeId: string; blockKey: string; label: string;
}) {
  const { state, updateLearnerProfile } = useCourseRuntime();
  if (state.learnerProfile.misconceptions.includes(label)) return null;
  return (
    <MentorTip nodeId={nodeId} id={`miss:${blockKey}`} title="Mentor · Remember this pitfall?">
      <p>Add “{label}” to your editable watchlist for future Mentor questions and chapter compilation.</p>
      <button type="button" className="al-course-btn" onClick={() =>
        updateLearnerProfile((prev) => ({ ...prev, misconceptions: [...prev.misconceptions, label] }))}>
        Add to watchlist
      </button>
    </MentorTip>
  );
}

export function ChapterRecap() {
  const { manifest, state, chapterId, activeNodeId } = useCourseRuntime();
  if (!chapterId || !manifest.nodes.length || !manifest.nodes.every((n) => isMastered(state.mastery[n.id]))) {
    return null;
  }
  const revisit = manifest.nodes.filter((n) => weakSpotReason(n.id, state) ||
    lessonSignals(n, state).recommendation === "reinforce");
  const strengths = manifest.nodes.filter((n) => !revisit.includes(n));
  return (
    <MentorTip nodeId={activeNodeId} id={`chapter:${chapterId}`} title="Mentor · Chapter complete">
      <p>Mastered all {manifest.nodes.length} lessons.</p>
      {strengths.length > 0 && <p>Strengths: {strengths.map((n) => n.title).join("; ")}.</p>}
      <p>{revisit.length ? `Revisit: ${revisit.map((n) => n.title).join("; ")}.`
        : "Try applying one of these ideas in a project milestone."}</p>
    </MentorTip>
  );
}

export function MentorInsights({ node }: { node: Node }) {
  const { state, chapterId, updateLessonNotes, reviewTomorrow, requestTutorPrompt } = useCourseRuntime();
  const signals = lessonSignals(node, state);
  const notes = state.lessonNotes[node.id];
  const review = state.spacedReviews[node.id];
  const reinforce = signals.recommendation === "reinforce";
  const mismatch = signals.confidence === "high" && (signals.failures || signals.missed || signals.missedQuestions)
    ? "Your confidence is high, but a check still needs attention."
    : signals.confidence === "low" && signals.demonstrated
      ? "You demonstrated this skill despite low confidence." : null;
  return (
    <section className="al-coaching" aria-label="Learning signals">
      <strong>{signals.demonstrated ? "Lesson demonstrated" : "Not yet demonstrated"}</strong>
      {Boolean(signals.solved || signals.failures || signals.hints) && (
        <p>Drills: {signals.solved} solved · {signals.failures} failing · {signals.hints} {signals.hints === 1 ? "hint" : "hints"} used</p>
      )}
      {(signals.missedQuestions > 0 || signals.retries > 0) && (
        <p>Lesson questions: {signals.missedQuestions} missed · {signals.retries} {signals.retries === 1 ? "retry" : "retries"}</p>
      )}
      {signals.reviews > 0 && <p>Verified recall: {signals.retained} of {signals.reviews} reviews</p>}
      {signals.missedPredictions > 0 && <p>Saved predictions that differed: {signals.missedPredictions}</p>}
      {chapterId && signals.milestones > 0 && (
        <p>Applied in {signals.milestones} {signals.milestones === 1 ? "milestone" : "milestones"} · {signals.completedMilestones} completed</p>
      )}
      <label>Confidence{" "}
        <select aria-label="Confidence" value={signals.confidence ?? ""} onChange={(event) => {
          const value = event.target.value;
          updateLessonNotes(node.id, { confidence: value === "low" || value === "medium" || value === "high" ? value : undefined });
        }}>
          <option value="">Not rated</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </label>
      {mismatch && <p>{mismatch}</p>}
      {signals.recommendation && <p>
        {reinforce ? "Suggested: reinforce with a worked example." : "Suggested: stretch with a harder example."}
        {" "}{signals.missed ? "Your last review needed reinforcement."
          : signals.failures || signals.missedQuestions ? "There are unresolved checks."
          : signals.confidence === "low" ? "You rated your confidence low."
          : reinforce && signals.hints >= 2 ? "You used multiple hints."
          : reinforce ? "Try the reasoning again without help."
          : "You have passed a drill or demonstrated the lesson."}
      </p>}
      {signals.recommendation && (
        <button className="al-course-btn" type="button" onClick={() =>
          requestTutorPrompt(reinforce
            ? `Walk me through a worked example of ${node.title}. Pause at the first decision.`
            : `Create a harder edge-case coding variation for ${node.title} and test its boundary cases.`,
          "generate-exercise")}>
          {reinforce ? "Draft walkthrough request" : "Draft harder challenge"}
        </button>
      )}
      {review && <p>Review: {formatReviewCountdown(review)}</p>}
      {reinforce && canBringReviewForward(review) && (
        <button type="button" className="al-course-btn" onClick={() => reviewTomorrow(node.id)}>
          Move review to tomorrow
        </button>
      )}
      {chapterId && (
        <label>Practice in future chapters{" "}
          <select aria-label="Practice in future chapters" value={notes?.practiceFocus ?? ""} onChange={(event) => {
            const value = event.target.value;
            updateLessonNotes(node.id, { practiceFocus: value === "reinforce" || value === "stretch" ? value : undefined });
          }}>
            <option value="">No preference</option>
            <option value="reinforce">Reinforce</option>
            <option value="stretch">Stretch</option>
          </select>
        </label>
      )}
      <small>Confidence stays local and never changes grades. {chapterId && "Only the selected practice preference is added to the usual chapter context."}</small>
      {Boolean(notes?.dismissedTips?.length) && (
        <button type="button" className="al-link-btn" onClick={() => updateLessonNotes(node.id, { dismissedTips: [] })}>
          Restore dismissed tips
        </button>
      )}
    </section>
  );
}
