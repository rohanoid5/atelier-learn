import React from "react";
import type { CourseManifest } from "@atelier/schema";
import { DesignDrill } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";

type DesignDrillBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "design-drill" }
>;

export function DesignDrillBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: DesignDrillBlockData;
}) {
  const { getDesignDrillState, setDesignDrillState } = useCourseRuntime();
  const state = getDesignDrillState(blockKey, block.estimator?.inputs ?? []);

  return (
    <DesignDrill
      title={block.title}
      scenario={block.scenario}
      estimator={block.estimator}
      decisionCards={block.decisionCards}
      state={state}
      onStateChange={(next) => setDesignDrillState(nodeId, blockKey, next)}
    />
  );
}
