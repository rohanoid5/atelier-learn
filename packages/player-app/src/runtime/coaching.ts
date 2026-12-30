import { ExerciseDifficultyId, type CourseManifest, type ExerciseItem } from "@atelier/schema";
import { isExerciseItemSolved, type ExerciseSetState, type FaultAssertionResult } from "@atelier/ui-primitives";
import type { PersistedCourseState } from "./persistence";
import { isMastered } from "./bookRuntime";

type Node = CourseManifest["nodes"][number];

export function recordRun(
  state: PersistedCourseState,
  key: string,
  previousRuns: number,
  runs: number,
  results: FaultAssertionResult[],
): PersistedCourseState {
  if (runs === previousRuns) return state;
  const notes = state.lessonNotes[key];
  const failureStreak = runs > previousRuns && results.some((r) => !r.passed)
    ? (notes?.failureStreak ?? 0) + 1 : 0;
  if (!failureStreak && !notes?.failureStreak) return state;
  return {
    ...state,
    lessonNotes: { ...state.lessonNotes, [key]: { ...notes, failureStreak } },
  };
}

export function lessonSignals(node: Pick<Node, "id" | "blocks">, state: PersistedCourseState) {
  const nodeId = node.id;
  const prefix = `${nodeId}::`;
  const notes = state.lessonNotes[nodeId];
  let hints = 0;
  let failures = 0;
  let solved = 0;
  let missedPredictions = 0;
  let missedQuestions = 0;
  let retries = 0;
  node.blocks.forEach((block, i) => {
    const key = `${nodeId}::${i}`;
    if (block.kind === "design-drill") {
      const selected = state.designDrills[key]?.selectedOptions;
      for (const card of block.decisionCards) {
        if (selected?.[card.id] && card.options.some((option) => option.recommended) &&
          !card.options.some((option) => option.id === selected[card.id] && option.recommended)) {
          missedQuestions++;
        }
      }
    }
    if (block.kind !== "retrieval-gate") return;
    const gate = state.retrievalGates[key];
    if (!gate?.attempts) return;
    if (gate.selectedId !== block.correctOptionId) missedQuestions++;
    retries += gate.attempts - 1;
  });
  for (const [key, draft] of Object.entries(state.sandboxDrafts)) {
    if (!key.startsWith(prefix)) continue;
    hints += draft.revealedHints;
    if (draft.results?.some((r) => !r.passed)) failures++;
    else if (draft.results?.length) solved++;
  }
  for (const [key, set] of Object.entries(state.exerciseSets)) {
    if (!key.startsWith(prefix)) continue;
    for (const item of Object.values(set.items)) {
      hints += item.revealedHints;
      if (isExerciseItemSolved(item)) solved++;
      else if (item.visibleResults?.length || item.hiddenResults?.length) failures++;
    }
  }
  for (const [key, entry] of Object.entries(state.lessonNotes)) {
    if (!key.startsWith(prefix)) continue;
    for (const { baseline, result, metric, expectChange } of entry.comparisons ?? []) {
      if ((baseline.readouts[metric] !== result.readouts[metric]) !== expectChange) missedPredictions++;
    }
  }
  const milestones = Object.values(state.projectWorkspaces).flatMap((project) =>
    Object.values(project.milestoneResults).filter((item) => item.appliedLessonId === nodeId));
  const history = state.spacedReviews[nodeId]?.history ?? [];
  const retained = history.filter((entry) => entry.verified).length;
  const missed = history.at(-1)?.outcome === "reinforce";
  const demonstrated = isMastered(state.mastery[nodeId]);
  const needsPractice = failures > 0 || missedQuestions > 0 || missed || notes?.confidence === "low" ||
    (history.at(-1)?.verified !== true && (hints >= 2 || missedPredictions > 0 || retries > 0));
  const recommendation = needsPractice ? "reinforce" : (demonstrated || solved > 0) ? "stretch" : undefined;
  return {
    confidence: notes?.confidence, demonstrated, hints, failures, solved, retained, missed,
    reviews: history.length, missedPredictions, missedQuestions, retries, milestones: milestones.length,
    completedMilestones: milestones.filter((m) => m.completed).length,
    recommendation,
  } as const;
}

const levels = ExerciseDifficultyId.options;

export function nextExercise(exercises: ExerciseItem[], set: ExerciseSetState, reinforce: boolean) {
  const current = exercises.find((exercise) => exercise.id === set.activeExerciseId);
  if (!current) return;
  const level = levels.indexOf(current.difficulty);
  const candidates = exercises.filter((exercise) =>
    exercise.id !== current.id && !isExerciseItemSolved(set.items[exercise.id]));
  const order = reinforce ? levels.slice(0, level + 1).reverse() : levels.slice(level + 1);
  for (const difficulty of order) {
    const match = candidates.find((exercise) => exercise.difficulty === difficulty);
    if (match) return match;
  }
}

export function sourceConflict(manifest: CourseManifest, node: Node) {
  for (const block of node.blocks) {
    if (block.kind !== "prose") continue;
    const sources = manifest.citations.filter((source) => block.citationIds.includes(source.id));
    const newer = sources.find((source) => source.status === "tribal-override");
    const older = sources.find((source) => source.status === "superseded-by-newer");
    if (newer && older) {
      return `Use “${newer.title}” over “${older.title}”. ${
        newer.conflictNote || "The lesson marks the earlier guidance as superseded."}`;
    }
  }
}

export function coachingHint(failed: FaultAssertionResult, hint: string | undefined) {
  return `Start with “${failed.label}”. ${hint ?? "Trace the smallest failing input. Where does the first value differ from what you expected?"}`;
}
