import React from "react";
import type { CourseManifest } from "@atelier/schema";
import { WorkedExampleStepper } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

type WorkedExampleBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "worked-example" }
>;

export function WorkedExampleBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: WorkedExampleBlockData;
}) {
  const { getWorkedExampleStep, setWorkedExampleStep } = useCourseRuntime();
  const stepIndex = getWorkedExampleStep(blockKey);

  return (
    <WorkedExampleStepper
      title={block.title}
      language={block.language}
      code={block.code}
      steps={block.steps}
      stepIndex={stepIndex}
      onStepChange={(next) => setWorkedExampleStep(nodeId, blockKey, next)}
    />
  );
}
