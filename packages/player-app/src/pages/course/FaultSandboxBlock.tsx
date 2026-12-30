import React, { useCallback } from "react";
import type { CourseManifest } from "@atelier/schema";
import { FaultSandbox } from "@atelier/ui-primitives";
import { useCourseRuntime } from "../../runtime/CourseRuntimeContext";
import { evaluateSandboxAssertions } from "./sandboxRunner";
import { OfflinePython } from "./OfflinePython";
import { PracticeCoach } from "./MentorCoaching";

export { evaluateSandboxAssertions };

type FaultSandboxBlockData = Extract<
  CourseManifest["nodes"][number]["blocks"][number],
  { kind: "fault-sandbox" }
>;

export function FaultSandboxBlock({
  nodeId,
  blockKey,
  block,
}: {
  nodeId: string;
  blockKey: string;
  block: FaultSandboxBlockData;
}) {
  const { getSandboxState, setSandboxState, signalActivity } = useCourseRuntime();
  const state = getSandboxState(blockKey, block.brokenCode);

  const runAssertions = useCallback(
    (code: string) =>
      evaluateSandboxAssertions(
        block.runtime,
        code,
        block.brokenCode,
        block.assertions,
      ),
    [block.assertions, block.brokenCode, block.runtime],
  );

  return (
    <div
      className="al-course-sandbox-wrap"
      onPointerDown={() => signalActivity("fault-sandbox")}
    >
      {block.runtime === "python-pyodide" && <OfflinePython />}
      <FaultSandbox
        runtime={block.runtime}
        scenarioTitle={block.scenarioTitle}
        brokenCode={block.brokenCode}
        hintLadder={block.hintLadder}
        assertionsDescription={block.assertionsDescription}
        referenceSolution={block.referenceSolution}
        runAssertions={runAssertions}
        state={state}
        onStateChange={(next) => setSandboxState(nodeId, blockKey, next)}
        onEditorFocus={() => signalActivity("fault-sandbox")}
      />
      <PracticeCoach nodeId={nodeId} blockKey={blockKey} sandbox={state}
        title={block.scenarioTitle} runtime={block.runtime} hints={block.hintLadder} />
    </div>
  );
}
