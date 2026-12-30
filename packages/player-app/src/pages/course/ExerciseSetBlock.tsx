import React, { useCallback, useMemo } from "react";
import type { CourseManifest } from "@atelier/schema";
import {
  ExerciseSet,
  type ExerciseSetProblem,
} from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { evaluateExerciseAssertions } from "./sandboxRunner";
import { OfflinePython } from "./OfflinePython";
import { PracticeCoach } from "./MentorCoaching";

type ExerciseSetBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "exercise-set" }
>;

export function ExerciseSetBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: ExerciseSetBlockData;
}) {
  const {
    getExerciseSetState,
    setExerciseSetState,
    signalActivity,
    requestTutorPrompt,
  } = useCourseRuntime();

  const state = getExerciseSetState(blockKey, block.exercises);

  const exerciseById = useMemo(
    () => new Map(block.exercises.map((ex) => [ex.id, ex])),
    [block.exercises],
  );

  const problems = useMemo<ExerciseSetProblem[]>(
    () =>
      block.exercises.map((ex) => ({
        id: ex.id,
        title: ex.title,
        difficulty: ex.difficulty,
        runtime: ex.runtime,
        prompt: ex.prompt,
        starterCode: ex.starterCode,
        visibleTestCount: ex.visibleTests.length,
        hiddenTestCount: ex.hiddenTests.length,
        complexityHint: ex.complexityHint,
        hintLadder: ex.hintLadder,
        referenceSolution: ex.referenceSolution,
      })),
    [block.exercises],
  );

  const runExercise = useCallback(
    (exerciseId: string, code: string) => {
      const ex = exerciseById.get(exerciseId);
      if (!ex) {
        return Promise.resolve({ visible: [], hidden: [] });
      }
      return evaluateExerciseAssertions(
        ex.runtime,
        code,
        ex.starterCode,
        ex.visibleTests,
        ex.hiddenTests,
      );
    },
    [exerciseById],
  );

  const handleRequestVariation = useCallback(
    (problem: ExerciseSetProblem) => {
      const title = problem.title ?? problem.id;
      requestTutorPrompt(
        `Generate 1 more ${problem.difficulty} ${problem.runtime} practice variation on "${title}" (${block.title}) with a fresh edge case, starter code, and 2 assertions.`,
        "generate-exercise",
      );
    },
    [block.title, requestTutorPrompt],
  );

  return (
    <div
      className="al-course-sandbox-wrap"
      onPointerDown={() => signalActivity("fault-sandbox")}
    >
      {exerciseById.get(state.activeExerciseId)?.runtime === "python-pyodide" && <OfflinePython />}
      <ExerciseSet
        title={block.title}
        exercises={problems}
        runExercise={runExercise}
        state={state}
        onStateChange={(next) => setExerciseSetState(nodeId, blockKey, next)}
        onRequestVariation={handleRequestVariation}
        onEditorFocus={() => signalActivity("fault-sandbox")}
      />
      <PracticeCoach nodeId={nodeId} blockKey={blockKey} exercises={block.exercises} set={state} />
    </div>
  );
}
